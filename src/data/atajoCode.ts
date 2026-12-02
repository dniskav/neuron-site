/**
 * El código real que enseña el panel </> de «¿Vale la pena el atajo?» y el que copia el panel del cerebro. Cada bloque corresponde
 * a algo de `src/data/atajo.ts` (`makeMaze`, `newNet`, `walkDir`, `valuesOf`, `pickOf`, `Session.practiseOne`, `bestRule`). Los
 * nombres no se traducen.
 */
import { currentLocale, fmtInt, type Locale } from '../i18n/core';
import { atajoText } from '../i18n/atajo';
import { renderLines, type CodeLine, type CodeMode } from './ensenaleCode';
import { BONUS, COST, EPS, EXTRA, HIDDEN, IN_N, K_HI, K_LO, LR, MEMORY, OUT_N, PAIRS, REPLAY, SIZE, SLOW_AT, SLOWER_AT, TRY_TUNNEL, WARMUP } from './atajo';

export interface AtajoCodeState {
  seed: number;
  /** Laberintos practicados. */
  trained: number;
  probe: number[] | null;
  open: { ej: boolean; ex: boolean };
  mode: CodeMode;
  cur: { g: string; i: number } | null;
}
export function newAtajoCodeState(): AtajoCodeState {
  return { seed: 1, trained: 0, probe: null, open: { ej: false, ex: false }, mode: 'exam', cur: null };
}

