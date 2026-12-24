import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../shared/utils/errors';
import { isPgUniqueViolation } from '../../shared/utils/postgres';
import {
  OtpPurpose,
  otpVerificationRepository,
} from './repositories/otp-verification.repository';
import { refreshTokenRepository } from './repositories/refresh-token.repository';
import { userRepository } from './repositories/user.repository';
import { userDeviceTokenRepository } from './repositories/user-device-token.repository';
import { userSessionRepository } from './repositories/user-session.repository';
import { invalidTokenRepository } from './repositories/invalid-token.repository';
import {
  AdminProfileResponse,
  JwtAccessPayload,
  UpdateAdminProfileInput,
} from './auth.types';
import { IUser, UserRole } from './user.types';
import { isOwnProfileUploadUrl } from '../file-upload/profile-upload-key';
import type { DevicePlatform } from './repositories/user-device-token.repository';
import { sendOtpEmail } from '../../infrastructure/email/email.client';
import { sendOtpSms } from '../../infrastructure/sms/sms.client';
import {
  signAccessToken,
  signRefreshToken,
  signResetToken,
  verifyRefreshToken,
  verifyResetToken,
} from './jwt.util';
import { generateOtp, hashOtp, verifyOtpHash } from './otp.util';
import { userDocumentRepository } from '../users/user-document.repository';

function isStaticTestMobile(mobileNumber: string): boolean {
  if (!env.TEST_STATIC_OTP) return false;
  // Master OTP mode: bypass SMS for every mobile number
  if (env.MASTER_OTP_ENABLED) return true;
  return (
    env.TEST_MOBILE_NUMBER === mobileNumber ||
    env.TEST_DEALER_MOBILE_NUMBER === mobileNumber
  );
}

function resolveLoginOtp(mobileNumber: string): string {
  if (isStaticTestMobile(mobileNumber) && env.TEST_STATIC_OTP) {
    return env.TEST_STATIC_OTP;
  }
  return generateOtp();
}

export interface DeviceSessionContext {
  deviceToken?: string;
  platform?: DevicePlatform;
  deviceId?: string;
  deviceName?: string;
  appVersion?: string;
  ipAddress?: string;
  userAgent?: string;
}

const ROLE_RANK: Record<UserRole, number> = {
  [UserRole.USER]: 1,
  [UserRole.ADMIN]: 2,
  [UserRole.SUPER_ADMIN]: 3,
};

const ADMIN_ROLES = [UserRole.SUPER_ADMIN, UserRole.ADMIN];

function canAssignRole(creatorRole: UserRole, targetRole: UserRole): boolean {
  return ROLE_RANK[creatorRole] > ROLE_RANK[targetRole];
}

function sanitizeUser(user: IUser) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    mobileNumber: user.mobileNumber,
    role: user.role,
    isActive: user.isActive,
    isBlocked: user.isBlocked,
    status: user.isBlocked ? 'blocked' : 'unblocked',
    isVerified: user.isVerified,
    approvalStatus: user.approvalStatus,
    canAccessApp:
      !user.isBlocked &&
      user.isActive &&
      !user.deletedAt &&
      (user.role !== UserRole.USER || user.approvalStatus === 'approved'),
    walletBalance: user.walletBalance,
    rewardPoints: user.rewardPoints,
    avatarUrl: user.avatarUrl,
    dateOfBirth: user.dateOfBirth
      ? user.dateOfBirth.toISOString().slice(0, 10)
      : undefined,
    city: user.city,
    state: user.state,
    pincode: user.pincode,
    userType: user.userType,
    garageId: user.garageId,
    garageRole: user.garageRole,
    garageName: user.garageName,
    garageOwnerName: user.garageOwnerName,
    profileCompleted: user.profileCompleted,
    deletedAt: user.deletedAt,
    createdAt: user.createdAt,
  };
}

