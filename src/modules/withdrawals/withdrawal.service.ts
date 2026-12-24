import crypto from 'crypto';
import { env } from '../../config/env';
import { withTransaction } from '../../database/transactions';
import { sendOtpSms } from '../../infrastructure/sms/sms.client';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../shared/utils/errors';
import { generateOtp, hashOtp, verifyOtpHash } from '../auth/otp.util';
import { otpVerificationRepository } from '../auth/repositories/otp-verification.repository';
import { userRepository } from '../auth/repositories/user.repository';
import { notificationsService } from '../notifications/index';
import { assertPartnerApproved } from '../partners/partners.service';
import {
  calculateTdsBreakdown,
  settingsRepository,
} from '../settings/index';
import { walletService } from '../wallet/wallet.service';
import {
  PayoutMethod,
  PayoutProviderName,
  USER_WITHDRAWAL_REJECTED_MESSAGE,
  WithdrawalStatus,
  WITHDRAWAL_COOLDOWN_DAYS,
} from './withdrawal.constants';
import {
  formatMaskedDestination,
  maskAccountNumber,
  maskIfsc,
  maskMobile,
  maskUpiId,
} from './withdrawal.mask';
import { payoutProfileRepository } from './repositories/payout-profile.repository';
import { withdrawalRepository } from './repositories/withdrawal.repository';
import {
  AdminCompleteWithdrawalInput,
  AdminRejectWithdrawalInput,
  AdminWithdrawalFilters,
  CreateWithdrawalInput,
  IPayoutProfile,
  IWithdrawal,
  SavePayoutProfileInput,
} from './withdrawal.types';
import {
  getActivePayoutProvider,
  getPayoutProvider,
} from './providers/payout-provider.factory';

const WITHDRAWAL_OTP_PURPOSE = 'withdrawal' as const;

function resolveWithdrawalOtp(): string {
  if (env.TEST_STATIC_OTP) {
    return env.TEST_STATIC_OTP;
  }
  return generateOtp();
}

export function sanitizeProfile(profile: IPayoutProfile) {
  return {
    id: profile._id,
    method: profile.method,
    accountHolderName: profile.accountHolderName,
    upiId: maskUpiId(profile.upiId),
    bankName: profile.bankName,
    accountNumberMasked: maskAccountNumber(profile.accountNumber),
    ifsc: maskIfsc(profile.ifsc),
    isDefault: profile.isDefault,
    provider: profile.provider,
    updatedAt: profile.updatedAt,
  };
}

export function sanitizeWithdrawal(withdrawal: IWithdrawal) {
  const isRejected = withdrawal.status === WithdrawalStatus.FAILED;
  return {
    id: withdrawal._id,
    amount: withdrawal.amount,
    tdsPercentage: withdrawal.tdsPercentage,
    tdsAmount: withdrawal.tdsAmount,
    netAmount: withdrawal.netAmount,
    method: withdrawal.method,
    status: isRejected ? 'rejected' : withdrawal.status,
    provider: withdrawal.provider,
    payoutDestination: withdrawal.payoutDestination,
    message: isRejected ? USER_WITHDRAWAL_REJECTED_MESSAGE : undefined,
    requestedAt: withdrawal.requestedAt,
    processedAt: withdrawal.processedAt,
    createdAt: withdrawal.createdAt,
    utrNumber: withdrawal.utrNumber,
  };
}

