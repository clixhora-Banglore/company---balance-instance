import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const META_GRAPH_VERSION = 'v27.0';
const META_TEST_ACCOUNT_ID = '1065301106007125';
const ACCOUNT_ID_REGEX = /^[0-9]{5,25}$/;

// Load Firebase projectId from provisioned config for server-side ID token verification
function loadFirebaseProjectId(): string {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf-8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId) {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  return parsed.projectId;
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

/**
 * Extracts the FIRST numeric value from Meta's funding_source_details.display_string.
 * - Ignores any coupons array or extra text in funding_source_details.
 * - Normalises Unicode / non-breaking spaces and strips zero-width/bidi characters.
 * - Matches the first [0-9][0-9,]*(\.[0-9]+)? token, strips commas, and converts to a number.
 */
function parseMetaBalance(displayString: string): number | null {
  if (!displayString || typeof displayString !== 'string') {
    return null;
  }

  const normalized = displayString
    .normalize('NFKC')
    // Strip zero-width and directional formatting characters that could split digits
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    // Replace non-breaking and Unicode spaces with standard ASCII spaces
    .replace(/[\u00A0\u1680\u180E\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\s]+/g, ' ')
    .trim();

  const match = normalized.match(/[0-9][0-9,]*(?:\.[0-9]+)?/);
  if (!match || match.index === undefined) {
    return null;
  }

  const numeric = Number.parseFloat(match[0].replace(/,/g, ''));
  if (!Number.isFinite(numeric)) {
    return null;
  }

  const prefix = normalized.slice(0, match.index);
  const isNegative = /-\s*(?:₹|INR|Rs\.?)?\s*$/i.test(prefix);
  return isNegative && numeric > 0 ? -numeric : numeric;
}

function parsePaiseToInr(raw: string | number | undefined | null): number {
  if (raw === undefined || raw === null || raw === '') return 0;
  const paise = Number.parseFloat(String(raw));
  if (!Number.isFinite(paise) || paise <= 0) return 0;
  return Math.round(paise) / 100;
}

function sanitizeErrorMessage(message: string, token?: string): string {
  let clean = message || 'Unexpected Meta API error';
  if (token) {
    clean = clean.split(token).join('[REDACTED]');
  }
  return clean.slice(0, 480);
}

function formatMetaErrorMessage(message: string, code?: number, token?: string): string {
  const clean = sanitizeErrorMessage(message, token);
  if (code === 200 || clean.includes('ads_management or ads_read') || clean.includes('(#200)')) {
    return 'Meta permission denied (#200): META_ACCESS_TOKEN lacks ads_read access to this ad account. In Meta Business Settings, assign this ad account to your System User or regenerate META_ACCESS_TOKEN with ads_read permission.';
  }
  if (code === 190 || clean.includes('(#190)') || clean.toLowerCase().includes('invalid oauth access token')) {
    return 'Meta token invalid or expired (#190): Generate a new token with ads_read permission and update META_ACCESS_TOKEN in Settings → Secrets.';
  }
  return clean;
}

function getMetaAccessToken(): string {
  return (process.env.META_ACCESS_TOKEN ?? '').trim().replace(/^["']|["']$/g, '');
}

function sanitizeJsonString(obj: unknown, token?: string, maxLen = 4000): string {
  try {
    let serialized = typeof obj === 'string' ? obj : JSON.stringify(obj);
    if (token) {
      serialized = serialized.split(token).join('[REDACTED]');
    }
    return serialized.slice(0, maxLen);
  } catch {
    return '';
  }
}

interface MetaAccountResult {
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

interface MetaGraphErrorPayload {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
  };
}

interface MetaAccountPayload extends MetaGraphErrorPayload {
  id?: string;
  name?: string;
  spend_cap?: string | number;
  amount_spent?: string | number;
  balance?: string | number;
  is_prepay_account?: boolean;
  account_status?: number;
  funding_source_details?:
    | {
        id?: string;
        display_string?: string;
        type?: number;
        coupons?: unknown[];
      }
    | string;
}

interface MetaInsightsPayload extends MetaGraphErrorPayload {
  data?: Array<{
    spend?: string;
    date_start?: string;
    date_stop?: string;
  }>;
}

async function fetchMetaInsightsSpend7d(accountId: string, token: string): Promise<number> {
  const insightsUrl = new URL(
    `https://graph.facebook.com/${META_GRAPH_VERSION}/act_${accountId}/insights`
  );
  insightsUrl.searchParams.set('fields', 'spend');
  insightsUrl.searchParams.set('date_preset', 'last_7d');
  insightsUrl.searchParams.set('access_token', token);

  const insightsRes = await fetch(insightsUrl.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });

  const insightsData = (await insightsRes.json().catch(() => ({}))) as MetaInsightsPayload;
  if (!insightsRes.ok || insightsData.error) {
    const metaMsg =
      insightsData.error?.message || `Meta Insights API returned HTTP ${insightsRes.status}`;
    throw new Error(formatMetaErrorMessage(metaMsg, insightsData.error?.code, token));
  }

  const rawSpend = insightsData.data?.[0]?.spend;
  const parsedSpend = rawSpend !== undefined ? Number.parseFloat(rawSpend) : 0;
  return Number.isFinite(parsedSpend) && parsedSpend >= 0 ? parsedSpend : 0;
}

async function fetchMetaAccountDetails(
  accountId: string,
  token: string
): Promise<{ data: MetaAccountPayload; rawJson: string }> {
  const accountUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/act_${accountId}`);
  accountUrl.searchParams.set(
    'fields',
    'name,funding_source_details,spend_cap,amount_spent,balance,is_prepay_account,account_status'
  );
  accountUrl.searchParams.set('access_token', token);

  const accountRes = await fetch(accountUrl.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });

  const rawText = await accountRes.text();
  let accountData: MetaAccountPayload = {};
  try {
    accountData = JSON.parse(rawText) as MetaAccountPayload;
  } catch {
    accountData = {};
  }
  const rawJson = sanitizeJsonString(
    Object.keys(accountData).length > 0 ? accountData : rawText,
    token,
    4000
  );

  if (!accountRes.ok || accountData.error) {
    const metaMsg =
      accountData.error?.message || `Meta Graph API returned HTTP ${accountRes.status}`;
    const err = new Error(
      formatMetaErrorMessage(metaMsg, accountData.error?.code, token)
    ) as Error & { rawJson?: string };
    err.rawJson = rawJson;
    throw err;
  }

  return { data: accountData, rawJson };
}

async function fetchMetaAccountData(accountId: string): Promise<MetaAccountResult> {
  if (!ACCOUNT_ID_REGEX.test(accountId)) {
    const err = new Error('Invalid Meta ad account ID. Must contain 5 to 25 digits only.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const token = getMetaAccessToken();
  if (!token) {
    const err = new Error(
      'META_ACCESS_TOKEN is not configured on the server. Add META_ACCESS_TOKEN in Settings → Secrets.'
    );
    (err as Error & { statusCode?: number; code?: string }).statusCode = 503;
    (err as Error & { statusCode?: number; code?: string }).code = 'MISSING_META_TOKEN';
    throw err;
  }

  // Run account balance/spend-limit fetch and 7-day spend insights independently
  // so that if balance sync fails, 7-day spend still loads cleanly.
  const [accountOutcome, insightsOutcome] = await Promise.allSettled([
    fetchMetaAccountDetails(accountId, token),
    fetchMetaInsightsSpend7d(accountId, token),
  ]);

  if (accountOutcome.status === 'rejected' && insightsOutcome.status === 'rejected') {
    const reason =
      accountOutcome.reason instanceof Error
        ? accountOutcome.reason.message
        : String(accountOutcome.reason);
    const rawJson =
      accountOutcome.reason &&
      typeof accountOutcome.reason === 'object' &&
      'rawJson' in accountOutcome.reason
        ? String((accountOutcome.reason as { rawJson?: string }).rawJson ?? '')
        : '';
    console.warn('[MetaSync] Account and insights rejected by Meta:', {
      accountId,
      accountError: sanitizeErrorMessage(reason, token),
    });
    const err = new Error(sanitizeErrorMessage(reason, token)) as Error & {
      statusCode?: number;
      rawMetaResponse?: string;
    };
    err.statusCode = 502;
    err.rawMetaResponse = rawJson;
    throw err;
  }

  let name = '';
  let displayString = '';
  let fundingType: number | null = null;
  let balance: number | null = null;
  let spendCap: number | null = null;
  let amountSpent: number | null = null;
  let spendLimitLeft: number | null = null;
  let balanceError: string | null = null;
  let rawMetaResponse = '';

  if (accountOutcome.status === 'fulfilled') {
    const accountData = accountOutcome.value.data;
    rawMetaResponse = accountOutcome.value.rawJson;
    name = (accountData.name ?? '').slice(0, 150);

    // Handle funding_source_details whether returned as object or JSON string; ignore coupons
    let fsd: { display_string?: string; type?: number } | undefined;
    if (typeof accountData.funding_source_details === 'string') {
      try {
        fsd = JSON.parse(accountData.funding_source_details) as {
          display_string?: string;
          type?: number;
        };
      } catch {
        fsd = undefined;
      }
    } else if (accountData.funding_source_details && typeof accountData.funding_source_details === 'object') {
      fsd = accountData.funding_source_details;
    }

    displayString = typeof fsd?.display_string === 'string' ? fsd.display_string.slice(0, 300) : '';
    fundingType = typeof fsd?.type === 'number' ? fsd.type : null;
    balance = parseMetaBalance(displayString);

    if (balance === null) {
      balanceError = displayString
        ? `Could not parse numeric balance from "${displayString}".`
        : 'Meta did not return funding_source_details.display_string for this account.';
    }

    const rawSpendCapPaise = Number.parseFloat(String(accountData.spend_cap ?? '0'));
    const rawAmountSpentPaise = Number.parseFloat(String(accountData.amount_spent ?? '0'));
    spendCap = parsePaiseToInr(accountData.spend_cap);
    amountSpent = parsePaiseToInr(accountData.amount_spent);

    if (Number.isFinite(rawSpendCapPaise) && rawSpendCapPaise > 0) {
      const spentPaise =
        Number.isFinite(rawAmountSpentPaise) && rawAmountSpentPaise > 0 ? rawAmountSpentPaise : 0;
      spendLimitLeft = Math.max(0, Math.round(rawSpendCapPaise - spentPaise) / 100);
    }
  } else {
    balanceError = sanitizeErrorMessage(
      accountOutcome.reason instanceof Error
        ? accountOutcome.reason.message
        : String(accountOutcome.reason),
      token
    );
    if (
      accountOutcome.reason &&
      typeof accountOutcome.reason === 'object' &&
      'rawJson' in accountOutcome.reason
    ) {
      rawMetaResponse = String((accountOutcome.reason as { rawJson?: string }).rawJson ?? '');
    }
  }

  let spend7d: number | null = null;
  let insightsError: string | null = null;

  if (insightsOutcome.status === 'fulfilled') {
    spend7d = insightsOutcome.value;
  } else {
    insightsError = sanitizeErrorMessage(
      insightsOutcome.reason instanceof Error
        ? insightsOutcome.reason.message
        : String(insightsOutcome.reason),
      token
    );
  }

  let effectiveBalance: number | null = null;
  if (balance !== null && spendLimitLeft !== null) {
    effectiveBalance = Math.min(balance, spendLimitLeft);
  } else if (balance !== null) {
    effectiveBalance = balance;
  } else if (spendLimitLeft !== null) {
    effectiveBalance = spendLimitLeft;
  }

  console.log('[MetaSync]', {
    accountId,
    name,
    displayString,
    balance,
    spendCap,
    amountSpent,
    spendLimitLeft,
    effectiveBalance,
    spend7d,
    balanceError,
    insightsError,
  });

  return {
    accountId,
    name,
    balance,
    displayString,
    fundingType,
    spendCap,
    amountSpent,
    spendLimitLeft,
    effectiveBalance,
    spend7d,
    rawMetaResponse,
    balanceError,
    insightsError,
    fetchedAt: new Date().toISOString(),
  };
}

async function requireFirebaseAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Authentication token is missing.' });
    return;
  }

  try {
    const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
    });

    if (typeof payload.sub !== 'string' || !payload.sub) {
      res.status(401).json({ error: 'Invalid authentication token subject.' });
      return;
    }

    if (payload.email_verified !== true) {
      res.status(403).json({ error: 'Verified Google account required.' });
      return;
    }

    res.locals.uid = payload.sub;
    next();
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Unknown JWT error';
    console.warn('[Auth] Firebase ID token verification failed:', reason);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  // Lightweight health endpoint (never exposes secrets)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      metaConfigured: Boolean(getMetaAccessToken()),
    });
  });

  // Test Meta connection endpoint (defaults to 1065301106007125, or accepts ?accountId=<digits>)
  app.get('/api/meta/test', requireFirebaseAuth, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawQueryId = typeof req.query.accountId === 'string' ? req.query.accountId.trim() : '';
    const targetId = rawQueryId || META_TEST_ACCOUNT_ID;
    if (!ACCOUNT_ID_REGEX.test(targetId)) {
      res.status(400).json({
        error: 'Meta ad account ID must contain 5 to 25 digits only.',
        code: 'INVALID_ACCOUNT_ID',
      });
      return;
    }

    try {
      const result = await fetchMetaAccountData(targetId);
      res.json(result);
    } catch (err) {
      const error = err as Error & {
        statusCode?: number;
        code?: string;
        rawMetaResponse?: string;
      };
      const status = error.statusCode ?? 500;
      res.status(status).json({
        error: sanitizeErrorMessage(error.message, getMetaAccessToken()),
        code: error.code ?? 'META_FETCH_ERROR',
        rawMetaResponse: error.rawMetaResponse ?? '',
      });
    }
  });

  // Fetch live prepaid balance, spending limit & 7-day spend for a numeric Meta ad account ID
  app.get(
    '/api/meta/account/:accountId',
    requireFirebaseAuth,
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const rawAccountId = req.params.accountId;
      const accountId = Array.isArray(rawAccountId) ? rawAccountId[0] : rawAccountId;
      if (!accountId || !ACCOUNT_ID_REGEX.test(accountId)) {
        res.status(400).json({
          error: 'Meta ad account ID must contain 5 to 25 digits only.',
          code: 'INVALID_ACCOUNT_ID',
        });
        return;
      }

      try {
        const result = await fetchMetaAccountData(accountId);
        res.json(result);
      } catch (err) {
        const error = err as Error & {
          statusCode?: number;
          code?: string;
          rawMetaResponse?: string;
        };
        const status = error.statusCode ?? 500;
        res.status(status).json({
          error: sanitizeErrorMessage(error.message, getMetaAccessToken()),
          code: error.code ?? 'META_FETCH_ERROR',
          rawMetaResponse: error.rawMetaResponse ?? '',
        });
      }
    }
  );

  // Dedicated 7-day spend fallback route if balance sync fails independently
  app.get(
    '/api/meta/insights/:accountId',
    requireFirebaseAuth,
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const rawAccountId = req.params.accountId;
      const accountId = Array.isArray(rawAccountId) ? rawAccountId[0] : rawAccountId;
      if (!accountId || !ACCOUNT_ID_REGEX.test(accountId)) {
        res.status(400).json({
          error: 'Meta ad account ID must contain 5 to 25 digits only.',
          code: 'INVALID_ACCOUNT_ID',
        });
        return;
      }

      const token = getMetaAccessToken();
      if (!token) {
        res.status(503).json({
          error: 'META_ACCESS_TOKEN is not configured on the server.',
          code: 'MISSING_META_TOKEN',
        });
        return;
      }

      try {
        const spend7d = await fetchMetaInsightsSpend7d(accountId, token);
        res.json({ accountId, spend7d, fetchedAt: new Date().toISOString() });
      } catch (err) {
        const error = err as Error;
        res.status(502).json({
          error: sanitizeErrorMessage(error.message, token),
          code: 'META_INSIGHTS_ERROR',
        });
      }
    }
  );

  // Serve Vite dev middleware in development, static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BalanceGuard server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BalanceGuard server:', err);
  process.exit(1);
});
