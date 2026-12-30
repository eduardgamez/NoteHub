import { SlidingSet } from '../SlidingSet';
import { chooseLanguage, language, t } from '../../i18n';
import { keepPlace, keptPlace } from '../../lib/keptPlace';
import { WorkoutTransfer } from './WorkoutTransfer';
import { WorkspaceBackups } from './WorkspaceBackups';
import { apiUrl, isNativeIOS } from '../../native/bridge';
import { NativeSettings } from '../../native/NativeSettings';
import { useEffect, useRef, useState } from 'react';
import { saveWorkspace } from '../../lib/storage';
import { useWorkspace, workspaceDataFrom } from '../../store/useWorkspace';
import { navigate, tabBehind } from '../../lib/navigate';
import { setGymOn, useGymOn } from '../../gym/section';
import { useNarrow } from '../../lib/responsive';
import { PageHeader } from '../PageHeader';
import { Brain, Check, ChevronRight, Laptop, Moon, RefreshCw, Save, Server, Sun, Trash2 } from 'lucide-react';
import { beginCodexLogin, getActiveProvider, getClaudePairingCode, getCodexLoginStatus, getProviderStatus, isSubscriptionProvider, setActiveProvider, type CodexLoginState, type ProviderId, type ProviderStatus } from '../../ai/provider';
import { hasProviderKey, removeProviderKey, saveProviderKey } from '../../ai/keyVault';
import { useTheme } from '../../hooks/useTheme';
import { cloudSync, type CloudSyncStatus } from '../../sync/cloudSync';
import { getAIPermissions, saveAIPermissions, type AIPermissions } from '../../ai/permissions';

const windowsInstaller = 'https://eduardgamez.github.io/NoteHub/conectar-claude.cmd';
const providers: Array<{ id: ProviderId; name: string }> = [
  { id: 'codex', name: 'Codex (ChatGPT)' }, { id: 'claude', name: t('Claude (con tu ordenador)') }, { id: 'openai', name: 'OpenAI' }, { id: 'anthropic', name: 'Anthropic' }, { id: 'gemini', name: 'Google Gemini' },
];

const creatorEmail = 'eduardgamez60@gmail.com';

