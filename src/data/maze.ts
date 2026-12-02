/**
 * «¿Aprendió o se lo sabe de memoria?» (Laberinto). Todo lo que NO es dibujo, puro y determinista (con semilla): los laberintos,
 * las marcas, lo que ve la red, los puntos, cómo aprende sola, la red real de @dniskav/neuron, la regla escrita a mano y los
 * marcadores.
 *
 * Qué se hace, tal cual:
 *  - Laberintos perfectos de 6×6 (excavados en profundidad). La casilla de inicio y la meta se sortean en cada laberinto, con al
 *    menos `MIN_APART` pasos de camino entre ellas.
 *  - ✍ El PROGRAMA lleva las marcas de cada intento (como quien marca pasillos con tiza): qué pasillos ya recorrió y por cuál
 *    llegó la primera vez a cada casilla. La red ve, en cada dirección, una de cuatro: pared, sin probar, ya probada, o «por aquí
 *    llegué». No ve nada más: no sabe dónde está ni dónde queda la meta.
 *  - La red aprende SOLA, probando (Q-learning): nadie le dice la jugada buena. De cada jugada aprende cuántos puntos puede
 *    esperar (los de ese paso más `GAMMA` por lo mejor que espera en la casilla siguiente, calculado con una copia de la red que
 *    se renueva cada `SYNC` pasos). Repasa además jugadas antiguas guardadas.
 *  - ✍ Los puntos los eligió una persona (ver `reward`): llegar a la meta, +1; meterse otra vez por un pasillo ya probado, −1.
 *  - ✍ El INSTINTO lo escribió una persona y actúa desde antes de practicar (ver `options` y `odds`): si ve la meta, va; si no,
 *    mientras quede algo sin probar sortea SOLO entre eso; cuando no queda, entre volver por donde llegó (10 papeletas) y repetir
 *    lo ya probado (3). La red solo multiplica
 *    esas papeletas según lo que ha aprendido (al nacer sus 4 salidas valen 0: manda solo el instinto). El instinto tampoco deja
 *    ir y venir: tras darse la vuelta no se la da otra vez si hay otra opción. Practicando además prueba,
 *    1 de cada 10 pasos, al azar.
 *  - Lo que se midió y hay que decir: el instinto SOLO, sin practicar, ya llegó en todas las pruebas; practicar la red solo le
 *    ahorra unos pocos pasos (y con un solo laberinto a veces lo empeora). El mismo instinto sin sorteo anda aún menos.
 *  - ✍ Apuntes por laberinto practicado (del PROGRAMA, no de la red): cuando llega a la meta, se guardan los pasillos que de
 *    verdad recorrió y no eran el camino por el que llegó (callejones). Al REPETIR ese laberinto empiezan marcados como «ya
 *    probada»: misma red, sin entrenar, y el programa no deja volver a entrar en ellos. No se usan al practicar ni
 *    en los marcadores (que miden instinto × red con la vista).
 *  - Solo se elige entre las direcciones ABIERTAS: no puede atravesar paredes. Qué se elige: un sorteo de instinto × red.
 *  - Se puede repetir un laberinto nuevo (`Trial`): usa apuntes si antes llegó; no toca la red, los practicados ni los marcadores.
 *  - ✍ La VISTA la calcula el programa (ver «La VISTA» más abajo): antes de cada paso quita de las elegibles las direcciones cuyo
 *    trozo se ve entero, cerrado y sin meta. Es un filtro escrito por una persona, NO algo que la red aprenda; sus 16 entradas no
 *    cambian. Vale al practicar, al probar y en los marcadores; moverse al azar usa la misma vista; la regla a mano, no.
 *  - El camino más corto lo calcula un programa solo para colocar la meta lejos y para comparar los pasos: la red no lo ve.
 *  - Una regla escrita a mano por una persona («no sueltes la pared de la derecha») llega siempre.
 * Se probó antes con «huellas por casilla» y con «solo sabe en qué casilla está» (esta no llegaba a aprender ni su propio
 * laberinto con estos puntos): el prototipo y las medidas, en `experiments/maze/`. Lo que afirma la pantalla: `tests/maze.test.ts`.
 */
import { Adam, NetworkN, linear, relu, seededRandom, setRandom } from '@dniskav/neuron';
import { mulberry32 } from '../viz/core/rng';
import { CurveHistory } from '../viz/learningCurve';

