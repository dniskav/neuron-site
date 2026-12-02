/**
 * «¿Vale la pena el atajo?». Todo lo que NO es dibujo, puro y determinista (con semilla): los laberintos, el combustible, los rayos
 * X, el explorador que camina, la red real de @dniskav/neuron que decide los túneles, cómo aprende, las reglas de comparación y
 * los marcadores.
 *
 * Qué se hace, tal cual:
 *  - Laberintos perfectos de 8×8; inicio y meta sorteados a `MIN_APART` casillas o más en línea recta (contando por la rejilla).
 *  - Depósito = redondeo(k × esa distancia) + 2, con k sorteado entre 1,5 y 3,5. Cada paso gasta 1. Sin recargas.
 *  - Abrir un túnel en una pared vecina cuesta `COST` (5) e INCLUYE cruzar; queda abierto y volver a pasar cuesta 1.
 *  - ✍ Si sabe llegar a la meta andando con lo que le queda, va y no excava (`goalStep`): regla escrita a mano, para todos.
 *  - ✍ CAMINAR no lo decide la red: lo hace un explorador escrito por una persona (`walkDir`): va a lo sin pisar que la brújula
 *    acerca más, no entra donde los rayos X ven un hueco cerrado, y si no queda nada, vuelve atrás.
 *  - El programa lleva las marcas (pisado, por dónde llegó), la brújula y los rayos X (`xray`): ven la casilla de detrás de la
 *    pared y hasta 2 pasos más.
 *  - La red (`NetworkN([16, 24, 1])`) solo puntúa cada pared que podría abrir: «cuánto gano abriendo aquí frente a seguir
 *    andando». Abre la mejor si su valor es mayor que 0. Nace con la salida a cero: al principio nunca abre.
 *  - Aprende REBOBINANDO: desde una misma situación el programa juega dos veces (abriendo o andando) y la red aprende la
 *    diferencia de puntos. Puntos: llegar, 1 + 0,5 × (lo que sobra / depósito); no llegar, 0.
 *  - ✍ Reglas de comparación: «nunca túnel», «siempre que apunte a la meta» y la mejor regla a mano que se encontró: una cuenta
 *    escrita por una persona cuyos 22 números ajustó un programa probando (`BEST_THETA`).
 *  - Al REPETIR un laberinto (`Trial`) el programa recuerda lo que el agente anduvo (callejones y decisiones que fallaron): ningún
 *    intento repite uno fallido. Esa memoria no está en la red.
 *  - Medido (`tests/atajo.test.ts` y `experiments/maze/fuel/`): la red NO supera a la mejor regla a mano; llega algo menos. Las dos
 *    ganan, de largo, a no abrir nunca y a abrir siempre que apunte.
 */
import { Adam, NetworkN, linear, relu, seededRandom, setRandom } from '@dniskav/neuron';
import { mulberry32 } from '../viz/core/rng';
import { CurveHistory } from '../viz/learningCurve';

export const SIZE = 8;
export const CELLS = SIZE * SIZE;
export const COST = 5;
export const K_LO = 1.5, K_HI = 3.5, EXTRA = 2;
export const MIN_APART = 6;
export const RADIUS = 2;
export const BONUS = 0.5;
/** Tope de movimientos de un intento (de seguridad: el combustible se acaba antes). */
export const CAP = 400;

export const IN_N = 16, HIDDEN = 24, OUT_N = 1;
export const NUMBERS = (IN_N + 1) * HIDDEN + (HIDDEN + 1) * OUT_N;
export const LR = 0.001;
export const MEMORY = 6000, REPLAY = 8, PAIRS = 3;
/** Los primeros laberintos abre al azar (para ver qué pasa); después, de vez en cuando. */
export const WARMUP = 300, EPS = 0.1, TRY_TUNNEL = 0.25;
/** Cuántos laberintos nuevos anda cada botón de practicar. */
export const FEW = 250, MANY = 1500;
/** El paso de aprendizaje baja cuando ya lleva muchos laberintos, para dejar de dar tumbos. */
export const SLOW_AT = 4500, SLOWER_AT = 7000;
export const lrAt = (done: number): number => LR * (done < SLOW_AT ? 1 : done < SLOWER_AT ? 0.3 : 0.1);
export const MAX_MAZES = 30000;
export const CURVE_EVERY = 250;
/** Los laberintos «nuevos» del marcador: siempre los mismos, y nunca se practican. */
export const TEST_MAZES = 1000;
export const TEST_SEED = 99;
export const BRAIN_SCALE = 6;

/** 0 = arriba, 1 = derecha, 2 = abajo, 3 = izquierda. */
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
export const DIRS = [0, 1, 2, 3];

export interface Maze {
  /** Por casilla, un bit por dirección abierta. */
  open: Uint8Array;
  start: number;
  goal: number;
  /** El depósito con el que empieza. */
  fuel: number;
}
const NEIGHBOUR = new Int16Array(CELLS * 4).fill(-1);
for (let c = 0; c < CELLS; c++) for (const d of DIRS) {
  const x = (c % SIZE) + DX[d], y = ((c / SIZE) | 0) + DY[d];
  if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) NEIGHBOUR[c * 4 + d] = y * SIZE + x;
}
export const neighbour = (c: number, d: number): number => NEIGHBOUR[c * 4 + d];
/** Distancia en línea recta contando casillas (lo que dice la brújula). */
/** ¿Hay pared hacia `d` en la casilla `c`? */
export const isWall = (open: Uint8Array, c: number, d: number): boolean => ((open[c] >> d) & 1) === 0;
export const compass = (a: number, b: number): number => Math.abs((a % SIZE) - (b % SIZE)) + Math.abs(((a / SIZE) | 0) - ((b / SIZE) | 0));
export const mazeKey = (m: Maze): string => m.open.join(',') + '|' + m.start + '>' + m.goal + '/' + m.fuel;

