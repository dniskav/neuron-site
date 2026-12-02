import { describe, expect, it } from 'vitest';
import { NetworkN, linear, relu, seededRandom } from '@dniskav/neuron';
import {
  BRAIN_SCALE, CAP, CELLS, CURVE_EVERY, ENTRY, GAMMA, IN_N, MIN_APART, NUMBERS, PRESS_STEPS, R_GOAL, R_TRIED, Session, TEST_MAZES, TRIED, UNTRIED, WALL, Walk,
  choices, closedBranch, EPS, TICKETS, Trial, draw, goalDir, instinctPolicy, instinctScore, instinctStats, ruleStats, shortestMean, statsOf, isOpen, lineOfSight, newNet, odds, options, scoreOf, strictPolicy, makeMaze, mazeKey, ruledOut, seesSide, sightOutline, type Maze, netPolicy, opens, passage, pctOf, randomScore, reward, rightHand, ruleScore, see, shortestSteps, stepCell, successRate, testMazes, walkAll, type Policy,
} from '../src/data/maze';
import { buildScript, runAuto, type AutoApi, type AutoCtx } from '../src/data/mazeAuto';
import { brainText, newMazeCodeState, rawText } from '../src/data/mazeCode';
import { mulberry32 } from '../src/viz/core/rng';
import { fillOf } from '../src/viz/BrainMeter';
import { ObservedModel } from '../src/viz/observe';

const finish = (s: Session, chunk = PRESS_STEPS): void => { while (s.pending) s.trainSome(chunk); };
const practised = (seed: number, ...plan: number[]): Session => {
  const s = new Session(seed);
  for (const n of plan) { s.practise(n); finish(s); }
  return s;
};
/** Como en la pantalla: antes del primer «Practicar» ya se ha sacado un laberinto nuevo para enseñarlo. */
const screen = (seed: number, ...plan: number[]): Session => {
  const s = new Session(seed);
  s.freshMaze();
  for (const n of plan) { s.practise(n); finish(s); }
  return s;
};
/** Practicar cuesta CPU: la historia «1 y luego 10 más» de cada semilla se hace una vez y se reutiliza (solo para leerla). */
const stories = new Map<number, { s: Session; one: number; mine1: number }>();
function story(seed: number): { s: Session; one: number; mine1: number } {
  let x = stories.get(seed);
  if (!x) {
    const s = screen(seed, 1), one = pctOf(s.scoreNew()), mine1 = pctOf(s.scorePractised() as number);
    s.practise(10); finish(s);
    stories.set(seed, (x = { s, one, mine1 }));
  }
  return x;
}
const own = (s: Session): number => pctOf(s.scorePractised() as number);
const fresh = (s: Session): number => pctOf(s.scoreNew());
const median = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];
/** En cuántos de los 100 llega SIN volver a meterse por un pasillo ya probado ni volverse dejando uno sin probar (de los elegibles). */
function exploresWell(p: Policy): number {
  return testMazes().filter((m) => {
    const w = new Walk(m);
    while (!w.done) {
      const d = p(w), k = w.mark(d);
      if (k === TRIED || (k === ENTRY && choices(w).some((e) => w.mark(e) === UNTRIED))) return false;
      w.move(d);
    }
    return w.solved;
  }).length;
}

