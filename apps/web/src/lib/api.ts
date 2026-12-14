export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_KEY = 'lagos_session_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function clearStoredToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function withAuthQuery(url: string): string {
  const token = getStoredToken();
  if (!token) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}token=${encodeURIComponent(token)}`;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const storedToken = getStoredToken();
  if (storedToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${storedToken}`);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(
      503,
      'API_UNREACHABLE',
      'Não foi possível conectar à API em http://127.0.0.1:4001. Verifique se npm run dev:api está em execução.',
    );
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  let isJson = false;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
      isJson = true;
    } catch {
      isJson = false;
    }
  }

  if (!res.ok) {
    if (!isJson) {
      throw new ApiError(
        res.status,
        'API_PROXY_ERROR',
        `Erro de comunicação com a API em http://127.0.0.1:4001 (HTTP ${res.status}). Verifique se o backend está rodando na porta 4001.`,
      );
    }
    throw new ApiError(
      res.status,
      typeof data.code === 'string' ? data.code : 'API_ERROR',
      typeof data.message === 'string' ? data.message : `Erro HTTP ${res.status}`,
    );
  }

  if (path === '/api/auth/login' && typeof data.token === 'string') {
    setStoredToken(data.token);
  } else if (path === '/api/auth/logout') {
    clearStoredToken();
  }

  return data as T;
}
