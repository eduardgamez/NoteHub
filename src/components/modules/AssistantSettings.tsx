import { t } from '../../i18n';
import { cleanupEveryDays, weeksAhead } from '../../ai/assistantSettings';
import { useWorkspace } from '../../store/useWorkspace';

/** How far ahead repeating events are prepared, and how often the AI offers to delete old ones. */
export function AssistantSettings() {
  const assistant = useWorkspace((state) => state.personalProfile.assistant);
  const update = useWorkspace((state) => state.updateAssistant);
  const weeks = weeksAhead(assistant), days = cleanupEveryDays(assistant);
  return <section className="settings-section"><div><h2>{t('Calendario')}</h2><p>{t('Lo que la IA prepara y lo que te propone borrar.')}</p></div>
    <div className="settings-fields">
      <label>{t('Preparar eventos que se repiten')}<select value={weeks} onChange={(event) => update({ weeksAhead: Number(event.target.value) })}>{[...new Set([1, 2, 3, 4, 8, 12, weeks])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value === 1 ? t('1 semana') : t`${value} semanas`} {t('vista')}</option>)}</select></label>
      <label>{t('Preguntar si borra lo antiguo')}<select value={days} onChange={(event) => update({ cleanupEveryDays: Number(event.target.value) })}>{[...new Set([1, 7, 14, 30, days, 0])].sort((a, b) => (a || 999) - (b || 999)).map((value) => <option key={value} value={value}>{value === 0 ? t('Nunca') : value === 1 ? t('Cada día') : value === 7 ? t('Cada semana') : t`Cada ${value} días`}</option>)}</select></label>
    </div>
  </section>;
}