/*SNIP-START*/
export function buildLines(cs: AtajoCodeState, l: Locale = currentLocale()): CodeLine[] {
  const C = atajoText(l).code;
  const L: CodeLine[] = [];
  const add = (t: string, o?: Partial<CodeLine>): void => { L.push({ ...(o || {}), t } as CodeLine); };
  const shape = '[' + IN_N + ', ' + HIDDEN + ', ' + OUT_N + ']';
  add('import { NetworkN, Adam, relu, linear, setRandom, seededRandom } from "@dniskav/neuron";');
  add('');
  add(C.maze);
  add('const TUNEL = ' + COST + ', LADO = ' + SIZE + ';');
  add('const deposito = Math.round((' + K_LO + ' + ' + (K_HI - K_LO) + ' * Math.random()) * enLineaRecta(inicio, meta)) + ' + EXTRA + ';');
  add('');
  add(C.net);
  add('setRandom(seededRandom(' + (cs.seed + 10) + '));   ' + C.born);
  add('const red = new NetworkN(' + shape + ', { activations: [relu, linear], optimizer: () => new Adam() });');
  add('setRandom(null);');
  add('const nace = red.getWeights();');
  add('nace.fill(0, nace.length - ' + (HIDDEN + 1) * OUT_N + ');   ' + C.mute);
  add('red.setWeights(nace);');
  add('');
  add(C.goal);
  add('function decidirOMirarLaMeta() {', { m: 'exam' });
  add('  if (pasosAndandoHastaLaMeta() <= combustible) return null;   ' + C.goalWhy, { m: 'exam' });
  add('  return decidir();');
  add('}');
  add('');
  add(C.walker);
  add('function explorar() {   ' + C.reason, { m: 'exam' });
  add('  const nuevas = abiertas().filter((d) => !pisada(vecina(d)) && !huecoCerrado(rayosX(d)));   ' + C.prune);
  add('  if (!nuevas.length) return { d: porDondeLlegue(), motivo: "vuelvo" };   ' + C.back);
  add('  const d = laQueMasAcerca(nuevas);');
  add('  const motivo = nuevas.length === 1 ? "unica" : empataEnDistancia(d, nuevas) ? "empate" : "masCerca";');
  add('  return { d, motivo };');
  add('}');
  add('');
  add(C.sees);
  add('const mira = (pared) => dieciseisNumeros(combustible, brujula(), marcas, rayosX(pared));', { m: 'exam' });
  add('');
  add(C.decide);
  add('function decidir() {', { m: 'exam' });
  add('  if (combustible < TUNEL) return null;');
  add('  const valen = paredes().map((p) => ({ p, v: red.predict(mira(p))[0] }));', { m: 'exam' });
  add('  const mejor = valen.sort((a, b) => b.v - a.v)[0];', { m: 'exam' });
  add('  return mejor && mejor.v > 0 ? mejor.p : null;', { m: 'exam' });
  add('}');
  add('const jugar = (pared) => (pared === null ? avanzar(explorar().d, 1) : abrirYCruzar(pared, TUNEL));');
  add('');
  add(C.memory);
  add('callejones.add(...desandados);   ' + C.memoryDead);
  add('const cambio = laMasPrometedora(situacionesFallidas, noProbadasDesdeEseCamino);   ' + C.memoryNew);
  add('guion = [...caminoSinVueltas(cambio.donde), cambio.otraCosa];');
  add('');
  add(C.points);
  add('const puntos = () => (casilla === meta ? 1 + ' + BONUS + ' * combustible / deposito : 0);');
  add('');
  add(C.learn(fmtInt(cs.trained, l)));
  add('const paso = (n) => ' + LR + ' * (n < ' + SLOW_AT + ' ? 1 : n < ' + SLOWER_AT + ' ? 0.3 : 0.1);   ' + C.slower);
  add('for (let k = 0; k < cuantos; k++, n++) {', { m: 'learn' });
  add('  const situaciones = pasear(nuevoLaberinto(), n < ' + WARMUP + ' || Math.random() < ' + EPS + ' ? alAzar(' + TRY_TUNNEL + ') : decidirOMirarLaMeta);   ' + C.walk);
  add('  for (let j = 0; j < ' + PAIRS + '; j++) {');
  add('    const s = alAzar(situaciones), p = alAzar(s.paredes);');
  add('    const abriendo = s.copia().jugar(p).hastaElFinal(decidirOMirarLaMeta).puntos();   ' + C.twice, { m: 'learn' });
  add('    const andando = s.copia().jugar(null).hastaElFinal(decidirOMirarLaMeta).puntos();', { m: 'learn' });
  add('    recordar({ ve: s.mira(p), vale: abriendo - andando });   ' + C.diff, { m: 'learn' });
  add('    for (let i = 0; i < ' + REPLAY + '; i++) {   ' + C.replay + ' (' + fmtInt(MEMORY, l) + ')');
  add('      const r = alAzar(recuerdos);');
  add('      red.train(r.ve, [r.vale], paso(n));', { m: 'learn' });
  add('    }');
  add('  }');
  add('}');
  add('');
  add(C.rule);
  add('const regla = (pared) => t[0] + t[1] * acerca / 3 + t[2] * salidas / 3 + t[4] * margen /* … */ + t[21] * dosSalidas;');
  return L;
}
/*SNIP-END*/

export function rawText(cs: AtajoCodeState, l?: Locale): string { return buildLines(cs, l).map((x) => x.t).join('\n'); }
export function renderCodeHtml(cs: AtajoCodeState, l?: Locale): string { return renderLines(buildLines(cs, l)); }

const r4 = (x: number): number => Math.round(x * 10000) / 10000;
const SHOWN = 12;

/*BRAIN-START*/
/** El código para llevarse la red: todos sus números. Con `short`, solo los primeros (lo que se enseña en el panel). */
export function brainText(flat: number[], trained: boolean, short = false, l: Locale = currentLocale()): string {
  const C = atajoText(l).code;
  const list = (short ? flat.slice(0, SHOWN) : flat).map(r4).join(', ');
  return [
    'import { NetworkN, relu, linear } from "@dniskav/neuron";', '',
    trained ? C.learned(fmtInt(flat.length, l)) : C.random,
    'const aprendido = [' + list + (short ? ',' : '') + '];',
    ...(short ? [C.more(fmtInt(flat.length - SHOWN, l))] : []),
    '',
    C.putBack,
    'const red = new NetworkN([' + IN_N + ', ' + HIDDEN + ', ' + OUT_N + '], { activations: [relu, linear] });',
    'red.setWeights(aprendido);',
  ].join('\n');
}
/*BRAIN-END*/