function pickFirstString(
  ...values: Array<unknown>
): string | undefined {
  for (const val of values) {
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function verifyCashfreeWebhookSignature(params: {
  signature?: string;
  timestamp?: string;
  rawBody?: string;
}): void {
  const hasHeaders = Boolean(params.signature || params.timestamp);
  const requireSignature =
    hasHeaders ||
    (env.NODE_ENV === 'production' &&
      env.PAYOUT_PROVIDER === PayoutProviderName.CASHFREE &&
      Boolean(env.CASHFREE_CLIENT_SECRET));

  if (!requireSignature) {
    return;
  }

  if (!env.CASHFREE_CLIENT_SECRET) {
    throw new BadRequestError(
      'Cashfree webhook verification failed',
      'CASHFREE_CLIENT_SECRET is not configured'
    );
  }

  if (!params.signature || !params.timestamp || params.rawBody === undefined) {
    throw new BadRequestError(
      'Invalid webhook signature',
      'Missing x-webhook-signature or x-webhook-timestamp header'
    );
  }

  const expected = crypto
    .createHmac('sha256', env.CASHFREE_CLIENT_SECRET.trim())
    .update(`${params.timestamp}${params.rawBody}`)
    .digest('base64');

  const sigBuf = Buffer.from(params.signature);
  const expBuf = Buffer.from(expected);

  if (
    sigBuf.length !== expBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expBuf)
  ) {
    throw new BadRequestError(
      'Invalid webhook signature',
      'Cashfree webhook signature mismatch'
    );
  }
}

function getPayoutDestination(profile: IPayoutProfile): string {
  return formatMaskedDestination({
    method: profile.method,
    upiId: profile.upiId,
    accountNumber: profile.accountNumber,
    ifsc: profile.ifsc,
  });
}

export class WithdrawalService {
  async savePayoutProfile(userId: string, input: SavePayoutProfileInput) {
    const provider = getActivePayoutProvider();

    const profileData =
      input.method === PayoutMethod.UPI
        ? {
            userId,
            method: input.method,
            accountHolderName: input.accountHolderName,
            provider,
            upiId: input.upiId,
            accountNumber: null,
            ifsc: null,
          }
        : {
            userId,
            method: input.method,
            accountHolderName: input.accountHolderName,
            provider,
            upiId: null,
            accountNumber: input.accountNumber,
            ifsc: input.ifsc,
          };

    const profile = await payoutProfileRepository.upsertByUserId(
      userId,
      profileData
    );

    const payoutProvider = getPayoutProvider(provider);
    const readyProfile = await payoutProvider.ensureFundAccount(profile);

    return sanitizeProfile(readyProfile);
  }

  async getPayoutProfile(userId: string) {
    const profile = await payoutProfileRepository.findByUserId(userId, {
      includeAccountNumber: true,
    });
    if (!profile) {
      throw new NotFoundError(
        'Payout profile not found',
        `getPayoutProfile: userId=${userId}`
      );
    }
    return sanitizeProfile(profile);
  }

  async listWithdrawals(userId: string, page = 1, limit = 20) {
    await this.syncPendingWithdrawalsForUser(userId);
    const { items, total } = await withdrawalRepository.findByUserId(
      userId,
      page,
      limit
    );

    return {
      items: items.map(sanitizeWithdrawal),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getUserWithdrawalStatus(userId: string, withdrawalId: string) {
    const withdrawal = await withdrawalRepository.findById(withdrawalId);
    if (!withdrawal || withdrawal.userId !== userId) {
      throw new NotFoundError(
        'Withdrawal not found',
        `getUserWithdrawalStatus: withdrawalId=${withdrawalId}, userId=${userId}`
      );
    }

    const synced = await this.syncWithdrawalStatus(withdrawal, {
      throwOnError: false,
    });
    return sanitizeWithdrawal(synced);
  }

  async syncPendingWithdrawalsForUser(userId: string): Promise<void> {
    const pendingList =
      await withdrawalRepository.findAllPendingByUserId(userId);
    if (pendingList.length === 0) {
      return;
    }

    for (const item of pendingList) {
      await this.syncWithdrawalStatus(item, { throwOnError: false });
    }
  }

  async syncWithdrawalStatus(
    withdrawal: IWithdrawal,
    options?: { throwOnError?: boolean }
  ): Promise<IWithdrawal> {
    if (
      withdrawal.status !== WithdrawalStatus.PENDING &&
      withdrawal.status !== WithdrawalStatus.PROCESSING
    ) {
      return withdrawal;
    }

    const providerName = withdrawal.provider ?? getActivePayoutProvider();
    if (providerName !== PayoutProviderName.CASHFREE) {
      return withdrawal;
    }

    const payoutProvider = getPayoutProvider(providerName);
    if (!payoutProvider.getTransferStatus) {
      return withdrawal;
    }

    try {
      const liveStatus = await payoutProvider.getTransferStatus({
        transferId: withdrawal.providerReferenceId,
        providerPayoutId: withdrawal.providerPayoutId,
      });

      if (liveStatus.status === 'success') {
        const updated = await withdrawalRepository.updateStatus(
          withdrawal._id,
          WithdrawalStatus.SUCCESS,
          undefined,
          liveStatus.utr
        );
        return updated ?? withdrawal;
      }

      if (liveStatus.status === 'failed') {
        await this.refundFailedWithdrawal(
          withdrawal,
          liveStatus.failureReason ?? 'Cashfree payout rejected'
        );
        return (await withdrawalRepository.findById(withdrawal._id)) ?? withdrawal;
      }

      if (liveStatus.providerPayoutId && !withdrawal.providerPayoutId) {
        const updated = await withdrawalRepository.updateProviderDetails(
          withdrawal._id,
          {
            providerPayoutId: liveStatus.providerPayoutId,
            status: WithdrawalStatus.PROCESSING,
          }
        );
        return updated ?? withdrawal;
      }

      return withdrawal;
    } catch (error) {
      console.error(
        `[Withdrawal Sync Failed] withdrawalId=${withdrawal._id}:`,
        error instanceof Error ? error.message : error
      );
      if (options?.throwOnError) {
        throw error;
      }
      return withdrawal;
    }
  }

  assertWithdrawalCooldown(
    latest: IWithdrawal,
    userId: string,
    now: Date = new Date()
  ): void {
    if (WITHDRAWAL_COOLDOWN_DAYS <= 0) {
      return;
    }

    const createdAtTime = new Date(latest.createdAt).getTime();
    if (isNaN(createdAtTime)) {
      return;
    }

    const cooldownMs = WITHDRAWAL_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
    const elapsedMs = now.getTime() - createdAtTime;

    if (elapsedMs < cooldownMs) {
      const remainingMs = cooldownMs - elapsedMs;
      const remainingDays = Math.max(
        1,
        Math.ceil(remainingMs / (24 * 60 * 60 * 1000))
      );
      const nextAvailableDate = new Date(createdAtTime + cooldownMs);
      const dateStr = nextAvailableDate.toISOString().slice(0, 10);

      throw new BadRequestError(
        `You can create a maximum of one withdrawal request within a 7-day period. Please try again in ${remainingDays} ${remainingDays === 1 ? 'day' : 'days'} (available on ${dateStr}).`,
        `assertWithdrawalCooldown: 7-day restriction active for userId=${userId}. Last request at ${new Date(createdAtTime).toISOString()}, next eligible on ${nextAvailableDate.toISOString()}`
      );
    }
  }

  /** Pre-checks shared by send-otp and withdraw. */
  private async assertWithdrawalReady(
    userId: string,
    amount: number,
    inlineDetails?: Omit<CreateWithdrawalInput, 'amount'>
  ) {
    await assertPartnerApproved(userId);

    if (amount < env.MIN_WITHDRAWAL_AMOUNT) {
      throw new BadRequestError(
        `Minimum withdrawal amount is ₹${env.MIN_WITHDRAWAL_AMOUNT}`,
        `assertWithdrawalReady: amount=${amount}`
      );
    }

    let profile = await payoutProfileRepository.findByUserId(userId, {
      includeAccountNumber: true,
    });

    if (inlineDetails?.method) {
      if (inlineDetails.method === PayoutMethod.UPI && inlineDetails.upiId) {
        await this.savePayoutProfile(userId, {
          method: PayoutMethod.UPI,
          accountHolderName:
            inlineDetails.accountHolderName ??
            profile?.accountHolderName ??
            'Account Holder',
          upiId: inlineDetails.upiId,
        });
        profile = await payoutProfileRepository.findByUserId(userId, {
          includeAccountNumber: true,
        });
      } else if (
        inlineDetails.method === PayoutMethod.BANK &&
        inlineDetails.accountNumber &&
        inlineDetails.ifsc
      ) {
        await this.savePayoutProfile(userId, {
          method: PayoutMethod.BANK,
          accountHolderName:
            inlineDetails.accountHolderName ??
            profile?.accountHolderName ??
            'Account Holder',
          accountNumber: inlineDetails.accountNumber,
          ifsc: inlineDetails.ifsc,
          bankName: inlineDetails.bankName,
        });
        profile = await payoutProfileRepository.findByUserId(userId, {
          includeAccountNumber: true,
        });
      }
    }

    if (!profile) {
      throw new BadRequestError(
        'Please add your bank or UPI details before withdrawing',
        `assertWithdrawalReady: missing payout profile userId=${userId}`
      );
    }

    const pending = await withdrawalRepository.findPendingByUserId(userId);
    if (pending) {
      throw new ConflictError(
        'You already have a withdrawal in progress',
        `assertWithdrawalReady: pending withdrawal=${pending._id}`
      );
    }

    if (WITHDRAWAL_COOLDOWN_DAYS > 0) {
      const latest = await withdrawalRepository.findLatestByUserId(userId);
      if (latest) {
        this.assertWithdrawalCooldown(latest, userId);
      }
    }

    const user = await userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError(
        'User not found',
        `assertWithdrawalReady: userId=${userId}`
      );
    }
    if (user.walletBalance < amount) {
      throw new BadRequestError(
        'Insufficient wallet balance',
        `assertWithdrawalReady: balance=${user.walletBalance}`
      );
    }
    if (!user.mobileNumber) {
      throw new BadRequestError(
        'Mobile number is required to verify this withdrawal',
        `assertWithdrawalReady: missing mobile userId=${userId}`
      );
    }

    return { profile, user };
  }


  /** Validate withdrawal + send OTP to the partner's registered mobile. */
  async sendWithdrawalOtp(userId: string, amount: number) {
    const { user } = await this.assertWithdrawalReady(userId, amount);
    const mobileNumber = user.mobileNumber!;
    const purpose = WITHDRAWAL_OTP_PURPOSE;

    if (!env.TEST_STATIC_OTP) {
      const latest = await otpVerificationRepository.findLatest({
        mobileNumber,
        purpose,
      });
      if (latest) {
        const elapsed = Date.now() - latest.createdAt.getTime();
        const cooldown = env.OTP_RESEND_COOLDOWN_SECONDS * 1000;
        if (elapsed < cooldown) {
          const waitSeconds = Math.ceil((cooldown - elapsed) / 1000);
          throw new BadRequestError(
            `Please wait ${waitSeconds} seconds before requesting a new OTP`,
            `sendWithdrawalOtp: cooldown mobile=${mobileNumber}`
          );
        }
      }
    }

    const otp = resolveWithdrawalOtp();
    await otpVerificationRepository.invalidateActive({
      mobileNumber,
      purpose,
    });
    await otpVerificationRepository.create({
      mobileNumber,
      otpHash: hashOtp(otp),
      purpose,
      expiresAt: new Date(Date.now() + env.OTP_EXPIRES_MINUTES * 60 * 1000),
    });

    if (env.TEST_STATIC_OTP) {
      console.log(
        `[TEST OTP] withdrawal static OTP for ${maskMobile(mobileNumber)} amount=${amount}: ${otp} (SMS skipped)`
      );
    } else {
      await sendOtpSms(mobileNumber, otp);
    }

    return {
      mobileNumber: maskMobile(mobileNumber),
      expiresIn: env.OTP_EXPIRES_MINUTES * 60,
      amount,
    };
  }

  /** Verify OTP, then initiate the wallet payout. */
  async verifyWithdrawalOtp(
    userId: string,
    amount: number,
    otp: string,
    extraInput?: Omit<CreateWithdrawalInput, 'amount'>
  ) {
    const user = await userRepository.findById(userId);
    if (!user?.mobileNumber) {
      throw new BadRequestError(
        'Mobile number is required to verify this withdrawal',
        `verifyWithdrawalOtp: missing mobile userId=${userId}`
      );
    }

    const mobileNumber = user.mobileNumber;
    const purpose = WITHDRAWAL_OTP_PURPOSE;
    const otpRecord = await otpVerificationRepository.findLatestActive({
      mobileNumber,
      purpose,
    });

    const staticOtpOk = Boolean(
      env.TEST_STATIC_OTP && otp === env.TEST_STATIC_OTP
    );

    if (!otpRecord && !staticOtpOk) {
      throw new BadRequestError(
        'No OTP request found. Please request a new OTP',
        `verifyWithdrawalOtp: missing otp mobile=${mobileNumber}`
      );
    }

    const otpValid =
      staticOtpOk ||
      (otpRecord ? verifyOtpHash(otp, otpRecord.otpHash) : false);

    if (!otpValid) {
      throw new BadRequestError(
        'Invalid OTP. Please try again',
        `verifyWithdrawalOtp: bad otp mobile=${mobileNumber}`
      );
    }

    if (otpRecord) {
      await otpVerificationRepository.markVerified(otpRecord._id);
    }

    return this.requestWithdrawal(userId, { amount, ...extraInput });
  }

  async getWithdrawalConfig() {
    const tdsPercentage = await settingsRepository.getTdsPercentage();
    return {
      minWithdrawalAmount: env.MIN_WITHDRAWAL_AMOUNT,
      tdsPercentage,
      cooldownDays: WITHDRAWAL_COOLDOWN_DAYS,
    };
  }

  async requestWithdrawal(userId: string, input: CreateWithdrawalInput) {
    const { profile } = await this.assertWithdrawalReady(
      userId,
      input.amount,
      input
    );

    const referenceId = `wd_${crypto.randomUUID()}`;

    const withdrawal = await withTransaction(async (client) => {
      const user = await userRepository.findById(userId, { client });
      if (!user) {
        throw new NotFoundError(
          'User not found',
          `requestWithdrawal: userId=${userId}`
        );
      }
      if (user.walletBalance < input.amount) {
        throw new BadRequestError(
          'Insufficient wallet balance',
          `requestWithdrawal: balance=${user.walletBalance}`
        );
      }

      if (WITHDRAWAL_COOLDOWN_DAYS > 0) {
        const latest = await withdrawalRepository.findLatestByUserId(
          userId,
          client
        );
        if (latest) {
          this.assertWithdrawalCooldown(latest, userId);
        }
      }

      const activeTdsPercentage = await settingsRepository.getTdsPercentage(client);
      const tds = calculateTdsBreakdown(input.amount, activeTdsPercentage);
      if (tds.netAmount < 1) {
        throw new BadRequestError(
          'Net payout amount after TDS must be at least ₹1',
          `requestWithdrawal: gross=${tds.grossAmount}, tdsPct=${tds.tdsPercentage}, net=${tds.netAmount}`
        );
      }

      const createdWithdrawal = await withdrawalRepository.create(
        {
          userId,
          payoutProfileId: profile._id,
          amount: tds.grossAmount,
          tdsPercentage: tds.tdsPercentage,
          tdsAmount: tds.tdsAmount,
          netAmount: tds.netAmount,
          method: profile.method,
          status: WithdrawalStatus.PENDING,
          provider: profile.provider,
          providerReferenceId: referenceId,
          payoutDestination: getPayoutDestination(profile),
          accountHolderName: profile.accountHolderName,
          upiId: profile.upiId,
          bankName: profile.bankName,
          accountNumber: profile.accountNumber,
          ifsc: profile.ifsc,
        },
        client
      );

      const debitRemarks =
        tds.tdsAmount > 0
          ? `Wallet withdrawal ${referenceId} (Gross ₹${tds.grossAmount.toFixed(2)}, TDS ${tds.tdsPercentage}%: ₹${tds.tdsAmount.toFixed(2)}, Net Payout: ₹${tds.netAmount.toFixed(2)})`
          : `Wallet withdrawal ${referenceId}`;

      const walletTx = await walletService.debitInSession(
        userId,
        tds.grossAmount,
        createdWithdrawal._id,
        debitRemarks,
        client,
        'withdrawal'
      );

      return { createdWithdrawal, walletTx, tds, userName: user.name };
    });

    const notificationRemarks =
      withdrawal.tds.tdsAmount > 0
        ? `Wallet withdrawal ${referenceId} (TDS ${withdrawal.tds.tdsPercentage}%: ₹${withdrawal.tds.tdsAmount.toFixed(2)}, Net Payout: ₹${withdrawal.tds.netAmount.toFixed(2)})`
        : `Wallet withdrawal ${referenceId}`;

    notificationsService.notifyWalletTransaction({
      userId,
      transactionId: withdrawal.walletTx._id,
      amount: withdrawal.tds.grossAmount,
      direction: 'debit',
      remarks: notificationRemarks,
      userName: withdrawal.userName,
    });

    try {
      // Always use current env provider (profile may still say "mock" from older saves).
      const providerName = getActivePayoutProvider();
      const payoutProvider = getPayoutProvider(providerName);
      const readyProfile = await payoutProvider.ensureFundAccount(profile);
      // IMPORTANT: Transfer NET amount (after TDS deduction), NOT gross amount.
      const payout = await payoutProvider.createPayout(
        readyProfile,
        withdrawal.tds.netAmount,
        referenceId
      );

      const updatedWithdrawal = await withdrawalRepository.updateProviderDetails(
        withdrawal.createdWithdrawal._id,
        {
          providerPayoutId: payout.providerPayoutId,
          status:
            payout.status === 'success'
              ? WithdrawalStatus.SUCCESS
              : payout.status === 'pending'
              ? WithdrawalStatus.PENDING
              : WithdrawalStatus.PROCESSING,
        }
      );


      if (!updatedWithdrawal) {
        throw new NotFoundError(
          'Withdrawal not found',
          `requestWithdrawal: withdrawalId=${withdrawal.createdWithdrawal._id}`
        );
      }

      return sanitizeWithdrawal(updatedWithdrawal);
    } catch (error) {
      await this.refundFailedWithdrawal(
        withdrawal.createdWithdrawal,
        error instanceof Error ? error.message : 'Payout initiation failed'
      );
      throw error;
    }
  }

  async refundFailedWithdrawal(withdrawal: IWithdrawal, reason: string) {
    const refunded = await withTransaction(async (client) => {
      const current = await withdrawalRepository.findById(
        withdrawal._id,
        client
      );
      if (
        !current ||
        current.status === WithdrawalStatus.SUCCESS ||
        current.status === WithdrawalStatus.FAILED
      ) {
        return null;
      }

      await withdrawalRepository.updateFailure(
        current._id,
        WithdrawalStatus.FAILED,
        reason,
        client
      );

      const walletTx = await walletService.creditInSession(
        current.userId,
        current.amount,
        current._id,
        `Withdrawal refund ${current.providerReferenceId}`,
        client,
        'withdrawal'
      );

      return { walletTx, userId: current.userId, amount: current.amount };
    });

    if (refunded) {
      const user = await userRepository.findById(refunded.userId);
      notificationsService.notifyWalletTransaction({
        userId: refunded.userId,
        transactionId: refunded.walletTx._id,
        amount: refunded.amount,
        direction: 'credit',
        remarks: `Withdrawal refund`,
        userName: user?.name,
      });

      await notificationsService.notifyWithdrawalRejected({
        userId: refunded.userId,
        withdrawalId: withdrawal._id,
        amount: refunded.amount,
      });
    }
  }

  async handleRazorpayWebhook(
    payload: Record<string, unknown>,
    signature: string
  ) {
    if (env.RAZORPAY_WEBHOOK_SECRET) {
      const expected = crypto
        .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
        .update(JSON.stringify(payload))
        .digest('hex');
      if (expected !== signature) {
        throw new BadRequestError(
          'Invalid webhook signature',
          'razorpay webhook'
        );
      }
    }

    const event = typeof payload.event === 'string' ? payload.event : '';
    const payoutEntity = (
      payload.payload as { payout?: { entity?: Record<string, unknown> } }
    )?.payout?.entity;

    if (!payoutEntity) return;

    const referenceId =
      typeof payoutEntity.reference_id === 'string'
        ? payoutEntity.reference_id
        : undefined;
    if (!referenceId) return;

    const withdrawal =
      await withdrawalRepository.findByProviderReferenceId(referenceId);
    if (!withdrawal) return;

    if (event === 'payout.processed') {
      await withdrawalRepository.updateStatus(
        withdrawal._id,
        WithdrawalStatus.SUCCESS
      );
      return;
    }

    if (
      event === 'payout.failed' ||
      event === 'payout.rejected' ||
      event === 'payout.reversed'
    ) {
      const reason =
        typeof payoutEntity.status_details === 'string'
          ? payoutEntity.status_details
          : 'Payout failed';
      await this.refundFailedWithdrawal(withdrawal, reason);
    }
  }

  async handleCashfreeWebhook(
    payload: Record<string, unknown>,
    meta?: { signature?: string; timestamp?: string; rawBody?: string }
  ) {
    const event = (
      pickFirstString(payload.type, payload.event) ?? ''
    ).toUpperCase();
    const hasSignature = Boolean(meta?.signature);
    const hasTimestamp = Boolean(meta?.timestamp);

    // Cashfree's "Test & Add Webhook" sends LOW_BALANCE_ALERT without V2
    // signature headers. Return 200 OK as a no-op so nothing is mutated.
    if (event === 'LOW_BALANCE_ALERT' && !hasSignature && !hasTimestamp) {
      return;
    }

    if (meta) {
      try {
        verifyCashfreeWebhookSignature(meta);
      } catch (err) {
        console.warn('[cashfree-webhook] verification failed', {
          event: event || 'unknown',
          hasSignature,
          hasTimestamp,
          reason:
            err instanceof BadRequestError ? err.developerMessage : 'unknown',
        });
        throw err;
      }
    }

    const data =
      payload.data && typeof payload.data === 'object'
        ? (payload.data as Record<string, unknown>)
        : payload;

    const transferId = pickFirstString(
      data.transfer_id,
      data.transferId,
      payload.transfer_id,
      payload.transferId
    );
    const cfTransferId = pickFirstString(
      data.cf_transfer_id,
      data.referenceId,
      payload.cf_transfer_id,
      payload.referenceId
    );

    const status = (
      pickFirstString(data.status, payload.status) ?? ''
    ).toUpperCase();

    if (!transferId && !cfTransferId) return;

    let withdrawal = transferId
      ? await withdrawalRepository.findByProviderReferenceOrPayoutId(transferId)
      : null;
    if (!withdrawal && cfTransferId) {
      withdrawal =
        await withdrawalRepository.findByProviderReferenceOrPayoutId(
          cfTransferId
        );
    }
    if (!withdrawal) return;

    if (
      withdrawal.status === WithdrawalStatus.SUCCESS ||
      withdrawal.status === WithdrawalStatus.FAILED
    ) {
      return;
    }

    const utr = pickFirstString(
      data.transfer_utr,
      data.utr,
      payload.transfer_utr,
      payload.utr
    );

    if (status === 'SUCCESS' || event === 'TRANSFER_SUCCESS') {
      await withdrawalRepository.updateStatus(
        withdrawal._id,
        WithdrawalStatus.SUCCESS,
        undefined,
        utr
      );
      return;
    }

    if (
      status === 'FAILED' ||
      status === 'REJECTED' ||
      status === 'REVERSED' ||
      status === 'MANUALLY_REJECTED' ||
      event === 'TRANSFER_FAILED' ||
      event === 'TRANSFER_REJECTED' ||
      event === 'TRANSFER_REVERSED'
    ) {
      const reason =
        pickFirstString(
          data.status_description,
          data.reason,
          data.message,
          payload.status_description,
          payload.reason,
          payload.message
        ) ?? 'Cashfree payout rejected';
      await this.refundFailedWithdrawal(withdrawal, reason);
      return;
    }

    if (
      (event === 'TRANSFER_ACKNOWLEDGED' ||
        status === 'RECEIVED' ||
        status === 'PENDING') &&
      cfTransferId &&
      !withdrawal.providerPayoutId
    ) {
      await withdrawalRepository.updateProviderDetails(withdrawal._id, {
        providerPayoutId: cfTransferId,
        status: WithdrawalStatus.PROCESSING,
      });
    }
  }

  async adminSyncWithdrawal(id: string) {
    const withdrawal = await withdrawalRepository.findById(id);
    if (!withdrawal) {
      throw new NotFoundError(
        'Withdrawal not found',
        `adminSyncWithdrawal: withdrawalId=${id}`
      );
    }

    await this.syncWithdrawalStatus(withdrawal, { throwOnError: true });
    return this.adminGetById(id);
  }

  async adminListWithdrawals(filters: AdminWithdrawalFilters) {
    const { items, total } = await withdrawalRepository.findAdminList(filters);
    const limit = filters.limit ?? 20;
    const page = filters.page ?? 1;

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async adminGetStats() {
    return withdrawalRepository.getAdminStats();
  }

  async adminGetById(id: string) {
    const item = await withdrawalRepository.findAdminById(id);
    if (!item) {
      throw new NotFoundError(
        'Withdrawal not found',
        `adminGetById: withdrawalId=${id}`
      );
    }
    return item;
  }

  async adminCompleteWithdrawal(
    id: string,
    input: AdminCompleteWithdrawalInput,
    adminId: string
  ) {
    const withdrawal = await withdrawalRepository.findById(id);
    if (!withdrawal) {
      throw new NotFoundError(
        'Withdrawal not found',
        `adminCompleteWithdrawal: withdrawalId=${id}`
      );
    }

    if (
      withdrawal.status !== WithdrawalStatus.PENDING &&
      withdrawal.status !== WithdrawalStatus.PROCESSING
    ) {
      throw new BadRequestError(
        `Withdrawal cannot be completed from current status '${withdrawal.status}'`,
        `adminCompleteWithdrawal: status=${withdrawal.status}`
      );
    }

    const updated = await withdrawalRepository.completeWithdrawal(id, {
      utrNumber: input.utr,
      adminNotes: input.remarks,
      reviewedBy: adminId,
    });

    if (!updated) {
      throw new BadRequestError(
        'Failed to complete withdrawal request',
        `adminCompleteWithdrawal: withdrawalId=${id}`
      );
    }

    const user = await userRepository.findById(updated.userId);
    notificationsService.notifyWalletTransaction({
      userId: updated.userId,
      transactionId: updated._id,
      amount: updated.amount,
      direction: 'debit',
      remarks: input.utr
        ? `Withdrawal completed (UTR: ${input.utr})`
        : `Withdrawal processed successfully`,
      userName: user?.name,
    });

    return updated;
  }

  async adminRejectWithdrawal(
    id: string,
    input: AdminRejectWithdrawalInput,
    adminId: string
  ) {
    const reason = input?.reason?.trim();
    if (!reason || reason.length < 3) {
      throw new BadRequestError(
        'Rejection reason is required and must be at least 3 characters',
        `adminRejectWithdrawal: invalid reason withdrawalId=${id}`
      );
    }

    const withdrawal = await withdrawalRepository.findById(id);
    if (!withdrawal) {
      throw new NotFoundError(
        'Withdrawal not found',
        `adminRejectWithdrawal: withdrawalId=${id}`
      );
    }

    if (withdrawal.status === WithdrawalStatus.FAILED) {
      // If retry happens for an already-failed withdrawal, ensure notification is created at most once
      await notificationsService.notifyWithdrawalRejected({
        userId: withdrawal.userId,
        withdrawalId: withdrawal._id,
        amount: withdrawal.amount,
        reason: withdrawal.failureReason || reason,
      });

      return withdrawal;
    }

    if (
      withdrawal.status !== WithdrawalStatus.PENDING &&
      withdrawal.status !== WithdrawalStatus.PROCESSING
    ) {
      throw new BadRequestError(
        `Withdrawal cannot be rejected from current status '${withdrawal.status}'`,
        `adminRejectWithdrawal: status=${withdrawal.status}`
      );
    }

    const result = await withTransaction(async (client) => {
      const rejected = await withdrawalRepository.rejectWithdrawal(
        id,
        {
          reason,
          adminNotes: reason,
          reviewedBy: adminId,
        },
        client
      );

      if (!rejected) {
        throw new BadRequestError(
          'Failed to reject withdrawal or status has already changed',
          `adminRejectWithdrawal: withdrawalId=${id}`
        );
      }

      const walletTx = await walletService.creditInSession(
        rejected.userId,
        rejected.amount,
        rejected._id,
        `Withdrawal refund ${rejected.providerReferenceId}`,
        client,
        'withdrawal'
      );

      return { rejected, walletTx };
    });

    const user = await userRepository.findById(result.rejected.userId);
    notificationsService.notifyWalletTransaction({
      userId: result.rejected.userId,
      transactionId: result.walletTx._id,
      amount: result.rejected.amount,
      direction: 'credit',
      remarks: `Withdrawal rejected: ${reason}. Amount refunded.`,
      userName: user?.name,
    });

    await notificationsService.notifyWithdrawalRejected({
      userId: result.rejected.userId,
      withdrawalId: result.rejected._id,
      amount: result.rejected.amount,
      reason,
    });

    return result.rejected;
  }
}

export const withdrawalService = new WithdrawalService();

