import { describe, expect, it } from 'vitest';
import { dailyReviewContext, localDay, needsDailyReview } from './dailyProfileReview';
import { updateAIProfile, validProfileUpdates } from './personalProfile';

const profile = { answers: { events: 'Texto propio\n/Viaje a Roma el 12 de diciembre./' }, notes: '', updatedAt: 1 };
const now = new Date(2026, 11, 30, 0, 30);

describe('daily memory review', () => {
  it('is due once per local day and never for an empty memory', () => {
    expect(localDay(now)).toBe('2026-12-30');
    expect(needsDailyReview(profile, now)).toBe(true);
    expect(needsDailyReview({ ...profile, reviewedOn: '2026-12-29' }, now)).toBe(true);
    expect(needsDailyReview({ ...profile, reviewedOn: '2026-12-30' }, now)).toBe(false);
    expect(needsDailyReview({ answers: { events: ' ' }, notes: '', updatedAt: 0 }, now)).toBe(false);
  });

  it('gives the date and only the user messages sent since the previous review', () => {
    const message = (role: 'user' | 'assistant', content: string, day: number) => ({ id: content, role, content, createdAt: new Date(2026, 11, day, 12).getTime() });
    const items = dailyReviewContext({ ...profile, reviewedOn: '2026-12-28' }, {
      a: [message('user', 'antiguo', 20), message('user', 'nuevo', 29)], b: [message('assistant', 'respuesta', 29), message('user', 'otro chat', 28)],
    }, now);
    expect(items[0].content).toContain('2026-12-30 (Wednesday)');
    expect(items[1].content).toContain('2026-12-28: otro chat\n2026-12-29: nuevo');
    expect(items[1].content).not.toMatch(/antiguo|respuesta/);
  });

  it('removes expired AI lines without a substitute but never user text', () => {
    const remove = (value: string) => updateAIProfile(profile, validProfileUpdates([{ field: 'events', value: '(eliminar)', replace: [{ field: 'events', value }] }]));
    expect(remove('Viaje a Roma el 12 de diciembre.').answers.events).toBe('Texto propio');
    expect(remove('Texto propio')).toEqual(profile);
    expect(updateAIProfile(profile, [{ field: 'events', value: '(eliminar)' }])).toEqual(profile);
  });
});
