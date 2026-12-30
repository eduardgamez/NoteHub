import { AssistantSettings } from './AssistantSettings';
import { WorkspaceBackups } from './WorkspaceBackups';
import { apiUrl, isNativeIOS } from '../../native/bridge';
import { NativeSettings } from '../../native/NativeSettings';
import { useEffect, useState } from 'react';
import { navigate } from '../../lib/navigate';
import { useNarrow } from '../../lib/responsive';
import { PageHeader } from '../PageHeader';
import { Brain, Check, ChevronRight, Cloud, KeyRound, Laptop, Moon, RefreshCw, Save, Server, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import { beginCodexLogin, getActiveProvider, getCodexLoginStatus, getProviderStatus, isSubscriptionProvider, setActiveProvider, type CodexLoginState, type ProviderId, type ProviderStatus } from '../../ai/provider';
import { hasProviderKey, removeProviderKey, saveProviderKey } from '../../ai/keyVault';
import { useTheme } from '../../hooks/useTheme';
import { cloudSync, type CloudSyncStatus } from '../../sync/cloudSync';
import { getAIPermissions, saveAIPermissions, type AIPermissions } from '../../ai/permissions';

const providers: Array<{ id: ProviderId; name: string }> = [
  { id: 'codex', name: 'Codex (ChatGPT)' }, { id: 'claude', name: 'Claude (con tu Mac)' }, { id: 'openai', name: 'OpenAI' }, { id: 'anthropic', name: 'Anthropic' }, { id: 'gemini', name: 'Google Gemini' },
];

export function SettingsView() {
  const { theme, followsSystem, chooseTheme, useSystemTheme } = useTheme();
  const [active, setActive] = useState<ProviderId>(getActiveProvider());
  const narrow = useNarrow();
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
      setSyncMessage('Sesión cerrada en este dispositivo.');
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'No se ha podido cerrar la sesión.'); }
  }
  function choose(id: ProviderId) { setActiveProvider(id); setActive(id); setChecking(true); setKeyDraft(''); setKeyMessage(''); setCodexLogin({ status: 'idle' }); }
  async function saveKey(event: React.FormEvent) {
    event.preventDefault(); setKeyMessage('');
    try {
      await saveProviderKey(active, keyDraft);
      setLocalKeys((current) => ({ ...current, [active]: true }));
      setKeyDraft(''); setKeyMessage('Clave cifrada y guardada en este dispositivo.');
    } catch (error) { setKeyMessage(error instanceof Error ? error.message : 'No se ha podido guardar la clave.'); }
  }
  async function removeKey() {
    await removeProviderKey(active);
    setLocalKeys((current) => ({ ...current, [active]: false }));
    setKeyDraft(''); setKeyMessage('Clave eliminada de este dispositivo.');
  }
  async function connectCodex() {
    try { setCodexLogin(await beginCodexLogin()); }
    catch (error) { setCodexLogin({ status: 'failed', message: error instanceof Error ? error.message : 'No se ha podido conectar la cuenta.' }); }
  }
  function togglePermission(key: keyof AIPermissions) { const next = { ...permissions, [key]: !permissions[key] }; setPermissions(next); saveAIPermissions(next); }
  async function connect(event: React.FormEvent) {
    event.preventDefault(); if (syncBusy) return; setSyncBusy(true); setSyncMessage('');
    try { await cloudSync.sendEmailCode(email); setCodeSent(true); setSyncMessage('Copia el enlace del correo y pégalo aquí sin abrirlo. Si el correo trae un código, también vale.'); } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'No se ha podido enviar el correo.'); }
    finally { setSyncBusy(false); }
  }
  async function verifyEmail(event: React.FormEvent) {
    event.preventDefault(); if (syncBusy) return; setSyncBusy(true); setSyncMessage('');
    try {
      if (/^https?:\/\//i.test(emailProof.trim())) await cloudSync.verifyEmailLink(emailProof);
      else await cloudSync.verifyEmailCode(email, emailProof.trim());
      window.location.reload();
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'No se ha podido comprobar el correo.'); }
    finally { setSyncBusy(false); }
  }
  async function saveSyncPassword(event: React.FormEvent) {
    event.preventDefault(); setSyncMessage('');
    if (syncPassword !== passwordConfirm) { setSyncMessage('Las contraseñas no coinciden.'); return; }
    try {
      await cloudSync.setPassword(syncPassword);
      setSyncPassword(''); setPasswordConfirm('');
      setSyncMessage('Contraseña guardada. Ya puedes entrar con ella en tus otros dispositivos.');
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'No se ha podido guardar la contraseña.'); }
  }
  async function signInWithPassword(event: React.FormEvent) {
    event.preventDefault(); if (syncBusy) return; setSyncBusy(true); setSyncMessage('');
    try { await cloudSync.signInWithPassword(email, syncPassword); window.location.reload(); }
    catch (error) { setSyncMessage(error instanceof Error ? error.message : 'No se ha podido entrar.'); }
    finally { setSyncBusy(false); }
  }

  return <main className="page settings-view"><div className="page-column"><PageHeader title="Ajustes" onBack={narrow ? () => navigate('calendar') : undefined} />
    {narrow && <button type="button" className="settings-link" onClick={() => navigate('profile')}><Brain size={20} /><span><strong>Memoria</strong><small>Lo que la IA sabe de ti</small></span><ChevronRight size={19} /></button>}
    <section className="settings-section"><div className="settings-copy"><div><h2>Apariencia</h2></div></div><div className="theme-setting"><button className={followsSystem ? 'active' : ''} onClick={useSystemTheme}><Laptop size={15} /> Sistema</button><button className={!followsSystem && theme === 'light' ? 'active' : ''} onClick={() => chooseTheme('light')}><Sun size={15} /> Claro</button><button className={!followsSystem && theme === 'dark' ? 'active' : ''} onClick={() => chooseTheme('dark')}><Moon size={15} /> Oscuro</button></div></section>
    <section className="settings-section column"><div className="settings-copy"><div><h2>Proveedor de IA</h2><p>Usa tu suscripción de ChatGPT o Claude, u otro proveedor con una clave.</p></div></div><div className="provider-list">{providers.map((provider) => <button className={active === provider.id ? 'active' : ''} onClick={() => choose(provider.id)} key={provider.id}><span className="provider-logo">{provider.name[0]}</span><span><strong>{provider.name}</strong><small>{isSubscriptionProvider(provider.id) ? active !== provider.id ? provider.id === 'claude' ? 'Suscripción de Claude' : 'Cuenta de ChatGPT' : checking ? 'Comprobando servidor…' : status?.[provider.id] ? `${product.account} conectado` : remoteAI ? provider.id === 'claude' ? 'Tu Mac no está disponible' : 'Configura tu servidor' : product.installed ? `Conecta tu cuenta de ${product.account}` : `Instala antes ${product.cli}` : localKeys[provider.id] ? 'Guardado en este dispositivo' : status?.[provider.id] ? 'Configurado en el servidor' : 'Sin configurar'}</small></span><i className={localKeys[provider.id] || (!isSubscriptionProvider(provider.id) || active === provider.id) && status?.[provider.id] ? 'connected' : ''}>{active === provider.id ? <Check size={14} /> : checking ? <RefreshCw size={13} /> : null}</i></button>)}</div>
      {subscription && <div className="codex-sign-in">
        <p>{active === 'claude' ? checking ? 'Comprobando Claude…' : status?.claude ? 'Claude Code responde desde tu Mac con tu suscripción. Solo funciona mientras el Mac esté encendido y con conexión.' : status?.claudeProblem ?? 'Inicia sesión en NoteHub con la cuenta autorizada para usar Claude a través de tu Mac.' : remoteAI ? checking ? `Comprobando ${product.cli} en tu servidor…` : status?.[subscription] ? `${product.account} está conectado en tu servidor de IA.` : `Inicia sesión en NoteHub con la cuenta autorizada y conecta ${product.account} en el servidor.` : checking ? `Comprobando ${product.cli}…` : status?.[subscription] ? `Tu cuenta de ${product.account} está conectada a ${product.cli} en este ordenador.` : product.installed ? `Conecta tu cuenta de ${product.account} para usar ${product.cli} sin clave API.` : <>Instala <a href={product.docs} target="_blank" rel="noopener noreferrer">{product.cli}</a> en este ordenador y vuelve a abrir Ajustes.</>}</p>
        {active === 'codex' && !remoteAI && !checking && product.installed && codexLogin.status !== 'pending' && <button className="secondary-button" type="button" onClick={() => void connectCodex()}>{status?.[subscription] ? 'Cambiar cuenta' : `Conectar ${product.account}`}</button>}
        {codexLogin.status === 'pending' && (codexLogin.userCode && codexLogin.verificationUrl ? <p>Abre <a href={codexLogin.verificationUrl} target="_blank" rel="noopener noreferrer">{product.account}</a> e introduce este código: <strong>{codexLogin.userCode}</strong></p> : <p>Termina el inicio de sesión en el navegador{codexLogin.verificationUrl && <> (<a href={codexLogin.verificationUrl} target="_blank" rel="noopener noreferrer">abrir enlace</a>)</>}.</p>)}
        {codexLogin.status === 'complete' && <p>Cuenta conectada.</p>}
        {codexLogin.status === 'failed' && <p>{codexLogin.message}</p>}
        <small>{active === 'claude' ? 'NoteHub no ve ni guarda tu cuenta de Claude: la sesión se inicia en Claude Code, en el Mac.' : 'La conexión pertenece a este ordenador. Cada persona conecta su propia cuenta en su instalación de NoteHub.'}</small>
      </div>}
      {!subscription && <form className="provider-key-form" onSubmit={saveKey}><label htmlFor="provider-api-key">Clave de {providers.find((provider) => provider.id === active)?.name}</label><div><input id="provider-api-key" aria-label={`Clave de ${providers.find((provider) => provider.id === active)?.name}`} type="password" autoComplete="off" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} placeholder={localKeys[active] ? 'Clave guardada. Escribe otra para cambiarla' : 'Pega tu clave'} /><button className="primary-button" type="submit" disabled={!keyDraft.trim()}><Save size={13} /> Guardar clave</button>{localKeys[active] && <button className="secondary-button danger" type="button" onClick={() => void removeKey()}><Trash2 size={13} /> Quitar</button>}</div><small>Se guarda cifrada solo en este dispositivo. Se envía a tu servidor por HTTPS al usar la IA y nunca se sincroniza.</small>{keyMessage && <p>{keyMessage}</p>}</form>}
    </section>
    <section className="settings-section column"><div className="settings-copy"><div><h2>Qué puede leer la IA</h2><p>Los cambios siempre te los propone antes.</p></div></div><div className="permission-grid">{([
      ['readCurrentFile', 'La nota abierta'], ['searchFiles', 'El resto de notas'], ['readProjectContext', 'La memoria de los proyectos'], ['inspectCalendar', 'Calendario y recordatorios'], ['inspectGym', 'Gimnasio'],
    ] as Array<[keyof AIPermissions, string]>).map(([key, label]) => <label key={key}><span>{label}</span><button className={permissions[key] ? 'enabled' : ''} onClick={() => togglePermission(key)} aria-label={label} aria-pressed={permissions[key]}><i /></button></label>)}</div></section>
    <AssistantSettings /><WorkspaceBackups /><NativeSettings onServerChange={() => { setChecking(true); setServerRevision((revision) => revision + 1); }} />
    <section className="settings-section sync-settings"><div className="settings-copy"><div><h2>Sincronización</h2><p>{syncStatus.connected ? <>Has entrado como <strong>{syncStatus.email}</strong>. Los cambios se sincronizan al momento; sin conexión, se guardan y se envían después.</> : syncStatus.configured ? 'Entra con el mismo correo en todos tus dispositivos.' : 'Tus datos están solo en este dispositivo.'}</p></div></div>
      {syncStatus.connected ? <form onSubmit={saveSyncPassword}>
        <input type="password" autoComplete="new-password" minLength={12} required value={syncPassword} onChange={(event) => setSyncPassword(event.target.value)} placeholder="Contraseña nueva" aria-label="Contraseña nueva" />
        <input type="password" autoComplete="new-password" minLength={12} required value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} placeholder="Repite la contraseña" aria-label="Repite la contraseña" />
        <button className="primary-button" type="submit">Guardar contraseña</button>
        <button className="secondary-button" type="button" onClick={() => void signOut()}>Cerrar sesión</button>
        {syncMessage && <small>{syncMessage}</small>}
      </form> : syncStatus.configured ? <form onSubmit={passwordMode ? signInWithPassword : codeSent ? verifyEmail : connect}>
        <input type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={(event) => { setEmail(event.target.value); setCodeSent(false); }} placeholder="tu@correo.com" aria-label="Correo" />
        {passwordMode ? <input type="password" autoComplete="current-password" required value={syncPassword} onChange={(event) => setSyncPassword(event.target.value)} placeholder="Contraseña" aria-label="Contraseña" /> : codeSent ? <input type="text" autoComplete="one-time-code" required value={emailProof} onChange={(event) => setEmailProof(event.target.value)} placeholder="Pega el enlace o el código" aria-label="Enlace o código" /> : null}
        <button className="primary-button" type="submit" disabled={syncBusy}>{syncBusy ? 'Conectando…' : passwordMode ? 'Entrar' : codeSent ? 'Comprobar' : 'Enviar correo'}</button>
        <button className="secondary-button" type="button" disabled={syncBusy} onClick={() => { setPasswordMode(!passwordMode); setCodeSent(false); setSyncMessage(''); }}>{passwordMode ? 'Entrar con un correo' : 'Usar contraseña'}</button>
        {syncMessage && <small>{syncMessage}</small>}
      </form> : <div className="status-chip"><Server size={14} /> Solo en este dispositivo</div>}
    </section>
  </div></main>;
}
