import { describe, expect, it } from 'vitest';
import { applyMemoryChanges, localDay, memoryLines, memoryReviewContext, needsDailyReview, replaceUserLine, validMemoryChanges } from './memoryReview';

const profile = { answers: { classes: 'Entro a las 9 los martes\n/Los lunes no tiene clase./', routines: '/Los lunes está libre./\n/Pinta acuarelas./' }, notes: '/Vive en Villainventada./', updatedAt: 5 };
const id = (text: string) => memoryLines(profile).find((line) => line.text === text)!.id;
const now = new Date(2026, 11, 30, 0, 30);

describe('memory review', () => {
  it('is due once per local day and never for an empty memory', () => {
    expect(needsDailyReview(profile, now)).toBe(true);
    expect(needsDailyReview({ ...profile, lastReviewAt: new Date(2026, 11, 29, 23, 59).getTime() }, now)).toBe(true);
    expect(needsDailyReview({ ...profile, lastReviewAt: new Date(2026, 11, 30, 0, 1).getTime() }, now)).toBe(false);
    expect(needsDailyReview({ answers: { events: ' ' }, notes: '', updatedAt: 0 }, now)).toBe(false);
  });

  it('supplies the date, the author of every line, new user messages and earlier review questions', () => {
    const message = (key: string, role: 'user' | 'assistant', day: number) => ({ id: key, role, content: key, createdAt: new Date(2026, 11, day, 12).getTime() });
    const text = memoryReviewContext({ ...profile, lastReviewAt: new Date(2026, 11, 28).getTime() }, { a: [message('viejo', 'user', 20), message('nuevo', 'user', 29)], b: [message('respuesta', 'assistant', 29), message('memory-review-1', 'assistant', 20)] }, now).map((item) => item.content).join('\n');
    expect(text).toContain(`${localDay(now)}, Wednesday`);
    expect(text).toMatch(/USER: Entro a las 9 los martes\n\[m2\] AI: Los lunes no tiene clase\./);
    expect(text).toContain('2026-12-29: nuevo');
    expect(text).toContain('memory-review-1');
    expect(text).not.toMatch(/viejo|: respuesta/);
  });

  it('merges AI lines across sections, deletes, adds and keeps every line it was not told about', () => {
    const result = applyMemoryChanges(profile, [
      { from: [id('Los lunes no tiene clase.'), id('Los lunes está libre.')], field: 'classes', value: 'Lunes libres, sin clase.' },
      { from: [id('Pinta acuarelas.')], field: 'routines', value: '' },
      { from: [], field: 'background', value: 'Estudia inventos.' },
    ]);
    expect(result.profile.answers).toEqual({ classes: 'Entro a las 9 los martes\n/Lunes libres, sin clase./', routines: '', background: '/Estudia inventos./' });
    expect(result.profile.notes).toBe(profile.notes);
    expect(result.userLines).toEqual([]);
  });

  it('never edits user text directly and ignores unknown or mixed sources', () => {
    const user = id('Entro a las 9 los martes');
    const result = applyMemoryChanges(profile, [
      { from: [user], field: 'classes', value: 'Entro a las 10 los martes' },
      { from: [user, id('Pinta acuarelas.')], field: 'classes', value: 'Mezcla' },
      { from: ['m99'], field: 'notes', value: 'Inventado' },
    ]);
    expect(result.profile).toEqual(profile);
    expect(result.userLines).toEqual([{ field: 'classes', line: 'Entro a las 9 los martes', value: 'Entro a las 10 los martes' }]);
    expect(replaceUserLine(profile, result.userLines[0])?.answers.classes).toBe('Entro a las 10 los martes\n/Los lunes no tiene clase./');
    expect(replaceUserLine({ ...profile, answers: {} }, result.userLines[0])).toBeNull();
  });

  it('rejects malformed changes', () => {
    expect(validMemoryChanges([{ from: ['m1'], field: 'password', value: 'x' }, { from: 'm1', field: 'notes', value: 'x' }, { from: [], field: 'notes', value: ' ' }, null])).toEqual([]);
    expect(validMemoryChanges([{ from: ['m1', 'm1'], field: 'notes', value: '/dos\nlíneas/' }])).toEqual([{ from: ['m1'], field: 'notes', value: 'dos líneas' }]);
  });
});
