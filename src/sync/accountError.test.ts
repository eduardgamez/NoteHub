import { afterEach, expect, it, vi } from 'vitest';
import { accountError } from './accountError';
afterEach(() => { vi.restoreAllMocks(); });
it('explains account errors in the language of the app, including unknown ones', () => {
  expect(accountError({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' })).toMatch(/^Demasiados intentos/);
  expect(accountError({ code: 'otp_expired', message: 'Token has expired or is invalid' })).toMatch(/caducado/);
  expect(accountError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 })).toMatch(/^No hay conexión/);
  expect(accountError(new Error('Something new from the server'))).toBe('No se ha podido completar. Inténtalo de nuevo dentro de un momento.');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  expect(accountError({ code: 'invalid_credentials' })).toMatch(/^No hay conexión/);
});