describe('Laberinto: el juego', () => {
  it('cada laberinto es perfecto, y el inicio y la meta se sortean lejos', () => {
    const rng = mulberry32(1), starts = new Set<number>(), goals = new Set<number>();
    for (let k = 0; k < 200; k++) {
      const m = makeMaze(rng);
      let edges = 0;
      for (let c = 0; c < CELLS; c++) for (const d of opens(m, c)) { edges++; expect(isOpen(m, stepCell(c, d), (d + 2) % 4)).toBe(true); }
      expect(edges / 2).toBe(CELLS - 1);
      expect(m.dist.every((x) => x >= 0)).toBe(true);
      expect(m.dist[m.goal]).toBe(0);
      expect(shortestSteps(m)).toBeGreaterThanOrEqual(MIN_APART);
      starts.add(m.start); goals.add(m.goal);
    }
    expect(starts.size).toBeGreaterThan(30);
    expect(goals.size).toBeGreaterThan(30);
  });
  it('no se puede atravesar una pared y el intento acaba a los 144 pasos', () => {
    const m = testMazes()[0], w = new Walk(m), closed = [0, 1, 2, 3].find((d) => !isOpen(m, m.start, d)) as number;
    w.move(closed);
    expect([w.cell, w.steps]).toEqual([m.start, 0]);
    const there = walkAll(m, (x) => opens(x.maze, x.cell)[0]);
    expect(there.solved || there.steps === CAP).toBe(true);
  });
  it('las marcas: sin probar, por aquí llegué y ya probada', () => {
    const m = testMazes()[0], w = new Walk(m), d = opens(m, m.start)[0], back = (d + 2) % 4;
    for (let k = 0; k < 4; k++) expect(w.mark(k)).toBe(isOpen(m, m.start, k) ? UNTRIED : WALL);
    w.move(d);
    expect(w.mark(back)).toBe(ENTRY);
    expect(w.trail()).toEqual([stepCell(m.start, d), m.start]);
    const copy = w.clone();
    w.move(back);
    expect(w.mark(d)).toBe(TRIED);
    expect([...w.used]).toEqual([passage(m.start, stepCell(m.start, d))]);
    expect(w.trail()).toEqual([m.start]);
    expect([copy.cell, copy.mark(back), copy.steps]).toEqual([stepCell(m.start, d), ENTRY, 1]);
  });
  it('lo que ve: 16 números, una sola marca encendida por dirección (ni dónde está ni dónde queda la meta)', () => {
    const rng = mulberry32(2);
    for (const m of testMazes().slice(0, 10)) {
      const w = new Walk(m);
      while (!w.done) {
        const x = see(w);
        expect(x).toHaveLength(IN_N);
        for (let d = 0; d < 4; d++) { expect(x.slice(d * 4, d * 4 + 4).reduce((a, b) => a + b)).toBe(1); expect(x[d * 4 + w.mark(d)]).toBe(1); }
        const o = opens(m, w.cell);
        w.move(o[(rng() * o.length) | 0]);
      }
      expect(see(new Walk({ ...m, goal: (m.goal + 1) % CELLS }))).toEqual(see(new Walk(m)));
    }
  });
  it('✍ los puntos: +1 al llegar, −1 al repetir un pasillo ya probado y nada más', () => {
    const m = testMazes()[0], w = new Walk(m);
    expect([UNTRIED, ENTRY, TRIED].map((k) => reward(w, k as 1))).toEqual([0, 0, R_TRIED]);
    w.cell = m.goal;
    expect(reward(w, UNTRIED)).toBe(R_GOAL);
    expect([R_GOAL, R_TRIED]).toEqual([1, -1]);
  });
  it('los 100 del marcador son fijos y nunca se practican', () => {
    const t = testMazes(), keys = new Set(t.map(mazeKey)), s = new Session(2);
    expect(t).toHaveLength(TEST_MAZES);
    s.practise(30);
    expect(s.practised.some((m) => keys.has(mazeKey(m)))).toBe(false);
    expect(new Set(s.practised.map(mazeKey)).size).toBe(30);
    for (let i = 0; i < 30; i++) expect(keys.has(mazeKey(s.freshMaze()))).toBe(false);
  });
  it('✍ la regla de la mano derecha llega siempre, salga de donde salga; al azar con la misma vista, en uno de cada cuatro', () => {
    expect(pctOf(ruleScore())).toBe(100);
    const rng = seededRandom(7);
    expect(successRate(Array.from({ length: 3000 }, () => makeMaze(rng)), rightHand)).toBe(1);
    expect(pctOf(randomScore())).toBeGreaterThanOrEqual(20);
    expect(pctOf(randomScore())).toBeLessThanOrEqual(32);
  });
  it('el % solo dice 100 o 0 si de verdad son todos o ninguno', () => {
    expect([pctOf(1), pctOf(0.999), pctOf(0.001), pctOf(0)]).toEqual([100, 99, 1, 0]);
  });
});

