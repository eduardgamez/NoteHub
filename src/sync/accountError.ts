import { t } from '../i18n';

/** Supabase answers in English; the user reads what went wrong in the language of the app. */
export function accountError(error: unknown): string {
  const { code, name, status, message = '' } = (error ?? {}) as { code?: string; name?: string; status?: number; message?: string };
  if (!navigator.onLine || name === 'AuthRetryableFetchError' || /failed to fetch|load failed|network/i.test(message)) return t('No hay conexión con el servidor. Comprueba internet e inténtalo de nuevo.');
  switch (code) {
    case 'same_password': return t('La contraseña nueva tiene que ser distinta de la actual.');
    case 'weak_password': return t('Esa contraseña es demasiado débil. Usa una más larga, con letras, números y símbolos.');
    case 'invalid_credentials': return t('El correo o la contraseña no son correctos.');
    case 'email_not_confirmed': return t('Falta confirmar tu correo. Entra con un correo para confirmarlo.');
    case 'otp_expired': return t('El enlace o el código no es válido o ha caducado. Pide otro correo.');
    case 'link_incomplete': return t('El enlace está incompleto. Copia el enlace entero del correo.');
    case 'link_foreign': return t('Ese enlace no es de inicio de sesión de NoteHub.');
    case 'email_address_invalid': case 'email_address_not_authorized': return t('No se puede enviar un correo a esa dirección. Revisa que esté bien escrita.');
    case 'over_email_send_rate_limit': case 'over_request_rate_limit': return t('Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.');
    case 'signup_disabled': case 'otp_disabled': case 'user_not_found': return t('No hay ninguna cuenta con ese correo.');
    case 'user_banned': return t('Esta cuenta está bloqueada.');
    case 'reauthentication_needed': case 'reauthentication_not_valid': case 'session_not_found': case 'session_expired': case 'refresh_token_not_found': case 'refresh_token_already_used': return t('Tu sesión ha caducado. Cierra sesión y vuelve a entrar.');
  }
  // Older servers send no code.
  if (name === 'AuthSessionMissingError') return t('Tu sesión ha caducado. Cierra sesión y vuelve a entrar.');
  if (status === 429) return t('Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.');
  if (/different from the old password/i.test(message)) return t('La contraseña nueva tiene que ser distinta de la actual.');
  if (/invalid login credentials/i.test(message)) return t('El correo o la contraseña no son correctos.');
  return t('No se ha podido completar. Inténtalo de nuevo dentro de un momento.');
}
