import { useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import { t } from '../../i18n';
import { accountError } from '../../sync/accountError';
import { Fold } from '../Fold';
import { cloudSync, type CloudSyncStatus } from '../../sync/cloudSync';

function PasswordField({ label, value, onChange, autoComplete, minLength }: { label: string; value: string; onChange: (value: string) => void; autoComplete: 'current-password' | 'new-password'; minLength?: number }) {
  const [shown, setShown] = useState(false);
  const action = shown ? t('Ocultar la contraseña') : t('Mostrar la contraseña');
  return <span className="password-field"><input type={shown ? 'text' : 'password'} autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false} minLength={minLength} required value={value} onChange={(event) => onChange(event.target.value)} placeholder={label} aria-label={label} />
    {/* Keeping the focus in the field leaves the keyboard open. */}
    <button type="button" aria-label={action} title={action} aria-pressed={shown} onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()} onClick={() => setShown(!shown)}>{shown ? <Eye size={19} /> : <EyeOff size={19} />}</button></span>;
}

function useOnline() {
  return useSyncExternalStore((changed) => { window.addEventListener('online', changed); window.addEventListener('offline', changed); return () => { window.removeEventListener('online', changed); window.removeEventListener('offline', changed); }; }, () => navigator.onLine);
}

/** Who is signed in on this device, whether it is up to date, and how to sign in or out. */
export function AccountSettings() {
  const [status, setStatus] = useState<CloudSyncStatus | null>(cloudSync.configured ? null : { configured: false, connected: false });
  const [signingIn, setSigningIn] = useState(false);
  const [passwordMode, setPasswordMode] = useState(true);
  const [changing, setChanging] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [emailProof, setEmailProof] = useState('');
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  // The text stays while its place closes.
  const [message, showMessage] = useState({ text: '', open: false });
  const setMessage = (text: string) => showMessage((last) => ({ text: text || last.text, open: Boolean(text) }));
  const activity = useSyncExternalStore(cloudSync.onActivity, cloudSync.activity);
  const online = useOnline();
  useEffect(() => { void cloudSync.status().then(setStatus).catch(() => setStatus({ configured: cloudSync.configured, connected: false })); }, []);

  /** One request at a time, with its error in the user's language. */
  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await action(); } catch (error) { setMessage(accountError(error)); }
    finally { setBusy(false); }
  }
  const signOut = () => run(async () => {
    await cloudSync.signOut();
    setStatus({ configured: true, connected: false });
    setPassword(''); setRepeated(''); setEmailProof(''); setCodeSent(false); setSigningIn(false); setChanging(false);
    setMessage(t('Sesión cerrada en este dispositivo.'));
  });
  function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (password !== repeated) { setMessage(t('Las contraseñas no coinciden.')); return; }
    void run(async () => {
      await cloudSync.setPassword(password);
      setPassword(''); setRepeated(''); setChanging(false);
      setMessage(t('Contraseña guardada. Ya puedes entrar con ella en tus otros dispositivos.'));
    });
  }
  function signIn(event: React.FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (!passwordMode && !codeSent) {
        await cloudSync.sendEmailCode(email); setCodeSent(true);
        setMessage(t('Copia el enlace del correo y pégalo aquí sin abrirlo. Si el correo trae un código, también vale.'));
        return;
      }
      if (passwordMode) await cloudSync.signInWithPassword(email, password);
      else if (/^https?:\/\//i.test(emailProof.trim())) await cloudSync.verifyEmailLink(emailProof);
      else await cloudSync.verifyEmailCode(email, emailProof.trim());
      window.location.reload();
    });
  }

  const sync = !online ? 'waiting' : activity;
  return <section className="settings-section column account-settings"><div className="settings-copy"><div><h2>{t('Cuenta')}</h2>{status && !status.connected && <p>{t('Tus datos están solo en este dispositivo.')} {status.configured ? t('Inicia sesión para tenerlos también en tus otros dispositivos. Lo que ya tienes aquí se añade a tu cuenta.') : t('Esta versión de NoteHub no tiene la sincronización configurada.')}</p>}</div></div>
    {status?.connected && <>
      <div className="account-row"><span className="provider-logo" aria-hidden="true">{(status.email?.[0] ?? 'N').toUpperCase()}</span><span className="account-who"><strong>{status.email ?? t('Sesión iniciada')}</strong><small role="status" className={sync}>{!online ? t('Sin conexión. Los cambios se enviarán después') : activity === 'syncing' ? t('Sincronizando…') : activity === 'synced' ? t('Sesión iniciada y todo sincronizado') : t('Hay cambios pendientes. Se reintenta solo')}</small></span>
        <button className="secondary-button" type="button" disabled={busy} onClick={() => void signOut()}>{t('Cerrar sesión')}</button></div>
      <button type="button" className="account-disclosure" aria-expanded={changing} onClick={() => { setChanging(!changing); setPassword(''); setRepeated(''); setMessage(''); }}>{t('Cambiar contraseña')}<ChevronDown size={18} /></button>
      <Fold open={changing}><form onSubmit={changePassword}>
        {/* Tells password managers which account this is; without it they write the email somewhere else. */}
        <input type="email" autoComplete="username" value={status.email ?? ''} readOnly hidden />
        <PasswordField label={t('Contraseña nueva')} value={password} onChange={setPassword} autoComplete="new-password" minLength={12} />
        <PasswordField label={t('Repite la contraseña')} value={repeated} onChange={setRepeated} autoComplete="new-password" minLength={12} />
        <small>{t('Al menos 12 caracteres.')}</small>
        <button className="primary-button" type="submit" disabled={busy}>{t('Guardar contraseña')}</button>
      </form></Fold>
    </>}
    {status?.configured && !status.connected && (!signingIn ? <button className="primary-button" type="button" onClick={() => { setSigningIn(true); setMessage(''); }}>{t('Iniciar sesión')}</button> : <form onSubmit={signIn}>
      <input type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={(event) => { setEmail(event.target.value); setCodeSent(false); }} placeholder="tu@correo.com" aria-label={t('Correo')} />
      {passwordMode ? <PasswordField label={t('Contraseña')} value={password} onChange={setPassword} autoComplete="current-password" /> : codeSent ? <input type="text" autoComplete="one-time-code" required value={emailProof} onChange={(event) => setEmailProof(event.target.value)} placeholder={t('Pega el enlace o el código')} aria-label={t('Enlace o código')} /> : null}
      <div><button className="primary-button" type="submit" disabled={busy}>{busy ? t('Conectando…') : passwordMode ? t('Entrar') : codeSent ? t('Comprobar') : t('Enviar correo')}</button>
        <button className="secondary-button" type="button" disabled={busy} onClick={() => { setPasswordMode(!passwordMode); setCodeSent(false); setMessage(''); }}>{passwordMode ? t('Entrar con un correo') : t('Usar contraseña')}</button></div>
    </form>)}
    <Fold open={message.open}><p role="status">{message.text}</p></Fold>
  </section>;
}
