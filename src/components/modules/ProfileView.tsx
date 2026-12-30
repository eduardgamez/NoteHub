import { useGymOn } from '../../gym/section';
import { t } from '../../i18n';
import { useState } from 'react';
import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { useNarrow } from '../../lib/responsive';
import { PageHeader } from '../PageHeader';
import { profileQuestions } from '../../ai/personalProfile';
import { useWorkspace } from '../../store/useWorkspace';

function fitText(element: HTMLTextAreaElement, minHeight = 24) {
  element.style.height = '0px';
  element.style.height = `${Math.max(minHeight, element.scrollHeight + 2)}px`;
}

function maskText(value: string) { return value.replace(/[^\n]/g, '•'); }

export function ProfileView() {
  const profile = useWorkspace((state) => state.personalProfile);
  const setProfileField = useWorkspace((state) => state.setProfileField);
  const narrow = useNarrow();
  const [isMasked, setIsMasked] = useState(true);

  function toggleMask() {
    const focused = document.activeElement;
    if (focused instanceof HTMLTextAreaElement && focused.closest('.profile-document')) focused.blur();
    setIsMasked((current) => !current);
  }

  const gymOn = useGymOn();
  return <main className="page profile-view">
    <div className="page-column profile-document">
      <PageHeader title={t('Memoria')} onBack={narrow ? () => navigate('settings') : undefined}><button type="button" className="round-button" aria-label={isMasked ? t('Mostrar memoria personal') : t('Ocultar memoria personal')} title={isMasked ? t('Mostrar memoria') : t('Ocultar memoria')} aria-pressed={!isMasked} onClick={toggleMask}>{isMasked ? <EyeOff size={21} /> : <Eye size={21} />}</button></PageHeader><p className="page-intro">{t('Lo que la IA sabe de ti y tiene en cuenta al contestar. La va completando ella, y puedes escribir aquí lo que quieras.')}</p>
      <div className="profile-questions">{profileQuestions.map(({ field, label: name }) => ({ field, label: field === 'topics' && !gymOn ? t('Objetivos') : t(name) })).map(({ field, label }) => <details key={field} className="profile-prompt" open onToggle={(event) => { if (event.currentTarget.open && !isMasked) { const input = event.currentTarget.querySelector('textarea'); if (input) { fitText(input); input.focus(); } } }}><summary><span>{label}</span><ChevronDown size={15} /></summary>{isMasked ? <div className="profile-masked profile-masked-field" aria-hidden="true">{maskText(profile.answers[field] ?? '')}</div> : <textarea key={`${field}:${profile.answers[field] ?? ''}`} ref={(element) => { if (element && element.closest('details')?.open) fitText(element); }} rows={1} aria-label={label} defaultValue={profile.answers[field] ?? ''} onInput={(event) => fitText(event.currentTarget)} onBlur={(event) => { const value = event.target.value.trim(); if (value !== (profile.answers[field] ?? '')) setProfileField(field, value); }} />}</details>)}</div>
      {isMasked ? <div className="profile-free-space profile-masked" aria-label={t('Contenido oculto')}>{profile.notes ? maskText(profile.notes) : <span className="profile-empty-placeholder">{t('Más información...')}</span>}</div> : <textarea className="profile-free-space" key={`notes:${profile.notes}`} ref={(element) => { if (element) fitText(element, 420); }} aria-label={t('Memoria libre')} placeholder={t('Más información...')} defaultValue={profile.notes} onInput={(event) => fitText(event.currentTarget, 420)} onBlur={(event) => { const value = event.target.value.trim(); if (value !== profile.notes) setProfileField('notes', value); }} />}
    </div>
  </main>;
}
