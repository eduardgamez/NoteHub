import { t } from '../i18n';
import type { AssistantState, PersonalProfile } from '../types';
import { memoryLines, type UserLineChange } from './memoryReview';

// How far ahead to prepare events and how often to offer the cleanup are ordinary memory lines, which the user can
// read and edit. The memory decides; `assistant` only holds a copy, which older versions of the app still read.
type Setting = 'weeksAhead' | 'cleanupEveryDays';
type Settings = Pick<AssistantState, Setting>;
const settings: Setting[] = ['weeksAhead', 'cleanupEveryDays'];
const starts: Record<Setting, RegExp> = {
  weeksAhead: /^(?:antelación de los eventos que se repiten|repeating events are prepared)\b/i,
  cleanupEveryDays: /^(?:limpieza del calendario|calendar cleanup)\b/i,
};
const words: Record<string, number> = { un: 1, una: 1, uno: 1, one: 1, a: 1, dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4, cinco: 5, five: 5, seis: 6, six: 6 };
const number = `(\\d+|${Object.keys(words).join('|')})`;
const amount = new RegExp(`(?<![\\p{L}\\d])${number}\\s+(?:vez\\s+(?:al|por|a la)\\s+|time\\s+a\\s+)?(días?|days?|semanas?|weeks?|mes(?:es)?|months?)(?!\\p{L})`, 'iu');
const single = /(?<!\p{L})(?:(?:cada|every|once a|una vez al|una vez por|una vez a la)\s+)(día|day|semana|week|mes|month)(?!\p{L})/iu;
const never = /(?<!\p{L})(?:nunca|never|no)(?!\p{L})/iu;

function find(text: string): { value: number; unit: string; match: string } | null {
  const once = single.exec(text);
  if (once) return { value: 1, unit: once[1], match: once[0] };
  const many = amount.exec(text);
  return many ? { value: words[many[1].toLocaleLowerCase()] ?? Number(many[1]), unit: many[2], match: many[0] } : null;
}

function read(setting: Setting, text: string): number | undefined {
  const rest = text.replace(starts[setting], '');
  const found = find(rest);
  if (!found) return setting === 'cleanupEveryDays' && never.test(rest) ? 0 : undefined;
  const days = found.value * (/^(?:día|day)/i.test(found.unit) ? 1 : /^(?:sem|week)/i.test(found.unit) ? 7 : 30);
  if (setting === 'weeksAhead') return Math.min(12, Math.max(1, Math.round(days / 7)));
  return Math.min(365, Math.max(1, days));
}

const phrase = (setting: Setting, value: number) => setting === 'weeksAhead' ? value === 1 ? t('1 semana') : t`${value} semanas`
  : value === 0 ? t('nunca') : value === 1 ? t('cada día') : t`cada ${value} días`;
const write = (setting: Setting, value: number) => setting === 'weeksAhead'
  ? t`Antelación de los eventos que se repiten: ${phrase(setting, value)}.` : t`Limpieza del calendario: ${phrase(setting, value)}.`;

const settingLine = (profile: PersonalProfile, setting: Setting) => memoryLines(profile).find((line) => starts[setting].test(line.text));
/** The review leaves these lines alone; the app writes them. */
export const isSettingLine = (text: string) => settings.some((setting) => starts[setting].test(text));

function withLine(profile: PersonalProfile, setting: Setting, value: number): PersonalProfile {
  const line = settingLine(profile, setting);
  const text = `/${write(setting, value)}/`;
  if (!line) return { ...profile, notes: [profile.notes.trimEnd(), text].filter(Boolean).join('\n') };
  if (!line.ai || read(setting, line.text) === value) return profile;
  const replace = (content: string) => content.split('\n').map((item) => item.trim() === `/${line.text}/` ? text : item).join('\n');
  return line.field === 'notes' ? { ...profile, notes: replace(profile.notes) } : { ...profile, answers: { ...profile.answers, [line.field]: replace(profile.answers[line.field] ?? '') } };
}

/** Copies what the memory says after any edit of its text. Deleting a line goes back to the default. */
export function copySettings(profile: PersonalProfile): PersonalProfile {
  const assistant: AssistantState = { ...profile.assistant };
  for (const setting of settings) {
    const line = settingLine(profile, setting);
    const value = line && read(setting, line.text);
    if (value === undefined) delete assistant[setting]; else assistant[setting] = value;
  }
  return settings.every((setting) => assistant[setting] === profile.assistant?.[setting]) ? profile : { ...profile, assistant };
}

/** Saves in the memory what the user answered in the chat. */
export function saveSettings(profile: PersonalProfile, chosen: Settings): PersonalProfile {
  return copySettings(settings.reduce((next, setting) => chosen[setting] === undefined ? next : withLine(next, setting, chosen[setting]), profile));
}

/**
 * For memories saved or sent by a version that kept these choices outside the memory: a choice without a line gets one,
 * and one changed there since the last time replaces the line.
 */
export function adoptSettings(profile: PersonalProfile, previous?: PersonalProfile): PersonalProfile {
  const chosen: Settings = {};
  for (const setting of settings) {
    const copy = profile.assistant?.[setting];
    if (copy === undefined) continue;
    const line = settingLine(profile, setting);
    const before = previous && settingLine(previous, setting);
    if (!line || before?.text === line.text && previous?.assistant?.[setting] !== copy) chosen[setting] = copy;
  }
  return saveSettings(profile, chosen);
}

/** Lines the user wrote are not rewritten: the change is suggested instead, touching only the amount. */
export function settingSuggestions(profile: PersonalProfile, chosen: Settings): UserLineChange[] {
  return settings.flatMap((setting) => {
    const value = chosen[setting];
    const line = settingLine(profile, setting);
    if (value === undefined || !line || line.ai || read(setting, line.text) === value) return [];
    const head = starts[setting].exec(line.text)![0], rest = line.text.slice(head.length);
    const match = find(rest)?.match ?? never.exec(rest)?.[0];
    const current = match && (['cada ', 'every '].map((every) => every + match).find((text) => setting === 'cleanupEveryDays' && rest.includes(text)) ?? match);
    return [{ field: line.field, line: line.text, value: current ? head + rest.replace(current, phrase(setting, value)) : write(setting, value) }];
  });
}
