/**
 * «Míralo solo» (laberinto): con el instinto solo ya llega; practica un laberinto y diez más, y se ve cuántos pasos ahorra.
 * El guion son DATOS; lo ejecuta `runScript` (`src/viz/script.ts`). Los textos salen de lo que pasó de verdad (`AutoCtx`).
 */
import { runScript, type ScriptApi, type ScriptRun, type ScriptStep } from '../viz/script';
import { currentLocale, type Locale } from '../i18n/core';
import { mazeText } from '../i18n/maze';

export interface AutoCtx {
  /** Laberintos practicados, intentos hechos practicando y en cuántos llegó. */
  practised: number;
  attempts: number;
  arrived: number;
  /** % de los practicados en los que llega (null sin practicar) y % de los 100 nuevos. */
  own: number | null;
  fresh: number;
  /** El último intento andado. */
  walk: { solved: boolean; steps: number } | null;
  /** % de la regla a mano y del instinto solo (sin red entrenada), en los mismos 100. */
  rule: number;
  instinct: number;
  /** Pasos de media en esos 100: la red de ahora y el instinto solo. */
  steps: number;
  instinctSteps: number;
}

export type AutoAct = 'reset' | 'practise' | 'retry' | 'try';
export interface AutoStep extends ScriptStep<AutoCtx> { act: AutoAct; count?: number }
export interface AutoApi extends ScriptApi<AutoCtx> {
  /** Red nueva y vacía. */
  reset(): void | Promise<void>;
  practise(n: number): Promise<void>;
  /** Anda uno practicado, o uno nuevo. */
  retry(): Promise<void>;
  tryNew(): Promise<void>;
}

export function buildScript(l: Locale = currentLocale()): AutoStep[] {
  const T = mazeText(l), A = T.auto;
  const p = (x: number | null): string => (x === null ? '–' : T.pct(x));
  const walked = (c: AutoCtx): string => (c.walk?.solved ? A.walkOk(c.walk.steps) : A.walkNo);
  return [
    { act: 'reset', after: () => A.reset, hold: 4600 },
    { act: 'try', before: () => A.untrained, after: walked, hold: 2800 },
    { act: 'practise', count: 1, before: () => A.one, after: (c) => A.oneAfter(c.attempts, c.arrived, p(c.own), p(c.fresh), c.steps), hold: 5200 },
    { act: 'retry', before: () => A.again, after: walked, hold: 2800 },
    { act: 'try', before: () => A.other, after: (c) => walked(c) + A.otherAfter(p(c.fresh), c.steps, p(c.instinct), c.instinctSteps), hold: 4600 },
    { act: 'practise', count: 10, before: () => A.ten, after: (c) => A.tenAfter(c.practised, p(c.own), p(c.fresh), c.steps), hold: 4800 },
    { act: 'try', before: () => A.last, after: (c) => walked(c) + A.lastAfter(p(c.fresh), c.steps, p(c.instinct), c.instinctSteps, p(c.rule)), hold: 0, link: true },
  ];
}

export function runAuto(script: AutoStep[], api: AutoApi, opts: { reduced?: boolean; log?: (s: AutoStep, ctx: AutoCtx) => void } = {}): Promise<ScriptRun<AutoCtx>> {
  return runScript(script, api, async (s) => {
    if (s.act === 'reset') await api.reset();
    else if (s.act === 'practise') await api.practise(s.count ?? 1);
    else if (s.act === 'retry') await api.retry();
    else await api.tryNew();
  }, opts);
}