/** Un laberinto al azar: excavado en profundidad; salida, meta y depósito, sorteados. */
export function makeMaze(rng: () => number): Maze {
  const open = new Uint8Array(CELLS), seen = new Uint8Array(CELLS), stack = [(rng() * CELLS) | 0];
  seen[stack[0]] = 1;
  while (stack.length) {
    const c = stack[stack.length - 1], free = DIRS.filter((d) => neighbour(c, d) >= 0 && !seen[neighbour(c, d)]);
    if (!free.length) { stack.pop(); continue; }
    const d = free[(rng() * free.length) | 0], n = neighbour(c, d);
    open[c] |= 1 << d; open[n] |= 1 << ((d + 2) & 3); seen[n] = 1; stack.push(n);
  }
  let start = 0, goal = 0;
  do { start = (rng() * CELLS) | 0; goal = (rng() * CELLS) | 0; } while (compass(start, goal) < MIN_APART);
  const k = K_LO + (K_HI - K_LO) * rng();
  return { open, start, goal, fuel: Math.round(k * compass(start, goal)) + EXTRA };
}

/** Lo que los rayos X ven al otro lado de una pared. */
export interface Ray {
  /** La casilla de detrás y todas las que alcanza a ver. */
  cells: number[];
  /** Distancia a la meta (brújula) desde la casilla de detrás, y desde la mejor de las vistas. */
  man: number;
  best: number;
  /** Cuántos pasos siguen más allá de lo que ve (0: es un hueco cerrado). */
  exits: number;
  goal: boolean;
  goalDepth: number;
  /** Toca algo que ya había pisado. */
  visited: boolean;
}

/** El número de un pasillo o de una pared (lo que separa dos casillas vecinas), se mire desde un lado o desde el otro. */
export const passage = (a: number, b: number): number => Math.min(a, b) * CELLS + Math.max(a, b);

/** Un movimiento: hacia dónde y si es abriendo un túnel. */
export interface Step { d: number; dig: boolean; /** en un guion de repetición: lo que esta vez hace distinto */ change?: boolean }
/** El nombre de un movimiento desde un camino: sirve para saber qué se ha probado ya. */
export const stepKey = (s: Step): string => s.d + (s.dig ? 'T' : '');
export const trailKey = (t: Step[]): string => t.map(stepKey).join(',');

/** Algo que se podría haber hecho: adónde lleva, cuánto sobraría para lo que falta (`margin`), cuánto acerca lo que se ve. */
export interface Option extends Step { to: number; x: number[] | null; margin: number; gain: number; pocket: boolean }
/** Una situación por la que pasó en un intento que se apunta: cómo llegó, qué hizo y qué más podía hacer. */
export interface Spot {
  /** El camino desde el inicio hasta aquí, sin vueltas (por «por aquí llegué»). */
  trail: Step[];
  cell: number;
  fuel: number;
  took: Step;
  /** Las otras salidas hacia delante. `x`: lo que ve la red de ese túnel. */
  options: Option[];
}

