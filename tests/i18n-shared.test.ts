import { describe, expect, it } from 'vitest';
import { fmtCount } from '../src/viz/BrainMeter';
import { sizeKB } from '../src/viz/savedModel';
import { defaultVocab } from '../src/viz/NeuronView';
import { sharedText } from '../src/i18n/shared';

/** Todas las cadenas de un diccionario, con su ruta; las funciones se llaman con valores de muestra. */
function strings(v: unknown, path = '', out = new Map<string, string>()): Map<string, string> {
  if (typeof v === 'string') out.set(path, v);
  else if (typeof v === 'function') {
    const f = v as (...a: unknown[]) => unknown;
    const samples: unknown[][] = path.endsWith('.size') ? [[3482]] : path.endsWith('.barValue') ? [[1.5]] : [[1, 'nombre', 'motivo'], [3, true], [3, false]];
    samples.forEach((args, i) => strings(f(...args), path + '(' + i + ')', out));
  } else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => strings(x, path + '.' + k, out));
  return out;
}

describe('i18n de las piezas compartidas', () => {
  const es = strings(sharedText('es'));
  (['en', 'pt', 'fr'] as const).forEach((l) => {
    it(l + ': las mismas claves y ninguna frase larga sin traducir', () => {
      const other = strings(sharedText(l));
      expect([...other.keys()]).toEqual([...es.keys()]);
      const same = [...es].filter(([k, s]) => s.length > 20 && other.get(k) === s).map(([k]) => k);
      expect(same).toEqual([]);
    });
  });
  it('los números siguen el idioma; en español, como siempre', () => {
    expect(fmtCount(1234567, 'es')).toBe('1.234.567');
    expect(fmtCount(1234567, 'en')).toBe('1,234,567');
    expect(sizeKB('x'.repeat(1536), 'es')).toBe('1,5 KB');
    expect(sizeKB('x'.repeat(1536), 'en')).toBe('1.5 KB');
    expect(sharedText('es').jarPct(92)).toBe('92%');
    expect(sharedText('es').barValue(0.5)).toBe('0.50');
    expect(sharedText('fr').barValue(0.5)).toBe('0,50');
  });
  it('el vocabulario del dibujo se pide por idioma', () => {
    expect(defaultVocab('es').high).toBe('claro');
    expect(defaultVocab('en').high).toBe('light');
  });
});
