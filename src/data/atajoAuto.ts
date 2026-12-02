/**
 * «Míralo solo» (atajo): sin practicar nunca abre; practica un poco, repite el mismo laberinto, practica mucho y compara.
 * El guion son DATOS; lo ejecuta `runScript` (`src/viz/script.ts`). Los textos salen de lo que pasó de verdad (`AtajoCtx`).
 */
import { runScript, type ScriptApi, type ScriptRun, type ScriptStep } from '../viz/script';
import { currentLocale, type Locale } from '../i18n/core';
import { atajoText } from '../i18n/atajo';
import { FEW, MANY } from './atajo';

export interface AtajoCtx {
  /** Laberintos practicados. */
  trained: number;
  /** El último intento andado. */
  walk: { solved: boolean; left: number; tunnels: number } | null;
  /** % de llegadas en los 1.000 nuevos: la red de ahora y las reglas. */
  net: number;
  never: number;
  aim: number;
  rule: number;
}
export type AtajoAct = 'reset' | 'practise' | 'again' | 'try';
export interface AtajoStep extends ScriptStep<AtajoCtx> { act: AtajoAct; count?: number }
export interface AtajoApi extends ScriptApi<AtajoCtx> {
  reset(): void | Promise<void>;
  practise(n: number): Promise<void>;
  /** El mismo laberinto otra vez, o uno nuevo. */
  again(): Promise<void>;
  tryNew(): Promise<void>;
}

export function buildScript(l: Locale = currentLocale()): AtajoStep[] {
  const T = atajoText(l), A = T.auto, p = T.pct;
  const walked = (c: AtajoCtx): string => (c.walk?.solved ? A.walkOk(c.walk.left, c.walk.tunnels) : A.walkNo(c.walk?.tunnels ?? 0));
  const after = (c: AtajoCtx): string => A.fewAfter(c.trained, p(c.net), p(c.never));
  const verdict = (c: AtajoCtx): string => A.sum(p(c.net), p(c.aim), p(c.rule)) + (c.net - c.rule < -2 ? T.ruleBetter : c.net - c.rule > 2 ? T.luck : T.tie);
  return [
    { act: 'reset', after: () => A.reset, hold: 4200 },
    { act: 'try', before: () => A.untrained, after: walked, hold: 3000 },
    { act: 'practise', count: FEW, before: () => A.few, after, hold: 4600 },
    { act: 'again', before: () => A.again, after: walked, hold: 3000 },
    { act: 'practise', count: MANY, before: () => A.many, after, hold: 4200 },
    { act: 'again', before: () => A.again, after: walked, hold: 3000 },
    { act: 'practise', count: MANY, before: () => A.many, after, hold: 4200 },
    { act: 'try', before: () => A.last, after: (c) => walked(c) + verdict(c), hold: 0, link: true },
  ];
}

export function runAuto(script: AtajoStep[], api: AtajoApi, opts: { reduced?: boolean; log?: (s: AtajoStep, ctx: AtajoCtx) => void } = {}): Promise<ScriptRun<AtajoCtx>> {
  return runScript(script, api, async (s) => {
    if (s.act === 'reset') await api.reset();
    else if (s.act === 'practise') await api.practise(s.count ?? FEW);
    else if (s.act === 'again') await api.again();
    else await api.tryNew();
  }, opts);
}
