import { t } from '../i18n';
import { useEffect, useState } from 'react';
import { isNativeIOS, nativeBridge } from './bridge';

export function NativeSettings({ onServerChange }: { onServerChange?: () => void }) {
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState('');
  const [origin, setOrigin] = useState(() => localStorage.getItem('notehub-api-origin') ?? import.meta.env.VITE_API_ORIGIN ?? '');
  useEffect(() => {
    if (!isNativeIOS()) return;
    // Notifications are always on in NoteHub; this only reflects the iPhone setting, which is the one switch.
    const check = () => { if (!document.hidden) void nativeBridge.permission({ request: false }).then((result) => setEnabled(result.enabled)).catch(() => {}); };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  const native = isNativeIOS();
  return <>
    {native && <section className="settings-section column"><div className="settings-copy"><div><h2>{t('Notificaciones del iPhone')}</h2><p>{t('Los avisos se programan en este iPhone y funcionan con NoteHub cerrado. Los recordatorios sin hora avisan a las 9:00. Abre la app para recoger cambios de otros dispositivos y renovar los siguientes avisos.')}</p></div></div>
      {enabled ? <p role="status">{t('Notificaciones activadas.')}</p> : <div><p role="status">{t('Las notificaciones están desactivadas en Ajustes del iPhone. NoteHub no puede avisarte hasta que las actives allí.')}</p><button className="secondary-button" onClick={() => { void nativeBridge.openSettings().catch(() => {}); }}>{t('Abrir Ajustes del iPhone')}</button></div>}
    </section>}
    <section className="settings-section column"><div className="settings-copy"><div><h2>{t('Servidor de IA')}</h2>{!native && <p>{t('Conecta la web con tu servidor de IA mediante una dirección HTTPS.')}</p>}</div></div>
      {/* Marked so that password managers do not take it for the user name of the sign-in form above. */}
      <form className="provider-key-form" autoComplete="off" onSubmit={(event) => { event.preventDefault(); try { const url = new URL(origin); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); localStorage.setItem('notehub-api-origin', url.origin); onServerChange?.(); setMessage(t('Dirección guardada. Usa HTTPS fuera de tu red local.')); } catch { setMessage(t('Introduce una dirección http o https válida.')); } }}><div><input id="native-api-origin" aria-label={t('Servidor de IA')} type="url" autoComplete="off" data-1p-ignore data-lpignore="true" value={origin} onChange={(event) => setOrigin(event.target.value)} placeholder="https://tu-servidor" required /><button className="secondary-button">{t('Guardar')}</button></div><small>{t('Usa una dirección HTTPS accesible desde tus dispositivos. localhost se refiere al dispositivo donde abres NoteHub.')}</small></form>{message && <p role="status">{message}</p>}
    </section>
  </>;
}
