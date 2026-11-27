import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  LogOut,
  PlugZap,
  Plus,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import {
  createClient,
  deleteClient,
  saveClientMetaError,
  saveClientMetaSync,
  subscribeToClients,
  updateClientDetails,
} from './lib/clientsService';
import {
  fetchClientInsightsSpend7d,
  fetchClientMetaBalance,
  MetaApiError,
  testMetaConnection,
} from './lib/api';
import {
  computeClientMetrics,
  formatDateDMY,
  formatINR,
  sortClientsByUrgency,
} from './lib/formatters';
import type {
  ClientFormInput,
  ClientRecord,
  HealthStatus,
  MetaAccountResponse,
} from './types/client';
import { SignInView } from './components/SignInView';
import { ClientCard } from './components/ClientCard';
import { ClientModal } from './components/ClientModal';
import { MetaTestPanel } from './components/MetaTestPanel';

type StatusFilter = 'all' | HealthStatus;

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientRecord | null>(null);
  const [savingClient, setSavingClient] = useState(false);

  const [refreshingIds, setRefreshingIds] = useState<Record<string, boolean>>({});
  const [refreshErrors, setRefreshErrors] = useState<Record<string, string>>({});
  const [liveMetaSnapshots, setLiveMetaSnapshots] = useState<
    Record<string, Partial<ClientRecord>>
  >({});
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshProgress, setRefreshProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);

  const [testPanelOpen, setTestPanelOpen] = useState(false);
  const [testAccountId, setTestAccountId] = useState('1065301106007125');
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState<MetaAccountResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setClients([]);
        setClientsLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    setClientsLoading(true);
    const unsubscribe = subscribeToClients(
      user.uid,
      (records) => {
        setClients(records);
        setClientsLoading(false);
      },
      () => {
        setClientsLoading(false);
      }
    );
    return unsubscribe;
  }, [authReady, user]);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const extractReadableError = (err: unknown, fallback: string): string => {
    const raw = err instanceof Error ? err.message : fallback;
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        return `Firestore ${parsed.operationType ?? 'write'} error: ${parsed.error}`;
      }
    } catch {
      // Not a JSON-wrapped Firestore error
    }
    return raw || fallback;
  };

  const syncSingleClient = useCallback(
    async (client: ClientRecord, currentUser: User) => {
      setRefreshingIds((prev) => ({ ...prev, [client.id]: true }));
      setRefreshErrors((prev) => {
        const next = { ...prev };
        delete next[client.id];
        return next;
      });

      try {
        const meta = await fetchClientMetaBalance(currentUser, client.metaAccountId);

        const combinedErrors = [meta.balanceError, meta.insightsError]
          .filter((msg): msg is string => Boolean(msg))
          .join(' | ');

        // Immediately apply live fetched values so the card updates without waiting
        setLiveMetaSnapshots((prev) => ({
          ...prev,
          [client.id]: {
            metaAccountName: meta.name || client.metaAccountName,
            balance: meta.balance !== null ? meta.balance : client.balance,
            balanceDisplayString: meta.displayString || client.balanceDisplayString,
            spendCap: meta.spendCap !== null ? meta.spendCap : client.spendCap,
            amountSpent: meta.amountSpent !== null ? meta.amountSpent : client.amountSpent,
            spend7d: meta.spend7d !== null ? meta.spend7d : client.spend7d,
            rawMetaResponse: meta.rawMetaResponse || client.rawMetaResponse,
            lastSyncError: combinedErrors,
          },
        }));

        try {
          await saveClientMetaSync(client.id, meta);
          setLiveMetaSnapshots((prev) => {
            const next = { ...prev };
            delete next[client.id];
            return next;
          });
          if (combinedErrors) {
            setRefreshErrors((prev) => ({ ...prev, [client.id]: combinedErrors }));
          }
          return !combinedErrors;
        } catch (fsErr) {
          const fsMsg = extractReadableError(fsErr, 'Could not save refreshed balance to Firestore.');
          const fullMsg = combinedErrors ? `${combinedErrors} | ${fsMsg}` : fsMsg;
          setRefreshErrors((prev) => ({ ...prev, [client.id]: fullMsg }));
          return false;
        }
      } catch (err) {
        const msg = extractReadableError(err, 'Unable to fetch Meta balance.');
        const rawMetaResponse = err instanceof MetaApiError ? err.rawMetaResponse : undefined;

        // If the combined balance sync failed, still try to fetch 7-day spend separately
        let fallbackSpend7d: number | undefined;
        try {
          fallbackSpend7d = await fetchClientInsightsSpend7d(currentUser, client.metaAccountId);
        } catch {
          fallbackSpend7d = undefined;
        }

        if (fallbackSpend7d !== undefined || rawMetaResponse) {
          setLiveMetaSnapshots((prev) => ({
            ...prev,
            [client.id]: {
              ...(fallbackSpend7d !== undefined ? { spend7d: fallbackSpend7d } : {}),
              ...(rawMetaResponse ? { rawMetaResponse } : {}),
              lastSyncError: msg,
            },
          }));
        }

        try {
          await saveClientMetaError(client.id, msg, { fallbackSpend7d, rawMetaResponse });
          setRefreshErrors((prev) => ({ ...prev, [client.id]: msg }));
        } catch (fsErr) {
          const fsMsg = extractReadableError(fsErr, 'Could not save sync error to Firestore.');
          setRefreshErrors((prev) => ({ ...prev, [client.id]: `${msg} (${fsMsg})` }));
        }
        return false;
      } finally {
        setRefreshingIds((prev) => {
          const next = { ...prev };
          delete next[client.id];
          return next;
        });
      }
    },
    []
  );

  const handleRefreshClient = async (client: ClientRecord) => {
    if (!user) return;
    setBannerMessage(null);
    await syncSingleClient(client, user);
  };

  const handleRefreshAll = async () => {
    if (!user || clients.length === 0 || refreshingAll) return;
    setRefreshingAll(true);
    setBannerMessage(null);
    setRefreshProgress({ done: 0, total: clients.length });

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < clients.length; i += 1) {
      const ok = await syncSingleClient(clients[i], user);
      if (ok) successCount += 1;
      else failCount += 1;
      setRefreshProgress({ done: i + 1, total: clients.length });
    }

    setRefreshingAll(false);
    setRefreshProgress(null);

    if (failCount > 0) {
      setBannerMessage({
        type: 'error',
        text: `Refreshed ${successCount} of ${clients.length} accounts cleanly. ${failCount} account${
          failCount === 1 ? '' : 's'
        } returned a Meta warning or error — see card details.`,
      });
    } else {
      setBannerMessage({
        type: 'info',
        text: `All ${successCount} client balance${successCount === 1 ? '' : 's'} refreshed from Meta.`,
      });
    }
  };

  const handleRunMetaTest = async (accountIdOverride?: string) => {
    if (!user) return;
    const targetId = accountIdOverride || testAccountId || '1065301106007125';
    setTestAccountId(targetId);
    setTestPanelOpen(true);
    setTestLoading(true);
    setTestError(null);
    try {
      const result = await testMetaConnection(user, targetId);
      setTestResult(result);
    } catch (err) {
      setTestResult(null);
      setTestError(err instanceof Error ? err.message : 'Meta connection test failed.');
    } finally {
      setTestLoading(false);
    }
  };

  const handleOpenAddModal = () => {
    setEditingClient(null);
    setModalOpen(true);
  };

  const handleOpenEditModal = (client: ClientRecord) => {
    setEditingClient(client);
    setModalOpen(true);
  };

  const handleSaveClient = async (input: ClientFormInput) => {
    if (!user) return;
    setSavingClient(true);
    setBannerMessage(null);
    try {
      if (editingClient) {
        const accountChanged = editingClient.metaAccountId !== input.metaAccountId;
        await updateClientDetails(editingClient.id, input);
        setModalOpen(false);
        const updatedRecord: ClientRecord = {
          ...editingClient,
          ...input,
        };
        if (accountChanged) {
          void syncSingleClient(updatedRecord, user);
        }
      } else {
        const newId = await createClient(user.uid, input);
        setModalOpen(false);
        const createdRecord: ClientRecord = {
          id: newId,
          ownerId: user.uid,
          ...input,
        };
        void syncSingleClient(createdRecord, user);
      }
    } finally {
      setSavingClient(false);
    }
  };

  const handleDeleteClient = async (client: ClientRecord) => {
    await deleteClient(client.id);
  };

  const enrichedClients = useMemo(() => {
    const mapped = clients.map((client) => {
      const merged: ClientRecord = liveMetaSnapshots[client.id]
        ? { ...client, ...liveMetaSnapshots[client.id] }
        : client;
      return {
        client: merged,
        metrics: computeClientMetrics(merged),
      };
    });
    return sortClientsByUrgency(mapped);
  }, [clients, liveMetaSnapshots]);

  const counts = useMemo(() => {
    let urgent = 0;
    let warning = 0;
    let healthy = 0;
    let unsynced = 0;
    let totalDailyBurn = 0;

    for (const item of enrichedClients) {
      if (item.metrics.status === 'urgent') urgent += 1;
      else if (item.metrics.status === 'warning') warning += 1;
      else if (item.metrics.status === 'healthy') healthy += 1;
      else unsynced += 1;

      if (item.metrics.dailyCost !== null) {
        totalDailyBurn += item.metrics.dailyCost;
      }
    }

    return {
      total: enrichedClients.length,
      urgent,
      warning,
      healthy,
      unsynced,
      totalDailyBurn,
    };
  }, [enrichedClients]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedClients.filter(({ client, metrics }) => {
      if (statusFilter !== 'all' && metrics.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        client.businessName.toLowerCase().includes(q) ||
        client.contactName.toLowerCase().includes(q) ||
        client.metaAccountId.includes(q) ||
        (client.metaAccountName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [enrichedClients, searchQuery, statusFilter]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <RefreshCw className="w-4 h-4 animate-spin text-slate-500" />
          <span>Loading BalanceGuard…</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <SignInView onSignIn={handleSignIn} loading={authLoading} error={authError} />;
  }

  const todayFormatted = formatDateDMY(new Date());

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#dashboard"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display"
          >
            BalanceGuard
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === 'all' ? 'text-slate-900' : ''
              }`}
            >
              All accounts
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('urgent')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === 'urgent' ? 'text-red-700' : ''
              }`}
            >
              Urgent
            </button>
            <button
              type="button"
              onClick={() => void handleRunMetaTest()}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Test Meta
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add client</span>
            </button>
          </div>
        </div>
      </header>

      <main id="dashboard" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Page heading & workspace actions */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              {todayFormatted} · {user.email}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
              Prepaid Ad Balances
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleRunMetaTest()}
              disabled={testLoading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
            >
              <PlugZap className="w-4 h-4 shrink-0 text-slate-600" />
              <span>{testLoading ? 'Testing…' : 'Test Meta connection'}</span>
            </button>

            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={refreshingAll || clients.length === 0}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 shrink-0 ${refreshingAll ? 'animate-spin' : ''}`} />
              <span>
                {refreshProgress
                  ? `Refreshing ${refreshProgress.done}/${refreshProgress.total}…`
                  : 'Refresh all'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              className="md:hidden inline-flex items-center justify-center p-2.5 min-h-[44px] min-w-[44px] text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary metric strip — single container with hairline dividers, no nested cards */}
        <section
          aria-label="Portfolio summary"
          className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x-0 sm:divide-x divide-slate-200/80"
        >
          <div className="p-4 sm:p-5">
            <p className="text-xs text-slate-500">Monitored clients</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {counts.total}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs text-red-700 font-medium">Urgent (&lt; 1 day / low)</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">
              {counts.urgent}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs text-amber-700 font-medium">Watch (1–3 days)</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
              {counts.warning}
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs text-slate-500">Total daily burn (incl. 18% GST)</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {formatINR(counts.totalDailyBurn)}
            </p>
          </div>
        </section>

        {/* Inline Meta Test Panel */}
        {testPanelOpen && (
          <MetaTestPanel
            accountId={testAccountId}
            loading={testLoading}
            result={testResult}
            error={testError}
            onRunTest={(id) => void handleRunMetaTest(id)}
            onClose={() => setTestPanelOpen(false)}
          />
        )}

        {/* Transient refresh feedback banner */}
        {bannerMessage && (
          <div
            role="status"
            className={`px-4 py-3 text-sm rounded-lg border flex items-center justify-between gap-4 ${
              bannerMessage.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-white border-slate-200 text-slate-700'
            }`}
          >
            <span>{bannerMessage.text}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="text-xs font-medium underline underline-offset-2 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Search & status filter toolbar */}
        {clients.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search client, contact, or account ID"
                className="w-full pl-9 pr-3.5 py-2 min-h-[42px] text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
              />
            </div>

            <div
              role="group"
              aria-label="Filter by runway status"
              className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full"
            >
              {(
                [
                  { id: 'all', label: `All (${counts.total})` },
                  { id: 'urgent', label: `Urgent (${counts.urgent})` },
                  { id: 'warning', label: `1–3d (${counts.warning})` },
                  { id: 'healthy', label: `>3d (${counts.healthy})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Loading skeleton state */}
        {clientsLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {[0, 1, 2].map((skeleton) => (
              <div
                key={skeleton}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 animate-pulse"
              >
                <div className="space-y-2">
                  <div className="h-3 w-16 bg-slate-200 rounded" />
                  <div className="h-5 w-44 bg-slate-200 rounded" />
                  <div className="h-3 w-36 bg-slate-100 rounded" />
                </div>
                <div className="pt-4 border-t border-slate-100 flex justify-between">
                  <div className="h-8 w-28 bg-slate-200 rounded" />
                  <div className="h-8 w-16 bg-slate-200 rounded" />
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full" />
                <div className="pt-4 border-t border-slate-100 grid grid-cols-3 gap-3">
                  <div className="h-8 bg-slate-100 rounded" />
                  <div className="h-8 bg-slate-100 rounded" />
                  <div className="h-8 bg-slate-100 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : clients.length === 0 ? (
          /* Empty state */
          <div className="bg-white border border-slate-200 rounded-xl px-6 py-14 text-center max-w-2xl mx-auto">
            <Users className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="text-lg font-semibold text-slate-900 mt-3">
              No prepaid ad clients added yet
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto leading-relaxed">
              Add your first Meta lead-generation client to monitor available ₹ balance, 18% GST
              daily spend, and days remaining before ads stop.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add your first client</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRunMetaTest()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <PlugZap className="w-4 h-4" />
                <span>Test Meta connection</span>
              </button>
            </div>
          </div>
        ) : filteredClients.length === 0 ? (
          /* Filtered empty state */
          <div className="bg-white border border-slate-200 rounded-xl px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-900">No clients match this filter</p>
            <p className="text-xs text-slate-500 mt-1">
              Clear your search or switch back to All accounts.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="mt-4 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          /* Client Cards Grid (Most urgent first) */
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {filteredClients.map(({ client, metrics }) => (
              <ClientCard
                key={client.id}
                client={client}
                metrics={metrics}
                refreshing={Boolean(refreshingIds[client.id])}
                refreshError={refreshErrors[client.id] ?? null}
                onRefresh={handleRefreshClient}
                onEdit={handleOpenEditModal}
                onDelete={handleDeleteClient}
              />
            ))}
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200/70 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span>BalanceGuard · Daily cost includes 18% GST</span>
          <span>Red &lt; 1 day or below threshold · Amber 1–3 days · Green &gt; 3 days</span>
        </div>
      </footer>

      <ClientModal
        open={modalOpen}
        editingClient={editingClient}
        saving={savingClient}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSaveClient}
      />
    </div>
  );
}