export const SIZE = 6;
export const CELLS = SIZE * SIZE;
/** Entre la casilla de inicio y la meta hay al menos estos pasos de camino. */
export const MIN_APART = 10;
/** Pasos máximos de un intento. */
export const CAP = CELLS * 4;
export const IN_N = 16;
export const HIDDEN = 24;
export const OUT_N = 4;
/** Cuántos pesos y sesgos tiene la red entera. */
export const NUMBERS = (IN_N + 1) * HIDDEN + (HIDDEN + 1) * OUT_N;
export const LR = 0.001;
/** ✍ Los puntos (los eligió una persona): llegar a la meta, y meterse otra vez por un pasillo ya probado. El resto, nada. */
export const R_GOAL = 1;
export const R_TRIED = -1;
/** Cuánto cuentan los puntos que espera DESPUÉS del paso. */
export const GAMMA = 0.8;
/** Practicando, además, 1 de cada 10 pasos va al azar a propósito. */
export const EPS = 0.1;
/** ✍ El instinto: las papeletas del sorteo según la marca (pared, sin probar, ya probada, por aquí llegué). */
export const TICKETS = [0, 1, 3, 10];
/** Cuánto pesa la opinión de la red sobre las papeletas: más pequeño, más. */
export const TEMP = 0.15;
/** Cuántas veces se sortea cada laberinto al medir un marcador (siempre con los mismos dados). */
export const SCORE_DRAWS = 3;
/** Las jugadas que recuerda, cuántas repasa tras cada paso y cada cuántos pasos se renueva la copia. */
export const MEMORY = 4000;
export const REPLAY = 2;
export const SYNC = 500;
/** Cuántos pasos anda (probando) cada vez que se pulsa «Practicar». */
export const PRESS_STEPS = 12000;
/** Cada cuántos pasos se apunta un punto en la curva (el % en laberintos nuevos). */
export const CURVE_EVERY = 1000;
/** Los laberintos «nuevos» del marcador: siempre los mismos 100, y nunca se practican. */
export const TEST_MAZES = 100;
export const TEST_SEED = 99;
/** Tope de laberintos practicados (para que medir no se haga lento). */
export const MAX_PRACTISED = 200;
/**
 * Escala del cerebro: cambio acumulado medio por neurona con el que una sección se llena al 63 % (ver `fillOf`).
 * Medido: ver `tests/maze.test.ts`.
 */
export const BRAIN_SCALE = 70;

/** 0 = arriba, 1 = derecha, 2 = abajo, 3 = izquierda (el orden de las 4 salidas de la red). */
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
export const DIRS = [0, 1, 2, 3];
/** Las cuatro marcas posibles de una dirección. */
export const WALL = 0, UNTRIED = 1, TRIED = 2, ENTRY = 3;
export type Mark = 0 | 1 | 2 | 3;
/** El color de cada marca en la pantalla (en ese orden). */
export const STATE_RGB = ['170,166,152', '126,224,164', '255,138,120', '106,167,255'];

export interface Maze {
  /** Por casilla, un bit por dirección abierta. */
  open: number[];
  /** Dónde empieza el paseo y dónde está la meta. */
  start: number;
  goal: number;
  /** Pasos hasta la meta desde cada casilla (lo calcula el programa; la red no lo ve). */
  dist: number[];
}

export const stepCell = (c: number, d: number): number => c + DX[d] + DY[d] * SIZE;
const neighbour = (c: number, d: number): number => {
  const x = (c % SIZE) + DX[d], y = ((c / SIZE) | 0) + DY[d];
  return x < 0 || y < 0 || x >= SIZE || y >= SIZE ? -1 : y * SIZE + x;
};
export const isOpen = (m: Maze, c: number, d: number): boolean => ((m.open[c] >> d) & 1) === 1;
export const opens = (m: Maze, c: number): number[] => DIRS.filter((d) => isOpen(m, c, d));
export const mazeKey = (m: Maze): string => m.open.join(',') + '|' + m.start + '>' + m.goal;
/** Pasos hasta la meta desde cada casilla (búsqueda en anchura). */
function distancesTo(open: number[], goal: number): number[] {
  const dist = new Array<number>(CELLS).fill(-1);
  dist[goal] = 0;
  const queue = [goal];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    for (const d of DIRS) if ((open[c] >> d) & 1) { const n = stepCell(c, d); if (dist[n] < 0) { dist[n] = dist[c] + 1; queue.push(n); } }
  }
  return dist;
}

