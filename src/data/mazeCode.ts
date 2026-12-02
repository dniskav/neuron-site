/**
 * El código real que enseña el panel </> del laberinto y el que copia el panel del cerebro. Cada bloque corresponde a algo de
 * `src/data/maze.ts` (`newNet`, `Walk.mark`, `see`, `closedBranch`, `choices`, `options`, `odds`, `reward`, `Session.trainSome`/`learn`, `netPolicy`, `rightHand`). Los
 * nombres no se traducen.
 */
import { currentLocale, fmtInt, type Locale } from '../i18n/core';
import { mazeText } from '../i18n/maze';
import { renderLines, type CodeLine, type CodeMode } from './ensenaleCode';
import { CAP, EPS, GAMMA, HIDDEN, IN_N, LR, MEMORY, OUT_N, PRESS_STEPS, REPLAY, R_GOAL, R_TRIED, SYNC, TEMP, TICKETS, TRIED } from './maze';

export interface MazeCodeState {
  seed: number;
  /** Cuántos intentos lleva practicando. */
  attempts: number;
  probe: number[] | null;
  open: { ej: boolean; ex: boolean };
  mode: CodeMode;
  cur: { g: string; i: number } | null;
}

export function newMazeCodeState(): MazeCodeState {
  return { seed: 1, attempts: 0, probe: null, open: { ej: false, ex: false }, mode: 'exam', cur: null };
}

