import { describe, expect, it } from 'vitest';
import {
  BEST_THETA, BRAIN_SCALE, COST, EXTRA, FEW, K_HI, K_LO, MANY, MIN_APART, NUMBERS, SIZE, Session, Tally, Trial, Walk,
  act, aimPolicy, bestRule, compass, decide, finish, newWhy, type Look, fixedStats, goalStep, passage, ruleWith, trailKey, isWall, look, makeMaze, neighbour, netPolicy, neverPolicy, newNet, optimum, statsOf, testMazes, walkAll, walkDir, xray, mazeKey, type Maze,
} from '../src/data/atajo';
import { buildScript, runAuto, type AtajoApi, type AtajoCtx } from '../src/data/atajoAuto';
import { brainText, newAtajoCodeState, rawText } from '../src/data/atajoCode';
import { mulberry32 } from '../src/viz/core/rng';
import { WALK, glide } from '../src/viz/walkPace';
import { ObservedModel } from '../src/viz/observe';

const some = (n: number, seed = 5): Maze[] => { const rng = mulberry32(seed); return Array.from({ length: n }, () => makeMaze(rng)); };
const run = (s: Session, n: number): void => { s.practise(n); while (s.work()) { /* hasta el final */ } };

describe('Atajo: el juego', () => {
  it('laberintos perfectos de 8×8, con la meta lejos y el depósito según la distancia en línea recta', () => {
    for (const m of some(200)) {
      let passages = 0;
      for (let c = 0; c < SIZE * SIZE; c++) for (let d = 0; d < 4; d++) if (!isWall(m.open, c, d)) { passages++; expect(isWall(m.open, neighbour(c, d), (d + 2) % 4)).toBe(false); }
      expect(passages / 2).toBe(SIZE * SIZE - 1);
      const man = compass(m.start, m.goal);
      expect(man).toBeGreaterThanOrEqual(MIN_APART);
      expect(m.fuel).toBeGreaterThanOrEqual(Math.round(K_LO * man) + EXTRA);
      expect(m.fuel).toBeLessThanOrEqual(Math.round(K_HI * man) + EXTRA);
    }
    expect(COST).toBe(5);
  });
  it('paso 1; abrir cuesta 5 e incluye cruzar (con 7 quedan 2); volver a pasar cuesta 1; sin combustible se acaba', () => {
    for (const m of some(50, 8)) {
      const w = new Walk(m);
      const d = [0, 1, 2, 3].find((e) => w.canTunnel(e));
      if (d === undefined) continue;
      w.fuel = 7;
      const from = w.cell, to = neighbour(from, d);
      expect(act(w, d)).toBe(true);
      expect([w.cell, w.fuel, w.tunnels.length]).toEqual([to, 2, 1]);
      expect(isWall(w.open, from, d)).toBe(false);
      expect(isWall(w.open, to, (d + 2) % 4)).toBe(false);
      expect(isWall(m.open, from, d)).toBe(true);
      expect([0, 1, 2, 3].some((e) => w.canTunnel(e))).toBe(false);
      /* el explorador anda por donde sea; al volver por el túnel paga un paso normal */
      const left = w.fuel;
      if (act(w, -1)) expect(w.fuel).toBe(left - 1);
      w.fuel = 0;
      expect(w.done).toBe(true);
    }
  });
  it('los rayos X ven la casilla de detrás y dos pasos más; el explorador no pisa huecos cerrados', () => {
    let closed = 0;
    for (const m of some(100, 9)) {
      const w = new Walk(m);
      for (const { d, r } of look(w).walls) {
        expect(r.cells[0]).toBe(neighbour(w.cell, d));
        expect(r.cells).not.toContain(w.cell);
        expect(r.man).toBe(compass(r.cells[0], m.goal));
      }
      const d = walkDir(w);
      if (d >= 0 && neighbour(w.cell, d) !== m.goal) { const r = xray(w, d); expect(r.goal || r.exits > 0 || r.visited).toBe(true); }
      for (let e = 0; e < 4; e++) if (!isWall(w.open, w.cell, e)) { const r = xray(w, e); if (!r.goal && !r.exits && !r.visited) closed++; }
    }
    expect(closed).toBeGreaterThan(0);
  });
  it('una red sin practicar no abre nunca: es igual que «nunca túnel»', () => {
    const ms = some(100, 3), net = newNet(4);
    expect(statsOf(ms, netPolicy(net))).toEqual(statsOf(ms, neverPolicy));
    expect(net.getWeights()).toHaveLength(NUMBERS);
  });
  it('el óptimo con mapa llega siempre que alguien llega; el marcador a trozos da lo mismo', () => {
    const ms = some(200, 12);
    for (const m of ms) for (const p of [neverPolicy, aimPolicy, bestRule]) if (walkAll(m, p).solved) expect(optimum(m).solved).toBe(true);
    const t = new Tally(ms, bestRule);
    while (!t.some(7)) { /* a trozos */ }
    expect(t.stats).toEqual(statsOf(ms, bestRule));
  });
  it('trocear el trabajo no cambia lo que aprende; otra visita, otros laberintos', () => {
    const a = new Session(1, 10), b = new Session(1, 10);
    run(a, 120);
    b.practise(120); let k = 0; while (b.work()) if (++k % 3 === 0) b.freshMaze();
    expect(b.net.getWeights()).toEqual(a.net.getWeights());
    expect(a.trained).toBe(120);
    expect(a.curve.total).toBe(1);
    expect(a.lastRewind).not.toBeNull();
    expect(mazeKey(new Session(1, 11).freshMaze())).not.toBe(mazeKey(new Session(1, 12).freshMaze()));
  });
});

