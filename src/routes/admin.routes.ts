import { Express } from 'express';
import { accountDeletionAdminRoutes } from '../modules/account-deletion/index';
import { authAdminRoutes } from '../modules/auth/index';
import { usersAdminRoutes } from '../modules/users/index';
import { walletAdminRoutes } from '../modules/wallet/index';
import { rewardsAdminRoutes } from '../modules/rewards/index';
import { uploadAdminRoutes } from '../modules/file-upload/index';
import { productsRoutes } from '../modules/products/index';
import { qrRoutes } from '../modules/qr/index';
import { dashboardRoutes } from '../modules/dashboard/index';
import { transactionsRoutes } from '../modules/transactions/index';
import { campaignsRoutes } from '../modules/campaigns/index';
import { partnersAdminRoutes } from '../modules/partners/index';
import { notificationsAdminRoutes } from '../modules/notifications/index';
import { withdrawalsAdminRoutes } from '../modules/withdrawals/index';
import { reportsAdminRoutes } from '../modules/reports/index';
import { settingsAdminRoutes } from '../modules/settings/index';

export function registerAdminRoutes(app: Express): void {
  app.use('/api/auth', authAdminRoutes);
  app.use('/api/users', usersAdminRoutes);
  app.use('/api/account-deletion', accountDeletionAdminRoutes);
  app.use('/api/partners', partnersAdminRoutes);
  app.use('/api/wallet', walletAdminRoutes);
  app.use('/api/withdrawals', withdrawalsAdminRoutes);
  app.use('/api/wallet/withdrawals', withdrawalsAdminRoutes);
  app.use('/api/rewards', rewardsAdminRoutes);
  app.use('/api/upload', uploadAdminRoutes);
  app.use('/api/products', productsRoutes);
  app.use('/api/qr', qrRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/transactions', transactionsRoutes);
  app.use('/api/campaigns', campaignsRoutes);
  app.use('/api/notifications', notificationsAdminRoutes);
  app.use('/api/reports', reportsAdminRoutes);
  app.use('/api/settings', settingsAdminRoutes);
}