/** Un intento: dónde está, cuánto le queda y las marcas que lleva el programa. */
export class Walk {
  cell: number;
  fuel: number;
  steps = 0;
  /** Ya no puede hacer nada (sin combustible o sin camino). */
  stopped = false;
  readonly open: Uint8Array;
  /** Casillas pisadas y, por casilla, por dónde volver. */
  readonly been: Uint8Array;
  readonly entry: Int8Array;
  /** Los túneles abiertos: [desde, hasta]. */
  tunnels: [number, number][] = [];
  /** Las casillas por las que ha pasado, en orden. */
  path: number[];
  /** Lo que ha hecho, en orden. */
  moves: Step[] = [];
  /** Los pasillos que ha tenido que desandar: ya vio todo lo que había detrás (callejones). [de dónde volvió, adónde]. */
  retreats: [number, number][] = [];
  /** Un túnel acabó en una casilla ya pisada: desde ahí, volver atrás ya no prueba que algo esté agotado. */
  private looped = false;
  /** Movimientos ya decididos (al repetir: el camino que ya conoce y, al final, lo que prueba distinto). */
  script: Step[] = [];
  /** Si se apunta (al repetir un laberinto), las situaciones por las que pasa. */
  spots: Spot[] | null = null;
  /** `dead`: callejones ya comprobados en este laberinto (los apunta el programa; no se vuelven a pisar). */
  constructor(readonly maze: Maze, readonly dead: ReadonlySet<number> = new Set<number>(), deadCells: Iterable<number> = []) {
    this.cell = maze.start; this.fuel = maze.fuel;
    this.open = maze.open.slice();
    this.been = new Uint8Array(CELLS); this.entry = new Int8Array(CELLS).fill(-1);
    this.been[this.cell] = 1; this.path = [this.cell];
    for (const c of deadCells) this.been[c] = 1;
  }
  get solved(): boolean { return this.cell === this.maze.goal; }
  get done(): boolean { return this.solved || this.stopped || this.fuel < 1 || this.steps >= CAP; }
  isOpen(d: number): boolean { return ((this.open[this.cell] >> d) & 1) === 1; }
  /** ¿Está apuntado como callejón lo que hay hacia `d`? */
  banned(d: number): boolean { const y = neighbour(this.cell, d); return y >= 0 && this.dead.size > 0 && this.dead.has(passage(this.cell, y)); }
  /** ¿Se puede abrir un túnel hacia `d`? Pared, casilla detrás, combustible para pagarlo y que no sea uno apuntado (salvo que el guion de una repetición lo pida). */
  canTunnel(d: number): boolean {
    if (this.isOpen(d) || neighbour(this.cell, d) < 0 || this.fuel < COST) return false;
    return !this.banned(d) || (!!this.script[0]?.dig && this.script[0].d === d);
  }
  /** Puntos de este intento. */
  get score(): number { return this.solved ? 1 + (BONUS * this.fuel) / this.maze.fuel : 0; }
  /** El camino desde el inicio hasta donde está, sin vueltas: lo que hay que andar para volver aquí. */
  trail(): Step[] {
    const out: Step[] = [];
    for (let c = this.cell; this.entry[c] >= 0 && out.length < CELLS;) {
      const back = this.entry[c], from = neighbour(c, back);
      out.push({ d: (back + 2) & 3, dig: this.tunnels.some(([a, b]) => passage(a, b) === passage(from, c)) });
      c = from;
    }
    return out.reverse();
  }
  /** Apunta la situación de ahora y lo que se va a hacer. */
  note(took: Step): void {
    if (!this.spots) return;
    const l = look(this), options: Spot['options'] = [];
    for (let d = 0; d < 4; d++) {
      const to = neighbour(this.cell, d);
      if (to < 0 || this.entry[this.cell] === d || this.banned(d)) continue;
      const dig = !this.isOpen(d);
      if ((dig && this.fuel < COST) || (d === took.d && dig === took.dig) || this.path.includes(to) && !dig) continue;
      /* con lo que quedaría no llega ni en línea recta: no vale la pena probarlo */
      const margin = this.fuel - (dig ? COST : 1) - compass(to, this.maze.goal);
      const r = xray(this, d);
      if (margin < 0) continue;
      options.push({ d, dig, to, x: dig ? feats(l, r) : null, margin, gain: compass(this.cell, this.maze.goal) - r.best, pocket: !r.goal && r.exits === 0 });
    }
    this.spots.push({ trail: this.trail(), cell: this.cell, fuel: this.fuel, took, options });
  }
  loop(): void { this.looped = true; }
  /** Andar hacia `d` volviendo por donde llegó, sin nada nuevo que probar: se apunta como callejón. */
  retreat(d: number): void { if (!this.looped && d === this.entry[this.cell]) this.retreats.push([this.cell, neighbour(this.cell, d)]); }
  clone(): Walk {
    const w = new Walk(this.maze, this.dead);
    w.cell = this.cell; w.fuel = this.fuel; w.steps = this.steps; w.stopped = this.stopped; w.looped = this.looped;
    w.open.set(this.open); w.been.set(this.been); w.entry.set(this.entry);
    w.tunnels = this.tunnels.slice(); w.path = this.path.slice(); w.moves = this.moves.slice(); w.retreats = this.retreats.slice();
    return w;
  }
}

/** Los rayos X hacia `d`: la casilla de detrás y hasta `RADIUS` pasos más, sin volver por la casilla en la que está. */
export function xray(w: Walk, d: number): Ray {
  const c = w.cell, goal = w.maze.goal, first = neighbour(c, d);
  const cells = [first], depth = [0], from = [c];
  let best = 99, exits = 0, seesGoal = false, goalDepth = 0, visited = false;
  for (let i = 0; i < cells.length; i++) {
    const x = cells[i], md = compass(x, goal);
    if (md < best) best = md;
    if (x === goal) { seesGoal = true; goalDepth = depth[i]; }
    if (w.been[x]) visited = true;
    for (let e = 0; e < 4; e++) {
      if (!((w.open[x] >> e) & 1)) continue;
      const y = neighbour(x, e);
      if (y === from[i]) continue;
      if (y === c) { visited = true; continue; }
      if (cells.includes(y)) continue;
      if (depth[i] >= RADIUS) exits++; else { cells.push(y); depth.push(depth[i] + 1); from.push(x); }
    }
  }
  return { cells, man: compass(first, goal), best, exits, goal: seesGoal, goalDepth, visited };
}

/**
 * ✍ Regla escrita a mano (vale para la red y para todas las reglas): si sabe llegar a la meta ANDANDO con lo que le queda, va y
 * no excava. «Sabe»: por pasos abiertos, entre casillas que ya pisó o que tiene a la vista (a `RADIUS` + 1 pasos). Devuelve el
 * primer paso, o −1.
 */
export function goalStep(w: Walk): number {
  const goal = w.maze.goal, first = new Int8Array(CELLS).fill(-1), dist = new Int8Array(CELLS).fill(-1);
  const queue = [w.cell];
  dist[w.cell] = 0;
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    /* solo se sigue desde donde se sabe qué hay: lo pisado o lo que ve desde aquí */
    if (dist[c] > RADIUS && !w.been[c]) continue;
    for (let d = 0; d < 4; d++) {
      if (!((w.open[c] >> d) & 1)) continue;
      const y = neighbour(c, d);
      if (dist[y] >= 0) continue;
      dist[y] = dist[c] + 1; first[y] = c === w.cell ? d : first[c];
      if (y === goal) return dist[y] <= w.fuel ? first[y] : -1;
      queue.push(y);
    }
  }
  return -1;
}

