import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  CLIENT_VALIDATION,
  type ClientFormInput,
  type ClientRecord,
} from '../types/client';
import { validateClientInput } from '../lib/clientsService';
import {
  normalizeWhatsAppDigits,
  sanitizeDigits,
  sanitizeMetaAccountId,
} from '../lib/formatters';

interface ClientModalProps {
  open: boolean;
  editingClient: ClientRecord | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (input: ClientFormInput) => Promise<void>;
}

export function ClientModal({
  open,
  editingClient,
  saving,
  onClose,
  onSubmit,
}: ClientModalProps) {
  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [metaAccountId, setMetaAccountId] = useState('');
  const [alertThreshold, setAlertThreshold] = useState(
    String(CLIENT_VALIDATION.DEFAULT_ALERT_THRESHOLD)
  );
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof ClientFormInput, string>>
  >({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingClient) {
      setBusinessName(editingClient.businessName);
      setContactName(editingClient.contactName);
      setWhatsappNumber(editingClient.whatsappNumber);
      setMetaAccountId(editingClient.metaAccountId);
      setAlertThreshold(String(editingClient.alertThreshold));
    } else {
      setBusinessName('');
      setContactName('');
      setWhatsappNumber('');
      setMetaAccountId('');
      setAlertThreshold(String(CLIENT_VALIDATION.DEFAULT_ALERT_THRESHOLD));
    }
    setFieldErrors({});
    setSubmitError(null);
  }, [open, editingClient]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const previewWaDigits = normalizeWhatsAppDigits(whatsappNumber);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const parsedThreshold = alertThreshold.trim() === '' ? 0 : Number(alertThreshold);
    const result = validateClientInput({
      businessName,
      contactName,
      whatsappNumber,
      metaAccountId,
      alertThreshold: parsedThreshold,
    });

    if (!result.valid) {
      setFieldErrors(result.errors);
      return;
    }

    setFieldErrors({});
    try {
      await onSubmit(result.sanitized);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save client.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-lg bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl p-6 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 id="client-modal-title" className="text-base font-semibold text-slate-900">
              {editingClient ? 'Edit client' : 'Add client'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Prepaid Meta lead-gen ad account details
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close modal"
            className="p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="businessName" className="block text-sm font-medium text-slate-700 mb-1.5">
              Business name
            </label>
            <input
              id="businessName"
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              maxLength={CLIENT_VALIDATION.BUSINESS_NAME_MAX}
              placeholder="e.g. KK Enterprises"
              required
              autoFocus
              className="w-full px-3.5 py-2.5 min-h-[44px] text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
            />
            {fieldErrors.businessName && (
              <p className="text-xs text-red-700 mt-1">{fieldErrors.businessName}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="contactName" className="block text-sm font-medium text-slate-700 mb-1.5">
                Contact name
              </label>
              <input
                id="contactName"
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                maxLength={CLIENT_VALIDATION.CONTACT_NAME_MAX}
                placeholder="e.g. Karan"
                required
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              />
              {fieldErrors.contactName && (
                <p className="text-xs text-red-700 mt-1">{fieldErrors.contactName}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="whatsappNumber"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                WhatsApp number
              </label>
              <input
                id="whatsappNumber"
                type="tel"
                inputMode="numeric"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(sanitizeDigits(e.target.value))}
                maxLength={CLIENT_VALIDATION.WHATSAPP_MAX}
                placeholder="9876543210"
                required
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              />
              {fieldErrors.whatsappNumber ? (
                <p className="text-xs text-red-700 mt-1">{fieldErrors.whatsappNumber}</p>
              ) : (
                <p className="text-xs text-slate-500 mt-1 font-mono">
                  {previewWaDigits ? `wa.me/${previewWaDigits}` : '10-digit Indian numbers auto-add 91'}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="metaAccountId"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Meta ad account ID
              </label>
              <input
                id="metaAccountId"
                type="text"
                inputMode="numeric"
                value={metaAccountId}
                onChange={(e) => setMetaAccountId(sanitizeMetaAccountId(e.target.value))}
                maxLength={CLIENT_VALIDATION.META_ACCOUNT_ID_MAX}
                placeholder="1065301106007125"
                required
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              />
              {fieldErrors.metaAccountId ? (
                <p className="text-xs text-red-700 mt-1">{fieldErrors.metaAccountId}</p>
              ) : (
                <p className="text-xs text-slate-500 mt-1">Numbers only (act_ stripped automatically)</p>
              )}
            </div>

            <div>
              <label
                htmlFor="alertThreshold"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Alert threshold (₹)
              </label>
              <input
                id="alertThreshold"
                type="number"
                min={CLIENT_VALIDATION.ALERT_THRESHOLD_MIN}
                max={CLIENT_VALIDATION.ALERT_THRESHOLD_MAX}
                step="50"
                value={alertThreshold}
                onChange={(e) => setAlertThreshold(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              />
              {fieldErrors.alertThreshold ? (
                <p className="text-xs text-red-700 mt-1">{fieldErrors.alertThreshold}</p>
              ) : (
                <p className="text-xs text-slate-500 mt-1">Default ₹500</p>
              )}
            </div>
          </div>

          {submitError && (
            <div
              role="alert"
              className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg"
            >
              {submitError}
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 min-h-[44px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving ? 'Saving…' : editingClient ? 'Save changes' : 'Add & sync client'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
