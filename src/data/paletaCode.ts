/**
 * El código real que muestra el panel </> de «¿Dónde caerá?»: se construye con las caídas guardadas de verdad y con el
 * modelo que hay ahora (la neurona sola o el equipo), así que lo que se ve es lo que entrena. Y el panel del cerebro:
 * los números aprendidos.
 */
import { NetworkN, linear, sigmoid, tanh } from '@dniskav/neuron';
import { renderLines, type CodeLine, type CodeMode } from './ensenaleCode';
import type { Locale } from '../i18n/core';
import { paletaText } from '../i18n/paleta';
import { HIDDEN, INIT_SEED, LR, TEAM, passesFor, teamActNames, type Drop, type Kind, type Team } from './paleta';

export interface PaletaCodeState {
  kind: Kind;
  walls: boolean;
  /** Techo y rebote en la paleta (por defecto: techo sí, rebote no). Solo cambian qué bolas llegan, no lo que se aprende. */
  ceiling?: boolean;
  rebound?: boolean;
  /** Hay un bloque que la red no ve. */
  block?: boolean;
  /** Los interruptores del equipo. */
  team: Team;
  /** Las caídas guardadas (las más recientes al final). */
  saved: Drop[];
  probe: number[] | null;
  open: { ej: boolean; ex: boolean };
  mode: CodeMode;
  cur: { g: string; i: number } | null;
}

const LIM = 8, SHOW = 3;
/** Los nombres distintos de activaciones, en orden, para el import. */
const importNames = (a: string[]): string => [...new Set(a)].join(', ');
const f2 = (x: number): string => x.toFixed(2);
const cl = (d: Drop): string => '{ x: ' + f2(d.x) + ', inclinacion: ' + f2(d.slope) + ', altura: ' + f2(d.y) + ', cayo: ' + f2(d.land) + ' }';

export function newPaletaCodeState(): PaletaCodeState {
  return { kind: 'solo', walls: false, team: { ...TEAM }, saved: [], probe: null, open: { ej: false, ex: false }, mode: 'exam', cur: null };
}

/*SNIP-START*/
export function buildLines(cs: PaletaCodeState, locale?: Locale): CodeLine[] {
  const T = paletaText(locale).code;
  const L: CodeLine[] = [], solo = cs.kind === 'solo', saved = cs.saved, nom = solo ? 'neurona' : 'red';
  const add = (t: string, o?: Partial<CodeLine>): CodeLine => { const l = { ...(o || {}), t } as CodeLine; L.push(l); return l; };
  const acts = teamActNames(cs.team);
  add(solo ? 'import { NetworkN, Adam, linear, setRandom, seededRandom } from "@dniskav/neuron";' : 'import { NetworkN, Adam, ' + importNames(acts) + ', setRandom, seededRandom } from "@dniskav/neuron";');
  add('');
  if (saved.length) {
    add(T.saved(saved.length));
    add('const caidas = [');
    const coll = saved.length > LIM && !cs.open.ej;
    saved.forEach((d, i) => {
      add('  ' + cl(d) + ',', { grp: 'ej', i, hid: coll && i >= SHOW });
      if (coll && i === SHOW - 1) add(T.more(saved.length - SHOW), { more: 'ej', disp: true });
    });
    if (saved.length > LIM && cs.open.ej) add(T.less, { less: 'ej', disp: true });
    add('];');
  } else add('const caidas = [];   ' + T.none);
  add('');
  if (solo) {
    add(T.soloIntro);
    add('setRandom(seededRandom(' + INIT_SEED + '));   ' + T.born);
    add('const neurona = new NetworkN([3, 1], { activations: [linear], optimizer: () => new Adam() });');
    add('setRandom(null);');
  } else {
    add(T.teamIntro(HIDDEN));
    add('setRandom(seededRandom(' + INIT_SEED + '));   ' + T.born);
    add(T.acts(cs.team.curve, cs.team.bounded));
    add('const red = new NetworkN([3, ' + HIDDEN + ', 1], { activations: [' + acts.join(', ') + '], optimizer: () => new Adam() });');
    add('setRandom(null);');
  }
  add('');
  add(T.predict(solo));
  add('const dondeCae = ' + nom + '.predict([bola.x, bola.inclinacion, bola.altura])[0];', { m: 'exam' });
  add('paleta.irA(dondeCae);', { m: 'exam' });
  add('');
  add(T.keep);
  add('caidas.push({ x: bola.x, inclinacion: bola.inclinacion, altura: bola.altura, cayo: bola.xAbajo });');
  add('');
  add(T.review);
  const np = passesFor(cs.kind, saved.length);
  add('for (let repaso = 0; repaso < ' + np + '; repaso++)');
  add('  for (const c of caidas)');
  add('    ' + nom + '.train([c.x, c.inclinacion, c.altura], [c.cayo], ' + LR[cs.kind] + ');', { m: 'learn' });
  if (cs.walls) { add(''); add(T.wallsNote(solo, cs.team.curve)); }
  if (cs.rebound) {
    add('');
    add(T.rebound);
    add(T.ceiling(cs.ceiling !== false));
    add(T.pairs(!!cs.block));
  }
  if (cs.block) {
    add('');
    add(T.block1(solo));
    add(T.block2(solo));
    add(T.block3);
  }
  return L;
}
/*SNIP-END*/

/** El texto copiable (sin las líneas «… y N más»). */
export function rawText(cs: PaletaCodeState, locale?: Locale): string {
  return buildLines(cs, locale).filter((l) => !l.disp).map((l) => l.t).join('\n');
}
export function renderCodeHtml(cs: PaletaCodeState, locale?: Locale): string { return renderLines(buildLines(cs, locale)); }

const r3 = (x: number): number => Math.round(x * 1000) / 1000;

/*BRAIN-START*/
export function brainText(kind: Kind, flat: number[], verdict: string, trained: boolean, team: Team = TEAM, locale?: Locale): string {
  const T = paletaText(locale).code, solo = kind === 'solo', acts = teamActNames(team);
  return [
    'import { NetworkN' + (solo ? ', linear' : ', ' + importNames(acts)) + ' } from "@dniskav/neuron";', '',
    trained ? T.learned(flat.length) : T.untrained,
    'const aprendido = [' + flat.map(r3).join(', ') + '];', '',
    T.load(solo),
    solo ? 'const neurona = new NetworkN([3, 1], { activations: [linear] });' : 'const red = new NetworkN([3, ' + HIDDEN + ', 1], { activations: [' + acts.join(', ') + '] });',
    (solo ? 'neurona' : 'red') + '.setWeights(aprendido);',
    (solo ? 'neurona' : 'red') + '.predict([0.30, 0.50, 1.00])[0];   // → ' + verdict,
  ].join('\n');
}
/*BRAIN-END*/

/** Lo que dice una red con los números redondeados del panel para una bola en x = 0,3, inclinación 0,5 y altura 1 (el techo). */
export function verdictOf(kind: Kind, flat: number[], team: Team = TEAM): string {
  const n = kind === 'solo' ? new NetworkN([3, 1], { activations: [linear] }) : new NetworkN([3, HIDDEN, 1], { activations: [team.curve ? tanh : linear, team.bounded ? sigmoid : linear] });
  n.setWeights(flat.map(r3));
  return f2(n.predict([0.3, 0.5, 1])[0]);
}