describe('Atajo: si sabe llegar andando, no excava (regla a mano para todos)', () => {
  /** El caso visto: la meta justo debajo, abierta; con 7 de combustible quien decide quería excavar a la derecha. */
  function above(): { w: Walk; side: number } {
    const rng = mulberry32(11);
    for (;;) {
      const m = makeMaze(rng), c = neighbour(m.goal, 0);
      if (c < 0 || isWall(m.open, c, 2) || !isWall(m.open, c, 1) || neighbour(c, 1) < 0) continue;
      const w = new Walk({ ...m, start: c, fuel: 7 });
      return { w, side: 1 };
    }
  }
  it('con la meta adyacente y abierta, anda: ni la red ni una regla llegan a decidir', () => {
    const { w, side } = above();
    const always = (): number => side;
    expect(w.canTunnel(side)).toBe(true);
    expect(goalStep(w)).toBe(2);
    expect(decide(w, always)).toBe(-1);
    finish(w, always);
    expect([w.solved, w.tunnels.length, w.fuel]).toEqual([true, 0, 6]);
  });
  it('en ninguna partida se excava sabiendo llegar andando; el máximo con mapa no cambia', () => {
    const always = (l: { walls: { d: number }[] }): number => l.walls[0]?.d ?? -1;
    for (const m of some(300, 21)) {
      const w = new Walk(m);
      while (!w.done) {
        const home = goalStep(w) >= 0, n = w.tunnels.length;
        if (!act(w, decide(w, always))) break;
        if (home) expect(w.tunnels.length).toBe(n);
      }
    }
    expect(Math.round(1000 * fixedStats().best.rate)).toBe(940);
    expect(ruleWith(BEST_THETA)).toBeTypeOf('function');
  });
});

