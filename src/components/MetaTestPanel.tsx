import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  X,
} from 'lucide-react';
import type { MetaAccountResponse } from '../types/client';
import {
  computeDailyCostWithGst,
  formatDateTimeDMY,
  formatINR,
  sanitizeMetaAccountId,
} from '../lib/formatters';

interface MetaTestPanelProps {
  accountId: string;
  loading: boolean;
  result: MetaAccountResponse | null;
  error: string | null;
  onRunTest: (accountId?: string) => void;
  onClose: () => void;
}

const PRESET_ACCOUNTS = ['1065301106007125', '893900385016407'] as const;

export function MetaTestPanel({
  accountId,
  loading,
  result,
  error,
  onRunTest,
  onClose,
}: MetaTestPanelProps) {
  const [inputAccountId, setInputAccountId] = useState(accountId);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const dailyCost =
    result && typeof result.spend7d === 'number'
      ? computeDailyCostWithGst(result.spend7d)
      : null;

  const isSpendLimitBinding =
    result !== null &&
    result.spendLimitLeft !== null &&
    (result.balance === null || result.spendLimitLeft < result.balance);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeMetaAccountId(inputAccountId);
    if (cleaned.length >= 5) {
      setInputAccountId(cleaned);
      onRunTest(cleaned);
    }
  };

  return (
    <section
      aria-label="Meta connection test"
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Meta Graph API Connection Test
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            Account act_{result?.accountId || accountId} · Graph API v27.0 (server-side)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              inputMode="numeric"
              value={inputAccountId}
              onChange={(e) => setInputAccountId(sanitizeMetaAccountId(e.target.value))}
              placeholder="Account ID"
              aria-label="Meta ad account ID to test"
              className="w-40 px-2.5 py-1.5 min-h-[36px] text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
            />
            <button
              type="submit"
              disabled={loading || sanitizeMetaAccountId(inputAccountId).length < 5}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Testing…' : 'Test'}
            </button>
          </form>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close test panel"
            className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick account selectors */}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-500">Quick test:</span>
        {PRESET_ACCOUNTS.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={loading}
            onClick={() => {
              setInputAccountId(preset);
              onRunTest(preset);
            }}
            className={`px-2.5 py-1 rounded-md font-mono tabular-nums transition-colors cursor-pointer ${
              (result?.accountId || accountId) === preset
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {preset}
          </button>
        ))}
      </div>

      {loading && !result && !error && (
        <div className="mt-4 pt-4 border-t border-slate-100 flex items-center gap-2.5 text-sm text-slate-600">
          <RefreshCw className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
          <span>Fetching account {accountId} from Meta Graph API…</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 pt-4 border-t border-slate-100 flex items-start gap-2.5 text-sm text-red-700"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-medium text-red-800">Connection test failed</p>
            <p className="text-xs text-red-700 leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {result && (
        <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Connected to Meta Graph API · Fetched {formatDateTimeDMY(result.fetchedAt)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div>
              <p className="text-xs text-slate-500">Account name</p>
              <p className="text-sm font-semibold text-slate-900 mt-1 truncate">
                {result.name || 'Unnamed account'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Prepaid balance</p>
              <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {result.balance !== null ? formatINR(result.balance) : 'Unparsed'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Spend limit left</p>
              <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {result.spendLimitLeft !== null ? formatINR(result.spendLimitLeft) : 'No limit'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Effective balance</p>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {result.effectiveBalance !== null ? formatINR(result.effectiveBalance) : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">7-day spend / Daily + GST</p>
              <p className="text-sm font-medium font-mono tabular-nums text-slate-900 mt-1">
                {result.spend7d !== null ? formatINR(result.spend7d) : '—'}
                {dailyCost !== null ? ` · ${formatINR(dailyCost)}/d` : ''}
              </p>
            </div>
          </div>

          {isSpendLimitBinding && result.spendLimitLeft !== null && (
            <div
              role="status"
              className="px-3 py-2 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 text-xs font-medium flex items-start gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-orange-600" aria-hidden="true" />
              <span>
                Account spending limit almost reached:{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {formatINR(result.spendLimitLeft)}
                </span>{' '}
                left. Raise it in Billing.
              </span>
            </div>
          )}

          {(result.balanceError || result.insightsError) && (
            <p className="text-xs text-red-700">
              Partial sync warning:{' '}
              {[result.balanceError, result.insightsError].filter(Boolean).join(' | ')}
            </p>
          )}

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setDetailsOpen((prev) => !prev)}
              aria-expanded={detailsOpen}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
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
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600">
                  <div>
                    <dt className="text-slate-500">Raw display_string</dt>
                    <dd className="font-mono text-slate-800 mt-0.5 break-words">
                      {result.displayString || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Spend cap / Amount spent</dt>
                    <dd className="font-mono tabular-nums text-slate-800 mt-0.5">
                      {result.spendCap !== null && result.spendCap > 0
                        ? `${formatINR(result.spendCap)} / ${formatINR(result.amountSpent ?? 0)}`
                        : 'No spend cap set'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Funding type</dt>
                    <dd className="font-mono tabular-nums text-slate-800 mt-0.5">
                      {result.fundingType !== null ? `Type ${result.fundingType}` : '—'}
                    </dd>
                  </div>
                </dl>
                {result.rawMetaResponse && (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 mb-1">
                      Raw Meta JSON response
                    </p>
                    <pre className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono text-slate-700 overflow-x-auto max-h-48 leading-relaxed whitespace-pre-wrap break-all">
                      {(() => {
                        try {
                          return JSON.stringify(JSON.parse(result.rawMetaResponse), null, 2);
                        } catch {
                          return result.rawMetaResponse;
                        }
                      })()}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