export function SettingsView() {
  const { theme, followsSystem, chooseTheme, useSystemTheme } = useTheme();
  const [active, setActive] = useState<ProviderId>(getActiveProvider());
  const narrow = useNarrow();
  const page = useRef<HTMLElement>(null);
  useEffect(() => { if (keptPlace?.scroll) { page.current!.scrollTop = keptPlace.scroll; keptPlace.scroll = 0; } }, []);
  const gymOn = useGymOn();
  const native = isNativeIOS();
  let remoteAI = native;
  try { const origin = new URL(apiUrl('/api/health'), window.location.href); remoteAI = !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname); } catch { remoteAI = true; }
  const [serverRevision, setServerRevision] = useState(0);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [localKeys, setLocalKeys] = useState<Record<ProviderId, boolean>>({ openai: false, anthropic: false, gemini: false, codex: false, claude: false });
  const [keyDraft, setKeyDraft] = useState('');
  const [keyMessage, setKeyMessage] = useState('');
  const [checking, setChecking] = useState(true);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>({ configured: cloudSync.configured, connected: false });
  const [email, setEmail] = useState('');
  const [emailProof, setEmailProof] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [passwordMode, setPasswordMode] = useState(true);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncPassword, setSyncPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [syncMessage, setSyncMessage] = useState('');
  const [permissions, setPermissions] = useState<AIPermissions>(getAIPermissions);
  const [codexLogin, setCodexLogin] = useState<CodexLoginState>({ status: 'idle' });
  const [pairing, setPairing] = useState<{ code?: string; minutes?: number; error?: string } | null>(null);
  const subscription = isSubscriptionProvider(active) ? active : null;
  const product = active === 'claude' ? { cli: 'Claude Code', account: 'Claude', installed: status?.claudeInstalled, docs: 'https://code.claude.com/docs' } : { cli: 'Codex', account: 'ChatGPT', installed: status?.codexInstalled, docs: 'https://learn.chatgpt.com/docs/codex/cli' };
  useEffect(() => {
    void Promise.all(providers.map(async ({ id }) => [id, isSubscriptionProvider(id) ? false : await hasProviderKey(id)] as const)).then((entries) => setLocalKeys(Object.fromEntries(entries) as Record<ProviderId, boolean>));
    void cloudSync.status().then(setSyncStatus);
  }, []);

  useEffect(() => {
    let current = true;
    void getProviderStatus(active).then((result) => {
      if (current) { setStatus(result); setChecking(false); }
    });
    return () => { current = false; };
  }, [active, serverRevision]);

  // The computer can wake up, or the server restart, while Settings is open.
  useEffect(() => {
    if (active !== 'claude' || checking || status?.claude && !pairing) return;
    const timer = setInterval(() => void getProviderStatus('claude').then((result) => { if (result) setStatus(result); }), 5000);
    return () => clearInterval(timer);
  }, [active, checking, status?.claude, pairing]);

  useEffect(() => {
    if (codexLogin.status !== 'pending') return;
    const timer = setInterval(() => {
      void getCodexLoginStatus().then((result) => {
        setCodexLogin(result);
        if (result.status === 'complete') void getProviderStatus(active).then(setStatus);
      }).catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [codexLogin.status, active]);

  async function signOut() {
    setSyncMessage('');
    try {
      await cloudSync.signOut();
      setSyncStatus({ configured: true, connected: false });
      setSyncPassword(''); setPasswordConfirm(''); setEmailProof(''); setCodeSent(false);
      setSyncMessage(t('Sesión cerrada en este dispositivo.'));
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : t('No se ha podido cerrar la sesión.')); }
  }
  function choose(id: ProviderId) { setActiveProvider(id); setActive(id); setChecking(true); setKeyDraft(''); setKeyMessage(''); setCodexLogin({ status: 'idle' }); setPairing(null); }
  async function pairWindows() {
    try { setPairing(await getClaudePairingCode()); }
    catch (error) { setPairing({ error: error instanceof Error ? error.message : t('No se ha podido crear el código. Vuelve a intentarlo.') }); }
  }
  async function saveKey(event: React.FormEvent) {
    event.preventDefault(); setKeyMessage('');
    try {
      await saveProviderKey(active, keyDraft);
      setLocalKeys((current) => ({ ...current, [active]: true }));
      setKeyDraft(''); setKeyMessage(t('Clave cifrada y guardada en este dispositivo.'));
    } catch (error) { setKeyMessage(error instanceof Error ? error.message : t('No se ha podido guardar la clave.')); }
  }
  async function removeKey() {
    await removeProviderKey(active);
    setLocalKeys((current) => ({ ...current, [active]: false }));
    setKeyDraft(''); setKeyMessage(t('Clave eliminada de este dispositivo.'));
  }
  async function connectCodex() {
    try { setCodexLogin(await beginCodexLogin()); }
    catch (error) { setCodexLogin({ status: 'failed', message: error instanceof Error ? error.message : t('No se ha podido conectar la cuenta.') }); }
  }
  function togglePermission(key: keyof AIPermissions) { const next = { ...permissions, [key]: !permissions[key] }; setPermissions(next); saveAIPermissions(next); }
  async function connect(event: React.FormEvent) {
    event.preventDefault(); if (syncBusy) return; setSyncBusy(true); setSyncMessage('');
    try { await cloudSync.sendEmailCode(email); setCodeSent(true); setSyncMessage(t('Copia el enlace del correo y pégalo aquí sin abrirlo. Si el correo trae un código, también vale.')); } catch (error) { setSyncMessage(error instanceof Error ? error.message : t('No se ha podido enviar el correo.')); }
    finally { setSyncBusy(false); }
  }
  async function verifyEmail(event: React.FormEvent) {
    event.preventDefault(); if (syncBusy) return; setSyncBusy(true); setSyncMessage('');
    try {
      if (/^https?:\/\//i.test(emailProof.trim())) await cloudSync.verifyEmailLink(emailProof);
      else await cloudSync.verifyEmailCode(email, emailProof.trim());
      window.location.reload();
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : t('No se ha podido comprobar el correo.')); }
    finally { setSyncBusy(false); }
  }
  async function saveSyncPassword(event: React.FormEvent) {
    event.preventDefault(); setSyncMessage('');
    if (syncPassword !== passwordConfirm) { setSyncMessage(t('Las contraseñas no coinciden.')); return; }
    try {
      await cloudSync.setPassword(syncPassword);
      setSyncPassword(''); setPasswordConfirm('');
      setSyncMessage(t('Contraseña guardada. Ya puedes entrar con ella en tus otros dispositivos.'));
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : t('No se ha podido guardar la contraseña.')); }
  }
  async function signInWithPassword(event: React.FormEvent) {
    event.preventDefault(); if (syncBusy) return; setSyncBusy(true); setSyncMessage('');
    try { await cloudSync.signInWithPassword(email, syncPassword); window.location.reload(); }
    catch (error) { setSyncMessage(error instanceof Error ? error.message : t('No se ha podido entrar.')); }
    finally { setSyncBusy(false); }
  }

  return <main className="page settings-view" ref={page}><div className="page-column"><PageHeader title={t('Ajustes')} onBack={narrow ? () => navigate(tabBehind()) : undefined} />
    {narrow && <button type="button" className="settings-link" onClick={() => navigate('profile')}><Brain size={20} /><span><strong>{t('Memoria')}</strong><small>{t('Lo que la IA sabe de ti')}</small></span><ChevronRight size={19} /></button>}
    <section className="settings-section"><div className="settings-copy"><div><h2>{t('Apariencia')}</h2></div></div><SlidingSet className="theme-setting"><button className={followsSystem ? 'active' : ''} onClick={useSystemTheme}><Laptop size={15} /> {t('Sistema')}</button><button className={!followsSystem && theme === 'light' ? 'active' : ''} onClick={() => chooseTheme('light')}><Sun size={15} /> {t('Claro')}</button><button className={!followsSystem && theme === 'dark' ? 'active' : ''} onClick={() => chooseTheme('dark')}><Moon size={15} /> {t('Oscuro')}</button></SlidingSet></section>
    <section className="settings-section"><div className="settings-copy"><div><h2>{t('Idioma')}</h2></div></div><SlidingSet className="theme-setting" role="group" aria-label={t('Idioma')}>{([['es', 'Español'], ['en', 'English']] as const).map(([id, name]) => <button type="button" key={id} lang={id} className={language === id ? 'active' : ''} aria-pressed={language === id} onClick={() => { if (id !== language) keepPlace({ view: 'settings', tab: tabBehind(), scroll: page.current?.scrollTop ?? 0 }); void chooseLanguage(id, () => saveWorkspace(workspaceDataFrom(useWorkspace.getState()))); }}>{name}</button>)}</SlidingSet></section>
    <section className="settings-section column"><div className="settings-copy"><div><h2>{t('Proveedor de IA')}</h2><p>{t('Usa tu suscripción de ChatGPT o Claude, u otro proveedor con una clave.')}</p></div></div><div className="provider-list">{providers.map((provider) => <button className={active === provider.id ? 'active' : ''} onClick={() => choose(provider.id)} key={provider.id}><span className="provider-logo">{provider.name[0]}</span><span><strong>{provider.name}</strong><small>{isSubscriptionProvider(provider.id) ? active !== provider.id ? provider.id === 'claude' ? t('Suscripción de Claude') : t('Cuenta de ChatGPT') : checking ? t('Comprobando servidor…') : status?.[provider.id] ? t`${product.account} conectado` : remoteAI ? provider.id === 'claude' ? !status ? t('Sin conexión con el servidor') : status.claudeProblem ? t('Tu ordenador no está disponible') : t('Inicia sesión en NoteHub') : t('Configura tu servidor') : product.installed ? t`Conecta tu cuenta de ${product.account}` : t`Instala antes ${product.cli}` : localKeys[provider.id] ? t('Guardado en este dispositivo') : status?.[provider.id] ? t('Configurado en el servidor') : t('Sin configurar')}</small></span><i className={localKeys[provider.id] || (!isSubscriptionProvider(provider.id) || active === provider.id) && status?.[provider.id] ? 'connected' : ''}>{active === provider.id ? <Check size={14} /> : checking ? <RefreshCw size={13} /> : null}</i></button>)}</div>
      {subscription && <div className="codex-sign-in">
        <p>{active === 'claude' ? checking ? t('Comprobando Claude…') : status?.claude ? t('Claude Code responde desde tu ordenador con tu suscripción. Funciona siempre que el ordenador esté encendido y con conexión.') : !status ? t('No se ha podido conectar con el servidor de IA. Se vuelve a intentar solo.') : t(status.claudeProblem ?? 'Inicia sesión en NoteHub con la cuenta autorizada para usar Claude a través de tu ordenador.') : remoteAI ? checking ? t`Comprobando ${product.cli} en tu servidor…` : status?.[subscription] ? t`${product.account} está conectado en tu servidor de IA.` : t`Inicia sesión en NoteHub con la cuenta autorizada y conecta ${product.account} en el servidor.` : checking ? t`Comprobando ${product.cli}…` : status?.[subscription] ? t`Tu cuenta de ${product.account} está conectada a ${product.cli} en este ordenador.` : product.installed ? t`Conecta tu cuenta de ${product.account} para usar ${product.cli} sin clave API.` : <>{t('Instala')} <a href={product.docs} target="_blank" rel="noopener noreferrer">{product.cli}</a> {t('en este ordenador y vuelve a abrir Ajustes.')}</>}</p>
        {active === 'claude' && status?.claudeCanPair && (pairing?.code ? <p>{t('En el ordenador con Windows, descarga y abre')} <a href={windowsInstaller} target="_blank" rel="noopener noreferrer">{t('el instalador')}</a> {t('y escribe este código:')} <strong>{pairing.code}</strong>. {t`Caduca en ${pairing.minutes ?? 10} minutos.`} {t('Si Windows avisa de que no lo conoce, pulsa «Más información» y «Ejecutar de todas formas».')}</p>
          : <button className="secondary-button" type="button" onClick={() => void pairWindows()}>{t('Conectar un ordenador con Windows')}</button>)}
        {active === 'claude' && pairing?.error && <p>{pairing.error}</p>}
        {active === 'codex' && !remoteAI && !checking && product.installed && codexLogin.status !== 'pending' && <button className="secondary-button" type="button" onClick={() => void connectCodex()}>{status?.[subscription] ? t('Cambiar cuenta') : t`Conectar ${product.account}`}</button>}
        {codexLogin.status === 'pending' && (codexLogin.userCode && codexLogin.verificationUrl ? <p>{t('Abre')} <a href={codexLogin.verificationUrl} target="_blank" rel="noopener noreferrer">{product.account}</a> {t('e introduce este código:')} <strong>{codexLogin.userCode}</strong></p> : <p>{t('Termina el inicio de sesión en el navegador')}{codexLogin.verificationUrl && <> (<a href={codexLogin.verificationUrl} target="_blank" rel="noopener noreferrer">{t('abrir enlace')}</a>)</>}.</p>)}
        {codexLogin.status === 'complete' && <p>{t('Cuenta conectada.')}</p>}
        {codexLogin.status === 'failed' && <p>{codexLogin.message}</p>}
        <small>{active === 'claude' ? t('NoteHub no ve ni guarda tu cuenta de Claude: la sesión se inicia en Claude Code, en el ordenador.') : t('La conexión pertenece a este ordenador. Cada persona conecta su propia cuenta en su instalación de NoteHub.')}</small>
      </div>}
      {!subscription && <form className="provider-key-form" onSubmit={saveKey}><label htmlFor="provider-api-key">{t('Clave de')} {providers.find((provider) => provider.id === active)?.name}</label><div><input id="provider-api-key" aria-label={t`Clave de ${providers.find((provider) => provider.id === active)?.name}`} type="password" autoComplete="off" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} placeholder={localKeys[active] ? t('Clave guardada. Escribe otra para cambiarla') : t('Pega tu clave')} /><button className="primary-button" type="submit" disabled={!keyDraft.trim()}><Save size={13} /> {t('Guardar clave')}</button>{localKeys[active] && <button className="secondary-button danger" type="button" onClick={() => void removeKey()}><Trash2 size={13} /> {t('Quitar')}</button>}</div><small>{t('Se guarda cifrada solo en este dispositivo. Se envía a tu servidor por HTTPS al usar la IA y nunca se sincroniza.')}</small>{keyMessage && <p>{keyMessage}</p>}</form>}
    </section>
    <section className="settings-section column"><div className="settings-copy"><div><h2>{t('Qué puede leer la IA')}</h2><p>{t('Los cambios siempre te los propone antes.')}</p></div></div><div className="permission-grid">{([
      ['readCurrentFile', t('La nota abierta')], ['searchFiles', t('El resto de notas')], ['readProjectContext', t('La memoria de los proyectos')], ['inspectCalendar', t('Calendario y recordatorios')], ...(gymOn ? [['inspectGym', t('Gimnasio')]] : []),
    ] as Array<[keyof AIPermissions, string]>).map(([key, label]) => <label key={key}><span>{label}</span><button className={permissions[key] ? 'enabled' : ''} onClick={() => togglePermission(key)} aria-label={label} aria-pressed={permissions[key]}><i /></button></label>)}</div></section>
    <section className="settings-section column"><div className="permission-grid"><label><span className="settings-switch"><strong>{t('Gimnasio')}</strong><small>{t('Si lo desactivas, se oculta la sección de gimnasio. Tus entrenamientos se conservan.')}</small></span><button type="button" className={gymOn ? 'enabled' : ''} aria-label={t('Mostrar el gimnasio')} aria-pressed={gymOn} onClick={() => setGymOn(!gymOn)}><i /></button></label></div>{gymOn && <WorkoutTransfer />}</section>
    <WorkspaceBackups /><NativeSettings onServerChange={() => { setChecking(true); setServerRevision((revision) => revision + 1); }} />
    <section className="settings-section sync-settings"><div className="settings-copy"><div><h2>{t('Sincronización')}</h2><p>{syncStatus.connected ? <>{t('Has entrado como')} <strong>{syncStatus.email}</strong>. {t('Los cambios se sincronizan al momento; sin conexión, se guardan y se envían después.')}</> : syncStatus.configured ? t('Entra con el mismo correo en todos tus dispositivos.') : t('Tus datos están solo en este dispositivo.')}</p></div></div>
      {syncStatus.connected ? <form onSubmit={saveSyncPassword}>
        <input type="password" autoComplete="new-password" minLength={12} required value={syncPassword} onChange={(event) => setSyncPassword(event.target.value)} placeholder={t('Contraseña nueva')} aria-label={t('Contraseña nueva')} />
        <input type="password" autoComplete="new-password" minLength={12} required value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} placeholder={t('Repite la contraseña')} aria-label={t('Repite la contraseña')} />
        <button className="primary-button" type="submit">{t('Guardar contraseña')}</button>
        <button className="secondary-button" type="button" onClick={() => void signOut()}>{t('Cerrar sesión')}</button>
        {syncMessage && <small>{syncMessage}</small>}
      </form> : syncStatus.configured ? <form onSubmit={passwordMode ? signInWithPassword : codeSent ? verifyEmail : connect}>
        <input type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={(event) => { setEmail(event.target.value); setCodeSent(false); }} placeholder="tu@correo.com" aria-label={t('Correo')} />
        {passwordMode ? <input type="password" autoComplete="current-password" required value={syncPassword} onChange={(event) => setSyncPassword(event.target.value)} placeholder={t('Contraseña')} aria-label={t('Contraseña')} /> : codeSent ? <input type="text" autoComplete="one-time-code" required value={emailProof} onChange={(event) => setEmailProof(event.target.value)} placeholder={t('Pega el enlace o el código')} aria-label={t('Enlace o código')} /> : null}
        <button className="primary-button" type="submit" disabled={syncBusy}>{syncBusy ? t('Conectando…') : passwordMode ? t('Entrar') : codeSent ? t('Comprobar') : t('Enviar correo')}</button>
        <button className="secondary-button" type="button" disabled={syncBusy} onClick={() => { setPasswordMode(!passwordMode); setCodeSent(false); setSyncMessage(''); }}>{passwordMode ? t('Entrar con un correo') : t('Usar contraseña')}</button>
        {syncMessage && <small>{syncMessage}</small>}
      </form> : <div className="status-chip"><Server size={14} /> {t('Solo en este dispositivo')}</div>}
    </section>
    <section className="settings-section"><div className="settings-copy"><div><h2>{t('Contactar con el creador')}</h2><p>{t('¿Dudas, fallos o ideas? Escríbeme a')} <a href={`mailto:${creatorEmail}?subject=NoteHub`}>{creatorEmail}</a></p></div></div></section>
  </div></main>;
}
