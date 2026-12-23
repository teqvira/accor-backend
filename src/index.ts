import app from './app';
import { env } from './config/env';
import pool from './database/connection';
import {
  initAccountDeletionSchema,
  initAppSettingsAndTdsSchema,
  initCampaignSchema,
  initWithdrawalAdminReviewSchema,
  initWithdrawalRejectionNotificationSchema,
} from './database/schema-init';
import { startAccountDeletionJob } from './modules/account-deletion/index';
import { bootstrapAdmin } from './modules/auth/index';
import { startExpiryNotificationJob } from './modules/notifications/index';

const startServer = async () => {
  try {
    await pool.query('SELECT 1');
    console.log('Database connected: accor_db');
    await initCampaignSchema();
    await initAccountDeletionSchema();
    await initWithdrawalAdminReviewSchema();
    await initWithdrawalRejectionNotificationSchema();
    await initAppSettingsAndTdsSchema();
    await bootstrapAdmin();
    startExpiryNotificationJob();
    startAccountDeletionJob();
    app.listen(env.PORT, async () => {
      console.log(`Server running on port ${env.PORT}`);
      console.log(`Auth API: http://localhost:${env.PORT}/api/auth`);
      try {
        const ipRes = await fetch('https://api.ipify.org', {
          signal: AbortSignal.timeout(3000),
        });
        const ip = await ipRes.text();
        console.log(`[Server Outbound IP]: ${ip}`);
      } catch {
        // ignore
      }
    });
  } catch (error) {
    console.error('Failed to connect to database:', error);
    process.exit(1);
  }
};

startServer();
