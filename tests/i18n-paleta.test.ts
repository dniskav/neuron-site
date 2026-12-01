import { describe, expect, it } from 'vitest';
import { paletaText } from '../src/i18n/paleta';
import { BLOCK_LABEL, inputNames, newModel, playDrops, type Drop } from '../src/data/paleta';
import { buildScript, type AutoCtx } from '../src/data/paletaAuto';
import { brainText, newPaletaCodeState, rawText, renderCodeHtml } from '../src/data/paletaCode';

/** Valores de muestra para los argumentos (las dos ramas de cada sí/no, singular y plural). */
const SAMPLES: unknown[][] = [[true, true, true, true], [false, false, false, false], [true, false, true, false], [false, true, false, true], [1, 2, 3, 4], [31, 18, 20, 90]];

/** Todas las cadenas de un diccionario, con su ruta; las funciones se llaman con las muestras. */
function strings(v: unknown, path = '', out = new Map<string, string>()): Map<string, string> {
  if (typeof v === 'string') out.set(path, v);
  else if (typeof v === 'function') (path === '.num' ? [[1.5]] : SAMPLES).forEach((args, i) => strings((v as (...a: unknown[]) => unknown)(...args), path + '(' + i + ')', out));
  else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => strings(x, path + '.' + k, out));
  return out;
}

describe('i18n de «¿Dónde caerá?»', () => {
  const es = strings(paletaText('es'));
  (['en', 'pt', 'fr'] as const).forEach((l) => {
    it(l + ': las mismas claves y ninguna frase larga sin traducir', () => {
      const other = strings(paletaText(l));
      expect([...other.keys()]).toEqual([...es.keys()]);
      const same = [...es].filter(([k, s]) => s.length > 20 && other.get(k) === s).map(([k]) => k);
      expect(same).toEqual([]);
    });
  });
  it('rótulos, entradas y guion se piden por idioma; por defecto, español', () => {
    expect(BLOCK_LABEL(true)).toBe('Bloque: sí');
    expect(BLOCK_LABEL(true, 'en')).toBe('Block: yes');
    expect(inputNames()).toEqual(['dónde está', 'inclinación', 'altura']);
    expect(inputNames('en')).toHaveLength(3);
    const ctx: AutoCtx = { kind: 'solo', walls: false, block: false, curve: true, n: 5, recent: { ok: 4, total: 5 }, last: null };
    expect(buildScript('en')).toHaveLength(buildScript().length);
    expect(buildScript('en')[3].after!(ctx)).toBe('With 5 drops, it caught 4 of the last 5.');
    expect(buildScript()[3].after!(ctx)).toBe('Con 5 caídas, atrapó 4 de las últimas 5.');
  });
  it('el código cambia sus comentarios, no sus instrucciones', () => {
    const cs = newPaletaCodeState(), saved: Drop[] = [];
    playDrops(newModel('equipo'), 'equipo', true, saved, 12, 12);
    Object.assign(cs, { kind: 'equipo', walls: true, rebound: true, block: true, saved });
    const instructions = (t: string): string[] => t.split('\n').map((l) => l.replace(/\s*\/\/.*$/, '')).filter(Boolean);
    (['en', 'pt', 'fr'] as const).forEach((l) => {
      expect(instructions(rawText(cs, l))).toEqual(instructions(rawText(cs)));
      expect(renderCodeHtml(cs, l)).not.toBe(renderCodeHtml(cs));
      const brain = brainText('solo', [1, 1, 0, 0], '0.80', true, undefined, l);
      expect(instructions(brain)).toEqual(instructions(brainText('solo', [1, 1, 0, 0], '0.80', true)));
    });
  });
});
