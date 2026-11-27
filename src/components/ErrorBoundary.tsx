import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'An unexpected error occurred.';
    let isQuotaError = false;

    try {
      const parsed = JSON.parse(message) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('quota exceeded')) {
          isQuotaError = true;
          message =
            'Firestore daily free-tier quota was exceeded. Quota resets tomorrow, or you can upgrade the database plan in Firebase Console.';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          message =
            'Access was denied by Firestore security rules. Please ensure you are signed in with a verified Google account.';
        } else {
          message = parsed.error;
        }
      }
    } catch {
      if (message.toLowerCase().includes('quota exceeded')) {
        isQuotaError = true;
      }
    }

    return { hasError: true, message, isQuotaError };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('BalanceGuard ErrorBoundary caught error:', error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2.5 text-red-700 mb-3">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-base font-semibold text-slate-900">
                {this.state.isQuotaError ? 'Database Quota Reached' : 'Something went wrong'}
              </h1>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-5">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              Reload BalanceGuard
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