/** Un laberinto al azar, perfecto (un solo camino entre dos casillas): excavado en profundidad. Salida y meta, sorteadas. */
export function makeMaze(rng: () => number): Maze {
  for (;;) {
    const open = new Array<number>(CELLS).fill(0), seen = new Set([0]), stack = [0];
    while (stack.length) {
      const c = stack[stack.length - 1];
      const free = DIRS.filter((d) => neighbour(c, d) >= 0 && !seen.has(neighbour(c, d)));
      if (!free.length) { stack.pop(); continue; }
      const d = free[(rng() * free.length) | 0], n = neighbour(c, d);
      open[c] |= 1 << d; open[n] |= 1 << ((d + 2) % 4);
      seen.add(n); stack.push(n);
    }
    const start = (rng() * CELLS) | 0, from = distancesTo(open, start);
    const far = from.map((x, c) => (x >= MIN_APART ? c : -1)).filter((c) => c >= 0);
    if (!far.length) continue;
    const goal = far[(rng() * far.length) | 0];
    return { open, start, goal, dist: distancesTo(open, goal) };
  }
}

/** Pasos del camino más corto de la salida a la meta (solo para comparar). */
export const shortestSteps = (m: Maze): number => m.dist[m.start];

/** El número de un pasillo (el que une dos casillas vecinas), se mire desde un lado o desde el otro. */
export const passage = (a: number, b: number): number => Math.min(a, b) * CELLS + Math.max(a, b);

/** Un intento: dónde está y las marcas que lleva el programa. */
export class Walk {
  cell: number;
  /** La última dirección andada (−1 al empezar; solo la usa la regla a mano). */
  last = -1;
  /** La de antes de la última (para saber si acaba de darse la vuelta). */
  before = -1;
  steps = 0;
  /** Los pasillos ya recorridos. */
  readonly used = new Set<number>();
  /** Por casilla, la dirección por la que se vuelve al sitio desde el que llegó la primera vez (−1: ninguna). */
  readonly entry: number[] = new Array<number>(CELLS).fill(-1);
  /** Los pasillos que la vista ha descartado desde las casillas por las que ha pasado (para dibujarlos). */
  readonly crossed = new Set<number>();
  private readonly been: boolean[] = new Array<boolean>(CELLS).fill(false);
  /** `known`: pasillos que el programa ya sabe que son callejón (apuntes de otras veces); empiezan como «ya probada». */
  constructor(readonly maze: Maze, readonly known: ReadonlySet<number> = new Set<number>()) { this.cell = maze.start; this.been[this.cell] = true; this.watch(); }
  private watch(): void {
    const bits = ruledMask(this.maze, this.cell);
    if (bits) for (const d of DIRS) if ((bits >> d) & 1) this.crossed.add(passage(this.cell, stepCell(this.cell, d)));
  }
  get solved(): boolean { return this.cell === this.maze.goal; }
  get done(): boolean { return this.solved || this.steps >= CAP; }
  /** La marca de la dirección `d` desde donde está. */
  mark(d: number): Mark {
    if (!isOpen(this.maze, this.cell, d)) return WALL;
    if (this.entry[this.cell] === d) return ENTRY;
    const p = passage(this.cell, stepCell(this.cell, d));
    return this.used.has(p) || this.known.has(p) ? TRIED : UNTRIED;
  }
  move(d: number): void {
    if (this.done || !isOpen(this.maze, this.cell, d)) return;
    const next = stepCell(this.cell, d);
    this.used.add(passage(this.cell, next));
    if (!this.been[next]) { this.been[next] = true; this.entry[next] = (d + 2) % 4; }
    this.cell = next; this.before = this.last; this.last = d; this.steps++;
    this.watch();
  }
  /** El camino de entrada: de donde está hacia atrás, siguiendo «por aquí llegué», hasta el inicio. */
  trail(): number[] {
    const out = [this.cell];
    for (let c = this.cell; this.entry[c] >= 0 && out.length <= CELLS;) { c = stepCell(c, this.entry[c]); out.push(c); }
    return out;
  }
  /** Los pasillos que recorrió y no están en el camino por el que ha llegado hasta aquí. */
  abandoned(): number[] {
    const trail = this.trail(), way = new Set(trail.slice(1).map((c, i) => passage(c, trail[i])));
    return [...this.used].filter((p) => !way.has(p));
  }
  /** Una foto del intento (para dibujarlo sin que cambie). */
  clone(): Walk {
    const w = new Walk(this.maze, this.known);
    w.cell = this.cell; w.last = this.last; w.before = this.before; w.steps = this.steps;
    this.used.forEach((k) => w.used.add(k));
    this.crossed.forEach((k) => w.crossed.add(k));
    this.entry.forEach((d, c) => { w.entry[c] = d; });
    this.been.forEach((b, c) => { w.been[c] = b; });
    return w;
  }
}

/** Lo que ve la red: 16 números; por cada dirección (↑ → ↓ ←), cuatro: pared, sin probar, ya probada, por aquí llegué (uno encendido). */
export function see(w: Walk): number[] {
  const x = new Array<number>(IN_N).fill(0);
  for (const d of DIRS) x[d * 4 + w.mark(d)] = 1;
  return x;
}