describe('Atajo: repetir el mismo laberinto no repite los errores', () => {
  const net = newNet(1), trained = new Session(4, 4005);
  const key = (w: Walk): string => trailKey(w.moves);
  it('muchos laberintos fallidos: ningún intento repite uno fallido; los que tienen solución acaban llegando casi todos', () => {
    run(trained, 3250);
    const value = (x: number[]): number => trained.net.predict(x)[0], pol = netPolicy(trained.net);
    const marks = [1, 2, 3, 5, 10, 20, 50], at = marks.map(() => 0);
    let solvable = 0, failed = 0, exhausted = 0, early = 0, retries = 0;
    for (const m of some(700, 33)) {
      const t = new Trial(m);
      let w = finish(t.walk(value)!, pol);
      t.end(w, 0);
      if (w.solved) continue;
      failed++;
      const can = optimum(m).solved, routes = new Set([key(w)]);
      if (can) solvable++;
      for (let k = 1; k <= 80; k++) {
        const dead = new Set(t.dead), next = t.walk(value);
        if (!next) { if (can) exhausted++; break; }
        w = next;
        const lastResort = t.change?.tier === 2;
        while (!w.done) {
          const home = goalStep(w) >= 0, from = w.cell;
          if (!act(w, decide(w, pol))) break;
          if (!home && !lastResort && dead.has(passage(from, w.cell))) early++;
        }
        retries++;
        t.end(w, 0);
        if (w.solved) { expect(can).toBe(true); marks.forEach((mk, i) => { if (k <= mk) at[i]++; }); break; }
        expect(routes.has(key(w))).toBe(false);
        routes.add(key(w));
      }
    }
    const pc = at.map((x) => (100 * x) / solvable);
    console.log('repetir: fallan ' + failed + ' (con solución ' + solvable + ') · llegan ' + marks.map((m, i) => 'r' + m + ' ' + pc[i].toFixed(1)).join(' ') + ' · agotan ' + exhausted + ' · reintentos ' + retries);
    expect(solvable).toBeGreaterThan(80);
    expect(pc[0]).toBeGreaterThan(35); expect(pc[3]).toBeGreaterThan(65); expect(pc[5]).toBeGreaterThan(85); expect(pc[6]).toBeGreaterThan(92);
    expect(early).toBe(0);
  }, 60000);
  it('si ya llegó, repetir gasta lo mismo o menos y sigue llegando', () => {
    for (const m of some(300, 44)) {
      const t = new Trial(m);
      let w = finish(t.walk()!, bestRule);
      t.end(w, 0);
      if (!w.solved) continue;
      for (let k = 0; k < 3; k++) {
        const left = w.fuel;
        w = finish(t.walk()!, netPolicy(net));
        t.end(w, 0);
        expect(w.solved).toBe(true);
        expect(w.fuel).toBeGreaterThanOrEqual(left);
      }
    }
  });
  it('aun sin practicar, la repetición cambia la decisión y no toca la red ni los marcadores', () => {
    const s = new Session(3, 77), weights = s.net.getWeights(), before = s.stats();
    for (const m of some(100, 55)) {
      const t = new Trial(m);
      const w = finish(t.walk()!, netPolicy(s.net));
      t.end(w, 0);
      if (w.solved) continue;
      const again = t.walk();
      if (!again) continue;
      expect(t.change).not.toBeNull();
      expect(key(finish(again, netPolicy(s.net)))).not.toBe(key(w));
    }
    expect(s.net.getWeights()).toEqual(weights);
    expect(s.stats()).toEqual(before);
    expect(testMazes().map(mazeKey)).not.toContain(mazeKey(s.freshMaze()));
  });
});

