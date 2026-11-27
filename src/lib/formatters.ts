import type { Timestamp } from 'firebase/firestore';
import {
  CLIENT_VALIDATION,
  type ClientMetrics,
  type ClientRecord,
  type HealthStatus,
} from '../types/client';

const inrNumberFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrCompactFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatINR(amount: number, options?: { showSymbol?: boolean; compactDecimals?: boolean }): string {
  const showSymbol = options?.showSymbol ?? true;
  const compactDecimals = options?.compactDecimals ?? false;
  const isNegative = amount < 0;
  const absFormatted = compactDecimals
    ? inrCompactFormatter.format(Math.abs(amount))
    : inrNumberFormatter.format(Math.abs(amount));
  const prefix = showSymbol ? '₹' : '';
  return `${isNegative ? '-' : ''}${prefix}${absFormatted}`;
}

function toDate(value: Date | Timestamp | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return value.toDate();
  }
  return null;
}

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

export function formatDateDMY(value: Date | Timestamp | string | null | undefined): string {
  const date = toDate(value);
  if (!date) return '—';
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function formatDateTimeDMY(value: Date | Timestamp | string | null | undefined): string {
  const date = toDate(value);
  if (!date) return 'Never synced';
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}, ${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}`;
}

export function sanitizeDigits(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

export function sanitizeMetaAccountId(raw: string): string {
  return raw.replace(/^act_/i, '').replace(/[^0-9]/g, '');
}

export function normalizeWhatsAppDigits(raw: string): string {
  const digits = sanitizeDigits(raw);
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

export function computeDailyCostWithGst(spend7d: number): number {
  if (!Number.isFinite(spend7d) || spend7d <= 0) return 0;
  return (spend7d / 7) * CLIENT_VALIDATION.GST_MULTIPLIER;
}

export function formatDaysLeftShort(daysLeft: number | null): string {
  if (daysLeft === null) return '—';
  if (daysLeft <= 0) return '0';
  if (daysLeft < 1) return daysLeft < 0.1 ? '< 0.1' : daysLeft.toFixed(1);
  if (daysLeft < 10) return daysLeft.toFixed(1).replace(/\.0$/, '');
  return String(Math.round(daysLeft));
}

export function computeSpendLimitLeft(
  spendCap: number | null | undefined,
  amountSpent: number | null | undefined
): number | null {
  if (typeof spendCap !== 'number' || !Number.isFinite(spendCap) || spendCap <= 0) {
    return null;
  }
  const spent =
    typeof amountSpent === 'number' && Number.isFinite(amountSpent) && amountSpent > 0
      ? amountSpent
      : 0;
  return Math.max(0, Math.round((spendCap - spent) * 100) / 100);
}

export function computeClientMetrics(client: ClientRecord): ClientMetrics {
  const hasBalance = typeof client.balance === 'number' && Number.isFinite(client.balance);
  const balance = hasBalance ? client.balance! : null;
  const spendCap =
    typeof client.spendCap === 'number' && Number.isFinite(client.spendCap)
      ? client.spendCap
      : null;
  const amountSpent =
    typeof client.amountSpent === 'number' && Number.isFinite(client.amountSpent)
      ? client.amountSpent
      : null;
  const spendLimitLeft = computeSpendLimitLeft(spendCap, amountSpent);

  const spend7d =
    typeof client.spend7d === 'number' && Number.isFinite(client.spend7d) ? client.spend7d : null;
  const dailyCost = spend7d !== null ? computeDailyCostWithGst(spend7d) : null;

  let effectiveBalance: number | null = null;
  let isSpendLimitBinding = false;

  if (balance !== null && spendLimitLeft !== null) {
    effectiveBalance = Math.min(balance, spendLimitLeft);
    isSpendLimitBinding = spendLimitLeft < balance;
  } else if (balance !== null) {
    effectiveBalance = balance;
  } else if (spendLimitLeft !== null) {
    effectiveBalance = spendLimitLeft;
    isSpendLimitBinding = true;
  }

  if (effectiveBalance === null) {
    return {
      status: 'unsynced',
      statusLabel: client.lastSyncError ? 'Sync failed' : 'Not synced',
      reason: client.lastSyncError
        ? 'Could not read balance from Meta'
        : 'Click Refresh to pull live Meta balance',
      balance: null,
      spendCap,
      amountSpent,
      spendLimitLeft,
      effectiveBalance: null,
      isSpendLimitBinding: false,
      spend7d,
      dailyCost,
      daysLeft: null,
      belowThreshold: false,
      urgencyRank: 2,
    };
  }

  const belowThreshold = effectiveBalance < client.alertThreshold;
  const daysLeft =
    dailyCost !== null && dailyCost > 0
      ? Math.max(0, effectiveBalance / dailyCost)
      : effectiveBalance <= 0
      ? 0
      : null;

  let status: HealthStatus;
  let statusLabel: string;
  let reason: string;
  let urgencyRank: number;

  if (effectiveBalance <= 0 || belowThreshold || (daysLeft !== null && daysLeft < 1)) {
    status = 'urgent';
    statusLabel = 'Urgent';
    urgencyRank = 0;
    if (effectiveBalance <= 0) {
      reason = isSpendLimitBinding
        ? 'Account spending limit reached — ads have stopped'
        : 'Balance exhausted — ads may have stopped';
    } else if (daysLeft !== null && daysLeft < 1 && belowThreshold) {
      reason = `Under 1 day left & below ${formatINR(client.alertThreshold, { compactDecimals: true })} limit`;
    } else if (daysLeft !== null && daysLeft < 1) {
      reason = 'Less than 1 day of runway remaining';
    } else {
      reason = `Below ${formatINR(client.alertThreshold, { compactDecimals: true })} alert threshold`;
    }
  } else if (daysLeft !== null && daysLeft <= 3) {
    status = 'warning';
    statusLabel = '1–3 days';
    urgencyRank = 1;
    reason = isSpendLimitBinding
      ? 'Raise account spending limit or top up within 24–48 hours'
      : 'Top up recommended within 24–48 hours';
  } else {
    status = 'healthy';
    statusLabel = 'Healthy';
    urgencyRank = 3;
    reason =
      daysLeft === null
        ? 'No 7-day spend recorded; effective balance above threshold'
        : 'More than 3 days of ad runway available';
  }

  return {
    status,
    statusLabel,
    reason,
    balance,
    spendCap,
    amountSpent,
    spendLimitLeft,
    effectiveBalance,
    isSpendLimitBinding,
    spend7d,
    dailyCost,
    daysLeft,
    belowThreshold,
    urgencyRank,
  };
}

export function sortClientsByUrgency(
  items: Array<{ client: ClientRecord; metrics: ClientMetrics }>
): Array<{ client: ClientRecord; metrics: ClientMetrics }> {
  return [...items].sort((a, b) => {
    if (a.metrics.urgencyRank !== b.metrics.urgencyRank) {
      return a.metrics.urgencyRank - b.metrics.urgencyRank;
    }

    const daysA = a.metrics.daysLeft ?? Number.POSITIVE_INFINITY;
    const daysB = b.metrics.daysLeft ?? Number.POSITIVE_INFINITY;
    if (daysA !== daysB) {
      return daysA - daysB;
    }

    const balA = a.metrics.effectiveBalance ?? Number.POSITIVE_INFINITY;
    const balB = b.metrics.effectiveBalance ?? Number.POSITIVE_INFINITY;
    if (balA !== balB) {
      return balA - balB;
    }

    return a.client.businessName.localeCompare(b.client.businessName);
  });
}

export function buildWhatsAppReminderUrl(client: ClientRecord, metrics: ClientMetrics): string {
  const digits = normalizeWhatsAppDigits(client.whatsappNumber);
  const displayAmount = metrics.effectiveBalance ?? metrics.balance;
  const balanceText =
    displayAmount !== null ? formatINR(displayAmount, { showSymbol: false }) : '0.00';

  const daysText =
    metrics.daysLeft !== null
      ? formatDaysLeftShort(metrics.daysLeft)
      : displayAmount !== null && displayAmount <= 0
      ? '0'
      : '< 1';

  const message = `Hi ${client.contactName}, your Meta ad balance is ₹${balanceText} (about ${daysText} days left). Please add funds today so your ads don't stop.`;

  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
