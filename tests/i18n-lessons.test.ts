import { describe, expect, it } from 'vitest';
import { Adam, NetworkN, NeuronN, seededRandom, setRandom } from '@dniskav/neuron';
import { ensenaleText } from '../src/i18n/ensenale';
import { equipoText } from '../src/i18n/equipo';
import { lessonsText } from '../src/i18n/lessons';
import { newNeuron, quickColors } from '../src/data/ensenale';
import { newCodeState, rawText, renderCodeHtml, verdictOf } from '../src/data/ensenaleCode';
import { computeCmp, comparePhrase, rowTitle } from '../src/data/ensenaleCompare';
import { kName } from '../src/data/equipo';
import { newTeamCodeState, rawText as teamRaw, verdictOf as teamVerdict } from '../src/data/equipoCode';
import { cmpPhrase, cmpRowInner } from '../src/components/ui/TeamBrainPanel';

/** Valores de muestra para los argumentos (las dos ramas de cada sí/no, singular y plural). */
const SAMPLES: unknown[][] = [[1, 1, true], [2, 3, false], [3, 12, true]];

/** Todas las cadenas de un diccionario, con su ruta; las funciones se llaman con las muestras. */
function strings(v: unknown, path = '', out = new Map<string, string>()): Map<string, string> {
  if (typeof v === 'string') out.set(path, v);
  else if (typeof v === 'function') SAMPLES.forEach((args, i) => strings((v as (...a: unknown[]) => unknown)(...args), path + '(' + i + ')', out));
  else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => strings(x, path + '.' + k, out));
  return out;
}

const OTHERS = ['en', 'pt', 'fr'] as const;

describe('i18n de las lecciones: diccionarios', () => {
  for (const [name, text] of [['lessons', lessonsText], ['ensenale', ensenaleText], ['equipo', equipoText]] as const) {
    const es = strings(text('es'));
    for (const l of OTHERS) {
      it(`${name} ${l}: las mismas claves y ninguna frase larga sin traducir`, () => {
        const other = strings(text(l));
        expect([...other.keys()]).toEqual([...es.keys()]);
        expect([...es].filter(([k, s]) => s.length > 20 && other.get(k) === s).map(([k]) => k)).toEqual([]);
      });
    }
  }
});

/** Ejecuta el código de un panel </> y devuelve lo que imprime. */
function run(code: string): string {
  const out: string[] = [];
  new Function('NeuronN', 'NetworkN', 'Adam', 'setRandom', 'seededRandom', 'console', code.replace(/^import .*$/m, ''))(
    NeuronN, NetworkN, Adam, setRandom, seededRandom, { log: (s: string) => out.push(String(s)) });
  return out.join('\n');
}
/** El código sin comentarios y con las cadenas vacías: lo que no puede cambiar al traducir. */
const skeleton = (t: string): string[] => t.split('\n').map((l) => l.replace(/\s*\/\/.*$/, '').replace(/"[^"]*"/g, '""')).filter(Boolean);

describe('i18n de las lecciones: datos', () => {
  it('Enséñale: el código traducido hace lo mismo y mantiene los identificadores', () => {
    const cs = { ...newCodeState(), k: 5, w0: newNeuron().weights, probe: [0.96, 0.84, 0.26] };
    for (const l of OTHERS) {
      const txt = rawText(cs, l);
      expect(skeleton(txt)).toEqual(skeleton(rawText(cs)));
      expect(run(txt).replace(' %', '%')).toBe(run(rawText(cs)).replace(' %', '%'));
      expect(renderCodeHtml(cs, l)).not.toBe(renderCodeHtml(cs));
    }
    expect(rawText(cs, 'en')).toContain('const respuesta = p > 0.5 ? "light" : "dark";');
    expect(verdictOf([1, 1, 1], 0, 'en')).toBe('light');
    expect(verdictOf([1, 1, 1], 0)).toBe('claro');
  });
  it('Equipo: el código traducido compila y reproduce el mismo porcentaje', () => {
    const cs = { ...newTeamCodeState(), k: 2, trained: true };
    for (const l of OTHERS) {
      const txt = teamRaw(cs, l);
      expect(skeleton(txt)).toEqual(skeleton(teamRaw(cs)));
      expect(run(txt)).toBe(l === 'fr' ? '100 %' : '100%');
    }
    expect(teamVerdict(1, [0, 0, 0, 5], 'fr')).toBe('moyenne');
    expect(teamVerdict(1, [0, 0, 0, 5])).toBe('intermedio');
  });
  it('lo que se calcula al construir se pide por idioma; por defecto, español', () => {
    expect(quickColors()[0]).toEqual(['#f5d742', 'amarillo']);
    expect(quickColors('en')[0]).toEqual(['#f5d742', 'yellow']);
    expect(kName(1)).toBe('1 neurona sola');
    expect(kName(2, 'en')).toBe('2 neurons + the decider');
    const cmp = computeCmp();
    expect(rowTitle(0, cmp[0])).toBe('sin enseñar: rojo +0.49 · verde −0.19 · azul −0.32 · línea +0.00 · 58 % de aciertos');
    expect(rowTitle(0, cmp[0], 'en')).toBe('untaught: red +0.49 · green −0.19 · blue −0.32 · line +0.00 · 58% correct');
    expect(comparePhrase(cmp)).toMatch(/^Sin enseñar, sus números son azar\. /);
    const team = { flat: [1, 1, 1, 1], pct: 67, yes: 0, tags: [] };
    const three = {
      1: team,
      2: { ...team, pct: 100, tags: [{ tag: 'osc' as const, f: [4, 0, 0] }, { tag: 'cla' as const, f: [0, 0, 4] }] },
      3: { ...team, pct: 100 },
    };
    expect(cmpPhrase(three)).toBe('Con 1 neurona: 67 %, y solo porque dice «no» a todo. Con 2 neuronas: 100 % (una se enciende con colores oscuros y otra con colores claros). Con 3: 100 %.');
    expect(cmpPhrase(three, 'en')).toContain('(one lights up for dark colors and the other for light colors)');
    expect(cmpRowInner(2, team, 'pt')).toContain('2 neurônios');
  });
});