/** Vista aparte, hecha con muchos rayos (no la del código que se prueba): qué lados de la rejilla toca alguno desde `from`. */
function touched(m: Maze, from: number, rays = 20000): Set<string> {
  const out = new Set<string>(), ox = (from % 6) + 0.5, oy = ((from / 6) | 0) + 0.5;
  for (let a = 0; a < rays; a++) {
    const dx = Math.cos(((a + 0.5) * 2 * Math.PI) / rays), dy = Math.sin(((a + 0.5) * 2 * Math.PI) / rays);
    for (let c = from; ;) {
      const tx = (dx > 0 ? (c % 6) + 1 - ox : (c % 6) - ox) / dx, ty = (dy > 0 ? ((c / 6) | 0) + 1 - oy : ((c / 6) | 0) - oy) / dy;
      const d = tx < ty ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
      out.add(edgeKey(c, d));
      if (!isOpen(m, c, d)) break;
      c = stepCell(c, d);
    }
  }
  return out;
}
const inside = (c: number, d: number): boolean => { const x = (c % 6) + [0, 1, 0, -1][d], y = ((c / 6) | 0) + [-1, 0, 1, 0][d]; return x >= 0 && y >= 0 && x < 6 && y < 6; };
const edgeKey = (c: number, d: number): string => (inside(c, d) ? passage(c, stepCell(c, d)) + '' : c + ':' + d);

