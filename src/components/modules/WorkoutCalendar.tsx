import { t } from '../../i18n';
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { capital, format, monthDays, sameDay, weekdays } from '../../lib/dates';
import type { Workout } from '../../types';

/** Training days of a month, each with the name of what was trained. */
export function WorkoutCalendar({ workouts, opened, onOpen }: { workouts: Workout[]; opened: string | null; onOpen: (id: string) => void }) {
  const [cursor, setCursor] = useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1); });
  const byDay = useMemo(() => {
    const days = new Map<string, Workout[]>();
    for (const workout of [...workouts].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) { const key = new Date(workout.startedAt).toDateString(); days.set(key, [...(days.get(key) ?? []), workout]); }
    return days;
  }, [workouts]);
  const days = monthDays(cursor), today = new Date();
  // Weeks that belong whole to the next month are left out.
  const shown = days.slice(0, days[35].getMonth() === cursor.getMonth() ? 42 : days[28].getMonth() === cursor.getMonth() ? 35 : 28);
  const total = shown.filter((day) => day.getMonth() === cursor.getMonth()).reduce((sum, day) => sum + (byDay.get(day.toDateString())?.length ?? 0), 0);
  const move = (months: number) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + months, 1));
  return <section className="gym-calendar" aria-label={t('Calendario de entrenamientos')}>
    <header><h2>{capital(format(cursor, { month: 'long', year: 'numeric' }))}</h2><small>{total} {total === 1 ? t('entreno') : t('entrenos')}</small>
      <button type="button" className="round-button" aria-label={t('Mes anterior')} onClick={() => move(-1)}><ChevronLeft size={20} /></button>
      <button type="button" className="round-button" aria-label={t('Mes siguiente')} disabled={cursor.getFullYear() === today.getFullYear() && cursor.getMonth() >= today.getMonth()} onClick={() => move(1)}><ChevronRight size={20} /></button>
    </header>
    <div>
      {weekdays.map((day, index) => <span className="gym-calendar-weekday" key={index}>{day}</span>)}
      {shown.map((day) => {
        if (day.getMonth() !== cursor.getMonth()) return <span key={day.toDateString()} />;
        const done = byDay.get(day.toDateString());
        const className = `gym-calendar-day ${sameDay(day, today) ? 'today' : ''}`;
        return done
          ? <button type="button" key={day.toDateString()} className={`${className} trained ${done.some((workout) => workout.id === opened) ? 'opened' : ''}`} aria-label={`${capital(format(day, { weekday: 'long', day: 'numeric' }))}: ${done.map((workout) => workout.title).join(', ')}`} onClick={() => onOpen(done.at(-1)!.id)}><strong>{day.getDate()}</strong><small>{done.map((workout) => workout.title).join(', ')}</small></button>
          : <span key={day.toDateString()} className={className}><strong>{day.getDate()}</strong></span>;
      })}
    </div>
  </section>;
}
