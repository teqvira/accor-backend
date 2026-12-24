import { z } from 'zod';
import { UserRole } from './user.types';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[0-9]/, 'Password must contain a number');

const mobileNumberSchema = z
  .string()
  .trim()
  .regex(/^[6-9]\d{9}$/, 'Mobile number must be a valid 10-digit Indian number');

export const createUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: passwordSchema,
  role: z.nativeEnum(UserRole),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceToken: z.string().min(1).max(512).optional(),
  platform: z.enum(['ios', 'android', 'web', 'unknown']).optional(),
  deviceId: z.string().min(1).max(255).optional(),
  deviceName: z.string().min(1).max(255).optional(),
  appVersion: z.string().min(1).max(50).optional(),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
  deviceToken: z.string().min(1).max(512).optional(),
  platform: z.enum(['ios', 'android', 'web', 'unknown']).optional(),
  deviceId: z.string().min(1).max(255).optional(),
  deviceName: z.string().min(1).max(255).optional(),
  appVersion: z.string().min(1).max(50).optional(),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(1).optional(),
  deviceToken: z.string().min(1).max(512).optional(),
});

export const registerDeviceTokenSchema = z.object({
  deviceToken: z.string().min(1).max(512),
  platform: z.enum(['ios', 'android', 'web', 'unknown']).optional(),
  deviceId: z.string().min(1).max(255).optional(),
  deviceName: z.string().min(1).max(255).optional(),
  appVersion: z.string().min(1).max(50).optional(),
});

export const verifyMobileOtpSchema = z.object({
  mobileNumber: mobileNumberSchema,
  otp: z.string().min(4).max(8),
  deviceToken: z.string().min(1).max(512).optional(),
  platform: z.enum(['ios', 'android', 'web', 'unknown']).optional(),
  deviceId: z.string().min(1).max(255).optional(),
  deviceName: z.string().min(1).max(255).optional(),
  appVersion: z.string().min(1).max(50).optional(),
});

const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required')
  .email('Please enter a valid email address');

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const verifyPasswordOtpSchema = z.object({
  email: emailSchema,
  otp: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, 'OTP must be 4 to 8 digits'),
});

export const resetPasswordWithTokenSchema = z.object({
  resetToken: z.string().trim().min(1, 'Reset token is required'),
  newPassword: passwordSchema,
});

export const resetPasswordWithCurrentSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordSchema,
});

export const changePasswordSchema = resetPasswordWithCurrentSchema;

export const updateAdminProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(100, 'Name cannot exceed 100 characters')
    .optional(),
  avatarUrl: z
    .string()
    .url('Avatar URL must be a valid URL')
    .max(2048, 'Avatar URL is too long')
    .nullable()
    .optional(),
});

export const sendMobileOtpSchema = z.object({
  mobileNumber: mobileNumberSchema,
});

export const resendMobileOtpSchema = z.object({
  mobileNumber: mobileNumberSchema,
});

