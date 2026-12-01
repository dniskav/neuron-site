/**
 * «Míralo solo» (Snake): el guion como DATOS; el ejecutor es el genérico `runScript` (`src/viz/script.ts`), que no sabe nada del DOM.
 * Los textos son funciones de lo que pasó de verdad (`AutoCtx`): los números salen de las partidas reales.
 */
import { readMs, runScript, type ScriptApi, type ScriptRun, type ScriptStep } from '../viz/script';
import { currentLocale, fmtDec, fmtPct, type Locale } from '../i18n/core';
import { snakeUiText } from '../i18n/snake';
import type { Vision } from './snake';

/** Lo que ha pasado hasta ahora; los textos salen de aquí. */
export interface AutoCtx {
  /** Partidas jugadas desde que la red es nueva. */
  games: number;
  /** Comidas por partida: media de las últimas 10 y de las últimas 20 (null si aún no hay). */
  mean10: number | null;
  mean20: number | null;
  /** La última partida: cuánto comió y cómo acabó. */
  last: { food: number; death: 'pared' | 'cuerpo' | 'vueltas' | 'none'; trapped?: boolean } | null;
  /** Lo que come la regla escrita a mano, y el azar. */
  rule: number;
  random: number;
  /** Nivel 2: lo que ve la red ahora, lo que come la regla escrita a mano que cuenta el sitio que queda, y lo que comía la red con sus ojos al cambiar. */
  vision: Vision;
  ruleHelp: number;
  eyesMean: number | null;
  /** Lo que come la red jugando SIN dado (la mejor jugada siempre), ahora y la de sus ojos al cambiar de nivel (null si aún no hay partidas para medirlo). */
  skill: number | null;
  eyesSkill: number | null;
  /** De las últimas partidas, la parte que acabó encerrada (0..1; null si aún no hay datos). */
  trapped: number | null;
}

export type AutoAct = 'reset' | 'watch' | 'train' | 'vision';
export interface AutoStep extends ScriptStep<AutoCtx> {
  act: AutoAct;
  /** Solo `train`: cuántas partidas. */
  count?: number;
  /** Solo `vision`: a qué nivel se pasa. */
  to?: Vision;
}
export interface AutoApi extends ScriptApi<AutoCtx> {
  /** Red nueva en el nivel 1 (sus ojos). */
  reset(): void | Promise<void>;
  /** Cambia lo que ve la red (red nueva y vacía). */
  setVision(v: Vision): void | Promise<void>;
  /** Una partida despacio. */
  watch(): Promise<void>;
  /** `n` partidas deprisa. */
  train(n: number): Promise<void>;
}

export const WINDOW = 20;
/** Una cifra con el separador decimal del idioma: 12,4 (en inglés, 12.4). */
export const num = (x: number | null, d = 1, l: Locale = currentLocale()): string => (x === null ? '–' : fmtDec(x, d, l));
const how = (c: AutoCtx, l: Locale): string => {
  const T = snakeUiText(l), d = c.last?.death, t = c.last?.trapped, what = d === 'pared' ? T.wall : T.tail;
  return d === 'vueltas' ? T.howLoops : d === 'pared' || d === 'cuerpo' ? (t ? T.howTrapped(what) : T.howCrashed(what)) : T.howEnded;
};

const pct = (x: number | null, l: Locale): string => (x === null ? '–' : fmtPct(Math.round(x * 100), l));

/** Nivel 1 y nivel 2, uno detrás de otro (corto): primero con sus ojos, luego la misma red con la ayuda que escribió una persona. */
export function buildScript(l: Locale = currentLocale()): AutoStep[] {
  const T = snakeUiText(l), A = T.auto;
  return [
    { act: 'reset', after: () => A.reset, hold: 4200 },
    { act: 'watch', before: () => A.first,
      after: (c) => A.firstAfter(how(c, l), T.eats(c.last?.food ?? 0)), hold: 2800 },
    { act: 'train', count: 100, before: () => A.hundred,
      after: (c) => A.hundredAfter(c.games, num(c.mean20, 1, l), pct(c.trapped, l)), hold: 4600 },
    { act: 'vision', to: 'ayuda', before: () => A.level2,
      after: () => A.level2After, hold: 4600 },
    { act: 'train', count: 100, before: () => A.again,
      after: (c) => A.againAfter(c.games, num(c.mean20, 1, l), num(c.eyesMean, 1, l), num(c.skill, 0, l), num(c.eyesSkill, 0, l), num(c.ruleHelp, 0, l)), hold: 0, link: true },
  ];
}

export { readMs };
export type AutoRun = ScriptRun<AutoCtx>;
/** Ejecuta el guion paso a paso (el ejecutor genérico es `runScript`, de `src/viz/script.ts`). */
export function runAuto(script: AutoStep[], api: AutoApi, opts: { reduced?: boolean; log?: (s: AutoStep, ctx: AutoCtx) => void } = {}): Promise<AutoRun> {
  return runScript(script, api, async (s) => {
    if (s.act === 'reset') await api.reset();
    else if (s.act === 'vision') await api.setVision(s.to ?? 'ayuda');
    else if (s.act === 'watch') await api.watch();
    else await api.train(s.count ?? 10);
  }, opts);
}
