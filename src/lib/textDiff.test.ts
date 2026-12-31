import { describe, expect, it } from 'vitest';
import { textDiff } from './textDiff';

const show = (parts: Array<{ text: string; changed: boolean }>) => parts.map((part) => part.changed ? `[${part.text}]` : part.text).join('');

describe('textDiff', () => {
  it('leaves only the change and a few words around it', () => {
    const start = 'Estudio ingeniería en Barcelona y vivo con mi hermana desde el año pasado. Mi viaje a Roma es en', end = 'con dos amigos de la universidad, y quiero preparar antes el itinerario completo.';
    const diff = textDiff(`${start} marzo ${end}`, `${start} mayo ${end}`);
    expect(show(diff.before)).toBe('… viaje a Roma es en [marzo] con dos amigos de la …');
    expect(show(diff.after)).toBe('… viaje a Roma es en [mayo] con dos amigos de la …');
  });
  it('shows short texts whole and joins changes next to each other', () => {
    const diff = textDiff('Entreno los lunes por la tarde', 'Entreno los martes y la mañana');
    expect(show(diff.before)).toBe('Entreno los [lunes por la tarde]');
    expect(show(diff.after)).toBe('Entreno los [martes y la mañana]');
  });
  it('marks what is only added or only removed', () => {
    const diff = textDiff('Me gusta el café', 'Me gusta el café solo');
    expect(show(diff.before)).toBe('Me gusta el café');
    expect(show(diff.after)).toBe('Me gusta el café[ solo]');
    expect(show(textDiff('uno', '').before)).toBe('[uno]');
  });
  it('cuts the middle between two distant changes', () => {
    const middle = Array.from({ length: 30 }, (_, index) => `palabra${index}`).join(' ');
    expect(show(textDiff(`Lunes ${middle} fin`, `Martes ${middle} final`).after)).toBe('[Martes] palabra0 palabra1 palabra2 palabra3 palabra4 … palabra25 palabra26 palabra27 palabra28 palabra29 [final]');
  });
});