/** ✍ Los puntos del paso que se acaba de dar, por un pasillo que tenía la marca `m`. */
export const reward = (w: Walk, m: Mark): number => (w.solved ? R_GOAL : m === TRIED ? R_TRIED : 0);

/*
 * La VISTA del agente (la calcula el programa). Desde el centro de su casilla mira en línea recta; las paredes tapan.
 *
 *  - Un LADO de una casilla (pared o paso) se ve si hay una línea de visión hasta alguno de 5 puntos repartidos por él (del 10 %
 *    al 90 %: asomar solo por la esquina no cuenta).
 *  - Una CASILLA (por si está ahí la meta) se ve si hay línea de visión hasta su centro.
 *  - Una dirección abierta se DESCARTA solo si, entrando por ella, TODAS las casillas de detrás tienen el centro y los cuatro
 *    lados a la vista y la meta no está en ninguna: así se ve que es un trozo cerrado, sin salidas escondidas. Si algo queda
 *    oculto, no se descarta.
 * Las cuentas son con enteros (una casilla mide 20): da lo mismo en cualquier motor. Una línea que pasa justo por una esquina
 * cuenta como tapada.
 */
const U = 20, MID = 10, SAMPLES_AT = [2, 6, 10, 14, 18];

/** ¿Hay línea de visión desde el centro de la casilla `from` hasta el punto (px, py)? */
export function lineOfSight(m: Maze, from: number, px: number, py: number): boolean {
  const ox = (from % SIZE) * U + MID, oy = ((from / SIZE) | 0) * U + MID;
  const vx = px - ox, vy = py - oy, ax = Math.abs(vx), ay = Math.abs(vy);
  let cell = from;
  /* distancia (en unidades) hasta la siguiente línea de la rejilla en cada eje; se comparan t = nx/ax y ny/ay sin dividir */
  let nx = MID, ny = MID;
  for (;;) {
    const crossX = ax > 0 && nx < ax, crossY = ay > 0 && ny < ay;
    if (!crossX && !crossY) return true;
    if (crossX && crossY && nx * ay === ny * ax) return false;   // justo por una esquina
    const alongX = crossX && (!crossY || nx * ay < ny * ax);
    const d = alongX ? (vx > 0 ? 1 : 3) : vy > 0 ? 2 : 0;
    if (!isOpen(m, cell, d)) return false;
    cell = stepCell(cell, d);
    if (alongX) nx += U; else ny += U;
  }
}

/** ¿Se ve el lado `d` de la casilla `cell` desde `from`? */
export function seesSide(m: Maze, from: number, cell: number, d: number): boolean {
  const x = (cell % SIZE) * U, y = ((cell / SIZE) | 0) * U;
  return SAMPLES_AT.some((k) => lineOfSight(m, from, DY[d] ? x + k : x + (DX[d] > 0 ? U : 0), DX[d] ? y + k : y + (DY[d] > 0 ? U : 0)));
}
export const seesCell = (m: Maze, from: number, cell: number): boolean => lineOfSight(m, from, (cell % SIZE) * U + MID, ((cell / SIZE) | 0) * U + MID);

/** Las casillas de detrás de la dirección `d` si, desde `from`, se ve que ahí no hay salida ni meta; null si no se puede saber. */
export function closedBranch(m: Maze, from: number, d: number): number[] | null {
  if (!isOpen(m, from, d)) return null;
  const queue = [stepCell(from, d)], been = new Set([from, queue[0]]);
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    if (!seesCell(m, from, c) || c === m.goal) return null;
    for (const e of DIRS) {
      if (!seesSide(m, from, c, e)) return null;
      if (!isOpen(m, c, e)) continue;
      const next = stepCell(c, e);
      if (next === from && c !== stepCell(from, d)) return null;
      if (!been.has(next)) { been.add(next); queue.push(next); }
    }
  }
  return queue;
}

const cache = new WeakMap<Maze, (number | undefined)[]>();
/** Desde `cell`, qué direcciones quedan descartadas a la vista (un bit por dirección). Se calcula una vez por casilla. */
export function ruledMask(m: Maze, cell: number): number {
  let all = cache.get(m);
  if (!all) cache.set(m, (all = []));
  return (all[cell] ??= DIRS.reduce((bits, d) => (closedBranch(m, cell, d) ? bits | (1 << d) : bits), 0));
}

/** ¿La vista descarta la dirección `d` desde donde está? */
export const ruledOut = (w: Walk, d: number): boolean => ((ruledMask(w.maze, w.cell) >> d) & 1) === 1;
/** Lo que se puede elegir: las direcciones abiertas que la vista no descarta (nunca se queda sin ninguna: la de la meta no se descarta). */
export const choices = (w: Walk): number[] => opens(w.maze, w.cell).filter((d) => !ruledOut(w, d));

