import { en, gymEn } from './en';

export type Language = 'es' | 'en';
const STORAGE_KEY = 'notehub-language';

function saved(): Language {
  try { return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'es'; } catch { return 'es'; }
}

/** The interface language. It is fixed while the page lives: changing it reloads the app. */
export const language: Language = saved();
/** British dates keep the 24-hour clock and the day before the month, as in Spanish. */
export const locale = language === 'en' ? 'en-GB' : 'es-ES';
if (typeof document !== 'undefined') document.documentElement.lang = language;

/** `save` stores what is still pending; without it, a change made just before would be lost in the reload. */
export async function chooseLanguage(next: Language, save: () => Promise<void>) {
  if (next === language) return;
  await save();
  localStorage.setItem(STORAGE_KEY, next);
  window.location.reload();
}

/** Looks up a Spanish text, keeping the spaces around it. Unknown texts stay as they are. */
export function translate(text: string, to: Language = language): string {
  if (to === 'es') return text;
  const core = text.trim();
  return Object.hasOwn(en, core) ? text.replace(core, () => en[core]) : text;
}

/** t('Calendario') or t`Abrir ${title}`: interface text, written in Spanish and shown in the chosen language. */
export function t(text: string | TemplateStringsArray, ...values: unknown[]): string {
  if (typeof text === 'string') return translate(text);
  const pattern = translate(text.reduce((all, part, index) => `${all}{${index - 1}}${part}`));
  return pattern.replace(/\{(\d+)\}/g, (_match, index) => String(values[Number(index)]));
}

/** Names of the built-in exercise library, whichever language they were saved in. What the user wrote stays. */
const gymNames = new Map<string, string>();
for (const [spanish, english] of Object.entries(gymEn)) for (const name of [spanish, english]) gymNames.set(name, language === 'en' ? english : spanish);
export const gymText = (value: string) => gymNames.get(value) ?? value;