/**
 * Cómo está una salida abierta: se puede probar (`ok`); es por donde vino (`back`); ya la pisó (`visited`); los rayos X ven que es
 * un hueco cerrado (`closed`); o es un callejón que el programa tiene apuntado (`dead`).
 */
export type ExitState = 'ok' | 'back' | 'visited' | 'closed' | 'dead';
export interface Exit { d: number; dist: number; state: ExitState }
/**
 * Por qué hace lo que hace: sabe llegar andando (`home`); repite un camino conocido (`known`) o, al final de él, hace algo distinto
 * (`change`); abre un túnel porque la red le da más que 0 (`dig`); va a la única salida que queda (`only`), a la que queda más
 * cerca (`closer`), a igual distancia a la que ve algo mejor (`tie`) o, empatadas del todo, a la primera (`first`); vuelve atrás
 * (`back`); o no le queda camino (`stuck`).
 */
export type Kind = 'home' | 'known' | 'change' | 'dig' | 'only' | 'closer' | 'tie' | 'first' | 'back' | 'stuck';
export interface Why {
  kind: Kind;
  /** La jugada: hacia dónde y si es abriendo. */
  d: number;
  dig: boolean;
  /** La distancia a la meta (brújula) de la casilla a la que va. */
  dist: number;
  /** Todas las salidas abiertas de la casilla, cada una con su distancia y su estado. */
  exits: Exit[];
}
export const newWhy = (): Why => ({ kind: 'stuck', d: -1, dig: false, dist: 0, exits: [] });

/** Cómo está la salida abierta `d` (la única regla de qué se descarta; la usan la jugada y su explicación). */
function exitState(w: Walk, d: number): { state: ExitState; ray: Ray | null } {
  const y = neighbour(w.cell, d);
  if (w.banned(d)) return { state: 'dead', ray: null };
  if (y === w.maze.goal) return { state: 'ok', ray: null };
  if (w.entry[w.cell] === d) return { state: 'back', ray: null };
  if (w.been[y]) return { state: w.path.includes(y) ? 'visited' : 'dead', ray: null };
  const ray = xray(w, d);
  return !ray.goal && ray.exits === 0 && !ray.visited ? { state: 'closed', ray } : { state: 'ok', ray };
}

/**
 * ✍ El explorador (el mismo para todos): a lo sin pisar que más acerca; no entra en huecos cerrados; si no queda, vuelve. −1: nada.
 * Con `why`, la misma función deja dicho el motivo y cómo está cada salida.
 */
export function walkDir(w: Walk, why?: Why): number {
  const say = (kind: Kind, d: number): number => {
    if (why) { why.kind = kind; why.d = d; why.dig = false; why.dist = d < 0 ? 0 : compass(neighbour(w.cell, d), w.maze.goal); }
    return d;
  };
  if (why) why.exits = [0, 1, 2, 3].filter((d) => w.isOpen(d)).map((d) => ({ d, dist: compass(neighbour(w.cell, d), w.maze.goal), state: exitState(w, d).state }));
  const home = goalStep(w);
  if (home >= 0) return say('home', home);
  const planned = w.script[0];
  if (planned && !planned.dig) return say(planned.change ? 'change' : 'known', planned.d);
  let pick = -1, man = 99, best = 99, rivals = 0, sameMan = 0, sameBoth = 0;
  for (let d = 0; d < 4; d++) {
    if (!w.isOpen(d)) continue;
    const { state, ray } = exitState(w, d);
    if (state !== 'ok' || !ray) continue;
    if (ray.man < man || (ray.man === man && ray.best < best)) {
      if (pick >= 0) { rivals++; sameMan = ray.man === man ? sameMan + 1 : 0; sameBoth = 0; }
      pick = d; man = ray.man; best = ray.best;
    } else {
      rivals++;
      if (ray.man === man) { sameMan++; if (ray.best === best) sameBoth++; }
    }
  }
  if (pick >= 0) return say(!rivals ? 'only' : sameBoth ? 'first' : sameMan ? 'tie' : 'closer', pick);
  const back = w.entry[w.cell];
  return back >= 0 && !w.banned(back) ? say('back', back) : say('stuck', -1);
}

/** Lo que se sabe antes de decidir: lo mismo para la red y para las reglas. */
export interface Look {
  fuel: number;
  man: number;
  /** El explorador tiene algo sin pisar delante; o no tiene adónde ir. */
  fresh: boolean;
  stuck: boolean;
  tunnels: number;
  walls: { d: number; r: Ray }[];
}
export function look(w: Walk): Look {
  const walls: Look['walls'] = [];
  for (let d = 0; d < 4; d++) if (w.canTunnel(d)) walls.push({ d, r: xray(w, d) });
  const wd = walkDir(w);
  return { fuel: w.fuel, man: compass(w.cell, w.maze.goal), fresh: wd >= 0 && !w.been[neighbour(w.cell, wd)], stuck: wd < 0, tunnels: w.tunnels.length, walls };
}

/** Hace una jugada: `a` = la pared que abrir, o −1 para andar. Si no se puede, el intento se para. */
export function act(w: Walk, a: number): boolean {
  let d = a;
  const dig = a >= 0 && w.canTunnel(a);
  if (!dig) {
    d = walkDir(w);
    if (d < 0 || w.fuel < 1) { w.stopped = true; return false; }
  }
  const took: Step = { d, dig }, home = goalStep(w) >= 0, planned = w.script[0];
  w.note(took);
  const y = neighbour(w.cell, d);
  if (dig) {
    if (w.path.includes(y)) w.loop();
    w.open[w.cell] |= 1 << d; w.open[y] |= 1 << ((d + 2) & 3);
    w.fuel -= COST; w.tunnels.push([w.cell, y]);
  } else {
    w.fuel--;
    if (!home && !planned) w.retreat(d);
  }
  if (planned) { if (planned.d === d && planned.dig === dig) w.script.shift(); else w.script = []; }
  /* por dónde volver: solo la primera vez que PISA la casilla (las de los callejones apuntados cuentan como pisadas desde antes) */
  if (!w.path.includes(y)) w.entry[y] = (d + 2) & 3;
  w.been[y] = 1;
  w.cell = y; w.steps++; w.path.push(y); w.moves.push(took);
  return true;
}

