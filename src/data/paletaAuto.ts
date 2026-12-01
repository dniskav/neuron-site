/**
 * «Míralo solo» (Paleta): el guion como DATOS; el ejecutor es el genérico `runScript` (`src/viz/script.ts`), que no sabe nada del DOM.
 * Los textos son funciones de lo que pasó de verdad (`AutoCtx`): los «X de Y» salen de las bolas reales.
 */
import type { Locale } from '../i18n/core';
import { paletaText } from '../i18n/paleta';
import { readMs, runScript, type ScriptApi, type ScriptRun, type ScriptStep } from '../viz/script';

/** Lo que ha pasado hasta ahora; los textos salen de aquí. */
export interface AutoCtx {
  kind: 'solo' | 'equipo';
  walls: boolean;
  /** ¿Hay un bloque en el campo? */
  block: boolean;
  /** ¿Las neuronas del medio se doblan? (solo cuenta con el equipo) */
  curve: boolean;
  /** Caídas guardadas. */
  n: number;
  /** Las últimas bolas (hasta `WINDOW`): atrapadas y total. */
  recent: { ok: number; total: number };
  /** La última bola lanzada. */
  last: { ok: boolean; pred: number; land: number } | null;
}

export type AutoAct = 'reset' | 'launch' | 'walls' | 'block' | 'team' | 'curve';
export interface AutoStep extends ScriptStep<AutoCtx> {
  act: AutoAct;
  /** Solo `launch`: cuántas bolas. */
  count?: number;
  /** Solo `curve` y `block`: encender (true) o apagar la curva del equipo / el bloque. */
  on?: boolean;
  /** Solo `launch`: con animación completa (una a una, con calma). */
  slow?: boolean;
}

export interface AutoApi extends ScriptApi<AutoCtx> {
  reset(): void | Promise<void>;
  launch(count: number, slow: boolean): Promise<void>;
  walls(on: boolean): void;
  block(on: boolean): void;
  team(): void;
  curve(on: boolean): void;
}

export const WINDOW = 20;
const pct = (c: AutoCtx): number => (c.recent.total ? Math.round((c.recent.ok / c.recent.total) * 100) : 0);

export function buildScript(locale?: Locale): AutoStep[] {
  const T = paletaText(locale).auto;
  const lastOk = (c: AutoCtx): boolean => !!(c.last && c.last.ok);
  return [
    { act: 'reset', after: () => T.intro, hold: 3600 },
    { act: 'launch', count: 1, slow: true, before: () => T.firstBefore, after: (c) => T.firstAfter(lastOk(c)), hold: 2600 },
    { act: 'launch', count: 1, slow: true, after: (c) => T.second(c.n), hold: 1800 },
    { act: 'launch', count: 10, before: () => T.severalBefore, after: (c) => T.several(c.n, c.recent.ok, c.recent.total), hold: 2000 },
    { act: 'launch', count: 20, after: (c) => T.learned(c.n, c.recent.ok, c.recent.total), hold: 3400 },
    { act: 'launch', count: 1, slow: true, before: () => T.unseenBefore, after: (c) => T.unseenAfter(lastOk(c)), hold: 2600 },
    { act: 'walls', after: () => T.walls, hold: 1800 },
    { act: 'launch', count: 30, before: () => T.soloBefore, after: (c) => T.soloWalls(c.recent.ok, c.recent.total), hold: 4200 },
    { act: 'team', after: () => T.team, hold: 3000 },
    { act: 'launch', count: 100, before: () => T.hundredBefore, after: (c) => T.teamFirst(c.n, c.recent.ok, c.recent.total), hold: 2200 },
    { act: 'launch', count: 100, after: (c) => T.teamMore(c.n, c.recent.ok, c.recent.total, pct(c)), hold: 3000 },
    { act: 'curve', on: false, after: () => T.curveOff, hold: 3000 },
    { act: 'launch', count: 100, before: () => T.noCurveBefore, after: (c) => T.noCurve(c.recent.ok, c.recent.total, pct(c)), hold: 3800 },
    { act: 'curve', on: true, after: () => T.curveOn, hold: 2200 },
    { act: 'launch', count: 100, after: (c) => T.withCurve(c.recent.ok, c.recent.total, pct(c)), hold: 3200 },
    { act: 'block', on: true, after: () => T.block, hold: 3600 },
    { act: 'launch', count: 10, before: () => T.blockBefore, after: (c) => T.blockAfter(c.recent.ok, c.recent.total), hold: 0, link: true },
  ];
}

export { readMs };
export type AutoRun = ScriptRun<AutoCtx>;
/** Ejecuta el guion paso a paso (el ejecutor genérico es `runScript`, de `src/viz/script.ts`). */
export function runAuto(script: AutoStep[], api: AutoApi, opts: { reduced?: boolean; log?: (s: AutoStep, ctx: AutoCtx) => void } = {}): Promise<AutoRun> {
  return runScript(script, api, async (s) => {
    if (s.act === 'reset') await api.reset();
    else if (s.act === 'launch') await api.launch(s.count ?? 1, !!s.slow);
    else if (s.act === 'walls') api.walls(true);
    else if (s.act === 'block') api.block(s.on !== false);
    else if (s.act === 'team') api.team();
    else if (s.act === 'curve') api.curve(s.on !== false);
  }, opts);
}