/** Si desde `c` se ve la meta (el mismo ojo), la dirección del primer paso de esa línea recta; −1 si no se ve. */
export function goalDir(m: Maze, c: number): number {
  if (c === m.goal || !seesCell(m, c, m.goal)) return -1;
  const dx = (m.goal % SIZE) - (c % SIZE), dy = ((m.goal / SIZE) | 0) - ((c / SIZE) | 0);
  /* la línea cruza primero el lado del eje en el que más se aleja (en diagonal justa pasaría por la esquina: no se vería) */
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
}
/**
 * ✍ Lo que el instinto deja elegir: si ve la meta, solo ir hacia ella; si no, lo que la vista no descarta, y sin ir y venir
 * (si acaba de darse la vuelta, no se la vuelve a dar mientras tenga otra opción).
 */
export function options(w: Walk): number[] {
  const g = goalDir(w.maze, w.cell);
  if (g >= 0) return [g];
  /* al repetir, lo que el programa apuntó como callejón no se vuelve a pisar */
  let o = choices(w);
  if (w.known.size) {
    const unnoted = o.filter((d) => w.mark(d) === ENTRY || !w.known.has(passage(w.cell, stepCell(w.cell, d))));
    if (unnoted.length) o = unnoted;
  }
  /* mientras quede alguna puerta sin probar, solo se sortea entre las sin probar: ni volver ni repetir */
  const untried = o.filter((d) => w.mark(d) === UNTRIED);
  if (untried.length) return untried;
  if (w.before < 0 || w.last !== (w.before + 2) % 4 || o.length < 2) return o;
  return o.filter((d) => d !== (w.last + 2) % 4);
}
/**
 * ✍ El sorteo: la parte de cada opción = sus papeletas del instinto × lo que opina la red (`exp` de lo que vale menos lo que
 * vale la mejor, entre `TEMP`). Sin red (`values` null) o recién nacida (todo 0), es el instinto solo. Suma 1.
 */
export function odds(w: Walk, values: number[] | null): number[] {
  const o = options(w), out = [0, 0, 0, 0];
  const best = values ? Math.max(...o.map((d) => values[d])) : 0;
  for (const d of o) out[d] = TICKETS[w.mark(d)] * (values ? Math.exp((values[d] - best) / TEMP) : 1);
  const sum = out.reduce((a, b) => a + b, 0);
  return out.map((x) => x / sum);
}
/** Sortea una dirección según `odds`. */
export function draw(chances: number[], rng: () => number): number {
  let x = rng(), last = 0;
  for (const d of DIRS) if (chances[d] > 0) { last = d; if ((x -= chances[d]) <= 0) return d; }
  return last;
}

/** Para el dibujo: el contorno de lo que se alcanza a ver desde el centro de `cell` (rayos; en casillas, no en píxeles). */
const lit = new WeakMap<Maze, [number, number][][]>();
export function sightOutline(m: Maze, cell: number, rays = 720): [number, number][] {
  let all = lit.get(m);
  if (!all) lit.set(m, (all = []));
  if (all[cell]) return all[cell];
  const ox = (cell % SIZE) + 0.5, oy = ((cell / SIZE) | 0) + 0.5, out: [number, number][] = [];
  for (let a = 0; a < rays; a++) {
    const dx = Math.cos(((a + 0.25) * 2 * Math.PI) / rays), dy = Math.sin(((a + 0.25) * 2 * Math.PI) / rays);
    for (let c = cell; ;) {
      const cx = c % SIZE, cy = (c / SIZE) | 0;
      const tx = (dx > 0 ? cx + 1 - ox : cx - ox) / dx, ty = (dy > 0 ? cy + 1 - oy : cy - oy) / dy;
      const d = tx < ty ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
      if (!isOpen(m, c, d)) { const t = Math.min(tx, ty); out.push([ox + dx * t, oy + dy * t]); break; }
      c = stepCell(c, d);
    }
  }
  return (all[cell] = out);
}

/** De las direcciones que se le dan, la que más vale. */
export const chooseOpen = (values: number[], open: number[]): number => open.reduce((a, d) => (values[d] > values[a] ? d : a), open[0]);

