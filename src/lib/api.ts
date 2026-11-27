import type { User } from 'firebase/auth';
import type { MetaAccountResponse } from '../types/client';

export class MetaApiError extends Error {
  rawMetaResponse?: string;
  statusCode?: number;

  constructor(message: string, options?: { rawMetaResponse?: string; statusCode?: number }) {
    super(message);
    this.name = 'MetaApiError';
    this.rawMetaResponse = options?.rawMetaResponse;
    this.statusCode = options?.statusCode;
  }
}

async function fetchJsonWithAuth<T>(user: User, url: string): Promise<T> {
  const attempt = async (forceRefreshToken: boolean): Promise<Response> => {
    const idToken = await user.getIdToken(forceRefreshToken);
    return fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
    });
  };

  let res = await attempt(false);
  if (res.status === 401) {
    // Retry once with a fresh Firebase ID token in case the cached token expired
    res = await attempt(true);
  }

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();

  let body: Record<string, unknown> | null = null;
  if (contentType.includes('application/json') || text.trim().startsWith('{')) {
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      body = null;
    }
  }

  if (!body) {
    throw new MetaApiError(
      `Server returned a non-JSON response (HTTP ${res.status}). Check that the backend server is running.`,
      { statusCode: res.status }
    );
  }

  if (!res.ok) {
    const errMsg =
      typeof body.error === 'string' && body.error
        ? body.error
        : `Meta API request failed (HTTP ${res.status})`;
    const rawMetaResponse =
      typeof body.rawMetaResponse === 'string' ? body.rawMetaResponse : undefined;
    throw new MetaApiError(errMsg, { rawMetaResponse, statusCode: res.status });
  }

  return body as T;
}

export async function testMetaConnection(
  user: User,
  accountId?: string
): Promise<MetaAccountResponse> {
  const cleanId = accountId ? accountId.replace(/[^0-9]/g, '') : '';
  const url = cleanId
    ? `/api/meta/test?accountId=${encodeURIComponent(cleanId)}`
    : '/api/meta/test';

  const body = await fetchJsonWithAuth<MetaAccountResponse>(user, url);
  if (!body || typeof body.accountId !== 'string') {
    throw new MetaApiError('Unexpected empty response from /api/meta/test.');
  }
  return body;
}

export async function fetchClientMetaBalance(
  user: User,
  accountId: string
): Promise<MetaAccountResponse> {
  const cleanId = accountId.replace(/[^0-9]/g, '');
  if (!/^[0-9]{5,25}$/.test(cleanId)) {
    throw new MetaApiError('Meta ad account ID must contain 5 to 25 digits.');
  }

  const body = await fetchJsonWithAuth<MetaAccountResponse>(
    user,
    `/api/meta/account/${encodeURIComponent(cleanId)}`
  );
  if (!body || typeof body.accountId !== 'string') {
    throw new MetaApiError('Unexpected empty response from Meta sync endpoint.');
  }
  return body;
}

export async function fetchClientInsightsSpend7d(
  user: User,
  accountId: string
): Promise<number> {
  const cleanId = accountId.replace(/[^0-9]/g, '');
  if (!/^[0-9]{5,25}$/.test(cleanId)) {
    throw new MetaApiError('Meta ad account ID must contain 5 to 25 digits.');
  }

  const body = await fetchJsonWithAuth<{ spend7d?: number }>(
    user,
    `/api/meta/insights/${encodeURIComponent(cleanId)}`
  );
  if (typeof body.spend7d !== 'number') {
    throw new MetaApiError('Meta insights response did not include a valid 7-day spend.');
  }

  return body.spend7d;
}
