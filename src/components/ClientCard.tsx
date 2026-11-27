import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  MessageCircle,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { ClientMetrics, ClientRecord } from '../types/client';
import {
  buildWhatsAppReminderUrl,
  formatDateTimeDMY,
  formatDaysLeftShort,
  formatINR,
} from '../lib/formatters';

interface ClientCardProps {
  client: ClientRecord;
  metrics: ClientMetrics;
  refreshing: boolean;
  refreshError?: string | null;
  onRefresh: (client: ClientRecord) => void;
  onEdit: (client: ClientRecord) => void;
  onDelete: (client: ClientRecord) => Promise<void>;
}

const STATUS_STYLES = {
  urgent: {
    text: 'text-red-700',
    bar: 'bg-red-600',
    border: 'border-red-200',
    Icon: AlertTriangle,
  },
  warning: {
    text: 'text-amber-700',
    bar: 'bg-amber-500',
    border: 'border-amber-200',
    Icon: Clock,
  },
  healthy: {
    text: 'text-emerald-700',
    bar: 'bg-emerald-600',
    border: 'border-slate-200',
    Icon: CheckCircle2,
  },
  unsynced: {
    text: 'text-slate-500',
    bar: 'bg-slate-300',
    border: 'border-slate-200',
    Icon: HelpCircle,
  },
} as const;

