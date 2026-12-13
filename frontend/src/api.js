import { TOKEN_KEY } from './authStorage.js';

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
    throw new Error(payload.error || 'The request could not be completed.');
  }
  return payload;
}
