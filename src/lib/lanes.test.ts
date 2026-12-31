import { expect, it } from 'vitest';
import type { CalendarEvent } from '../types';
import { eventOn, eventsOn, partOn } from './dates';
import { sideBySide, stepped } from './lanes';

it('puts two that coincide in halves, and steps from three on with the start of each in sight', () => {
  expect(sideBySide([{ from: 0, until: 60 }, { from: 30, until: 90 }, { from: 90, until: 120 }])).toEqual([{ lane: 0, of: 2 }, { lane: 1, of: 2 }, { lane: 0, of: 1 }]);
  expect(stepped({ lane: 1, of: 2 })).toEqual({ left: 50, width: 50 });
  for (const of of [3, 4, 6]) {
    const lanes = Array.from({ length: of }, (_, lane) => stepped({ lane, of }));
    lanes.slice(1).forEach((item, index) => expect(item.left - lanes[index].left).toBeGreaterThanOrEqual(12));
    expect(lanes.at(-1)!.left + lanes.at(-1)!.width).toBeCloseTo(100);
  }
});

it('places an event that goes past midnight on each of its days', () => {
  const event = { id: 'n', title: 'Viaje', start: new Date(2026, 9, 14, 22).toISOString(), end: new Date(2026, 9, 16, 8).toISOString(), color: 'green' } satisfies CalendarEvent;
  const day = (date: number) => new Date(2026, 9, date, 12);
  expect([13, 14, 15, 16, 17].map((date) => eventsOn([event], day(date)).length)).toEqual([0, 1, 1, 1, 0]);
  expect(partOn(event, day(14))).toEqual({ from: 1320, to: 1440, shown: undefined });
  expect(partOn(event, day(15))).toMatchObject({ from: 0, to: 1440 });
  expect(partOn(event, day(16))).toEqual({ from: 0, to: 480, shown: new Date(2026, 9, 16).getTime() });
  expect(eventOn({ ...event, end: new Date(2026, 9, 15).toISOString() }, day(15))).toBe(false);
});