function formatRawJson(raw: string | undefined): string {
  if (!raw) return '';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function ClientCard({
  client,
  metrics,
  refreshing,
  refreshError,
  onRefresh,
  onEdit,
  onDelete,
}: ClientCardProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const style = STATUS_STYLES[metrics.status];
  const StatusIcon = style.Icon;
  const whatsappUrl = buildWhatsAppReminderUrl(client, metrics);

  const runwayPercent =
    metrics.daysLeft !== null
      ? Math.max(4, Math.min(100, (metrics.daysLeft / 7) * 100))
      : metrics.status === 'healthy'
      ? 100
      : metrics.status === 'urgent'
      ? 4
      : 0;

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(client);
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  const hasSpendCap = metrics.spendLimitLeft !== null;
  const displayError = refreshError || client.lastSyncError || null;
  const formattedRawJson = formatRawJson(client.rawMetaResponse);

  return (
    <article
      className={`bg-white border ${style.border} rounded-xl p-5 flex flex-col justify-between transition-colors`}
    >
      <div>
        {/* Card header: Business title + semantic status label + utility actions */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${style.text}`}>
              <StatusIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{metrics.statusLabel}</span>
            </div>
            <h3 className="text-base font-semibold text-slate-900 mt-1 truncate">
              {client.businessName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              <span>{client.contactName}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">act_{client.metaAccountId}</span>
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onRefresh(client)}
              disabled={refreshing}
              title="Refresh balance from Meta"
              aria-label={`Refresh ${client.businessName}`}
              className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-slate-900' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onEdit(client)}
              title="Edit client"
              aria-label={`Edit ${client.businessName}`}
              className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete((prev) => !prev)}
              title="Delete client"
              aria-label={`Delete ${client.businessName}`}
              className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Inline refreshing spinner indicator */}
        {refreshing && (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium flex items-center gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-600 shrink-0" />
            <span>Refreshing balance &amp; spend from Meta…</span>
          </div>
        )}

        {/* Prominent red refresh error alert */}
        {displayError && (
          <div
            role="alert"
            className="mt-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
            <span className="leading-relaxed break-words">{displayError}</span>
          </div>
        )}

        {/* Inline delete confirmation */}
        {confirmingDelete && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-700 font-medium">Remove this client?</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                disabled={deleting}
                className="px-2.5 py-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-2.5 py-1.5 font-medium text-white bg-red-600 rounded-md hover:bg-red-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {deleting ? 'Removing…' : 'Confirm'}
              </button>
            </div>
          </div>
        )}

        {/* Primary balance readout (uses effective balance when spend cap is present) */}
        <div className="mt-4 pt-4 border-t border-slate-100">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">
                {hasSpendCap ? 'Effective balance' : 'Available balance'}
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 mt-0.5">
                {metrics.effectiveBalance !== null ? formatINR(metrics.effectiveBalance) : '—'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Days left</p>
              <p
                className={`text-xl font-bold font-mono tabular-nums tracking-tight mt-0.5 ${style.text}`}
              >
                {metrics.daysLeft !== null
                  ? `${formatDaysLeftShort(metrics.daysLeft)}d`
                  : metrics.effectiveBalance !== null && metrics.dailyCost === 0
                  ? 'No spend'
                  : '—'}
              </p>
            </div>
          </div>

          {hasSpendCap && (
            <p className="text-xs text-slate-500 font-mono tabular-nums mt-1.5">
              <span>Prepaid {metrics.balance !== null ? formatINR(metrics.balance) : '—'}</span>
              <span aria-hidden="true"> · </span>
              <span>Spend limit left {formatINR(metrics.spendLimitLeft!)}</span>
            </p>
          )}

          {/* Slim runway track */}
          <div
            className="mt-3 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden"
            aria-hidden="true"
          >
            <div
              className={`h-full rounded-full transition-all duration-200 ${style.bar}`}
              style={{ width: `${runwayPercent}%` }}
            />
          </div>

          <p className="text-xs text-slate-600 mt-2">{metrics.reason}</p>

          {/* Orange spending limit warning when spend limit is smaller than prepaid balance */}
          {metrics.isSpendLimitBinding && metrics.spendLimitLeft !== null && (
            <div
              role="status"
              className="mt-3 px-3 py-2 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 text-xs font-medium flex items-start gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-orange-600" aria-hidden="true" />
              <span>
                Account spending limit almost reached:{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {formatINR(metrics.spendLimitLeft)}
                </span>{' '}
                left. Raise it in Billing.
              </span>
            </div>
          )}
        </div>

        {/* Unboxed 3-column financial metrics */}
        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-3 gap-3">
          <div>
            <p className="text-[11px] text-slate-500">Daily cost + GST</p>
            <p className="text-sm font-medium font-mono tabular-nums text-slate-900 mt-0.5">
              {metrics.dailyCost !== null ? formatINR(metrics.dailyCost) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">7-day spend</p>
            <p className="text-sm font-medium font-mono tabular-nums text-slate-900 mt-0.5">
              {metrics.spend7d !== null ? formatINR(metrics.spend7d) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Alert below</p>
            <p className="text-sm font-medium font-mono tabular-nums text-slate-900 mt-0.5">
              {formatINR(client.alertThreshold, { compactDecimals: true })}
            </p>
          </div>
        </div>

        {/* Collapsible Details toggle (raw display_string + spending limit + raw Meta JSON) */}
        <div className="mt-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setDetailsOpen((prev) => !prev)}
            aria-expanded={detailsOpen}
            className="inline-flex items-center gap-1 py-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <span>Details</span>
            {detailsOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {detailsOpen && (
            <div className="mt-2 space-y-3">
              <dl className="space-y-1.5 text-xs text-slate-600">
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 shrink-0">Raw display_string</dt>
                  <dd className="font-mono text-right text-slate-800 break-words">
                    {client.balanceDisplayString || '—'}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 shrink-0">Prepaid balance</dt>
                  <dd className="font-mono tabular-nums text-slate-800">
                    {metrics.balance !== null ? formatINR(metrics.balance) : '—'}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500 shrink-0">Spend limit left</dt>
                  <dd className="font-mono tabular-nums text-slate-800">
                    {metrics.spendLimitLeft !== null
                      ? formatINR(metrics.spendLimitLeft)
                      : metrics.spendCap === 0
                      ? 'No limit set'
                      : '—'}
                  </dd>
                </div>
                {metrics.spendCap !== null && metrics.spendCap > 0 && (
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-slate-500 shrink-0">Cap / Spent</dt>
                    <dd className="font-mono tabular-nums text-slate-800">
                      {formatINR(metrics.spendCap)} / {formatINR(metrics.amountSpent ?? 0)}
                    </dd>
                  </div>
                )}
                {client.metaAccountName && (
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-slate-500 shrink-0">Meta account name</dt>
                    <dd className="text-right text-slate-800 truncate">{client.metaAccountName}</dd>
                  </div>
                )}
              </dl>

              {formattedRawJson && (
                <div>
                  <p className="text-[11px] font-medium text-slate-500 mb-1">
                    Raw Meta JSON response
                  </p>
                  <pre className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono text-slate-700 overflow-x-auto max-h-48 leading-relaxed whitespace-pre-wrap break-all">
                    {formattedRawJson}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer: DD/MM/YYYY sync date + WhatsApp reminder link */}
      <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
            {client.lastSyncedAt ? formatDateTimeDMY(client.lastSyncedAt) : 'Not synced yet'}
          </p>
        </div>

        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            metrics.status === 'urgent'
              ? 'bg-red-600 text-white hover:bg-red-700'
              : metrics.status === 'warning'
              ? 'bg-slate-900 text-white hover:bg-slate-800'
              : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
          }`}
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Remind on WhatsApp</span>
        </a>
      </div>
    </article>
  );
}