/** Quien decide: la pared que abrir, o −1 para andar. */
export type Policy = (l: Look) => number;
/** ¿Hay algo que decidir? No, si sabe llegar andando, si no le llega para un túnel o si repite un camino ya decidido. */
export const deciding = (w: Walk): boolean => !w.script.length && w.fuel >= COST && goalStep(w) < 0;
/** La decisión en la situación de `w`: la pared que abrir, o −1 para andar. Con `why`, deja dicho el motivo de la jugada. */
export function decide(w: Walk, p: Policy, why?: Why): number {
  let a = -1, kind: Kind = 'dig';
  if (goalStep(w) < 0) {
    const planned = w.script[0];
    if (planned) { if (planned.dig) { a = planned.d; kind = planned.change ? 'change' : 'known'; } }
    else if (w.fuel >= COST) a = p(look(w));
  }
  if (why) {
    walkDir(w, why);
    if (a >= 0 && w.canTunnel(a)) { why.kind = kind; why.d = a; why.dig = true; why.dist = compass(neighbour(w.cell, a), w.maze.goal); }
  }
  return a;
}
/** Anda lo que queda de un intento con `p`. */
export function finish(w: Walk, p: Policy): Walk {
  while (!w.done) if (!act(w, decide(w, p))) break;
  return w;
}
export const walkAll = (m: Maze, p: Policy): Walk => finish(new Walk(m), p);

// ---------- las reglas ----------
export const neverPolicy: Policy = () => -1;
/** ✍ Siempre que la casilla de detrás esté más cerca de la meta, no la haya pisado y quede para llegar en línea recta. */
export const aimPolicy: Policy = (l) => {
  let pick = -1, best = 1e9;
  for (const { d, r } of l.walls) if (r.man < l.man && l.fuel - COST >= r.man && !r.visited && r.man < best) { best = r.man; pick = d; }
  return pick;
};
/**
 * ✍ La mejor regla a mano: si ve la meta detrás y le llega, abre; nunca a lo ya pisado ni a un hueco cerrado; para el resto,
 * suma puntos a favor y en contra y abre la mejor pared si la suma es mayor que 0. La FORMA la escribió una persona; los 22
 * números los ajustó un programa probando miles de laberintos (`experiments/maze/fuel/rule.ts`).
 */
export const BEST_THETA: number[] = [
  -2.6368041852035082, -0.6611710767522269, 0.2892584269259161, 7.417307876635526, 1.6178609720156067, 0.6481490510362221,
  8.146019559729854, -0.7986033506296784, 2.4191380917172953, -2.914538829749823, -3.854895416234821, -1.8347291230523581,
  2.369528160017711, -2.2691333944446317, -2.0600961025286644, 0.6498109651655228, 2.04586935936437, -2.617007428135956,
  2.0138130639994953, -2.881745311304818, 2.2838520917282974, 2.3477900421257494,
];
export const ruleWith = (t: number[]): Policy => (l) => {
  let pick = -1, best = 0;
  const after = l.fuel - COST;
  for (const { d, r } of l.walls) {
    if (r.goal) { if (after >= r.goalDepth) return d; continue; }
    if (r.visited || r.exits === 0) continue;
    const gain = l.man - r.man, margin = after - r.man, ratio = Math.min(4, l.fuel / Math.max(1, l.man)), m = Math.max(-6, Math.min(12, margin)) / 6;
    const v = t[0] + (t[1] * gain) / 3 + (t[2] * r.exits) / 3 + (t[3] * (l.man - r.best)) / 3 + t[4] * m + t[5] * Math.max(0, m) + t[6] * Math.min(0, m)
      + t[7] * ratio + t[8] * Math.max(0, ratio - 2) + (t[9] * l.man) / 8 + (t[10] * after) / 10 + t[11] * (l.fresh ? 1 : 0) + t[12] * (l.stuck ? 1 : 0)
      + (t[13] * l.tunnels) / 3 + t[14] * (l.fresh ? ratio : 0) + t[15] * (r.man === 0 ? 1 : 0) + t[16] * Math.min(4, after / Math.max(1, r.man)) + (t[17] * COST) / 8
      + t[18] * (gain > 0 ? 1 : 0) + t[19] * (l.fresh ? gain / 3 : 0) + (t[20] * r.cells.length) / 8 + t[21] * (r.exits >= 2 ? 1 : 0);
    if (v > best) { best = v; pick = d; }
  }
  return pick;
};
export const bestRule: Policy = ruleWith(BEST_THETA);