export type Policy = (w: Walk) => number;
/** Lo que de verdad hace el agente: instinto × red, sorteado con `rng`. */
export const netPolicy = (net: NetworkN, rng: () => number): Policy => (w) => draw(odds(w, net.predict(see(w))), rng);
/** ✍ El instinto solo, sin red. */
export const instinctPolicy = (rng: () => number): Policy => (w) => draw(odds(w, null), rng);
/** ✍ Referencia: el mismo instinto pero estricto, sin sorteo (sin probar; si no queda, volver). */
export const strictPolicy: Policy = (w) => options(w).reduce((a, d) => (TICKETS[w.mark(d)] > TICKETS[w.mark(a)] ? d : a));
/** Un marcador: parte de las veces que llega y pasos de media (no llegar cuenta como `CAP`, los que gasta). */
export interface Stats { rate: number; steps: number }
/**
 * El marcador: parte de las veces que llega y pasos, sorteando `SCORE_DRAWS` veces cada laberinto. Los dados de cada laberinto y tirada
 * son siempre los mismos: con los mismos números, el mismo resultado.
 */
export function statsOf(mazes: Maze[], policy: (rng: () => number) => Policy): Stats {
  if (!mazes.length) return { rate: 0, steps: 0 };
  let ok = 0, steps = 0;
  mazes.forEach((m, i) => {
    for (let k = 0; k < SCORE_DRAWS; k++) {
      const w = walkAll(m, policy(mulberry32(1000 + i * 31 + k)));
      if (w.solved) ok++;
      steps += w.steps;
    }
  });
  const n = mazes.length * SCORE_DRAWS;
  return { rate: ok / n, steps: steps / n };
}
export const scoreOf = (mazes: Maze[], policy: (rng: () => number) => Policy): number => statsOf(mazes, policy).rate;
/** ✍ Regla escrita a mano: no sueltes la pared de tu derecha. */
export const rightHand: Policy = (w) => {
  const h = w.last < 0 ? 1 : w.last;
  return [1, 0, 3, 2].map((k) => (h + k) % 4).find((d) => isOpen(w.maze, w.cell, d)) as number;
};
/** Moverse al azar, con la misma vista que la red (para comparar). */
export const randomPolicy = (rng: () => number): Policy => (w) => { const o = choices(w); return o[(rng() * o.length) | 0]; };

/** Anda un laberinto entero con `p`. */
export function walkAll(m: Maze, p: Policy): Walk {
  const w = new Walk(m);
  while (!w.done) w.move(p(w));
  return w;
}
/** Parte de los laberintos en los que `p` llega a la salida (0..1). */
export const successRate = (mazes: Maze[], p: Policy): number => (mazes.length ? mazes.filter((m) => walkAll(m, p).solved).length / mazes.length : 0);
/** El % que se enseña: solo dice 100 si de verdad son todos, y 0 si ninguno. */
export const pctOf = (rate: number): number => (rate >= 1 ? 100 : rate <= 0 ? 0 : Math.max(1, Math.min(99, Math.round(100 * rate))));

let tests: Maze[] | null = null;
/** Los 100 laberintos nuevos del marcador (siempre los mismos). */
export function testMazes(): Maze[] {
  if (!tests) { const rng = seededRandom(TEST_SEED); tests = Array.from({ length: TEST_MAZES }, () => makeMaze(rng)); }
  return tests;
}

/** Una red nueva: `NetworkN([16, 24, 4])`, relu y salida lineal (puntos esperados), Adam. La semilla fija con qué números nace. */
export function newNet(seed: number): NetworkN {
  setRandom(seededRandom(seed + 10));
  try {
    const net = new NetworkN([IN_N, HIDDEN, OUT_N], { activations: [relu, linear], optimizer: () => new Adam() });
    /* la capa de salida nace a cero: al principio la red no opina y manda solo el instinto */
    const w = net.getWeights();
    w.fill(0, w.length - (HIDDEN + 1) * OUT_N);
    net.setWeights(w);
    return net;
  } finally { setRandom(null); }
}

/** Una jugada recordada: lo que vio, adónde fue, los puntos y lo que vio después (null si llegó a la meta). */
export interface Move { x: number[]; a: number; r: number; next: number[] | null; open: number[] }

/**
 * Una historia entera: una red, los laberintos que ha practicado y lo que mide con ellos. El entrenamiento se pide a trozos
 * (`trainSome`) para repartirlo en fotogramas; el resultado es el mismo se trocee como se trocee.
 */