function assertAccountAccessible(user: IUser, context: string): void {
  if (user.isBlocked) {
    throw new UnauthorizedError(
      'Your account has been blocked. Please contact support',
      `${context}: blocked user userId=${user._id}`
    );
  }

  if (user.deletedAt) {
    throw new UnauthorizedError(
      'Your account has been deleted',
      `${context}: deleted user userId=${user._id}`
    );
  }

  if (!user.isActive) {
    throw new UnauthorizedError(
      'Your account has been deactivated. Please contact support',
      `${context}: inactive user userId=${user._id}`
    );
  }
}

async function hashRefreshToken(token: string): Promise<string> {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function issueTokenPair(user: IUser, ctx: DeviceSessionContext = {}) {
  const tokenId = uuidv4();
  const accessToken = signAccessToken({
    sub: user._id,
    email: user.email,
    mobileNumber: user.mobileNumber,
    role: user.role,
  });
  const refreshToken = signRefreshToken({
    sub: user._id,
    tokenId,
  });

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 10);

  const tokenHash = await hashRefreshToken(refreshToken);
  const stored = await refreshTokenRepository.create({
    userId: user._id,
    tokenHash,
    expiresAt,
  });

  let deviceTokenId: string | undefined;
  if (ctx.deviceToken) {
    const device = await userDeviceTokenRepository.upsert({
      userId: user._id,
      deviceToken: ctx.deviceToken,
      platform: ctx.platform,
      deviceId: ctx.deviceId,
      deviceName: ctx.deviceName,
      appVersion: ctx.appVersion,
    });
    deviceTokenId = device._id;
  }

  await userSessionRepository.create({
    userId: user._id,
    refreshTokenId: stored._id,
    deviceTokenId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  return { accessToken, refreshToken };
}

async function buildTokenPair(user: IUser) {
  const tokenId = uuidv4();
  const accessToken = signAccessToken({
    sub: user._id,
    email: user.email,
    mobileNumber: user.mobileNumber,
    role: user.role,
  });
  const refreshToken = signRefreshToken({
    sub: user._id,
    tokenId,
  });

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 10);

  return {
    accessToken,
    refreshToken,
    tokenHash: await hashRefreshToken(refreshToken),
    expiresAt,
  };
}

async function issueOtp(params: {
  mobileNumber?: string | null;
  email?: string | null;
  purpose: OtpPurpose;
  otp: string;
}): Promise<void> {
  const filters = {
    mobileNumber: params.mobileNumber ?? undefined,
    email: params.email ?? undefined,
    purpose: params.purpose,
  };

  await otpVerificationRepository.invalidateActive(filters);

  await otpVerificationRepository.create({
    mobileNumber: params.mobileNumber,
    email: params.email,
    otpHash: hashOtp(params.otp),
    purpose: params.purpose,
    expiresAt: new Date(Date.now() + env.OTP_EXPIRES_MINUTES * 60 * 1000),
  });
}

async function assertOtpResendAllowed(filters: {
  mobileNumber?: string;
  email?: string;
  purpose: OtpPurpose;
}): Promise<void> {
  if (filters.mobileNumber && isStaticTestMobile(filters.mobileNumber)) {
    return;
  }

  const latest = await otpVerificationRepository.findLatest(filters);
  if (!latest) return;

  const elapsed = Date.now() - latest.createdAt.getTime();
  const cooldown = env.OTP_RESEND_COOLDOWN_SECONDS * 1000;
  if (elapsed < cooldown) {
    const waitSeconds = Math.ceil((cooldown - elapsed) / 1000);
    throw new BadRequestError(
      `Please wait ${waitSeconds} seconds before requesting a new OTP`,
      `OTP resend cooldown active purpose=${filters.purpose}`
    );
  }
}

export class AuthService {
  async createUser(
    creator: JwtAccessPayload,
    input: {
      name: string;
      email: string;
      password: string;
      role: UserRole;
    }
  ) {
    if (!canAssignRole(creator.role, input.role)) {
      throw new ForbiddenError(
        'You cannot create a user with this role',
        `Role assignment denied: creatorRole=${creator.role}, targetRole=${input.role}`
      );
    }

    const existing = await userRepository.findByEmail(input.email);
    if (existing) {
      throw new ConflictError(
        'An account with this email already exists',
        `createUser: duplicate email=${input.email}`
      );
    }

    const hashed = await bcrypt.hash(input.password, 12);
    const user = await userRepository.create({
      name: input.name,
      email: input.email,
      password: hashed,
      role: input.role,
      isVerified: true,
    });

    return sanitizeUser(user);
  }

  async login(email: string, password: string, ctx: DeviceSessionContext = {}) {
    const user = await userRepository.findByEmail(email, { includePassword: true });
    if (!user) {
      throw new UnauthorizedError(
        'Invalid email or password',
        `login: no user found for email=${email}`
      );
    }

    if (!ADMIN_ROLES.includes(user.role)) {
      throw new UnauthorizedError(
        'Invalid email or password',
        `login: non-admin role attempted email login role=${user.role}`
      );
    }

    assertAccountAccessible(user, 'login');

    const valid = await bcrypt.compare(password, user.password ?? '');
    if (!valid) {
      throw new UnauthorizedError(
        'Invalid email or password',
        `login: password mismatch for userId=${user._id}`
      );
    }

    const tokens = await issueTokenPair(user, ctx);
    return {
      user: sanitizeUser(user),
      ...tokens,
    };
  }

  private async assertLoggedInMobileMatch(
    mobileNumber: string,
    loggedInUserId?: string
  ): Promise<void> {
    if (!loggedInUserId) return;

    const loggedInUser = await userRepository.findById(loggedInUserId);
    if (
      loggedInUser?.mobileNumber &&
      loggedInUser.mobileNumber !== mobileNumber
    ) {
      throw new BadRequestError(
        'You can only use your registered mobile number',
        `assertLoggedInMobileMatch: userId=${loggedInUserId}`
      );
    }
  }

  async sendMobileOtp(mobileNumber: string, loggedInUserId?: string) {
    await this.assertLoggedInMobileMatch(mobileNumber, loggedInUserId);

    // Use the including-deleted variant so soft-deleted users can re-register.
    let user = await userRepository.findByMobileIncludingDeleted(mobileNumber);

    if (!user) {
      // Brand-new mobile — create a stub user row.
      try {
        const created = await userRepository.create({
          mobileNumber,
          role: UserRole.USER,
          name: '',
          approvalStatus: 'pending',
        });
        user = (await userRepository.findByMobileIncludingDeleted(mobileNumber)) ?? created;
      } catch (err: unknown) {
        if (!isPgUniqueViolation(err)) {
          throw err;
        }
        user = await userRepository.findByMobileIncludingDeleted(mobileNumber);
      }
    }

    if (!user) {
      throw new BadRequestError(
        'Unable to process request',
        'sendMobileOtp: user creation failed'
      );
    }

    // Blocked users are always rejected — deleted/inactive users are allowed through
    // because they may be re-registering (deletedAt will be cleared on OTP verify).
    if (user.isBlocked) {
      throw new UnauthorizedError(
        'Your account has been blocked. Please contact support',
        `sendMobileOtp: blocked userId=${user._id}`
      );
    }

    await assertOtpResendAllowed({ mobileNumber, purpose: 'login' });

    const otp = resolveLoginOtp(mobileNumber);
    await issueOtp({ mobileNumber, purpose: 'login', otp });

    if (isStaticTestMobile(mobileNumber)) {
      console.log(
        `[TEST OTP] static OTP for ${mobileNumber}: ${otp} (SMS skipped)`
      );
    } else {
      await sendOtpSms(mobileNumber, otp);
    }

    return { message: 'OTP sent successfully' };
  }

  async resendMobileOtp(mobileNumber: string, loggedInUserId?: string) {
    return this.sendMobileOtp(mobileNumber, loggedInUserId);
  }

  async verifyMobileOtp(
    mobileNumber: string,
    otp: string,
    loggedInUserId?: string,
    ctx: DeviceSessionContext = {}
  ) {
    await this.assertLoggedInMobileMatch(mobileNumber, loggedInUserId);

    // Use the including-deleted variant so soft-deleted users can complete re-registration.
    const user = await userRepository.findByMobileIncludingDeleted(mobileNumber);
    const otpRecord = await otpVerificationRepository.findLatestActive({
      mobileNumber,
      purpose: 'login',
    });

    const staticOtpOk =
      isStaticTestMobile(mobileNumber) && otp === env.TEST_STATIC_OTP;

    if (!user) {
      throw new BadRequestError(
        'No OTP request found. Please request a new OTP',
        `verifyMobileOtp: missing user for mobile=${mobileNumber}`
      );
    }

    // Blocked users are always rejected even during OTP verify.
    if (user.isBlocked) {
      throw new UnauthorizedError(
        'Your account has been blocked. Please contact support',
        `verifyMobileOtp: blocked userId=${user._id}`
      );
    }

    if (!otpRecord && !staticOtpOk) {
      throw new BadRequestError(
        'No OTP request found. Please request a new OTP',
        `verifyMobileOtp: missing otp for mobile=${mobileNumber}`
      );
    }

    if (!staticOtpOk) {
      if (!otpRecord || !verifyOtpHash(otp, otpRecord.otpHash)) {
        throw new BadRequestError(
          'The OTP you entered is incorrect',
          `verifyMobileOtp: OTP mismatch for userId=${user._id}`
        );
      }
    }

    if (otpRecord) {
      await otpVerificationRepository.markVerified(otpRecord._id);
    }

    // If the user was previously soft-deleted, treat this as a fresh new account.
    // We must wipe ALL old profile data and documents so the re-registering user
    // starts completely clean — no previous wallet balance, points, docs, or profile.
    if (user.deletedAt || !user.isActive) {
      // 1. Hard-delete all KYC documents so the user must re-upload them.
      await userDocumentRepository.deleteByUserId(user._id);

      // 2. Reset every profile/financial field to defaults in one atomic query.
      //    Preserves: id, mobile_number, role.
      //    Zeros:     wallet_balance, reward_points.
      //    Nulls:     name→placeholder, email, password, avatar, dob, city,
      //               state, pincode, user_type, garage fields, deleted_at.
      const freshUser = await userRepository.resetToFreshUser(user._id, mobileNumber);
      if (!freshUser) {
        throw new BadRequestError(
          'Unable to process request',
          `verifyMobileOtp: resetToFreshUser failed userId=${user._id}`
        );
      }
      const tokens = await issueTokenPair(freshUser, ctx);
      return {
        user: sanitizeUser(freshUser),
        ...tokens,
      };
    }

    const verifiedUser = await userRepository.markVerified(user._id);
    if (!verifiedUser) {
      throw new BadRequestError(
        'Unable to process request',
        `verifyMobileOtp: user not found userId=${user._id}`
      );
    }

    const tokens = await issueTokenPair(verifiedUser, ctx);
    return {
      user: sanitizeUser(verifiedUser),
      ...tokens,
    };
  }

  async refreshToken(refreshToken: string, ctx: DeviceSessionContext = {}) {
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'unknown';
      throw new UnauthorizedError(
        'Your session is invalid. Please log in again',
        `refreshToken: JWT verification failed — ${detail}`
      );
    }

    const tokenHash = await hashRefreshToken(refreshToken);
    const stored = await refreshTokenRepository.findAnyByUserAndHash(
      payload.sub,
      tokenHash
    );

    if (!stored) {
      throw new UnauthorizedError(
        'Your session has expired. Please log in again',
        `refreshToken: token not found in DB for userId=${payload.sub}`
      );
    }

    if (stored.revoked) {
      // Reuse of a blocked token — invalidate all sessions for safety
      await refreshTokenRepository.revokeManyByUserId(payload.sub);
      await userSessionRepository.closeManyByUserId(payload.sub);
      await invalidTokenRepository.recordInvalidAuthToken({
        userId: payload.sub,
        tokenHash,
        tokenType: 'refresh',
        reason: 'reuse_detected',
        expiresAt: stored.expiresAt,
      });
      throw new UnauthorizedError(
        'Your session has expired. Please log in again',
        `refreshToken: blocked/revoked token reused for userId=${payload.sub}`
      );
    }

    if (stored.expiresAt < new Date()) {
      await refreshTokenRepository.revokeById(stored._id);
      throw new UnauthorizedError(
        'Your session has expired. Please log in again',
        `refreshToken: token expired at ${stored.expiresAt.toISOString()} for userId=${payload.sub}`
      );
    }

    const user = await userRepository.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedError(
        'Your session is invalid. Please log in again',
        `refreshToken: user not found userId=${payload.sub}`
      );
    }

    assertAccountAccessible(user, 'refreshToken');

    const next = await buildTokenPair(user);

    let rotated;
    try {
      rotated = await refreshTokenRepository.rotate({
        oldTokenId: stored._id,
        userId: user._id,
        newTokenHash: next.tokenHash,
        newExpiresAt: next.expiresAt,
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'unknown';
      if (
        code === 'REFRESH_TOKEN_REVOKED' ||
        code === 'REFRESH_TOKEN_EXPIRED' ||
        code === 'REFRESH_TOKEN_MISSING'
      ) {
        throw new UnauthorizedError(
          'Your session has expired. Please log in again',
          `refreshToken: rotate failed (${code}) for userId=${payload.sub}`
        );
      }
      throw err;
    }

    await invalidTokenRepository.recordInvalidAuthToken({
      userId: payload.sub,
      tokenHash,
      tokenType: 'refresh',
      reason: 'refresh_rotate',
      expiresAt: stored.expiresAt,
    });

    await userSessionRepository.touchByRefreshTokenId(stored._id, rotated._id);

    if (ctx.deviceToken) {
      await userDeviceTokenRepository.upsert({
        userId: user._id,
        deviceToken: ctx.deviceToken,
        platform: ctx.platform,
        deviceId: ctx.deviceId,
        deviceName: ctx.deviceName,
        appVersion: ctx.appVersion,
      });
    }

    return {
      accessToken: next.accessToken,
      refreshToken: next.refreshToken,
    };
  }

  async logout(refreshToken: string, opts: { deviceToken?: string } = {}) {
    try {
      const payload = verifyRefreshToken(refreshToken);
      const tokenHash = await hashRefreshToken(refreshToken);
      const stored = await refreshTokenRepository.findAnyByUserAndHash(
        payload.sub,
        tokenHash
      );

      await refreshTokenRepository.deleteByUserAndHash(payload.sub, tokenHash);

      const closedSession = stored
        ? await userSessionRepository.closeByRefreshTokenId(stored._id)
        : null;

      await invalidTokenRepository.recordInvalidAuthToken({
        userId: payload.sub,
        tokenHash,
        tokenType: 'refresh',
        reason: 'logout',
        sessionId: closedSession?._id,
        expiresAt: stored?.expiresAt,
      });

      if (opts.deviceToken) {
        const deactivated =
          await userDeviceTokenRepository.deactivateByUserAndToken(
            payload.sub,
            opts.deviceToken
          );
        await invalidTokenRepository.recordInvalidDeviceToken({
          userId: payload.sub,
          deviceTokenId: deactivated?._id,
          deviceToken: opts.deviceToken,
          platform: deactivated?.platform,
          reason: 'logout',
          sessionId: closedSession?._id,
        });
      }
    } catch {
      // ignore invalid tokens on logout
    }
  }

  async registerDeviceToken(
    userId: string,
    data: {
      deviceToken: string;
      platform?: DevicePlatform;
      deviceId?: string;
      deviceName?: string;
      appVersion?: string;
    }
  ) {
    const device = await userDeviceTokenRepository.upsert({
      userId,
      deviceToken: data.deviceToken,
      platform: data.platform,
      deviceId: data.deviceId,
      deviceName: data.deviceName,
      appVersion: data.appVersion,
    });

    return {
      id: device._id,
      platform: device.platform,
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      appVersion: device.appVersion,
      isActive: device.isActive,
      updatedAt: device.updatedAt,
    };
  }

  async forgotPassword(email: string) {
    const user = await userRepository.findByEmail(email);
    if (!user) {
      throw new NotFoundError(
        'No account found with this email address',
        `forgotPassword: no user found for email=${email}`
      );
    }

    if (!ADMIN_ROLES.includes(user.role)) {
      throw new UnauthorizedError(
        'Password reset by email is only available for admin accounts',
        `forgotPassword: non-admin role attempted reset role=${user.role}, userId=${user._id}`
      );
    }

    assertAccountAccessible(user, 'forgotPassword');

    await assertOtpResendAllowed({ email, purpose: 'password_reset' });

    const otp = generateOtp();
    await issueOtp({ email, purpose: 'password_reset', otp });
    if (user.email) {
      await sendOtpEmail(user.email, otp);
    }

    return { message: 'Verification code sent to your email' };
  }

  async verifyPasswordOtp(email: string, otp: string) {
    const user = await userRepository.findByEmail(email);
    if (!user) {
      throw new NotFoundError(
        'No account found with this email address',
        `verifyPasswordOtp: no user found for email=${email}`
      );
    }

    if (!ADMIN_ROLES.includes(user.role)) {
      throw new UnauthorizedError(
        'Password reset by email is only available for admin accounts',
        `verifyPasswordOtp: non-admin role attempted reset role=${user.role}, userId=${user._id}`
      );
    }

    assertAccountAccessible(user, 'verifyPasswordOtp');

    const otpRecord = await otpVerificationRepository.findLatestActive({
      email,
      purpose: 'password_reset',
    });

    if (!otpRecord) {
      throw new BadRequestError(
        'No password reset request found. Please request a new OTP',
        `verifyPasswordOtp: missing otp for email=${email}`
      );
    }

    if (!verifyOtpHash(otp, otpRecord.otpHash)) {
      throw new BadRequestError(
        'The OTP you entered is incorrect',
        `verifyPasswordOtp: OTP hash mismatch for userId=${user._id}`
      );
    }

    await otpVerificationRepository.markVerified(otpRecord._id);

    const resetToken = signResetToken({
      sub: user._id,
      purpose: 'password-reset',
    });

    return { resetToken, expiresIn: env.JWT_RESET_EXPIRES_IN };
  }

  async resetPasswordWithToken(resetToken: string, newPassword: string) {
    let payload;
    try {
      payload = verifyResetToken(resetToken);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'unknown';
      throw new BadRequestError(
        'Your reset link is invalid or has expired',
        `resetPasswordWithToken: JWT verification failed — ${detail}`
      );
    }

    const user = await userRepository.findById(payload.sub);
    if (!user) {
      throw new NotFoundError(
        'Account not found',
        `resetPasswordWithToken: user not found userId=${payload.sub}`
      );
    }

    if (!ADMIN_ROLES.includes(user.role)) {
      throw new UnauthorizedError(
        'Password reset by email is only available for admin accounts',
        `resetPasswordWithToken: non-admin role attempted reset role=${user.role}, userId=${user._id}`
      );
    }

    assertAccountAccessible(user, 'resetPasswordWithToken');

    const hashed = await bcrypt.hash(newPassword, 12);
    await userRepository.updatePassword(user._id, hashed);
    await refreshTokenRepository.deleteManyByUserId(user._id);
    await userSessionRepository.closeManyByUserId(user._id);
    const devices = await userDeviceTokenRepository.deactivateManyByUserId(user._id);
    for (const device of devices) {
      await invalidTokenRepository.recordInvalidDeviceToken({
        userId: user._id,
        deviceTokenId: device._id,
        deviceToken: device.deviceToken,
        platform: device.platform,
        reason: 'revoked',
      });
    }

    return { message: 'Password reset successfully' };
  }

  async resetPasswordWithCurrent(
    userId: string,
    currentPassword: string,
    newPassword: string
  ) {
    const user = await userRepository.findById(userId, { includePassword: true });
    if (!user) {
      throw new NotFoundError(
        'Account not found',
        `resetPasswordWithCurrent: user not found userId=${userId}`
      );
    }

    const valid = await bcrypt.compare(currentPassword, user.password ?? '');
    if (!valid) {
      throw new UnauthorizedError(
        'Your current password is incorrect',
        `resetPasswordWithCurrent: current password mismatch for userId=${userId}`
      );
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await userRepository.updatePassword(user._id, hashed);
    await refreshTokenRepository.deleteManyByUserId(user._id);
    await userSessionRepository.closeManyByUserId(user._id);
    const devices = await userDeviceTokenRepository.deactivateManyByUserId(user._id);
    for (const device of devices) {
      await invalidTokenRepository.recordInvalidDeviceToken({
        userId: user._id,
        deviceTokenId: device._id,
        deviceToken: device.deviceToken,
        platform: device.platform,
        reason: 'revoked',
      });
    }

    return { message: 'Password updated successfully' };
  }

  async getAdminProfile(adminId: string): Promise<AdminProfileResponse> {
    const user = await userRepository.findById(adminId);
    if (!user) {
      throw new NotFoundError(
        'Admin account not found',
        `getAdminProfile: user not found adminId=${adminId}`
      );
    }

    if (user.role !== UserRole.SUPER_ADMIN && user.role !== UserRole.ADMIN) {
      throw new ForbiddenError(
        'Access denied. Admin role required.',
        `getAdminProfile: non-admin access attempt adminId=${adminId}, role=${user.role}`
      );
    }

    return {
      id: user._id,
      name: user.name ?? '',
      email: user.email ?? '',
      role: user.role,
      avatarUrl: user.avatarUrl,
      mobileNumber: user.mobileNumber,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async updateAdminProfile(
    adminId: string,
    input: UpdateAdminProfileInput
  ): Promise<AdminProfileResponse> {
    const existing = await userRepository.findById(adminId);
    if (!existing) {
      throw new NotFoundError(
        'Admin account not found',
        `updateAdminProfile: user not found adminId=${adminId}`
      );
    }

    if (existing.role !== UserRole.SUPER_ADMIN && existing.role !== UserRole.ADMIN) {
      throw new ForbiddenError(
        'Access denied. Admin role required.',
        `updateAdminProfile: non-admin access attempt adminId=${adminId}, role=${existing.role}`
      );
    }

    if (input.avatarUrl && !isOwnProfileUploadUrl(input.avatarUrl, adminId, 'avatar')) {
      throw new BadRequestError(
        'Avatar URL must be an uploaded profile image for this account',
        `updateAdminProfile: invalid avatarUrl for adminId=${adminId}`
      );
    }

    const updated = await userRepository.update(adminId, {
      name: input.name !== undefined ? input.name.trim() : undefined,
      avatarUrl: input.avatarUrl,
    });

    if (!updated) {
      throw new NotFoundError(
        'Admin account not found',
        `updateAdminProfile: update failed adminId=${adminId}`
      );
    }

    return {
      id: updated._id,
      name: updated.name ?? '',
      email: updated.email ?? '',
      role: updated.role,
      avatarUrl: updated.avatarUrl,
      mobileNumber: updated.mobileNumber,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }
}

export const authService = new AuthService();

