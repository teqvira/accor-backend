import { Router } from 'express';
import { asyncHandler } from '../../shared/middleware/async-handler';
import { validate } from '../../shared/middleware/validate';
import { AuthRequest } from '../auth/auth.types';
import { adminOnly } from '../auth/guards';
import { settingsAdminController } from './settings.admin.controller';
import { updateTdsSettingSchema } from './settings.validator';

const router = Router();

router.get(
  '/',
  ...adminOnly,
  asyncHandler<AuthRequest>((req, res) =>
    settingsAdminController.getSettings(req, res)
  )
);

router.patch(
  '/tds',
  ...adminOnly,
  validate(updateTdsSettingSchema),
  asyncHandler<AuthRequest>((req, res) =>
    settingsAdminController.updateTds(req, res)
  )
);

export default router;