/*SNIP-START*/
export function buildLines(cs: MazeCodeState, l: Locale = currentLocale()): CodeLine[] {
  const C = mazeText(l).code;
  const L: CodeLine[] = [];
  const add = (t: string, o?: Partial<CodeLine>): void => { L.push({ ...(o || {}), t } as CodeLine); };
  const shape = '[' + IN_N + ', ' + HIDDEN + ', ' + OUT_N + ']';
  add('import { NetworkN, Adam, relu, linear, setRandom, seededRandom } from "@dniskav/neuron";');
  add('');
  add(C.net);
  add('setRandom(seededRandom(' + (cs.seed + 10) + '));   ' + C.born);
  add('const opciones = { activations: [relu, linear], optimizer: () => new Adam() };');
  add('const red = new NetworkN(' + shape + ', opciones);');
  add('const copia = new NetworkN(' + shape + ', opciones);');
  add('setRandom(null);');
  add('const nace = red.getWeights();');
  add('nace.fill(0, nace.length - ' + (HIDDEN + 1) * OUT_N + ');   ' + C.mute);
  add('red.setWeights(nace); copia.setWeights(nace);');
  add('');
  add(C.sees);
  add(C.marks);
  add('function marca(d) {', { m: 'exam' });
  add('  if (!abierta(casilla, d)) return 0;');
  add('  if (entrada[casilla] === d) return 3;');
  add('  return probados.has(pasillo(casilla, d)) ? ' + TRIED + ' : 1;');
  add('}');
  add('const mira = () => [0, 1, 2, 3].flatMap((d) => [0, 1, 2, 3].map((m) => (marca(d) === m ? 1 : 0)));', { m: 'exam' });
  add('');
  add(C.sight);
  add(C.rays);
  add('function descartada(d) {', { m: 'exam' });
  add('  const rama = [vecina(casilla, d)];');
  add('  for (const c of rama) {   ' + C.grows);
  add('    if (!veoCentro(c) || c === meta) return false;');
  add('    for (const lado of [0, 1, 2, 3]) {');
  add('      if (!veoLado(c, lado)) return false;   ' + C.hidden);
  add('      if (abierta(c, lado)) anadirSiNueva(rama, vecina(c, lado));');
  add('    }');
  add('  }');
  add('  return true;   ' + C.closed);
  add('}');
  add('const noDescartadas = () => [0, 1, 2, 3].filter((d) => abierta(casilla, d) && !descartada(d));');
  add('');
  add(C.instinct);
  add('function opciones() {', { m: 'exam' });
  add('  if (veoCentro(meta)) return [primerPasoHacia(meta)];   ' + C.goalSeen);
  add('  const o = noDescartadas();');
  add('  const nuevas = o.filter((d) => marca(d) === 1);');
  add('  if (nuevas.length) return nuevas;   ' + C.onlyNew);
  add('  if (!acabaDeDarLaVuelta || o.length < 2) return o;   ' + C.noBounce);
  add('  return o.filter((d) => d !== opuesta(ultima));');
  add('}');
  add('const PAPELETAS = [' + TICKETS.join(', ') + '];   ' + C.tickets);
  add('function elegir(entre) {', { m: 'exam' });
  add('  const valen = red.predict(mira()), mejorValor = Math.max(...entre.map((d) => valen[d]));', { m: 'exam' });
  add('  return sorteo(entre, entre.map((d) => PAPELETAS[marca(d)] * Math.exp((valen[d] - mejorValor) / ' + TEMP + ')));   ' + C.blend, { m: 'exam' });
  add('}');
  add('');
  add(C.points);
  add('const puntos = (m) => (casilla === meta ? ' + R_GOAL + ' : m === ' + TRIED + ' ? ' + R_TRIED + ' : 0);   ' + C.pointsOf);
  add('');
  add(C.attempts(fmtInt(cs.attempts, l)));
  add(C.learn(fmtInt(PRESS_STEPS, l)));
  add('for (let i = 0; i < ' + PRESS_STEPS + '; i++) {');
  add('  if (acabado()) empezar(alAzar(practicados));   ' + C.ends(CAP));
  add('  const ve = mira();');
  add('  const jugada = Math.random() < ' + EPS + ' ? alAzar(opciones()) : elegir(opciones());   ' + C.chance, { m: 'learn' });
  add('  const m = marca(jugada);');
  add('  andar(jugada);   ' + C.chalk);
  add('  recordar({ ve, jugada, premio: puntos(m), luego: casilla === meta ? null : mira(), opciones: casilla === meta ? [] : opciones() });   ' + C.memory(fmtInt(MEMORY, l)));
  add('  for (let k = 0; k < ' + REPLAY + '; k++) {   ' + C.replay);
  add('    const r = alAzar(recuerdos);');
  add('    const valen = red.predict(r.ve);', { m: 'learn' });
  add('    valen[r.jugada] = r.premio;');
  add('    if (r.luego) { const q = copia.predict(r.luego); valen[r.jugada] += ' + GAMMA + ' * Math.max(...r.opciones.map((d) => q[d])); }', { m: 'learn' });
  add('    red.train(r.ve, valen, ' + LR + ');', { m: 'learn' });
  add('  }');
  add('  if (++andados % ' + SYNC + ' === 0) copia.setWeights(red.getWeights());');
  add('}');
  add('');
  add(C.notes);
  add('if (casilla === meta) for (const p of probados) if (!caminoDeLlegada.has(p)) apuntes[laberinto].add(p);   ' + C.noted);
  add('probados = new Set(apuntes[laberinto]);   ' + C.reuse);
  add('');
  add(C.move);
  add('andar(elegir(opciones()));', { m: 'exam' });
  add('');
  add(C.rule);
  add('const regla = [derecha, recto, izquierda, atras].find((d) => abierta(casilla, d));');
  return L;
}
/*SNIP-END*/

export function rawText(cs: MazeCodeState, l?: Locale): string { return buildLines(cs, l).map((x) => x.t).join('\n'); }
export function renderCodeHtml(cs: MazeCodeState, l?: Locale): string { return renderLines(buildLines(cs, l)); }

const r4 = (x: number): number => Math.round(x * 10000) / 10000;
const SHOWN = 12;

/*BRAIN-START*/
/** El código para llevarse la red: todos sus números. Con `short`, solo los primeros (lo que se enseña en el panel). */
export function brainText(flat: number[], trained: boolean, short = false, l: Locale = currentLocale()): string {
  const C = mazeText(l).code;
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
