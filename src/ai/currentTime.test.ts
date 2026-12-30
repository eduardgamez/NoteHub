import { expect, it } from 'vitest';
import { currentTimeContext, localDateText, localISO } from './currentTime';

it('keeps the same instant while showing local hours', () => {
  const date = new Date('2026-12-30T12:10:00.000Z');
  expect(new Date(localISO(date)).getTime()).toBe(date.getTime());
  expect(localISO(date)).toContain(`T${String(date.getHours()).padStart(2, '0')}:10`);
  expect(localDateText('2026-12-30')).toBe('2026-12-30');
  expect(localDateText('sin fecha')).toBe('sin fecha');
});
it('tells the AI the day, weekday and time zone', () => {
  const { content } = currentTimeContext(new Date(2026, 11, 30, 13, 10));
  expect(content).toContain('Now: 2026-12-30T13:10');
  expect(content).toContain('Wednesday');
});
