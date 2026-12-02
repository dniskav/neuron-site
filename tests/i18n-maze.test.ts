import { describe, expect, it } from 'vitest';
import { LOCALES } from '../src/i18n/core';
import { mazeText } from '../src/i18n/maze';
import { layoutText } from '../src/i18n/layout';
import { sharedText } from '../src/i18n/shared';
import { buildScript, type AutoCtx } from '../src/data/mazeAuto';
import { newMazeCodeState, rawText } from '../src/data/mazeCode';

const OTHERS = LOCALES.filter((l) => l !== 'es');
const SAMPLE = [3, 4, 5, 6, 7];

/** Todos los textos de un diccionario, con su ruta (las funciones se llaman con valores de muestra). */
function strings(x: unknown, path = '', out: [string, string][] = []): [string, string][] {
  if (typeof x === 'string') out.push([path, x]);
  else if (typeof x === 'function') {
    strings((x as (...a: unknown[]) => unknown)(...SAMPLE), path + '()', out);
    if (x.length >= 1) strings((x as (...a: unknown[]) => unknown)(0, true, true), path + '(b)', out);
  } else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) strings(v, path + '.' + k, out);
  return out;
}

describe('i18n Laberinto', () => {
  it('en, pt y fr tienen las mismas claves y no dejan en español ninguna frase de más de 20 letras', () => {
    const es = new Map(strings(mazeText('es')));
    expect(es.size).toBeGreaterThan(80);
    for (const l of OTHERS) {
      const other = strings(mazeText(l));
      expect(other.map(([k]) => k)).toEqual([...es.keys()]);
      for (const [k, v] of other) if (v.length > 20) expect(v, l + k).not.toBe(es.get(k));
    }
  });
  it('el menú y la guía tienen la pantalla en los cuatro idiomas', () => {
    for (const l of LOCALES) {
      expect(layoutText(l).screens.laberinto).toBeTruthy();
      expect(Object.keys(sharedText(l).guide.laberinto)).toEqual(Object.keys(sharedText('es').guide.laberinto));
      expect(mazeText(l).title).toBeTruthy();
    }
  });
  it('el guion y los comentarios del código cambian; las instrucciones no', () => {
    const ctx: AutoCtx = { practised: 11, attempts: 120, arrived: 80, own: 100, fresh: 2, walk: { solved: true, steps: 14 }, rule: 100, instinct: 100, steps: 24, instinctSteps: 27 };
    const said = (l: (typeof LOCALES)[number]): string[] => buildScript(l).flatMap((s) => [s.before?.(ctx) ?? '', s.after?.(ctx) ?? '']).filter(Boolean);
    const cs = { ...newMazeCodeState(), attempts: 1234 };
    const code = (s: string): string => s.split('\n').map((line) => line.replace(/\s*\/\/.*$/, '')).join('\n');
    for (const l of OTHERS) {
      expect(said(l)).toHaveLength(said('es').length);
      said(l).forEach((s, i) => expect(s).not.toBe(said('es')[i]));
      expect(rawText(cs, l)).not.toBe(rawText(cs, 'es'));
      expect(code(rawText(cs, l)).replace(/[.,\s](?=\d{3}\b)/g, '')).toBe(code(rawText(cs, 'es')).replace(/[.,\s](?=\d{3}\b)/g, ''));
    }
  });
});
