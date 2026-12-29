export class ApiClientError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

// Held strictly in JavaScript memory (never persisted in localStorage)
let inMemorySessionToken: string | null = null;
let onSessionExpiredCallback: (() => void) | null = null;

export function setInMemorySessionToken(token: string | null) {
  inMemorySessionToken = token;
}

export function getInMemorySessionToken(): string | null {
  return inMemorySessionToken;
}

export function registerSessionExpiredHandler(cb: () => void) {
  onSessionExpiredCallback = cb;
}

export interface ApiRequestOptions extends RequestInit {
  suppressSessionExpired?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const { suppressSessionExpired = false, ...fetchOptions } = options;

  const headers = new Headers(fetchOptions.headers || {});
  if (inMemorySessionToken) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }
  if (fetchOptions.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...fetchOptions,
    credentials: 'include',
    headers,
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    if (response.status === 401 && !suppressSessionExpired && onSessionExpiredCallback) {
      inMemorySessionToken = null;
      onSessionExpiredCallback();
    }
    throw new ApiClientError(
      data?.error || `Permintaan gagal (${response.status})`,
      response.status,
      data?.code || 'HTTP_ERROR'
    );
  }

  return data as T;
}