/** Con el mapa entero delante: el gasto mínimo (paso 1, abrir `COST`). Solo como tope de comparación. */
export function optimum(m: Maze): { solved: boolean; left: number; tunnels: number } {
  const dist = new Array<number>(CELLS).fill(1e9), tun = new Array<number>(CELLS).fill(0), done = new Uint8Array(CELLS);
  dist[m.start] = 0;
  for (;;) {
    let c = -1;
    for (let i = 0; i < CELLS; i++) if (!done[i] && dist[i] < 1e9 && (c < 0 || dist[i] < dist[c])) c = i;
    if (c < 0 || c === m.goal) break;
    done[c] = 1;
    for (const d of DIRS) {
      const y = neighbour(c, d);
      if (y < 0) continue;
      const op = (m.open[c] >> d) & 1, nd = dist[c] + (op ? 1 : COST);
      if (nd < dist[y]) { dist[y] = nd; tun[y] = tun[c] + (op ? 0 : 1); }
    }
  }
  const solved = dist[m.goal] <= m.fuel;
  return { solved, left: solved ? m.fuel - dist[m.goal] : 0, tunnels: solved ? tun[m.goal] : 0 };
}

// ---------- la red ----------
const clip = (v: number): number => Math.max(-2, Math.min(2, v));
/** Los 16 números que la red ve de UNA pared (los calcula el programa). */
export function feats(l: Look, r: Ray): number[] {
  const after = l.fuel - COST, gain = l.man - r.man;
  return [after / 10, clip((after - r.man) / 6), clip(after / Math.max(1, r.man) / 2), l.man / 8, gain / 3, (l.man - r.best) / 3, r.exits / 3, r.exits === 0 ? 1 : 0,
    r.visited ? 1 : 0, r.goal && after >= r.goalDepth ? 1 : 0, l.fresh ? 1 : 0, l.stuck ? 1 : 0, l.tunnels / 3, COST / 8, clip(l.fuel / Math.max(1, l.man) / 2), clip((l.fuel - l.man) / 8)];
}
/** Una red nueva: `NetworkN([16, 24, 1])`, relu y salida lineal, Adam. La salida nace a cero: al principio nunca abre. */
export function newNet(seed: number): NetworkN {
  setRandom(seededRandom(seed + 10));
  try {
    const net = new NetworkN([IN_N, HIDDEN, OUT_N], { activations: [relu, linear], optimizer: () => new Adam() });
    const w = net.getWeights();
    w.fill(0, w.length - (HIDDEN + 1) * OUT_N);
    net.setWeights(w);
    return net;
  } finally { setRandom(null); }
}
/** Lo que opina la red de cada pared que se puede abrir. */
export interface WallValue { d: number; r: Ray; x: number[]; v: number }
export const valuesOf = (net: NetworkN, l: Look): WallValue[] => l.walls.map(({ d, r }) => { const x = feats(l, r); return { d, r, x, v: net.predict(x)[0] }; });
/** Abre la pared que más vale, si vale más que 0. */
export function pickOf(values: { d: number; v: number }[]): number {
  let pick = -1, best = 0;
  for (const { d, v } of values) if (v > best) { best = v; pick = d; }
  return pick;
}
export const netPolicy = (net: NetworkN): Policy => (l) => pickOf(valuesOf(net, l));

// ---------- marcadores ----------
export interface Stats {
  /** Parte de los laberintos en los que llega (0..1). */
  rate: number;
  /** Combustible que le sobra cuando llega, de media. */
  left: number;
  /** Puntos de media y túneles por laberinto. */
  score: number;
  tunnels: number;
}
/** Un marcador que se puede calcular a trozos (para no congelar la página). */
export class Tally {
  private i = 0; private ok = 0; private left = 0; private score = 0; private tun = 0;
  constructor(readonly mazes: Maze[], private policy: Policy) {}
  /** Mide `n` laberintos más; verdadero cuando ya están todos. */
  some(n: number): boolean {
    for (let k = 0; k < n && this.i < this.mazes.length; k++, this.i++) {
      const w = walkAll(this.mazes[this.i], this.policy);
      if (w.solved) { this.ok++; this.left += w.fuel; }
      this.score += w.score; this.tun += w.tunnels.length;
    }
    return this.i >= this.mazes.length;
  }
  get stats(): Stats {
    const n = Math.max(1, this.i);
    return { rate: this.ok / n, left: this.ok ? this.left / this.ok : 0, score: this.score / n, tunnels: this.tun / n };
  }
}
export function statsOf(mazes: Maze[], policy: Policy): Stats {
  const t = new Tally(mazes, policy);
  t.some(mazes.length);
  return t.stats;
}
let tests: Maze[] | null = null;
export function testMazes(): Maze[] {
  if (!tests) { const rng = seededRandom(TEST_SEED); tests = Array.from({ length: TEST_MAZES }, () => makeMaze(rng)); }
  return tests;
}
let fixed: { never: Stats; aim: Stats; rule: Stats; best: Stats } | null = null;
/** Los marcadores que no cambian (en los mismos laberintos nuevos): las tres reglas y el tope con el mapa entero. */
export function fixedStats(): { never: Stats; aim: Stats; rule: Stats; best: Stats } {
  if (!fixed) {
    const ms = testMazes(), o = ms.map(optimum), ok = o.filter((x) => x.solved);
    fixed = {
      never: statsOf(ms, neverPolicy), aim: statsOf(ms, aimPolicy), rule: statsOf(ms, bestRule),
      best: {
        rate: ok.length / ms.length, left: ok.reduce((a, x) => a + x.left, 0) / ok.length,
        score: o.reduce((a, x, i) => a + (x.solved ? 1 + (BONUS * x.left) / ms[i].fuel : 0), 0) / ms.length, tunnels: o.reduce((a, x) => a + x.tunnels, 0) / ms.length,
      },
    };
  }
  return fixed;
}
/** El % que se enseña: solo dice 100 si de verdad son todos, y 0 si ninguno. */
export const pctOf = (rate: number): number => (rate >= 1 ? 100 : rate <= 0 ? 0 : Math.max(1, Math.min(99, Math.round(100 * rate))));
/** Menos de estos puntos de diferencia en llegadas se llama empate (el ruido de 1.000 laberintos). */
export const TIE = 1;

