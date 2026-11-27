import type { Timestamp } from 'firebase/firestore';

export const CLIENT_VALIDATION = {
  BUSINESS_NAME_MIN: 1,
  BUSINESS_NAME_MAX: 120,
  CONTACT_NAME_MIN: 1,
  CONTACT_NAME_MAX: 100,
  WHATSAPP_MIN: 7,
  WHATSAPP_MAX: 20,
  WHATSAPP_REGEX: /^[0-9]{7,20}$/,
  META_ACCOUNT_ID_MIN: 5,
  META_ACCOUNT_ID_MAX: 25,
  META_ACCOUNT_ID_REGEX: /^[0-9]{5,25}$/,
  ALERT_THRESHOLD_MIN: 0,
  ALERT_THRESHOLD_MAX: 10000000,
  DEFAULT_ALERT_THRESHOLD: 500,
  META_ACCOUNT_NAME_MAX: 150,
  DISPLAY_STRING_MAX: 300,
  RAW_META_MAX: 4000,
  SYNC_ERROR_MAX: 500,
  GST_MULTIPLIER: 1.18,
} as const;

export interface ClientRecord {
  id: string;
  ownerId: string;
  businessName: string;
  contactName: string;
  whatsappNumber: string;
  metaAccountId: string;
  alertThreshold: number;
  metaAccountName?: string;
  balance?: number;
  balanceDisplayString?: string;
  spendCap?: number;
  amountSpent?: number;
  spend7d?: number;
  rawMetaResponse?: string;
  lastSyncedAt?: Timestamp | null;
  lastSyncError?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ClientFormInput {
  businessName: string;
  contactName: string;
  whatsappNumber: string;
  metaAccountId: string;
  alertThreshold: number;
}

export type HealthStatus = 'urgent' | 'warning' | 'healthy' | 'unsynced';

export interface ClientMetrics {
  status: HealthStatus;
  statusLabel: string;
  reason: string;
  balance: number | null;
  spendCap: number | null;
  amountSpent: number | null;
  spendLimitLeft: number | null;
  effectiveBalance: number | null;
  isSpendLimitBinding: boolean;
  spend7d: number | null;
  dailyCost: number | null;
  daysLeft: number | null;
  belowThreshold: boolean;
  urgencyRank: number;
}

export interface MetaAccountResponse {
  accountId: string;
  name: string;
  balance: number | null;
  displayString: string;
  fundingType: number | null;
  spendCap: number | null;
  amountSpent: number | null;
  spendLimitLeft: number | null;
  effectiveBalance: number | null;
  spend7d: number | null;
  rawMetaResponse: string;
  balanceError: string | null;
  insightsError: string | null;
  fetchedAt: string;
}
