import { describe, expect, it } from 'vitest';
import type { PersonalProfile } from '../types';
import { memoryReviewContext, replaceUserLine } from './memoryReview';
import { adoptSettings, copySettings, isSettingLine, saveSettings, settingSuggestions } from './memorySettings';

const profile = (notes: string, assistant?: PersonalProfile['assistant']): PersonalProfile => ({ answers: {}, notes, updatedAt: 5, assistant });
const read = (text: string) => copySettings(profile(text)).assistant ?? {};

describe('calendar choices kept in the memory', () => {
  it('writes an answer as a memory line, rewrites it and leaves the rest alone', () => {
    const first = saveSettings(profile('Tengo un gato'), { weeksAhead: 3 });
    expect(first.notes).toBe('Tengo un gato\n/Antelación de los eventos que se repiten: 3 semanas./');
    expect(first.assistant).toEqual({ weeksAhead: 3 });
    const next = saveSettings(first, { weeksAhead: 1, cleanupEveryDays: 0 });
    expect(next.notes).toBe('Tengo un gato\n/Antelación de los eventos que se repiten: 1 semana./\n/Limpieza del calendario: nunca./');
    expect(next.assistant).toEqual({ weeksAhead: 1, cleanupEveryDays: 0 });
  });

  it('obeys what the user writes, in either language', () => {
    expect(read('Antelación de los eventos que se repiten: cuatro semanas')).toEqual({ weeksAhead: 4 });
    expect(read('/Repeating events are prepared this far ahead: 2 weeks./')).toEqual({ weeksAhead: 2 });
    for (const [text, days] of [['cada 14 días', 14], ['cada dos semanas', 14], ['una vez al mes', 30], ['cada semana', 7], ['cada día', 1], ['nunca', 0], ['every 10 days', 10]] as const) expect(read(`/Limpieza del calendario: ${text}./`)).toEqual({ cleanupEveryDays: days });
    expect(read('/Limpieza del calendario: ya veremos./')).toEqual({});
    expect(copySettings(profile('Otra cosa', { weeksAhead: 3, askedWeeksAhead: true })).assistant).toEqual({ askedWeeksAhead: true });
  });

  it('moves what was chosen in Settings to the memory, once', () => {
    const moved = adoptSettings(profile('', { weeksAhead: 4, cleanupEveryDays: 30, askedCleanup: true }));
    expect(moved.notes).toBe('/Antelación de los eventos que se repiten: 4 semanas./\n/Limpieza del calendario: cada 30 días./');
    expect(moved.assistant).toEqual({ weeksAhead: 4, cleanupEveryDays: 30, askedCleanup: true });
    expect(adoptSettings(moved)).toEqual(moved);
  });

  it('understands a device that still has the old version', () => {
    const here = saveSettings(profile(''), { weeksAhead: 4 });
    // It sends its copy without the line, changes the choice in its Settings, or edits the memory text.
    expect(adoptSettings({ ...here, notes: 'Nota' }, here).notes).toBe('Nota\n/Antelación de los eventos que se repiten: 4 semanas./');
    expect(adoptSettings({ ...here, assistant: { weeksAhead: 2 } }, here).notes).toContain(': 2 semanas.');
    expect(adoptSettings({ ...here, notes: here.notes.replace('4', '6') }, here).assistant).toEqual({ weeksAhead: 6 });
  });

  it('suggests a surgical change when the user wrote the line', () => {
    const mine = profile('Limpieza del calendario: cada 2 semanas, pero no en agosto');
    expect(saveSettings(mine, { cleanupEveryDays: 30 }).notes).toBe(mine.notes);
    const [change] = settingSuggestions(mine, { cleanupEveryDays: 30 });
    expect(change.value).toBe('Limpieza del calendario: cada 30 días, pero no en agosto');
    expect(copySettings(replaceUserLine(mine, change)!).assistant).toEqual({ cleanupEveryDays: 30 });
  });

  it('keeps the review away from these lines', () => {
    const text = memoryReviewContext(profile('/Limpieza del calendario: nunca./\n/Tiene un gato./'), {}, new Date(), isSettingLine).map((item) => item.content).join('\n');
    expect(text).toContain('[m2] AI: Tiene un gato.');
    expect(text).not.toContain('Limpieza');
  });
});
