import { IPayoutProfile } from '../withdrawal.types';
import { PayoutResult } from '../withdrawal.types';

export interface PayoutTransferStatusResult {
  status: 'processing' | 'success' | 'failed';
  providerPayoutId?: string;
  utr?: string;
  failureReason?: string;
  rawResponse?: Record<string, unknown>;
}

export interface PayoutProvider {
  ensureFundAccount(profile: IPayoutProfile): Promise<IPayoutProfile>;
  createPayout(
    profile: IPayoutProfile,
    amount: number,
    referenceId: string
  ): Promise<PayoutResult>;
  getTransferStatus?(params: {
    transferId?: string;
    providerPayoutId?: string;
  }): Promise<PayoutTransferStatusResult>;
  getAccountBalance?(): Promise<{
    balance: number;
    currency: string;
    isConfigured: boolean;
  }>;
}