export class Session {
  net: NetworkN;
  readonly practised: Maze[] = [];
  /** Pasos de media en los laberintos nuevos, cada `CURVE_EVERY` pasos de práctica (la curva: menos es mejor). */
  readonly curve = new CurveHistory();
  /** Pasos que faltan de la práctica en curso, y los andados practicando en total. */
  pending = 0;
  trained = 0;
  /** Intentos terminados practicando, y en cuántos llegó a la meta. */
  attempts = 0;
  arrived = 0;
  /** El intento que está probando ahora (null entre prácticas) y de qué laberinto practicado es (desde 0). */
  walk: Walk | null = null;
  walkMaze = 0;
  /** ✍ Apuntes del programa, uno por laberinto practicado: los callejones que de verdad recorrió y abandonó. */
  readonly deadEnds: Set<number>[] = [];
  private readonly copy: NetworkN;
  /** Los dados de los paseos que se ven en pantalla (aparte, para que mirar no cambie lo que se aprende). */
  walkRng: () => number;
  private readonly memory: Move[] = [];
  private oldest = 0;
  private mazeRng: () => number;
  private rng: () => number;
  private known = new Set<string>(testMazes().map(mazeKey));
  private cacheNew: Stats | null = null;
  private cacheOwn: number | null = null;

  /** `seed`: con qué números nace la red y sus sorteos. `mazeSeed`: qué laberintos salen (la pantalla lo sortea en cada visita). */
  constructor(readonly seed = 1, mazeSeed = seed) {
    this.mazeRng = mulberry32(mazeSeed * 7919 + 13);
    this.rng = mulberry32(seed * 104729 + 7);
    this.walkRng = mulberry32(seed * 15485863 + 3);
    this.net = newNet(seed);
    this.copy = newNet(seed);
  }

  /** Un laberinto que no ha practicado ni está entre los 100 del marcador. */
  freshMaze(): Maze {
    let m = makeMaze(this.mazeRng);
    while (this.known.has(mazeKey(m))) m = makeMaze(this.mazeRng);
    return m;
  }
  /** Cuántos laberintos más se pueden practicar. */
  get room(): number { return MAX_PRACTISED - this.practised.length; }
  /** Añade `n` laberintos nuevos a los practicados y deja pendientes `PRESS_STEPS` pasos de práctica en TODOS ellos. */
  practise(n: number): Maze[] {
    const added: Maze[] = [];
    for (let i = 0; i < Math.min(n, this.room); i++) {
      const m = this.freshMaze();
      this.known.add(mazeKey(m));
      this.practised.push(m); added.push(m); this.deadEnds.push(new Set());
    }
    if (this.practised.length) this.pending = PRESS_STEPS;
    this.walk = null;
    this.cacheOwn = null;
    return added;
  }
  /** Si el intento `w` del practicado `i` llegó a la meta, apunta los callejones que recorrió. */
  note(i: number, w: Walk): void {
    if (w.solved) w.abandoned().forEach((p) => this.deadEnds[i].add(p));
  }
  /** Un intento nuevo en el practicado `i`, con sus apuntes ya marcados. */
  repeat(i: number): Walk { return new Walk(this.practised[i], new Set(this.deadEnds[i])); }
  /** Deja la práctica en curso sin terminar. */
  stop(): void { this.pending = 0; this.walk = null; this.job = null; }
  /** La medida de un punto de la curva, a trozos (para no perder fotogramas): por qué laberinto va y lo sumado. */
  private job: { i: number; ok: number; steps: number } | null = null;
  get measuring(): boolean { return this.job !== null; }
  /** Mide 20 de los 100 (los mismos dados que `statsOf`); al acabar apunta el punto y libera el paso que quedó reservado. */
  private measureSome(): void {
    const j = this.job as { i: number; ok: number; steps: number }, mazes = testMazes();
    for (let n = 0; n < 20 && j.i < mazes.length; n++, j.i++) {
      for (let k = 0; k < SCORE_DRAWS; k++) {
        const w = walkAll(mazes[j.i], netPolicy(this.net, mulberry32(1000 + j.i * 31 + k)));
        if (w.solved) j.ok++;
        j.steps += w.steps;
      }
    }
    if (j.i < mazes.length) return;
    const total = mazes.length * SCORE_DRAWS;
    this.cacheNew = { rate: j.ok / total, steps: j.steps / total };
    this.curve.add(Math.round(10 * this.cacheNew.steps) / 10);
    this.job = null; this.pending--;
  }
  /** Aprende de una jugada: lo que debía valer = sus puntos + `GAMMA` × lo mejor que espera después. */
  private learn(m: Move): void {
    const t = this.net.predict(m.x);
    let worth = m.r;
    if (m.next) { const q = this.copy.predict(m.next); worth += GAMMA * q[chooseOpen(q, m.open)]; }
    t[m.a] = worth;
    this.net.train(m.x, t, LR);
  }

