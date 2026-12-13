import { AUTH_EXPIRED_EVENT, TOKEN_KEY } from './authStorage.js';

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = window.localStorage.getItem(TOKEN_KEY);
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch('/api' + path, {
    credentials: 'include',
    ...options,
    headers
  });
  const payload = await response.json();
  if (!response.ok) {
    if (
      response.status === 401 &&
      path !== '/auth/login' &&
      path !== '/auth/register'
    ) {
      window.localStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    }
    throw new Error(payload.error || 'The request could not be completed.');
  }
  return payload;
}
