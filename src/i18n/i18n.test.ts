import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exerciseCatalog } from '../gym/catalog';
import { en, gymEn } from './en';

const files = Object.entries(import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })).filter(([file]) => !/\.test\.|\/i18n\/|^\.\/en/.test(file));

/** Every fixed text passed to t(), with {0}, {1}… in place of the values of a template. */
function texts() {
  return files.flatMap(([file, content]) => {
    const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const found: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText() === 't') { const text = node.arguments[0]; const fixed = ts.isBinaryExpression(text) ? text.right : text; if (ts.isStringLiteralLike(fixed)) found.push(fixed.text); }
      if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === 't') {
        const { template } = node;
        found.push(ts.isTemplateExpression(template) ? template.head.text + template.templateSpans.map((span, index) => `{${index}}${span.literal.text}`).join('') : template.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found.map((text) => ({ file, text: text.trim() }));
  });
}

afterEach(() => { localStorage.clear(); vi.resetModules(); document.documentElement.lang = 'es'; });

describe('interface language', () => {
  it('has an English version of every interface text', () => {
    const all = texts();
    expect(all.length).toBeGreaterThan(300);
    expect(all.filter(({ text }) => !Object.hasOwn(en, text))).toEqual([]);
  });

  it('never invents a value that the Spanish text does not have', () => {
    const values = (text: string) => [...text.matchAll(/\{\d+\}/g)].map(([value]) => value);
    expect(Object.entries(en).filter(([spanish, english]) => values(english).some((value) => !values(spanish).includes(value)))).toEqual([]);
  });

  it('names the whole exercise library in English', () => {
    const names = exerciseCatalog.flatMap((exercise) => [exercise.name, exercise.category, exercise.equipment]);
    expect(names.filter((name) => !gymEn[name])).toEqual([]);
    expect(new Set(exerciseCatalog.map((exercise) => gymEn[exercise.name])).size).toBe(exerciseCatalog.length);
  });

  it('is Spanish until English is chosen', async () => {
    const { t, language, locale } = await import('.');
    expect([language, locale, t('Ajustes'), t`Abrir ${'Física'}`]).toEqual(['es', 'es-ES', 'Ajustes', 'Abrir Física']);
  });

  it('shows English texts, dates and exercises, and leaves what the user wrote alone', async () => {
    localStorage.setItem('notehub-language', 'en');
    vi.resetModules();
    const { t } = await import('.');
    const { format, progressText, weekdays } = await import('../lib/dates');
    const { allExercises } = await import('../gym/catalog');
    expect(document.documentElement.lang).toBe('en');
    expect(t`Abrir ${'Física $1 {0}'}`).toBe('Open Física $1 {0}');
    expect(t('Texto del usuario')).toBe('Texto del usuario');
    expect(format(new Date(2026, 0, 14), { weekday: 'long', day: 'numeric', month: 'long' })).toBe('Wednesday 14 January');
    expect(progressText([{ done: true }, { done: false }])).toBe('1 of 2 tasks');
    expect(weekdays.join('')).toBe('MTWTFSS');
    const saved = { id: 'x-sentadilla', name: 'Sentadilla', category: 'Piernas', equipment: 'Barra' };
    const own = { id: 'own', name: 'Sentadilla', category: 'Otro', equipment: 'Otro' };
    const exercises = allExercises([saved, own]);
    expect(exercises.find((item) => item.id === 'x-sentadilla')?.name).toBe('Squat');
    expect(exercises.find((item) => item.id === 'own')?.name).toBe('Sentadilla');
  });

  it('shows an exercise saved in English with its Spanish name', async () => {
    const { allExercises } = await import('../gym/catalog');
    expect(allExercises([{ id: 'x-sentadilla', name: 'Squat', category: 'Piernas', equipment: 'Barra' }]).find((item) => item.id === 'x-sentadilla')?.name).toBe('Sentadilla');
  });
});

describe('starter exercises', () => {
  it('are shown in Spanish, once', async () => {
    const { allExercises } = await import('../gym/catalog');
    const saved = [['incline-db', 'Incline dumbbell press'], ['chest-row', 'Chest-supported row'], ['lateral-raise', 'Lateral raise'], ['calf-raise', 'Standing calf raise']].map(([id, name]) => ({ id, name, category: 'Chest', equipment: 'Machine' }));
    const names = allExercises(saved).map((exercise) => exercise.name);
    expect(names).toEqual(expect.arrayContaining(['Press inclinado con mancuernas', 'Remo con apoyo en el pecho', 'Elevaciones laterales', 'Elevación de gemelos de pie']));
    expect(new Set(names).size).toBe(names.length);
  });
});
