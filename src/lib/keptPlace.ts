import type { AppView } from '../types';

/** Changing the language reloads the app. This brings back the page that was open, only for that reload. */
interface Place { view: AppView; tab: 'calendar' | 'projects' | 'gym'; scroll: number }
const KEY = 'notehub-place';

export function keepPlace(place: Place) {
  try { sessionStorage.setItem(KEY, JSON.stringify(place)); } catch { /* the app then opens on the calendar */ }
}
function take(): Place | null {
  try { const place = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return place ? JSON.parse(place) as Place : null; } catch { return null; }
}
export const keptPlace = take();
