import { describe, expect, it } from 'vitest';
import { LOCALES } from '../src/i18n/core';
import { atajoText } from '../src/i18n/atajo';
import { layoutText } from '../src/i18n/layout';
import { sharedText } from '../src/i18n/shared';
import { buildScript, type AtajoCtx } from '../src/data/atajoAuto';
import { newAtajoCodeState, rawText } from '../src/data/atajoCode';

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

describe('i18n Atajo', () => {
  it('en, pt y fr tienen las mismas claves y no dejan en español ninguna frase de más de 20 letras', () => {
    const es = new Map(strings(atajoText('es')));
    expect(es.size).toBeGreaterThan(80);
    for (const l of OTHERS) {
      const other = strings(atajoText(l));
      expect(other.map(([k]) => k)).toEqual([...es.keys()]);
      for (const [k, v] of other) if (v.length > 20) expect(v, l + k).not.toBe(es.get(k));
    }
  });
  it('el menú y la guía tienen la pantalla en los cuatro idiomas', () => {
    for (const l of LOCALES) {
      expect(layoutText(l).screens.atajo).toBeTruthy();
      expect(Object.keys(sharedText(l).guide.atajo)).toEqual(Object.keys(sharedText('es').guide.atajo));
      expect(atajoText(l).title).toBeTruthy();
    }
  });
  it('el guion y los comentarios del código cambian; las instrucciones no', () => {
    const ctx: AtajoCtx = { trained: 1750, walk: { solved: true, left: 4, tunnels: 1 }, net: 74, never: 41, aim: 53, rule: 75 };
    const said = (l: (typeof LOCALES)[number]): string[] => buildScript(l).flatMap((s) => [s.before?.(ctx) ?? '', s.after?.(ctx) ?? '']).filter(Boolean);
    const cs = { ...newAtajoCodeState(), trained: 1234 };
    const code = (s: string): string => s.split('\n').map((line) => line.replace(/\s*\/\/.*$/, '')).join('\n');
    for (const l of OTHERS) {
      expect(said(l)).toHaveLength(said('es').length);
      said(l).forEach((s, i) => expect(s).not.toBe(said('es')[i]));
      expect(rawText(cs, l)).not.toBe(rawText(cs, 'es'));
      expect(code(rawText(cs, l)).replace(/[.,\s](?=\d{3}\b)/g, '')).toBe(code(rawText(cs, 'es')).replace(/[.,\s](?=\d{3}\b)/g, ''));
    }
  });
});
