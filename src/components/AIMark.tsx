import { t } from '../i18n';

/** The AI's sign: its initials in the interface language. The button around it carries the accessible name. */
export function AIMark({ size }: { size: number }) {
  return <b className="ai-mark" style={{ fontSize: size }} aria-hidden="true">{t('IA')}</b>;
}
