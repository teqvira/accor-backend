import { Router } from 'express';
import { asyncHandler } from '../../../shared/middleware/async-handler';
import { withdrawLimiter } from '../../../shared/middleware/rate-limiters';
import { validate } from '../../../shared/middleware/validate';
import { AuthRequest } from '../../auth/auth.types';
import { userOnly } from '../../auth/guards';
import { withdrawalController } from '../controllers/withdrawal.controller';
import {
  createWithdrawalSchema,
  savePayoutProfileSchema,
  withdrawalSendOtpSchema,
  withdrawalVerifyOtpSchema,
} from '../withdrawal.validator';

const router = Router();

router.post(
  '/payout-profile',
  withdrawLimiter,
  ...userOnly,
  validate(savePayoutProfileSchema),
  asyncHandler<AuthRequest>((req, res) =>
    withdrawalController.savePayoutProfile(req, res)
  )
);

router.get(
  '/payout-profile',
  ...userOnly,
  asyncHandler<AuthRequest>((req, res) =>
    withdrawalController.getPayoutProfile(req, res)
  )
);

router.post(
  '/withdraw/send-otp',
  withdrawLimiter,
  ...userOnly,
  validate(withdrawalSendOtpSchema),
  asyncHandler<AuthRequest>((req, res) =>
    withdrawalController.sendOtp(req, res)
  )
);

router.post(
  '/withdraw/verify-otp',
  withdrawLimiter,
  ...userOnly,
  validate(withdrawalVerifyOtpSchema),
  asyncHandler<AuthRequest>((req, res) =>
    withdrawalController.verifyOtp(req, res)
  )
);

router.post(
  '/withdraw',
  withdrawLimiter,
  ...userOnly,
  validate(createWithdrawalSchema),
  asyncHandler<AuthRequest>((req, res) =>
    withdrawalController.withdraw(req, res)
  )
);

router.get(
  '/withdrawals',
  ...userOnly,
  asyncHandler<AuthRequest>((req, res) =>
    withdrawalController.listWithdrawals(req, res)
  )
);

router.get(
  '/withdraw/config',
  ...userOnly,
  asyncHandler<AuthRequest>((req, res) =>
    withdrawalController.getWithdrawalConfig(req, res)
  )
);

router.get(
  '/withdrawals/:id/status',
  ...userOnly,
  asyncHandler<AuthRequest>((req, res) =>
    withdrawalController.getWithdrawalStatus(req, res)
  )
);

export default router;
