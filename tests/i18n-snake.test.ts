import { describe, expect, it } from 'vitest';
import { LOCALES } from '../src/i18n/core';
import { snakeUiText } from '../src/i18n/snake';
import { snakeCodeText } from '../src/i18n/snakeCode';
import { Session, levels, moveNames } from '../src/data/snake';
import { buildScript, num, type AutoCtx } from '../src/data/snakeAuto';
import { brainText, newSnakeCodeState, rawText, verdictOf } from '../src/data/snakeCode';
import { loadSnake, snakeText } from '../src/data/snakeSave';

const OTHERS = LOCALES.filter((l) => l !== 'es');

/** Argumentos de muestra: largos para que lo que solo repite sus argumentos no pase inadvertido. */
const SAMPLE = [3, 4, '5', '6', '7', '8', '9', '10'];

/** Todos los textos de un diccionario, con su ruta (las funciones se llaman con `args`). */
function strings(x: unknown, path = '', out: [string, string][] = []): [string, string][] {
  if (typeof x === 'string') out.push([path, x]);
  else if (typeof x === 'function') {
    strings((x as (...a: unknown[]) => unknown)(...SAMPLE), path + '()', out);
    if (x.length >= 3) strings((x as (...a: unknown[]) => unknown)(1, 1, true, true), path + '(true)', out);
  } else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) strings(v, path + '.' + k, out);
  return out;
}

describe('i18n Snake: los diccionarios', () => {
  for (const [name, text] of [['pantalla', snakeUiText], ['código', snakeCodeText]] as const) {
    it(name + ': en, pt y fr no dejan en español ninguna frase de más de 20 letras', () => {
      const es = new Map(strings(text('es')));
      expect(es.size).toBeGreaterThan(20);
      for (const l of OTHERS) {
        const other = strings(text(l));
        expect(other.map(([k]) => k)).toEqual([...es.keys()]);
        for (const [k, v] of other) if (v.length > 20) expect(v, l + k).not.toBe(es.get(k));
      }
    });
  }
});

describe('i18n Snake: lo que sale en cada idioma', () => {
  const ctx: AutoCtx = { games: 100, mean10: 1, mean20: 12.4, last: { food: 3, death: 'pared', trapped: true }, rule: 18, random: 0.15, vision: 'ayuda', ruleHelp: 30, eyesMean: 17.2, skill: 33, eyesSkill: 19, trapped: 0.54 };
  const said = (l: (typeof LOCALES)[number]): string[] => buildScript(l).flatMap((s) => [s.before?.(ctx) ?? '', s.after?.(ctx) ?? '']).filter(Boolean);

  it('niveles, jugadas, guion y números', () => {
    for (const l of OTHERS) {
      expect(levels(l).ayuda.title).not.toBe(levels('es').ayuda.title);
      expect(moveNames(l)).toHaveLength(3);
      const t = said(l);
      expect(t).toHaveLength(said('es').length);
      t.forEach((s, i) => expect(s).not.toBe(said('es')[i]));
    }
    expect(num(12.34, 1, 'en')).toBe('12.3'); expect(num(12.34, 1, 'fr')).toBe('12,3');
    expect(said('en').join(' ')).toContain('54% of'); expect(said('fr').join(' ')).toContain('54 % des');
  });
  it('el código: los comentarios cambian, las instrucciones no', () => {
    const cs = { ...newSnakeCodeState(), vision: 'ayuda' as const };
    const code = (s: string): string => s.split('\n').map((line) => line.replace(/\s*\/\/.*$/, '')).join('\n');
    for (const l of OTHERS) {
      expect(rawText(cs, l)).not.toBe(rawText(cs, 'es'));
      expect(code(rawText(cs, l))).toBe(code(rawText(cs, 'es')));
      const fl = new Session(1).net.getWeights(), v = verdictOf(fl, 'ojos', l);
      expect(moveNames(l).some((m) => v.endsWith(m))).toBe(true);
      expect(brainText(fl, v, true, 'ojos', l)).not.toContain('Lo que aprendió');
    }
  });
  it('lo guardado no depende del idioma: no lleva textos traducidos y se vuelve a cargar', () => {
    const s = new Session(3); s.playGames(5);
    const text = snakeText(s, 1, { steps: 0, travel: [[0, 0, 0]] });
    const noClock = (t: string): string => t.replace(/"(savedAt|timestamp)": ("[^"]*"|\d+)/g, '');
    expect(text).toContain('"vision": "ojos"');
    const g = globalThis as { document?: unknown }, before = g.document;
    try {
      for (const l of OTHERS) {
        g.document = { documentElement: { lang: l } };
        expect(noClock(snakeText(s, 1, { steps: 0, travel: [[0, 0, 0]] }))).toBe(noClock(text));
        expect(loadSnake(text).ok).toBe(true);
        const bad = JSON.parse(text); bad.state.seed = 0;
        const r = loadSnake(JSON.stringify(bad));
        expect(r.ok).toBe(false); if (!r.ok) expect(r.reason).toContain(snakeUiText(l).field.seed);
      }
    } finally { g.document = before; }
  });
});