describe('Atajo: lo que la pantalla afirma (medido en los 1.000 laberintos del marcador)', () => {
  const f = fixedStats();
  it('el ritmo de las dos pantallas con laberinto es el mismo y el dibujo se desliza por tiempo', () => {
    expect([WALK.step, WALK.decide]).toEqual([0.11, 0.7]);
    expect([glide(0, 0.11), glide(0.055, 0.11), glide(1, 0.11)]).toEqual([0, 0.5, 1]);
  });
  it('nunca < apunta < regla a mano < mapa entero', () => {
    const pc = [f.never, f.aim, f.rule, f.best].map((s) => 100 * s.rate);
    console.log('marcadores fijos (%):', pc.map((x) => x.toFixed(1)).join(' '));
    expect(pc[0]).toBeGreaterThan(38); expect(pc[0]).toBeLessThan(44);
    expect(pc[1]).toBeGreaterThan(53); expect(pc[1]).toBeLessThan(59);
    expect(pc[2]).toBeGreaterThan(73); expect(pc[2]).toBeLessThan(77);
    expect(pc[3]).toBeGreaterThan(91);
    expect(BEST_THETA).toHaveLength(22);
  });
  it('tras unos 8.000 laberintos la red llega entre 70 y 76 de cada 100, gana a las reglas flojas y NO supera a la regla a mano', () => {
    const rates: number[] = [], scores: number[] = [], moved: number[] = [], rows: string[] = [];
    for (let seed = 4; seed <= 9; seed++) {
      const s = new Session(seed, seed * 1000 + 5), obs = new ObservedModel(s.net);
      const row: string[] = [];
      let t = performance.now();
      for (const n of [FEW, MANY, MANY, MANY, MANY, MANY]) {
        run(s, n);
        moved.push(obs.poll().flat().reduce((a, d) => a + d.dw.reduce((x, y) => x + Math.abs(y), 0) + Math.abs(d.db), 0) / 25);
        row.push(s.trained + ': ' + (100 * s.stats().rate).toFixed(1));
      }
      t = (performance.now() - t) / 1000;
      rates.push(100 * s.stats().rate); scores.push(s.stats().score);
      rows.push('semilla ' + seed + ' · ' + row.join(' · ') + ' · ' + t.toFixed(1) + ' s');
    }
    const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
    console.log(rows.join('\n') + '\nllegadas media ' + mean(rates).toFixed(1) + ' puntos ' + mean(scores).toFixed(3) + ' (regla ' + (100 * f.rule.rate).toFixed(1) + ' / ' + f.rule.score.toFixed(3) + ')');
    console.log('cambio medio por neurona tras cada tanda (primera semilla):', moved.slice(0, 6).map((x) => x.toFixed(1)).join(' '), 'escala', BRAIN_SCALE);
    for (const r of rates) { expect(r).toBeGreaterThanOrEqual(70); expect(r).toBeLessThanOrEqual(76.5); }
    expect(mean(rates)).toBeLessThanOrEqual(100 * f.rule.rate);
    expect(Math.min(...rates)).toBeGreaterThan(100 * f.aim.rate + 10);
  }, 120000);
});

describe('Atajo: código, cerebro y «Míralo solo»', () => {
  it('el código dice lo que corre', () => {
    const code = rawText(newAtajoCodeState(), 'es');
    for (const s of ['[16, 24, 1]', 'TUNEL = 5', 'LADO = 8', 'nace.fill(0', 'red.train', 'mejor.v > 0', 'pasosAndandoHastaLaMeta', 'noProbadasDesdeEseCamino']) expect(code).toContain(s);
    expect(brainText(newNet(1).getWeights(), false, false, 'es')).toContain('NetworkN([16, 24, 1]');
  });
  it('el guion recorre los pasos y acaba con el enlace', async () => {
    const said: string[] = [], acts: string[] = [];
    let linked = false;
    const ctx: AtajoCtx = { trained: 0, walk: { solved: true, left: 4, tunnels: 1 }, net: 74, never: 41, aim: 53, rule: 75 };
    const api: AtajoApi = {
      reset: () => { acts.push('reset'); }, practise: async (n) => { acts.push('p' + n); }, again: async () => { acts.push('again'); }, tryNew: async () => { acts.push('try'); },
      ctx: () => ctx, caption: (t, link) => { said.push(t); linked ||= !!link; }, sleep: async () => {}, cancelled: () => false,
    };
    const r = await runAuto(buildScript('es'), api);
    expect(r.finished).toBe(true);
    expect(acts).toEqual(['reset', 'try', 'p250', 'again', 'p1500', 'again', 'p1500', 'try']);
    expect(linked).toBe(true);
    expect(said[said.length - 1]).toContain('Empate');
  });
});