  /** Anda hasta `k` pasos probando, y aprende. Devuelve lo que vio en el último (null si no quedaba nada). */
  trainSome(k: number, chunked = false): number[] | null {
    let last: number[] | null = null;
    for (let i = 0; i < k && this.pending > 0; i++) {
      /* con `chunked` la medida de la curva va por partes; sin practicar entre medias, sale lo mismo */
      if (this.job) { this.measureSome(); break; }
      if (!this.walk || this.walk.done) {
        this.walkMaze = (this.rng() * this.practised.length) | 0;
        this.walk = new Walk(this.practised[this.walkMaze]);
      }
      const w = this.walk, x = see(w), o = options(w);
      const a = this.rng() < EPS ? o[(this.rng() * o.length) | 0] : draw(odds(w, this.net.predict(x)), this.rng);
      const mark = w.mark(a);
      w.move(a);
      const move: Move = { x, a, r: reward(w, mark), next: w.solved ? null : see(w), open: w.solved ? [] : options(w) };
      if (this.memory.length < MEMORY) this.memory.push(move);
      else { this.memory[this.oldest] = move; this.oldest = (this.oldest + 1) % MEMORY; }
      for (let j = 0; j < REPLAY; j++) this.learn(this.memory[(this.rng() * this.memory.length) | 0]);
      this.pending--; this.trained++; last = x;
      if (w.done) { this.attempts++; if (w.solved) this.arrived++; this.note(this.walkMaze, w); }
      if (this.trained % SYNC === 0) this.copy.setWeights(this.net.getWeights());
      this.cacheNew = this.cacheOwn = null;
      if (this.trained % CURVE_EVERY === 0) {
        this.job = { i: 0, ok: 0, steps: 0 }; this.pending++;
        if (!chunked) while (this.job) this.measureSome();
      }
    }
    return last;
  }
  /** Con los números de AHORA: parte de los 100 laberintos nuevos en los que llega a la meta. */
  statsNew(): Stats { return (this.cacheNew ??= statsOf(testMazes(), (rng) => netPolicy(this.net, rng))); }
  scoreNew(): number { return this.statsNew().rate; }
  /** Con los números de ahora y SIN apuntes: parte de los practicados en los que llega (null si no ha practicado ninguno). */
  scorePractised(): number | null {
    if (!this.practised.length) return null;
    return (this.cacheOwn ??= scoreOf(this.practised, (rng) => netPolicy(this.net, rng)));
  }
}

/** Cómo acabó un intento en un laberinto de «probar uno nuevo»: pasos, si llegó, cuánto había practicado y cuántos apuntes llevaba. */
export interface Attempt { steps: number; solved: boolean; trained: number; notes: number }
/**
 * Un laberinto nuevo que se puede repetir las veces que se quiera. No entra en los practicados ni cambia la red ni los marcadores:
 * solo guarda, igual que en los practicados, los callejones recorridos en los intentos que llegaron (✍ apuntes del programa).
 */
export class Trial {
  readonly deadEnds = new Set<number>();
  last: Attempt | null = null;
  constructor(readonly maze: Maze) {}
  /** Un intento nuevo en este laberinto, con los apuntes que haya. */
  walk(): Walk { return new Walk(this.maze, new Set(this.deadEnds)); }
  /** Apunta cómo acabó `w` (con `trained` pasos practicados en total) y devuelve el intento anterior (null si es el primero). */
  end(w: Walk, trained: number): { before: Attempt | null; now: Attempt } {
    const before = this.last, now: Attempt = { steps: w.steps, solved: w.solved, trained, notes: w.known.size };
    if (w.solved) w.abandoned().forEach((p) => this.deadEnds.add(p));
    this.last = now;
    return { before, now };
  }
}

let alone: Stats | null = null;
/** ✍ Lo que saca el instinto solo, sin red entrenada, en los mismos 100. */
export const instinctStats = (): Stats => (alone ??= statsOf(testMazes(), instinctPolicy));
export const instinctScore = (): number => instinctStats().rate;
let hand: Stats | null = null, short: number | null = null;
/** ✍ La regla a mano en los mismos 100: parte en los que llega y pasos. */
export const ruleStats = (): Stats => (hand ??= statsOf(testMazes(), () => rightHand));
/** El camino más corto en los mismos 100, de media (lo calcula un programa: solo para comparar). */
export const shortestMean = (): number => (short ??= testMazes().reduce((a, m) => a + shortestSteps(m), 0) / TEST_MAZES);
let rule: number | null = null;
/** ✍ Lo que saca la regla de la mano derecha en los mismos 100 laberintos nuevos. */
export const ruleScore = (): number => (rule ??= successRate(testMazes(), rightHand));
let random: number | null = null;
/** Moviéndose al azar, en los mismos 100 (la media de 20 tiradas). */
export function randomScore(): number {
  if (random === null) {
    const rng = mulberry32(5);
    let s = 0;
    for (let i = 0; i < 20; i++) s += successRate(testMazes(), randomPolicy(rng));
    random = s / 20;
  }
  return random;
}