// ---------- aprender ----------
export interface Rewind { from: Walk; d: number; x: number[]; tunnel: Walk; onward: Walk; withIt: number; without: number }

/**
 * Una historia entera: una red y lo que ha practicado. El trabajo (practicar y medir) se pide a trozos con `work`; el resultado
 * es el mismo se trocee como se trocee.
 */
export class Session {
  net: NetworkN;
  /** % de llegadas en los laberintos nuevos cada `CURVE_EVERY` practicados (la curva: más es mejor). */
  readonly curve = new CurveHistory();
  /** Laberintos practicados, y los que faltan de la práctica en curso. */
  trained = 0;
  pending = 0;
  /** Situaciones rebobinadas (una por cada par de intentos). */
  rewinds = 0;
  /** La última vez que rebobinó (para enseñarlo): la situación, la pared y los dos intentos terminados. */
  lastRewind: Rewind | null = null;
  /** Lo último que se midió en los laberintos nuevos (la practica sigue entre medida y medida). */
  measured: Stats | null = null;
  private readonly memory: { x: number[]; y: number }[] = [];
  private oldest = 0;
  private mazeRng: () => number;
  private rng: () => number;
  /** Los laberintos que se ven en pantalla, aparte: mirar no cambia lo que se aprende. */
  private showRng: () => number;
  private measuring: Tally | null = null;
  private cache: Stats | null = null;
  private known: Set<string> = new Set(testMazes().map(mazeKey));

  /** `mazeSeed` decide qué laberintos salen (la pantalla pone uno distinto en cada visita). */
  constructor(readonly seed = 1, mazeSeed = seed) {
    this.mazeRng = mulberry32(mazeSeed * 7919 + 13);
    this.showRng = mulberry32(mazeSeed * 15485863 + 3);
    this.rng = mulberry32(seed * 104729 + 7);
    this.net = newNet(seed);
  }
  private unseen(rng: () => number): Maze {
    let m = makeMaze(rng);
    while (this.known.has(mazeKey(m))) m = makeMaze(rng);
    return m;
  }
  /** Un laberinto nuevo para mirar (no está entre los del marcador). */
  freshMaze(): Maze { return this.unseen(this.showRng); }
  get room(): number { return MAX_MAZES - this.trained - this.pending; }
  /** Deja pendientes `n` laberintos de práctica. */
  practise(n: number): number {
    const add = Math.max(0, Math.min(n, this.room));
    this.pending += add;
    return add;
  }
  stop(): void { this.pending = 0; this.measuring = null; }
  get busy(): boolean { return this.pending > 0 || this.measuring !== null; }

  /** Practica UN laberinto: lo pasea, rebobina en algunas situaciones y aprende. */
  private practiseOne(): void {
    const { rng, net } = this, pol = netPolicy(net);
    const walk = new Walk(this.unseen(this.mazeRng)), seen: Walk[] = [];
    while (!walk.done) {
      let a = -1;
      if (deciding(walk)) {
        const l = look(walk);
        if (l.walls.length) seen.push(walk.clone());
        a = this.trained < WARMUP || rng() < EPS ? (l.walls.length && rng() < TRY_TUNNEL ? l.walls[(rng() * l.walls.length) | 0].d : -1) : pol(l);
      }
      if (!act(walk, a)) break;
    }
    for (let j = 0; j < PAIRS && seen.length; j++) {
      const at = seen[(rng() * seen.length) | 0], l = look(at), c = l.walls[(rng() * l.walls.length) | 0];
      /* dos veces desde la misma situación: abriendo esa pared, y andando */
      const tunnel = at.clone(), onward = at.clone();
      act(tunnel, c.d);
      const withIt = finish(tunnel, pol).score, without = act(onward, -1) ? finish(onward, pol).score : 0;
      const item = { x: feats(l, c.r), y: withIt - without };
      this.lastRewind = { from: at, d: c.d, x: item.x, tunnel, onward, withIt, without };
      if (this.memory.length < MEMORY) this.memory.push(item); else { this.memory[this.oldest] = item; this.oldest = (this.oldest + 1) % MEMORY; }
      for (let i = 0; i < REPLAY; i++) { const it = this.memory[(rng() * this.memory.length) | 0]; net.train(it.x, [it.y], lrAt(this.trained)); }
      this.rewinds++;
    }
    this.trained++;
    this.cache = null;
  }
  /**
   * Un trozo de trabajo: practica un laberinto o, cada `CURVE_EVERY`, mide 100 de los nuevos (para la curva). Devuelve falso cuando
   * no queda nada.
   */
  work(): boolean {
    if (this.measuring) {
      if (this.measuring.some(100)) {
        this.cache = this.measured = this.measuring.stats; this.measuring = null;
        this.curve.add(Math.round(1000 * this.cache.rate) / 10);
      }
      return this.busy;
    }
    if (this.pending <= 0) return false;
    this.practiseOne(); this.pending--;
    if (this.trained % CURVE_EVERY === 0 || this.pending === 0) this.measuring = new Tally(testMazes(), netPolicy(this.net));
    return true;
  }
  /** Con los números de AHORA, en los laberintos nuevos. */
  stats(): Stats { return (this.cache ??= this.measured = statsOf(testMazes(), netPolicy(this.net))); }
}