describe('Atajo: el motivo que se enseña es el de la jugada', () => {
  /** Una copia del intento (con su guion) para andarla sin explicaciones y comparar. */
  const walkAllNotes = (t: Trial, w: Walk): Walk => { const c = new Walk(t.maze, t.dead); c.been.set(w.been); c.script = w.script.slice(); return c; };
  /** Anda un intento entero comprobando, paso a paso, que el motivo sale de la jugada y la describe. Devuelve los motivos vistos. */
  function check(w: Walk, p: (l: Look) => number, seen: Map<string, number>): void {
    while (!w.done) {
      const why = newWhy(), at = w.cell, tunnels = w.tunnels.length, scripted = w.script[0];
      const home = goalStep(w), a = decide(w, p, why);
      const moved = act(w, a);
      seen.set(why.kind, (seen.get(why.kind) ?? 0) + 1);
      if (!moved) { expect(why.kind).toBe('stuck'); expect(why.d).toBe(-1); break; }
      expect(w.cell).toBe(neighbour(at, why.d));
      expect(w.tunnels.length > tunnels).toBe(why.dig);
      expect(why.dist).toBe(compass(w.cell, w.maze.goal));
      const ok = why.exits.filter((e) => e.state === 'ok'), mine = why.exits.find((e) => e.d === why.d);
      const rivals = ok.filter((e) => e.d !== why.d);
      if (why.kind === 'home') { expect(why.d).toBe(home); expect(why.dig).toBe(false); }
      else if (why.kind === 'dig') expect(why.dig).toBe(true);
      else if (why.kind === 'known' || why.kind === 'change') { expect([why.d, why.dig, why.kind === 'change']).toEqual([scripted.d, scripted.dig, !!scripted.change]); }
      else if (why.kind === 'back') { expect(ok).toEqual([]); expect(mine?.state).toBe('back'); }
      else {
        expect(mine?.state).toBe('ok');
        if (why.kind === 'only') expect(rivals).toEqual([]);
        else expect(rivals.length).toBeGreaterThan(0);
        const min = Math.min(...ok.map((e) => e.dist));
        expect(why.dist).toBe(min);
        if (why.kind === 'closer') for (const e of rivals) expect(e.dist).toBeGreaterThan(why.dist);
        if (why.kind === 'tie' || why.kind === 'first') expect(rivals.some((e) => e.dist === why.dist)).toBe(true);
      }
    }
  }
  it('en muchos laberintos, con desempates, apuntes y repeticiones, motivo y jugada coinciden', () => {
    const s = new Session(5, 50); run(s, 750);
    const value = (x: number[]): number => s.net.predict(x)[0], pol = netPolicy(s.net), seen = new Map<string, number>();
    for (const m of some(500, 66)) {
      const t = new Trial(m);
      for (let k = 0; k < 6; k++) {
        const w = t.walk(value);
        if (!w) break;
        const twin = finish(walkAllNotes(t, w), pol);
        check(w, pol, seen);
        /* explicar no cambia la jugada */
        expect(w.path).toEqual(twin.path);
        t.end(w, 0);
      }
    }
    console.log('motivos vistos', JSON.stringify([...seen]));
    for (const k of ['home', 'known', 'change', 'dig', 'only', 'closer', 'tie', 'first', 'back']) expect(seen.get(k) ?? 0, k).toBeGreaterThan(0);
  }, 60000);
});

describe('«Hasta lograrlo»: repetir el mismo laberinto', () => {
  it('con solución llega casi siempre en pocos intentos; sin solución nunca llega y se queda sin nada nuevo', () => {
    let solvable = 0, reached = 0, impossibleReached = 0;
    for (const m of some(200, 5)) {
      const t = new Trial(m);
      let ok = false;
      for (let a = 0; a < 80; a++) {
        const w = t.walk();
        if (!w) break;
        const f = finish(w, bestRule);
        t.end(f, 0);
        if (f.solved) { ok = true; break; }
      }
      if (optimum(m).solved) { solvable++; if (ok) reached++; } else if (ok) impossibleReached++;
    }
    expect(impossibleReached).toBe(0);
    expect(reached / solvable).toBeGreaterThan(0.95);
  }, 60000);
});
