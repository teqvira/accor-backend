import { Response } from 'express';
import { sendSuccess } from '../../shared/utils/response';
import { AuthRequest } from '../auth/auth.types';
import { settingsRepository } from './settings.repository';

export class SettingsAdminController {
  async getSettings(_req: AuthRequest, res: Response): Promise<void> {
    const tds = await settingsRepository.getTdsSetting();
    sendSuccess(res, 'Settings fetched successfully', tds);
  }

  async updateTds(req: AuthRequest, res: Response): Promise<void> {
    const updated = await settingsRepository.upsertTdsPercentage(
      req.body.tdsPercentage,
      req.user!.sub
    );
    sendSuccess(res, 'TDS percentage updated successfully', updated);
  }
}

export const settingsAdminController = new SettingsAdminController();