/** Cómo acabó un intento en un laberinto de «probar uno nuevo». `notes`: los callejones apuntados que llevaba al empezar. */
export interface Attempt { solved: boolean; left: number; steps: number; tunnels: number; trained: number; notes: number }
/**
 * Qué cambia en una repetición: dónde, qué hizo allí la otra vez y qué prueba ahora. `tier`: 0 = una salida normal; 1 = entra en
 * un hueco que se ve cerrado (solo sirve para excavar otra vez desde dentro); 2 = ya no quedaba otra cosa y vuelve a un callejón
 * apuntado para abrir (o ir) desde dentro.
 */
export interface Change { cell: number; before: Step; now: Step; tier: 0 | 1 | 2 }

/** Lo que promete cambiar a `o` en `spot` (más, antes): lo que sobraría, lo que acercan los rayos X, lo que opina la red. */
export function priority(spot: Spot, o: Option, value: (x: number[]) => number): number {
  const v = o.x ? Math.max(-1, Math.min(1, value(o.x))) : 0;
  return o.margin + 2 * o.gain + 4 * v + (spot.took.dig ? 3 : 0);
}

/**
 * Un laberinto que se puede repetir, con los apuntes del PROGRAMA (la red no los guarda y repetir no la cambia):
 *  - los callejones que de verdad anduvo hasta el final no los vuelve a pisar (solo si ya no queda otra cosa que probar);
 *  - si no llegó: vuelve, por el camino que ya conoce y sin rodeos, hasta una situación de un intento fallido y hace allí algo que
 *    desde ese camino nunca ha probado (abrir, no abrir, otra pared u otra rama). Así ningún intento repite uno que falló;
 *  - si llegó: repite ese camino sin sus vueltas (gasta lo mismo o menos).
 * Todo sale de lo que él mismo anduvo y vio; nunca del mapa.
 */
export class Trial {
  last: Attempt | null = null;
  readonly dead = new Set<number>();
  private readonly deadCells = new Set<number>();
  /** «camino|movimiento» ya probados, y las situaciones de los intentos fallidos. */
  private readonly done = new Set<string>();
  private spots: Spot[] = [];
  /** El camino por el que llegó, sin vueltas. */
  way: Step[] | null = null;
  attempts = 0;
  /** Cuántos no llegaron: son los que ya no repetirá. */
  failures = 0;
  /** El último recorrido que no llegó (para dibujarlo) y las casillas donde abrió en intentos fallidos. */
  failedPath: number[] | null = null;
  /** Lo que cambia en el intento de ahora (null en el primero o si repite el camino que llegó). */
  change: Change | null = null;
  constructor(readonly maze: Maze) {}

  /**
   * El siguiente intento (null: ya no queda nada distinto que probar). `value`: cuánto vale hoy, según la red, abrir lo que se ve
   * así.
   */
  walk(value: (x: number[]) => number = () => 0): Walk | null {
    this.change = null;
    if (this.way) { const w = new Walk(this.maze); w.script = this.way.slice(); return w; }
    const w = new Walk(this.maze, this.dead, this.deadCells);
    w.spots = [];
    if (!this.attempts) return w;
    const next = this.pick(value);
    if (!next) return null;
    w.script = [...next.spot.trail, { d: next.option.d, dig: next.option.dig, change: true }];
    this.change = { cell: next.spot.cell, before: next.spot.took, now: { d: next.option.d, dig: next.option.dig }, tier: next.tier };
    return w;
  }

  /** ¿Pasa por un callejón apuntado el camino hasta allí? */
  private blocked(t: Step[]): boolean {
    let c = this.maze.start;
    for (const s of t) { const y = neighbour(c, s.d); if (this.dead.has(passage(c, y))) return true; c = y; }
    return false;
  }
  /** La decisión que va a cambiar: de las no probadas, la que más promete; primero sin pisar callejones ni huecos cerrados. */
  private pick(value: (x: number[]) => number): { spot: Spot; option: Option; tier: 0 | 1 | 2 } | null {
    for (const tier of [0, 1, 2] as const) {
      let best: { spot: Spot; option: Option; tier: 0 | 1 | 2 } | null = null, top = -1e9;
      for (const spot of this.spots) {
        if (tier < 2 && this.blocked(spot.trail)) continue;
        const at = trailKey(spot.trail);
        for (const option of spot.options) {
          if (this.done.has(at + '|' + stepKey(option))) continue;
          if ((tier < 1 && option.pocket) || (tier < 2 && this.dead.has(passage(spot.cell, option.to)))) continue;
          const score = priority(spot, option, value);
          if (score > top) { top = score; best = { spot, option, tier }; }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** Apunta cómo acabó `w` y devuelve el intento anterior (null si es el primero). */
  end(w: Walk, trained: number): { before: Attempt | null; now: Attempt } {
    const before = this.last;
    const now: Attempt = { solved: w.solved, left: w.solved ? w.fuel : 0, steps: w.steps, tunnels: w.tunnels.length, trained, notes: this.dead.size };
    this.last = now;
    this.attempts++;
    for (const [from, to] of w.retreats) { this.dead.add(passage(from, to)); this.deadCells.add(from); }
    if (w.solved) { this.way = w.trail(); this.failedPath = null; } else { this.failedPath = w.path.slice(); this.failures++; }
    for (const spot of w.spots ?? []) {
      this.done.add(trailKey(spot.trail) + '|' + stepKey(spot.took));
      if (!w.solved) this.spots.push(spot);
    }
    return { before, now };
  }
}
