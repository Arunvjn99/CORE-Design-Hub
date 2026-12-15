import { errorBodySchema } from '@hub/contracts';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** CSRF token from the session response; kept in memory only. */
let csrfToken: string | null = null;
export const setCsrfToken = (token: string | null) => {
  csrfToken = token;
};

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;
  const res = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    ...(body === undefined ? {} : { body: isForm ? body : JSON.stringify(body) }),
  });
  const data: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = errorBodySchema.safeParse(data);
    throw new ApiError(
      res.status,
      parsed.success ? parsed.data.error.code : 'HTTP_ERROR',
      parsed.success ? parsed.data.error.message : `Request failed (${String(res.status)})`,
      parsed.success ? (parsed.data.error.requestId ?? null) : null,
    );
  }
  return data as T;
}

export const get = <T>(path: string) => api<T>('GET', path);

/** What to show people for a failed request: the server's message for 4xx, a ref for 5xx. */
export function errorText(error: unknown, fallback = 'Something went wrong.'): string {
  if (error instanceof ApiError) {
    if (error.status >= 500)
      return error.requestId
        ? `Something went wrong · ref ${error.requestId.slice(0, 8)}`
        : fallback;
    return error.message;
  }
  if (error instanceof TypeError) return 'Could not reach the server. Check your connection.';
  return fallback;
}