describe('Laberinto: la vista (la calcula el programa)', () => {
  const mazes = testMazes().slice(0, 40);
  it('las paredes tapan: no se ve más allá, y una línea justo por una esquina no cuenta', () => {
    /* dos casillas unidas (0 y 1) y todo lo demás cerrado */
    const open = new Array<number>(CELLS).fill(0);
    open[0] = 1 << 1; open[1] = 1 << 3;
    const m: Maze = { open, start: 0, goal: 35, dist: [] };
    expect(lineOfSight(m, 0, 30, 10)).toBe(true);
    expect(lineOfSight(m, 0, 50, 10)).toBe(false);
    expect(lineOfSight(m, 0, 30, 30)).toBe(false);
    expect([0, 1, 2, 3].every((d) => seesSide(m, 0, 1, d))).toBe(true);
    expect(seesSide(m, 0, 2, 1)).toBe(false);
    expect(closedBranch(m, 0, 1)).toEqual([1]);
    expect(closedBranch({ ...m, goal: 1 }, 0, 1)).toBeNull();
  });
  it('lo descartado no tiene la meta, nunca se descarta todo, y es solo una parte de los callejones', () => {
    let ruled = 0, dead = 0;
    for (const m of mazes) for (let c = 0; c < CELLS; c++) {
      if (c === m.goal) continue;
      const w = new Walk(m);
      w.cell = c;
      expect(choices(w).some((d) => m.dist[stepCell(c, d)] === m.dist[c] - 1)).toBe(true);
      for (const d of opens(m, c)) {
        const branch = closedBranch(m, c, d);
        expect(ruledOut(w, d)).toBe(branch !== null);
        if (m.dist[stepCell(c, d)] !== m.dist[c] - 1) dead++;
        if (branch) { ruled++; expect(branch).not.toContain(m.goal); }
      }
    }
    expect(ruled).toBeGreaterThan(0.1 * dead);
    expect(ruled).toBeLessThan(0.6 * dead);
  });
  it('no usa nada que no se vea: cambiar paredes que ninguna mirada toca (y llevarse la meta fuera de la rama) no cambia lo descartado', () => {
    let checked = 0, changed = 0;
    for (const m of mazes.slice(0, 12)) for (let c = 0; c < CELLS; c++) {
      if (c === m.goal) continue;
      const found = opens(m, c).map((d) => ({ d, branch: closedBranch(m, c, d) })).filter((x) => x.branch);
      if (!found.length) continue;
      const seen = touched(m, c), open = m.open.slice();
      for (let a = 0; a < CELLS; a++) for (const d of [1, 2]) {
        if (!inside(a, d) || seen.has(edgeKey(a, d))) continue;
        const b = stepCell(a, d);
        open[a] ^= 1 << d; open[b] ^= 1 << ((d + 2) % 4); changed++;
      }
      for (const { d, branch } of found) {
        const goal = [...Array(CELLS).keys()].find((x) => x !== c && !branch!.includes(x)) as number;
        expect(closedBranch({ open, start: m.start, goal, dist: m.dist }, c, d)).toEqual(branch);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(changed).toBeGreaterThan(1000);
  }, 30000);
  it('el contorno de luz que se dibuja queda dentro del tablero y rodea la casilla', () => {
    const outline = sightOutline(mazes[0], mazes[0].start);
    expect(outline).toHaveLength(720);
    for (const [x, y] of outline) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(6); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(6); }
  });
});

describe('Laberinto: los apuntes de callejones (del programa, no de la red)', () => {
  it('un pasillo apuntado empieza como «ya probado», y solo se apunta al llegar, lo recorrido y abandonado', () => {
    const m = testMazes()[0], d = opens(m, m.start)[0], p = passage(m.start, stepCell(m.start, d));
    const known = new Walk(m, new Set([p]));
    expect(known.mark(d)).toBe(TRIED);
    expect(known.clone().mark(d)).toBe(TRIED);
    expect(known.used.size).toBe(0);
    const s = new Session(3);
    s.practise(1);
    const w = walkAll(s.practised[0], rightHand), half = new Walk(s.practised[0]);
    half.move(rightHand(half));
    s.note(0, half);
    expect(s.deadEnds[0].size).toBe(0);
    s.note(0, w);
    expect([...s.deadEnds[0]].sort()).toEqual(w.abandoned().sort());
    /* nunca es un pasillo del único camino entre el inicio y la meta, y siempre uno que se recorrió */
    const way = new Set<number>(), maze = s.practised[0];
    for (let c = maze.start; c !== maze.goal;) {
      const next = stepCell(c, opens(maze, c).find((k) => maze.dist[stepCell(c, k)] === maze.dist[c] - 1) as number);
      way.add(passage(c, next)); c = next;
    }
    for (const k of s.deadEnds[0]) { expect(way.has(k)).toBe(false); expect(w.used.has(k)).toBe(true); }
    expect(s.repeat(0).known).toEqual(s.deadEnds[0]);
  });
  it('al repetir no vuelve a un callejón apuntado y anda menos; los marcadores se miden sin apuntes', () => {
    const first: number[] = [], again: number[] = [];
    let trod = 0;
    for (const seed of [1, 2, 3, 4]) {
      const s = story(seed).s, p = netPolicy(s.net, mulberry32(seed));
      expect(s.scorePractised()).toBe(scoreOf(s.practised, (rng) => netPolicy(s.net, rng)));
      s.practised.forEach((m, i) => {
        const a = walkAll(m, p), b = s.repeat(i);
        while (!b.done) { const d = p(b); if (b.mark(d) === TRIED && b.known.has(passage(b.cell, stepCell(b.cell, d)))) trod++; b.move(d); }
        if (a.solved && b.solved) { first.push(a.steps); again.push(b.steps); }
      });
    }
    /* Medido en Node, semillas 1–20, 21 practicados: mediana 21 pasos sin apuntes y 14 con ellos. Lo apuntado no se puede volver a pisar. */
    expect(trod).toBe(0);
    expect(again.length).toBeGreaterThan(30);
    expect(median(again)).toBeLessThan(median(first) - 5);
  }, 60000);
});

describe('Laberinto: lo que se afirma en pantalla (medido con la red real)', () => {
  it('es determinista y no depende de en cuántos trozos se practique', () => {
    const a = practised(3, 1), b = new Session(3);
    b.practise(1); finish(b, 37);
    expect(b.net.getWeights()).toEqual(a.net.getWeights());
    expect(a.trained).toBe(PRESS_STEPS);
    expect(a.curve.total).toBe(PRESS_STEPS / CURVE_EVERY);
    expect(a.curve.recent[a.curve.recent.length - 1]).toBe(Math.round(10 * a.statsNew().steps) / 10);
    expect(a.net.getWeights()).toHaveLength(NUMBERS);
    expect(a.attempts).toBeGreaterThanOrEqual(a.arrived);
    expect(a.arrived).toBeGreaterThan(0);
    expect([b.attempts, b.arrived]).toEqual([a.attempts, a.arrived]);
  });
  it('aprende SOLA: el camino más corto no interviene (borrarlo no cambia nada)', () => {
    const a = practised(3, 2), b = new Session(3);
    b.practise(2);
    b.practised.forEach((m) => m.dist.fill(-7));
    finish(b);
    expect(b.net.getWeights()).toEqual(a.net.getWeights());
  });
  it('sin practicar ya llega con su instinto, y la red recién nacida no opina', () => {
    for (const seed of [1, 2, 3]) {
      expect(newNet(seed).predict(see(new Walk(testMazes()[0])))).toEqual([0, 0, 0, 0]);
      expect(new Session(seed).statsNew()).toEqual(instinctStats());
    }
    expect(instinctScore()).toBeGreaterThanOrEqual(0.99);
    expect(pctOf(instinctScore())).toBeGreaterThan(pctOf(randomScore()) + 50);
    const rng = seededRandom(4321), p = instinctPolicy(mulberry32(11));
    expect(successRate(Array.from({ length: 2000 }, () => makeMaze(rng)), p)).toBeGreaterThanOrEqual(0.999);
  });
  it('practicar solo ahorra unos pocos pasos al instinto, y no baja de la versión estricta', () => {
    /* OJO: los motores difieren en el último decimal y el entrenamiento lo amplifica: por eso se comprueban medianas y márgenes.
       Medido en Node como lo hace la pantalla, semillas 1–20, en los 100 nuevos (3 sorteos cada uno; no llegar = 144 pasos):
       instinto solo 100 % y 27,1 pasos; 1 laberinto → 100 % (mín. 72), 28,1 pasos; 11 → 100 %, 24,1; 21 → 100 %, 24,4.
       Instinto estricto 23,5; regla a mano 28,4; camino corto 16,1. */
    const strict = statsOf(testMazes(), () => strictPolicy);
    expect(strict.rate).toBeGreaterThanOrEqual(0.99);
    const eleven: number[] = [], mine: number[] = [], well: number[] = [], steps: number[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const s = story(seed).s;
      eleven.push(fresh(s)); mine.push(own(s)); well.push(exploresWell(netPolicy(s.net, mulberry32(seed))));
      steps.push(s.statsNew().steps);
    }
    expect(Math.min(...eleven)).toBeGreaterThanOrEqual(97);
    expect(median(mine)).toBeGreaterThanOrEqual(97);
    expect(median(well)).toBeGreaterThanOrEqual(90);
    const saved = instinctStats().steps - median(steps);
    expect(saved).toBeGreaterThan(1.5);
    expect(saved).toBeLessThan(5);
    expect(median(steps)).toBeGreaterThan(strict.steps - 1);
    expect(shortestMean()).toBeLessThan(strict.steps - 5);
    expect(ruleStats().rate).toBe(1);
    expect(ruleStats().steps).toBeGreaterThan(instinctStats().steps);
  }, 120000);
  it('con un solo laberinto a veces se hace peor que el instinto solo (se dice en la pantalla)', () => {
    const one = [1, 2, 3].map((seed) => screen(seed, 1).statsNew().steps);
    expect(Math.max(...one)).toBeGreaterThan(instinctStats().steps);
    expect(Math.min(...one)).toBeLessThan(instinctStats().steps);
  });
  it('la primera historia de la pantalla (semilla 3) es de las normales', () => {
    const s = screen(3, 1);
    expect(own(s)).toBeGreaterThanOrEqual(97);
    expect(fresh(s)).toBeGreaterThanOrEqual(97);
    expect(s.statsNew().steps).toBeLessThan(instinctStats().steps);
    expect(s.repeat(0).known.size).toBeGreaterThan(0);
    s.practise(10); finish(s);
    expect(fresh(s)).toBeGreaterThanOrEqual(97);
    expect(s.statsNew().steps).toBeLessThan(instinctStats().steps - 1.5);
  });
  it('lo que de verdad anda solo usa opciones del instinto: abiertas, no descartadas y, si ve la meta, hacia ella', () => {
    const p = netPolicy(new Session(5).net, mulberry32(9));
    for (const m of testMazes().slice(0, 20)) {
      const w = new Walk(m);
      while (!w.done) {
        const d = p(w);
        expect(isOpen(m, w.cell, d)).toBe(true); expect(ruledOut(w, d)).toBe(false); expect(options(w)).toContain(d);
        if (goalDir(m, w.cell) >= 0) expect(d).toBe(goalDir(m, w.cell));
        w.move(d);
      }
    }
  });
  it('el cerebro: vacío al nacer y se llena al practicar', () => {
    const s = new Session(3), o = new ObservedModel(s.net);
    s.freshMaze();
    const level = (): number => { const t = o.travelFlat(); return t.reduce((a, x) => a + fillOf(x, BRAIN_SCALE), 0) / t.length; };
    expect(level()).toBe(0);
    s.practise(1); finish(s);
    const first = level();
    s.practise(10); finish(s);
    expect(o.steps).toBeGreaterThan(PRESS_STEPS);
    expect(level()).toBeGreaterThan(first);
    expect(level()).toBeGreaterThan(0.4);
  });
});

describe('Laberinto: el instinto (escrito por una persona)', () => {
  it('si ve la meta va hacia ella, y esa dirección es la del camino', () => {
    let seen = 0;
    for (const m of testMazes()) for (let c = 0; c < CELLS; c++) {
      const g = goalDir(m, c);
      if (g < 0) continue;
      seen++;
      expect(m.dist[stepCell(c, g)]).toBe(m.dist[c] - 1);
      const w = new Walk(m);
      w.cell = c;
      expect(options(w)).toEqual([g]);
      expect(odds(w, [9, 9, 9, 9])[g]).toBe(1);
    }
    expect(seen).toBeGreaterThan(200);
  });
  it('mientras quede algo sin probar, solo se sortea entre eso: ni volver ni repetir (aunque la red lo prefiera)', () => {
    let forced = 0, none = 0;
    testMazes().forEach((m, i) => {
      const w = new Walk(m), p = instinctPolicy(mulberry32(i));
      while (!w.done) {
        const untried = choices(w).filter((d) => w.mark(d) === UNTRIED);
        if (goalDir(m, w.cell) < 0) {
          if (untried.length) {
            const liked = [0, 1, 2, 3].map((d) => (untried.includes(d) ? -5 : 5));
            expect(options(w)).toEqual(untried);
            untried.forEach((d) => expect(odds(w, null)[d]).toBeCloseTo(1 / untried.length, 12));
            expect(untried.reduce((a, d) => a + odds(w, liked)[d], 0)).toBeCloseTo(1, 12);
            forced++;
          } else {
            none++;
            const o = options(w), back = o.find((d) => w.mark(d) === ENTRY), again = o.find((d) => w.mark(d) === TRIED);
            if (back !== undefined && again !== undefined) expect(odds(w, null)[back] / odds(w, null)[again]).toBeCloseTo(10 / 3, 9);
          }
        }
        w.move(p(w));
      }
    });
    expect(forced).toBeGreaterThan(500);
    expect(none).toBeGreaterThan(100);
  });
  it('las papeletas: sin nada que probar, volver pesa más que repetir; la red solo las multiplica', () => {
    expect(TICKETS).toEqual([0, 1, 3, 10]);
    const m = testMazes().find((x) => goalDir(x, x.start) < 0 && choices(new Walk(x)).length >= 2) as Maze;
    const w = new Walk(m), o = choices(w), p = odds(w, null);
    for (const d of o) expect(p[d]).toBeCloseTo(1 / o.length, 12);
    expect(odds(w, [0, 0, 0, 0])).toEqual(p);
    const liked = [0, 0, 0, 0];
    liked[o[0]] = 1;
    expect(odds(w, liked)[o[0]]).toBeGreaterThan(0.99);
    expect(draw([0, 0.5, 0, 0.5], () => 0.2)).toBe(1);
    expect(draw([0, 0.5, 0, 0.5], () => 0.9)).toBe(3);
    expect(EPS).toBe(0.1);
  });
  it('no va y viene: tras darse la vuelta no se la vuelve a dar si tiene otra opción', () => {
    let guarded = 0;
    testMazes().forEach((m, i) => {
      const w = new Walk(m), p = instinctPolicy(mulberry32(i));
      while (!w.done) {
        const turned = w.before >= 0 && w.last === (w.before + 2) % 4;
        if (turned && goalDir(m, w.cell) < 0 && choices(w).length > 1) { expect(options(w)).not.toContain((w.last + 2) % 4); guarded++; }
        w.move(p(w));
      }
    });
    expect(guarded).toBeGreaterThan(20);
  });
});

describe('Laberinto: repetir el laberinto nuevo', () => {
  it('es el mismo, cuenta cómo fue antes, usa apuntes solo si llegó y no toca la red, los practicados ni los marcadores', () => {
    const s = screen(8, 1), before = { w: s.net.getWeights(), n: s.practised.length, own: s.scorePractised(), fresh: s.scoreNew() };
    const t = new Trial(s.freshMaze());
    const lost = t.walk();
    lost.move(options(lost)[0]);
    const a = t.end(lost, s.trained);
    expect(a.before).toBeNull();
    expect(a.now).toEqual({ steps: 1, solved: false, trained: PRESS_STEPS, notes: 0 });
    expect(t.deadEnds.size).toBe(0);
    const won = walkAll(t.maze, strictPolicy);
    expect(won.solved).toBe(true);
    expect(t.end(won, s.trained).before).toEqual(a.now);
    expect([...t.deadEnds].sort()).toEqual(won.abandoned().sort());
    const again = t.walk();
    expect(again.maze).toBe(t.maze);
    expect(again.known).toEqual(t.deadEnds);
    while (!again.done) { const d = strictPolicy(again); if (again.mark(d) !== ENTRY) expect(again.known.has(passage(again.cell, stepCell(again.cell, d)))).toBe(false); again.move(d); }
    expect(again.solved).toBe(true);
    expect(again.steps).toBeLessThanOrEqual(won.steps);
    expect(s.net.getWeights()).toEqual(before.w);
    expect([s.practised.length, s.scorePractised(), s.scoreNew()]).toEqual([before.n, before.own, before.fresh]);
  });
});

describe('Laberinto: el código que se enseña y se copia', () => {
  it('copiar lo aprendido da una red que dice lo mismo', () => {
    const s = practised(3, 1), text = brainText(s.net.getWeights(), true, false, 'es');
    const list = JSON.parse(/const aprendido = (\[[^\]]*\])/.exec(text)![1]) as number[];
    expect(list).toHaveLength(NUMBERS);
    const copy = new NetworkN([16, 24, 4], { activations: [relu, linear] });
    copy.setWeights(list);
    const x = see(new Walk(testMazes()[0]));
    s.net.predict(x).forEach((v, i) => expect(copy.predict(x)[i]).toBeCloseTo(v, 2));
  });
  it('el panel </> lleva la red, los puntos y el aprendizaje que de verdad se ejecutan; nada de copiar un camino', () => {
    const code = rawText(newMazeCodeState(), 'es');
    for (const part of ['new NetworkN([16, 24, 4]', 'activations: [relu, linear]', 'casilla === meta ? 1 : m === 2 ? -1 : 0', GAMMA + ' * Math.max(...r.opciones.map((d) => q[d]))', 'i < ' + PRESS_STEPS, 'red.train(r.ve, valen, 0.001)', '% 500 === 0'])
      expect(code).toContain(part);
    expect(code).not.toMatch(/caminoMasCorto|correcto/);
    expect(code).toContain('if (!veoLado(c, lado)) return false');
    expect(code).toContain('const PAPELETAS = [0, 1, 3, 10]');
    expect(code).toContain('if (nuevas.length) return nuevas');
    expect(code).toContain('if (veoCentro(meta)) return [primerPasoHacia(meta)]');
    expect(code).toContain('PAPELETAS[marca(d)] * Math.exp((valen[d] - mejorValor) / 0.15)');
    expect(code).toContain('Math.random() < 0.1 ? alAzar(opciones()) : elegir(opciones())');
    expect(code).toContain('andar(elegir(opciones()))');
    expect(code).toContain('nace.fill(0, nace.length - 100)');
    expect(code).toContain('apuntes[laberinto].add(p)');
    expect(code).toContain('probados = new Set(apuntes[laberinto])');
  });
});

