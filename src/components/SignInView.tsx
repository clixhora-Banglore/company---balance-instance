import { ShieldCheck, ArrowRight } from 'lucide-react';

interface SignInViewProps {
  onSignIn: () => void;
  loading: boolean;
  error: string | null;
}

export function SignInView({ onSignIn, loading, error }: SignInViewProps) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display">
            BalanceGuard
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#how-it-works" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              How it works
            </a>
            <a href="#gst-math" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              GST burn math
            </a>
            <a href="#alerts" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              WhatsApp alerts
            </a>
          </nav>
          <button
            type="button"
            onClick={onSignIn}
            disabled={loading}
            className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-12 sm:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-medium text-slate-500">
              Prepaid Meta ad monitoring · Built for Indian lead-gen agencies
            </p>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] max-w-2xl [text-wrap:balance]">
              Stop prepaid Meta ad accounts from running dry without warning.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              Track every client&apos;s live prepaid rupee balance from Meta Graph API, calculate true
              daily burn including 18% GST, and send ready-to-paste WhatsApp top-up reminders in one
              tap.
            </p>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-4">
              <button
                type="button"
                onClick={onSignIn}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2.5 px-5 py-3 min-h-[48px] text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#FFFFFF"
                    d="M21.35 11.1H12v2.98h5.35c-.23 1.48-1.74 4.34-5.35 4.34-3.22 0-5.85-2.67-5.85-5.95s2.63-5.95 5.85-5.95c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.96 14.55 3 12 3 6.98 3 2.9 7.08 2.9 12.47S6.98 21.95 12 21.95c5.25 0 8.73-3.69 8.73-8.89 0-.6-.06-1.06-.14-1.52l.76-.44z"
                  />
                </svg>
                <span>{loading ? 'Connecting to Google…' : 'Continue with Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="text-xs text-slate-500">
                Private Firestore workspace · Token kept server-side
              </span>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg max-w-xl"
              >
                {error}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex items-center gap-2.5 text-slate-900">
              <ShieldCheck className="w-5 h-5 text-slate-700 shrink-0" />
              <h2 className="text-base font-semibold">Agency runway breakdown</h2>
            </div>

            <div id="how-it-works" className="space-y-4 divide-y divide-slate-100">
              <div className="pt-0">
                <p className="text-sm font-medium text-slate-900">01. Live prepaid balance sync</p>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Reads Meta Graph API v27.0 server-side using your secret token and extracts exact ₹
                  balances from prepaid funding strings.
                </p>
              </div>
              <div id="gst-math" className="pt-4">
                <p className="text-sm font-medium text-slate-900">02. Accurate 18% GST daily burn</p>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Computes daily cost as <span className="font-mono text-xs text-slate-800">(7-day spend ÷ 7) × 1.18</span> and
                  sorts urgent accounts (&lt; 1 day or below threshold) straight to the top.
                </p>
              </div>
              <div id="alerts" className="pt-4">
                <p className="text-sm font-medium text-slate-900">03. One-tap WhatsApp reminders</p>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Opens WhatsApp directly with the client&apos;s name, live rupee balance, and days
                  remaining pre-filled so campaigns never pause.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