describe('Laberinto: «Míralo solo»', () => {
  it('usa las acciones en orden y cuenta lo que pasó', async () => {
    const did: string[] = [], said: string[] = [];
    const ctx: AutoCtx = { practised: 11, attempts: 124, arrived: 54, own: 100, fresh: 83, walk: { solved: false, steps: 144 }, rule: 100, instinct: 100, steps: 24, instinctSteps: 27 };
    const api: AutoApi = {
      reset: () => { did.push('reset'); },
      practise: async (n) => { did.push('practise ' + n); }, retry: async () => { did.push('retry'); }, tryNew: async () => { did.push('try'); },
      ctx: () => ctx, caption: (t) => said.push(t), sleep: async () => {}, cancelled: () => false,
    };
    const run = await runAuto(buildScript('es'), api);
    expect(run.finished).toBe(true);
    expect(did).toEqual(['reset', 'try', 'practise 1', 'retry', 'try', 'practise 10', 'try']);
    expect(said.join(' ')).toContain('nadie le enseña el camino');
    expect(said.join(' ')).toContain('instinto escrito por una persona');
    expect(said.join(' ')).toContain('El instinto solo: 100 % en 27');
    expect(said[said.length - 1]).toContain('Practicar le ahorró 3 pasos: poco');
    expect(said.join(' ')).toContain('124 intentos, llegó 54 veces');
    expect(said[said.length - 1]).toContain('La regla a mano llega al 100');
  });
});

describe('los laberintos de cada visita', () => {
  it('cambian con la semilla de laberintos, sin cambiar la red', () => {
    const a = new Session(3, 111), b = new Session(3, 222), c = new Session(3, 111);
    const first = a.freshMaze();
    expect(mazeKey(b.freshMaze())).not.toBe(mazeKey(first));
    expect(mazeKey(c.freshMaze())).toBe(mazeKey(first));
    expect(a.net.getWeights()).toEqual(b.net.getWeights());
  });
});

describe('Laberinto: la curva medida a trozos (sin tirones)', () => {
  it('da los mismos números y la misma red que de una vez', () => {
    const a = new Session(2, 5), b = new Session(2, 5);
    a.practise(1); b.practise(1);
    while (a.pending > 2000) a.trainSome(500);
    while (b.pending > 2000) b.trainSome(10, true);
    while (b.measuring) b.trainSome(10, true);
    expect(b.trained).toBe(a.trained);
    expect(b.curve.recent).toEqual(a.curve.recent);
    expect(b.statsNew()).toEqual(a.statsNew());
    expect(b.net.getWeights()).toEqual(a.net.getWeights());
  });
});
