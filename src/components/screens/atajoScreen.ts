/**
 * Pantalla «¿Vale la pena el atajo?»: una red REAL (`NetworkN([16, 24, 1])` de @dniskav/neuron) decide, con el combustible contado,
 * si abrir un túnel. Esta pantalla es el DIRECTOR; los laberintos, el combustible, los rayos X, el explorador, el aprendizaje, las
 * reglas y los marcadores viven en `src/data/atajo.ts`; lo que se dibuja de cada neurona, en NeuronView/NetworkView.
 */
import {
  BRAIN_SCALE, CELLS, COST, DX, DY, FEW, HIDDEN, IN_N, MANY, MAX_MAZES, OUT_N, SIZE, Session, Trial, Walk,
  act, compass, decide, fixedStats, goalStep, isWall, look, neighbour, newWhy, pctOf, pickOf, TIE, valuesOf, type Change, type Exit, type Maze, type Step, type WallValue, type Why,
  optimum,
} from '../../data/atajo';
import { newAtajoCodeState, rawText, renderCodeHtml, type AtajoCodeState } from '../../data/atajoCode';
import { buildScript, runAuto, type AtajoApi, type AtajoCtx } from '../../data/atajoAuto';
import { currentLocale } from '../../i18n/core';
import { atajoText } from '../../i18n/atajo';
import { TAU, font, glow, rrect } from '../../viz/core/canvas';
import { createLoop } from '../../viz/core/loop';
import { reducedMotion } from '../../viz/core/motion';
import { BrainMeter } from '../../viz/BrainMeter';
import { columnsLayout, type NetworkLayout } from '../../viz/geometry';
import { drawWalls, wrapText } from '../../viz/mazeDraw';
import { NetworkView } from '../../viz/NetworkView';
import type { NeuronViewOptions } from '../../viz/NeuronView';
import type { NeuronDelta } from '../../viz/observe';
import { getPager } from '../../viz/Pager';
import { WALK, glide } from '../../viz/walkPace';
import { AtajoBrainPanel } from '../ui/AtajoBrainPanel';
import { AutoMode, type AutoHandle } from '../ui/AutoMode';
import { CodePanel } from '../ui/CodePanel';
import { dockEls, linkPanels } from '../ui/dock';
import { mountLearningCurve } from '../ui/LearningCurve';
import { brainAria, mountBrainMeter } from '../ui/mountMeter';
import { Narrator } from '../ui/Narrator';
import { PauseControl } from '../ui/PauseControl';

type Mode = 'idle' | 'walk' | 'practise';

const GOLD = '255,224,138', AGENT = '110,214,196', XRAY = '106,167,255', FIRE = '255,150,70', GOOD = '126,224,164', BAD = '255,138,120';
/** Práctica: como mucho tantos laberintos por fotograma y tanto trabajo (ms), para no congelar la página. */
const PER_FRAME = 14, BUDGET_MS = 7;
/** Cada cuántos fotogramas se cambia el rebobinado que se ve mientras practica. */
const SNAP_EVERY = 40;
const REF = 0.1;
const NET_W = 600, NET_LEFT = 190, NET_PAD = 140;

/** Cuánto vale abrir, en puntos (llegar vale 100). */
const points = (v: number): string => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(100 * v));

function layoutOf(): NetworkLayout {
  const { layout } = columnsLayout([IN_N, HIDDEN, OUT_N], { left: NET_LEFT, width: NET_W });
  layout.size = { w: NET_W + NET_PAD, h: layout.size.h };
  layout.neurons[0].forEach((g, j) => g.dendrites.forEach((d) => { d.rgb = [106, 167, 255]; d.tipGlow = j === 0; d.branches = []; }));
  layout.neurons[1].forEach((g) => g.dendrites.forEach((d) => { d.rgb = [214, 190, 130]; }));
  return layout;
}
const viewOptions = (_l: number, n: number): NeuronViewOptions => ({
  wMax: 2, levelMin: -4, levelMax: 4, phase: 1.3 * (n + 1), chargeGain: 0.5, tint: false, lineLabel: false, bulb: false,
  thick: (w) => 0.5 + 2.6 * Math.min(1, Math.abs(w ?? 1) / 2),
});

export function startAtajo(): void {
  const reduced = reducedMotion();
  const locale = currentLocale(), T = atajoText(locale);
  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
  const bcv = $<HTMLCanvasElement>('atboard'), ncv = $<HTMLCanvasElement>('atnet'), mcv = $<HTMLCanvasElement>('atmeter'), ccv = $<HTMLCanvasElement>('atcurve'), sec = $('atajo');
  const goBtn = $<HTMLButtonElement>('atgo'), againBtn = $<HTMLButtonElement>('atagain'), untilBtn = $<HTMLButtonElement>('atuntil'), b1 = $<HTMLButtonElement>('at1'), b10 = $<HTMLButtonElement>('at10'), resetBtn = $('atreset');
  const netEl = $('atown'), netLeftEl = $('atownleft');
  const stepBtn = $<HTMLButtonElement>('atstep'), nextBtn = $<HTMLButtonElement>('atnext');
  const nar = new Narrator({ status: $('atstatus'), live: $('atlive') });

  let seed = 3;
  /* los laberintos, distintos en cada visita */
  const anyMazes = (): number => (Math.random() * 1e9) | 0;
  let session = new Session(seed, anyMazes());
  const layout = layoutOf();
  let nv = new NetworkView(session.net, viewOptions, layout);
  const meter = new BrainMeter(HIDDEN + OUT_N);
  meter.setModel(session.net); meter.track(nv.observed, BRAIN_SCALE);

  let mode: Mode = 'idle';
  /** El laberinto que se puede repetir y el intento que se ve. */
  let trial = new Trial(session.freshMaze()), walk: Walk = new Walk(trial.maze), tried = false;
  let walked: AtajoCtx['walk'] = null;
  /** Lo que la red opina ahora de cada pared, la que ha decidido abrir (−1: andar) y lo que ve de la pared que se mira. */
  let values: WallValue[] = [], pick = -1, ve: number[] | null = null, focus: WallValue | null = null;
  let wait = 0, pumping = false, flash = 0;
  /** El paso que se está dibujando: desde dónde viene y hace cuánto empezó. */
  let from = -1, since = 0;
  /** Lo apuntado que se ve en el dibujo desde el principio de una repetición: callejones, el último recorrido fallido y qué cambia. */
  let marks: { dead: number[]; failed: number[] | null; change: Change | null } | null = null;
  /** La decisión de ahora (−1: andar) y su motivo (sale de la misma función que decide). */
  let next = -1, why: Why = newWhy();
  /** «Paso a paso»: si está pedido y si ahora mismo está parado esperando. */
  let stepping = false, waiting = false;
  /** «Hasta lograrlo»: repite el mismo laberinto, un intento tras otro, hasta llegar o quedarse sin nada nuevo que probar. */
  let until = false, untilTimer = 0;
  const UNTIL_MAX = 80, UNTIL_GAP_MS = 500, UNTIL_FAST_AFTER = 4;
  /** La práctica en curso: cuántos laberintos pidió, el rebobinado que se enseña y fotogramas. */
  let lesson = { total: 0, from: 0, frames: 0 };
  let rewind: Session['lastRewind'] = null;
  let revs: { deltas: NeuronDelta[][]; t: number; snapped: boolean }[] = [];
  let wiresDirty = 1, lastPulse = 0;

  // ---------- paneles ----------
  const dock = dockEls('at');
  const codeState = (): Partial<AtajoCodeState> => ({ seed: session.seed, trained: session.trained });
  const code = new CodePanel<AtajoCodeState>(dock.code, { newState: () => ({ ...newAtajoCodeState(), ...codeState() }), renderHtml: renderCodeHtml, rawText });
  const brain = new AtajoBrainPanel(dock.brain, () => ({ net: session.net, trained: session.trained > 0 }));
  linkPanels(code, brain);
  const pager = getPager();
  const pause = new PauseControl({ button: $('atpause'), icon: $('atpi'), section: sec, say: (t) => nar.say(t), onChange: () => redraw(), pager });

  // ---------- marcadores y botones ----------
  const rulePct = (): number => pctOf(fixedStats().rule.rate);
  const netPct = (): number => pctOf(session.measured?.rate ?? fixedStats().never.rate);
  const busy = (): boolean => mode !== 'idle' || until;
  const setStatus = (t: string): void => nar.status(t), say = (t: string): void => nar.say(t);
  /** El marcador de la red, con los números de la última medida. */
  function paintScores(): void {
    const s = session.measured;
    netEl.textContent = s ? T.pct(pctOf(s.rate)) : '–';
    netLeftEl.textContent = s ? T.leftShort(String(Math.round(s.left))) : '';
  }
  function paintButtons(): void {
    const dis = busy() && !auto.running;
    goBtn.disabled = dis;
    againBtn.disabled = dis || !tried;
    untilBtn.disabled = until ? false : dis || !tried;
    untilBtn.textContent = until ? T.untilStop : T.until;
    b1.disabled = b10.disabled = dis || session.room <= 0;
    sec.dataset.mode = mode; sec.dataset.practised = String(session.trained);
    stepBtn.setAttribute('aria-pressed', String(stepping));
    const held = stepping && mode === 'walk';
    nextBtn.hidden = !held; nextBtn.disabled = !waiting; sec.dataset.step = held ? '1' : '0';
  }
  const verdict = (): string => { const d = netPct() - rulePct(); return d < -TIE ? T.ruleBetter : d > TIE ? T.luck : T.tie; };
  const idleStatus = (): string => (session.trained ? T.practised(session.trained, netPct(), rulePct()) + verdict() : T.newNet);

  // ---------- director ----------
  const value = (x: number[]): number => session.net.predict(x)[0];
  const said = (st: Step, past: boolean): string => (past ? T.did : T.will)(st.dig, T.toward[st.d]);
  /** Lo que cambia en esta repetición, en una frase. */
  const changed = (c: Change): string => T.change(said(c.before, true), said(c.now, false)) + (c.tier === 1 ? T.pocket : c.tier === 2 ? T.lastResort : '');
  /** ¿Está en la casilla donde, en esta repetición, hace algo distinto? */
  const changing = (): boolean => !!trial.change && walk.cell === trial.change.cell && walk.script.length === 1;
  /** Lo que se sabe y se decide en la casilla de ahora (con los números reales de la red) y por qué. */
  function think(): void {
    values = []; pick = -1; focus = null; next = -1; why = newWhy();
    if (walk.done) return;
    if (!walk.script.length && goalStep(walk) < 0 && walk.fuel >= COST) {
      values = valuesOf(session.net, look(walk));
      focus = values.reduce<WallValue | null>((a, v) => (!a || v.v > a.v ? v : a), null);
      ve = focus ? focus.x : null;
      if (ve) nv.respond(ve);
    }
    next = decide(walk, () => pickOf(values), why);
    if (why.dig) { pick = next; focus = values.find((v) => v.d === pick) ?? null; }
  }
  /** El motivo de la jugada, en una frase corta (`short`: sin la coletilla, para el pie del dibujo). */
  function reason(short = false): string {
    const dir = why.d >= 0 ? T.toward[why.d] : '';
    switch (why.kind) {
      case 'home': return T.whyHome;
      case 'change': return !trial.change ? T.whyKnown : short ? T.change(said(trial.change.before, true), said(trial.change.now, false)) : changed(trial.change);
      case 'known': return trial.way ? T.wayAgain : T.whyKnown;
      case 'dig': return T.whyDig(dir, focus ? points(focus.v) : '');
      case 'only': return T.whyOnly(dir);
      case 'closer': return T.whyCloser(dir, why.dist);
      case 'tie': return T.whyTie(dir, why.dist);
      case 'first': return T.whyFirst(dir);
      case 'back': return T.whyBack;
      default: return T.whyStuck;
    }
  }
  /** ¿Es un cruce: hay de verdad algo que elegir, una pared que valorar o algo que cambia? */
  const junction = (): boolean => !walk.done && (values.length > 0 || why.kind === 'change' || why.dig || why.exits.filter((e) => e.state === 'ok').length > 1);
  /** La línea de estado de lo que va a hacer; se anuncia cuando se para o hay algo que ver. */
  function narrate(): void {
    const text = reason();
    setStatus(text);
    /* si el pie del dibujo ya dice lo mismo, la línea de estado no lo repite a la vista */
    sec.dataset.echo = text === reason(true) ? '1' : '0';
    if (waiting || why.dig || why.kind === 'change') say(text);
  }
  /** Si va paso a paso y está en un cruce, se para. */
  function hold(): void {
    waiting = stepping && !until && !auto.running && mode === 'walk' && junction();
    paintButtons();
  }
  /** Cuánto se queda en la casilla antes de hacerlo: más, si es algo que hay que ver. */
  const pauseFor = (): number => (pick >= 0 || changing() ? WALK.decide : 0);
  function cancelRun(): void {
    if (mode === 'practise') { session.stop(); session.stats(); paintScores(); }
    stopUntil();
    mode = 'idle'; pumping = false; revs = []; wait = 0; flash = 0; rewind = null; from = -1; waiting = false;
    nv.neurons.forEach((v) => v.sync(true)); nv.observed.resync(); wiresDirty++;
    code.mode('exam'); paintButtons();
  }
  function stopUntil(): void { until = false; clearTimeout(untilTimer); }
  function newMaze(): void {
    stopUntil(); trial = new Trial(session.freshMaze()); walk = new Walk(trial.maze); tried = false; marks = null; values = []; pick = -1; focus = null; ve = null; }
  /** Una red nueva y vacía. */
  function fresh(): void {
    cancelRun();
    session = new Session(++seed, anyMazes());
    nv = new NetworkView(session.net, viewOptions, layout, nv);
    meter.setModel(session.net); meter.track(nv.observed, BRAIN_SCALE);
    walked = null; wiresDirty++;
    newMaze();
    code.reset(codeState()); session.stats(); paintScores(); paintButtons(); setStatus(T.newNet); redraw();
  }
  /** Anda un intento en el laberinto de `trial`; si ya lo intentó, con los apuntes del programa. */
  function start(): void {
    pause.set(false);
    const attempt = trial.walk(value);
    if (!attempt) {
      const text = until ? (optimum(trial.maze).solved ? T.untilGaveUp(trial.attempts) : T.untilNever(trial.attempts)) : T.exhausted;
      stopUntil(); setStatus(text); say(text); paintButtons(); redraw(); return;
    }
    walk = attempt; tried = true; walked = null; mode = 'walk'; flash = 0; from = -1; sec.dataset.echo = '0';
    marks = trial.attempts ? { dead: [...trial.dead], failed: trial.failedPath, change: trial.change } : null;
    code.mode('exam'); think(); paintButtons();
    const first = trial.change ? changed(trial.change) : trial.way ? T.wayAgain : T.starting(walk.maze.fuel, compass(walk.maze.start, walk.maze.goal));
    setStatus(first); if (trial.attempts) say(first);
    /* en una repetición, un momento más para leer qué va a cambiar */
    wait = WALK.start + (trial.change ? 2 * WALK.decide : 0) + pauseFor();
    hold();
    if (waiting) narrate();
    if (reduced || (until && trial.attempts > UNTIL_FAST_AFTER)) run();
    redraw();
  }
  function tryNew(): void {
    if (busy()) return;
    if (tried) newMaze();
    start();
  }
  function again(): void { if (!busy() && tried) start(); }
  /** Con «menos movimiento» no hay animación: anda de golpe hasta el final o, paso a paso, hasta el siguiente cruce. */
  function run(): void {
    while (!walk.done && !waiting) { step(); hold(); }
    if (walk.done) endWalk();
    else narrate();
  }
  /** «Siguiente»: hace lo que estaba decidido y sigue hasta el próximo cruce. */
  function advance(): void {
    if (mode !== 'walk' || !waiting) return;
    waiting = false; paintButtons();
    if (reduced) { step(); hold(); run(); redraw(); } else wait = 0.05;
  }
  function toggleStep(): void {
    stepping = !stepping;
    if (mode === 'walk') {
      if (!stepping) { waiting = false; if (reduced) run(); }
      else { hold(); if (waiting) narrate(); }
    }
    paintButtons(); redraw();
  }
  /** Hace lo decidido y vuelve a mirar. */
  function step(): void {
    const was = walk.cell, tunnels = walk.tunnels.length;
    act(walk, next);
    if (walk.cell !== was) { from = was; since = 0; }
    if (walk.tunnels.length > tunnels) flash = 1;
    think();
  }
  function endWalk(): void {
    mode = 'idle'; values = []; pick = -1; focus = null; from = -1; waiting = false;
    walked = { solved: walk.solved, left: walk.solved ? walk.fuel : 0, tunnels: walk.tunnels.length };
    const cmp = trial.end(walk, session.trained);
    let text = cmp.before
      ? T.before(cmp.before.solved, cmp.before.left) + T.now(cmp.now.solved, cmp.now.left) + T.memory(cmp.now.notes, trial.failures)
      : walk.solved ? T.solved(walk.fuel, walk.tunnels.length) : T.lost(compass(walk.cell, walk.maze.goal), walk.tunnels.length);
    if (!cmp.before && !walk.solved) text += T.memory(trial.dead.size, trial.failures);
    if (until) {
      if (walk.solved) { stopUntil(); text = T.untilDone(trial.attempts, String(Math.round(walk.fuel))); }
      else if (trial.attempts >= UNTIL_MAX) { stopUntil(); text = T.untilGaveUp(trial.attempts); }
      else untilTimer = window.setTimeout(() => { if (until && mode === 'idle') start(); }, UNTIL_GAP_MS);
    }
    setStatus(text); say(text); paintButtons(); redraw();
  }
  /** «Hasta lograrlo»: si ya llegó, lo dice; si va repitiendo, para. */
  function untilSolved(): void {
    if (until) { stopUntil(); cancelRun(); setStatus(idleStatus()); redraw(); return; }
    if (busy() || !tried) return;
    if (trial.way) { setStatus(T.untilAlready); say(T.untilAlready); return; }
    until = true; paintButtons(); start();
  }
  function practise(n: number): void {
    if (busy()) return;
    if (session.room <= 0) { setStatus(T.full(MAX_MAZES)); return; }
    pause.set(false);
    const start0 = session.trained, total = session.practise(n);
    lesson = { total, from: start0, frames: 0 };
    mode = 'practise'; walked = null; values = []; pick = -1; focus = null; ve = null; rewind = null; marks = null; from = -1;
    code.mode('learn'); code.patch(codeState()); paintButtons();
    setStatus(T.practising(0, total));
    if (reduced) { pumping = true; pump(); }
  }
  /** Con «menos movimiento» no hay bucle de dibujo: la práctica se reparte con temporizadores. */
  function pump(): void {
    if (!pumping) return;
    runPractice();
    if (mode === 'practise') setTimeout(pump, 0); else redraw();
  }
  function runPractice(): void {
    const t0 = performance.now(), measured = session.measured, start0 = session.trained;
    while (session.busy && session.trained - start0 < PER_FRAME && performance.now() - t0 < BUDGET_MS) session.work();
    if (lesson.frames++ % SNAP_EVERY === 0 && session.lastRewind) {
      rewind = session.lastRewind; ve = rewind.x;
      if (!reduced) nv.respond(ve);
    }
    if (!reduced && t0 - lastPulse > 420) { lastPulse = t0; revs = [{ deltas: nv.observed.poll(), t: 0, snapped: false }]; }
    if (session.measured !== measured) paintScores();
    setStatus(T.practising(session.trained - lesson.from, lesson.total));
    if (!session.busy) endPractice();
  }
  function endPractice(): void {
    mode = 'idle'; pumping = false; ve = null; rewind = null;
    if (reduced) { nv.observed.poll(); revs = []; }
    nv.neurons.forEach((v) => v.sync(true)); wiresDirty++;
    /* el intento que se veía ya no es de la red de ahora: se deja el laberinto como al empezar, para repetirlo */
    walk = new Walk(trial.maze);
    paintScores(); code.patch(codeState()); code.mode('exam'); paintButtons();
    const text = idleStatus();
    setStatus(text); say(text); redraw();
  }

  // ---------- el tiempo ----------
  function tick(dt: number): void {
    flash = Math.max(0, flash - dt);
    since += dt;
    if (mode === 'walk' && !waiting) {
      wait -= dt;
      if (wait <= 0) {
        /* lo que estaba decidido al pararse se hace con «Siguiente»: al llegar el momento no se vuelve a parar */
        if (walk.done) endWalk();
        else {
          step();
          /* lo que sobró del paso anterior cuenta: el ritmo no depende de los fotogramas */
          wait = walk.done ? WALK.step + WALK.end : Math.max(0, wait + WALK.step) + pauseFor();
          hold();
          if (!walk.done) narrate();
        }
      }
    } else if (mode === 'practise') runPractice();
    revs.forEach((r) => {
      r.t += dt / 0.4;
      if (!r.snapped && r.t >= 0.4) {
        r.snapped = true; wiresDirty++;
        r.deltas.forEach((layer, li) => layer.forEach((d, ni) => meter.learned(meter.lobeOf(session.net, li, ni), nv.layers[li][ni].learn(d, { ref: REF, celebrate: li === 1 }))));
      }
    });
    revs = revs.filter((r) => r.t < 1);
  }

  // ---------- dibujo: el laberinto ----------
  /** La barra de combustible y la brújula, arriba. `spend`: lo que está a punto de gastar en un túnel. */
  function drawHud(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, v: Walk, spend: boolean): void {
    const dial = h, barW = w - dial - 74, total = v.maze.fuel, unit = barW / total, barH = Math.max(10, h * 0.46), by = y + h - barH;
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.font = font(Math.max(9, Math.min(12, h * 0.3))); ctx.fillStyle = 'rgba(242,239,230,.75)'; ctx.fillText(T.fuel, x, by - 4);
    const low = v.fuel < COST;
    ctx.font = font(Math.max(13, Math.min(20, h * 0.5))); ctx.fillStyle = low ? 'rgb(' + BAD + ')' : 'rgb(' + GOLD + ')'; ctx.textAlign = 'right';
    ctx.fillText(String(v.fuel), x + barW, by - 4);
    ctx.fillStyle = 'rgba(255,255,255,.06)'; rrect(ctx, x, by, barW, barH, 4); ctx.fill();
    for (let i = 0; i < total; i++) {
      const full = i < v.fuel, risk = spend && full && i >= v.fuel - COST, burnt = flash > 0 && i >= v.fuel && i < v.fuel + COST;
      if (!full && !burnt) continue;
      ctx.fillStyle = burnt ? 'rgba(' + FIRE + ',' + flash + ')' : risk ? 'rgb(' + FIRE + ')' : low ? 'rgb(' + BAD + ')' : 'rgb(' + GOLD + ')';
      ctx.fillRect(x + i * unit + 0.5, by + 1.5, Math.max(1, unit - 1), barH - 3);
    }
    /* lo que se va a gastar, escrito sobre su trozo de la barra */
    if (spend) { ctx.font = font(Math.min(11, barH)); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#14110a'; ctx.fillText('−' + COST, x + (v.fuel - COST / 2) * unit, by + barH / 2 + 0.5); ctx.textBaseline = 'alphabetic'; }
    /* la brújula: hacia la meta, en línea recta */
    const cx = x + barW + 12 + dial / 2, cy = y + h / 2, r = dial / 2 - 1;
    const gx = (v.maze.goal % SIZE) - (v.cell % SIZE), gy = ((v.maze.goal / SIZE) | 0) - ((v.cell / SIZE) | 0), a = Math.atan2(gy, gx);
    ctx.strokeStyle = 'rgba(242,239,230,.35)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    if (gx || gy) {
      ctx.fillStyle = '#ffe08a'; ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85);
      ctx.lineTo(cx + Math.cos(a + 2.5) * r * 0.55, cy + Math.sin(a + 2.5) * r * 0.55);
      ctx.lineTo(cx + Math.cos(a - 2.5) * r * 0.55, cy + Math.sin(a - 2.5) * r * 0.55);
      ctx.closePath(); ctx.fill();
    }
    ctx.font = font(10); ctx.fillStyle = 'rgba(242,239,230,.85)'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    wrapText2(ctx, T.compassTo(compass(v.cell, v.maze.goal)), cx + r + 4, cy, w - (cx + r + 4 - x));
  }
  /** Texto a la izquierda en una o dos líneas. */
  function wrapText2(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number): void {
    ctx.textAlign = 'center'; wrapText(ctx, text, x + max / 2, y, max); ctx.textAlign = 'left';
  }

  function drawBoard(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    const practising = mode === 'practise' && rewind;
    const v = practising ? rewind!.from : walk, m: Maze = v.maze;
    const hud = Math.max(28, Math.min(46, h * 0.13)), foot = h > 250 ? 32 : 26;
    const side = Math.max(40, Math.min(w - 8, h - hud - foot - 8)), cell = side / SIZE, ox = (w - side) / 2, oy = hud + 6 + Math.max(0, (h - hud - foot - 6 - side) / 2);
    const CX = (c: number): number => ox + ((c % SIZE) + 0.5) * cell, CY = (c: number): number => oy + (((c / SIZE) | 0) + 0.5) * cell;
    const hudW = Math.min(w - 8, Math.max(side, 300));
    const digging = mode === 'walk' && pick >= 0 && !walk.done;
    drawHud(ctx, (w - hudW) / 2, 2, hudW, hud, v, digging);
    ctx.fillStyle = 'rgba(255,255,255,.035)'; rrect(ctx, ox - 2, oy - 2, side + 4, side + 4, 6); ctx.fill();
    /* ✍ lo que ven los rayos X detrás de cada pared que se puede abrir (más fuerte la que se mira) */
    const shownValues: { d: number; cells: number[]; v: number }[] = values.map((x) => ({ d: x.d, cells: x.r.cells, v: x.v }));
    shownValues.forEach((x) => {
      const on = focus?.d === x.d;
      ctx.fillStyle = 'rgba(' + XRAY + ',' + (on ? 0.3 : 0.1) + ')';
      x.cells.forEach((c) => { rrect(ctx, CX(c) - cell * 0.4, CY(c) - cell * 0.4, cell * 0.8, cell * 0.8, cell * 0.14); ctx.fill(); });
    });
    /* por dónde ha pasado */
    const trail = (path: number[], rgb: string, dash: number[], width: number): void => {
      ctx.strokeStyle = rgb; ctx.lineWidth = Math.max(1.5, cell * width); ctx.setLineDash(dash); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); path.forEach((c, i) => (i ? ctx.lineTo(CX(c), CY(c)) : ctx.moveTo(CX(c), CY(c)))); ctx.stroke(); ctx.setLineDash([]);
    };
    /* quien camina se desliza de una casilla a la otra */
    const k = mode === 'walk' && from >= 0 && !reduced ? glide(since, WALK.step) : 1;
    const ax = k < 1 ? CX(from) + (CX(v.cell) - CX(from)) * k : CX(v.cell), ay = k < 1 ? CY(from) + (CY(v.cell) - CY(from)) * k : CY(v.cell);
    /* los apuntes del programa: por dónde fue la vez que no llegó (a trozos, en rojo) */
    if (!practising && marks?.failed) trail(marks.failed, 'rgba(' + BAD + ',.6)', [cell * 0.07, cell * 0.2], 0.07);
    trail(k < 1 ? v.path.slice(0, -1) : v.path, 'rgba(' + AGENT + ',.45)', [], 0.12);
    if (k < 1) { ctx.beginPath(); ctx.moveTo(CX(from), CY(from)); ctx.lineTo(ax, ay); ctx.stroke(); }
    if (practising) {
      trail(rewind!.onward.path.slice(v.path.length - 1), 'rgba(242,239,230,.75)', [cell * 0.14, cell * 0.14], 0.08);
      trail(rewind!.tunnel.path.slice(v.path.length - 1), 'rgb(' + FIRE + ')', [], 0.09);
    }
    /* el inicio y la meta */
    ctx.strokeStyle = 'rgba(' + AGENT + ',.95)'; ctx.lineWidth = Math.max(1.5, cell * 0.06);
    rrect(ctx, CX(m.start) - cell * 0.34, CY(m.start) - cell * 0.34, cell * 0.68, cell * 0.68, cell * 0.12); ctx.stroke();
    glow(ctx, CX(m.goal), CY(m.goal), cell * 0.85, 'rgba(' + GOLD + ',.6)', 'rgba(' + GOLD + ',0)');
    ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.arc(CX(m.goal), CY(m.goal), cell * 0.2 * (1 + 0.08 * Math.sin(t * 4)), 0, TAU); ctx.fill();
    /* las paredes (los túneles abiertos ya no lo son) */
    ctx.strokeStyle = 'rgba(242,239,230,.75)'; ctx.lineWidth = Math.max(1.5, cell * 0.07); ctx.lineCap = 'round';
    drawWalls(ctx, SIZE, ox, oy, cell, (c, d) => !isWall(v.open, c, d));
    /* los túneles: dos bordes naranjas donde había pared */
    const tunnel = (a: number, b: number, alpha: number): void => {
      const mx = (CX(a) + CX(b)) / 2, my = (CY(a) + CY(b)) / 2, horiz = ((a / SIZE) | 0) === ((b / SIZE) | 0);
      ctx.strokeStyle = 'rgba(' + FIRE + ',' + alpha + ')'; ctx.lineWidth = Math.max(2, cell * 0.1); ctx.beginPath();
      for (const s of [-0.42, 0.42]) {
        if (horiz) { ctx.moveTo(mx - cell * 0.18, my + s * cell); ctx.lineTo(mx + cell * 0.18, my + s * cell); }
        else { ctx.moveTo(mx + s * cell, my - cell * 0.18); ctx.lineTo(mx + s * cell, my + cell * 0.18); }
      }
      ctx.stroke();
    };
    v.tunnels.forEach(([a, b]) => tunnel(a, b, 1));
    if (practising) tunnel(v.cell, neighbour(v.cell, rewind!.d), 1);
    /* los callejones apuntados: una ✕ grande en la boca de cada uno, desde el principio */
    if (!practising && marks?.dead.length) {
      ctx.strokeStyle = 'rgb(' + BAD + ')'; ctx.lineWidth = Math.max(2, cell * 0.09); ctx.lineCap = 'round'; ctx.beginPath();
      marks.dead.forEach((key) => {
        const a = (key / CELLS) | 0, b = key % CELLS, x = (CX(a) + CX(b)) / 2, y = (CY(a) + CY(b)) / 2, r = cell * 0.14;
        ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
      });
      ctx.stroke();
    }
    /* dónde cambia esta vez: un aro, lo de antes tachado y lo nuevo en verde */
    const change = !practising ? marks?.change : null;
    if (change) {
      const x = CX(change.cell), y = CY(change.cell);
      ctx.strokeStyle = 'rgb(' + GOOD + ')'; ctx.lineWidth = Math.max(2, cell * 0.07); ctx.setLineDash([cell * 0.14, cell * 0.1]);
      ctx.beginPath(); ctx.arc(x, y, cell * (0.46 + 0.04 * Math.sin(t * 5)), 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      const way = (d: number, rgb: string, crossed: boolean): void => {
        const dx = DX[d], dy = DY[d], px = x + dx * cell * 0.72, py = y + dy * cell * 0.72;
        ctx.fillStyle = 'rgb(' + rgb + ')'; ctx.beginPath();
        ctx.moveTo(px + dx * cell * 0.2, py + dy * cell * 0.2); ctx.lineTo(px - dy * cell * 0.16, py + dx * cell * 0.16); ctx.lineTo(px + dy * cell * 0.16, py - dx * cell * 0.16); ctx.closePath(); ctx.fill();
        if (!crossed) return;
        ctx.strokeStyle = '#14110a'; ctx.lineWidth = Math.max(1.5, cell * 0.06); ctx.beginPath();
        ctx.moveTo(px - cell * 0.12, py - cell * 0.12); ctx.lineTo(px + cell * 0.12, py + cell * 0.12); ctx.moveTo(px + cell * 0.12, py - cell * 0.12); ctx.lineTo(px - cell * 0.12, py + cell * 0.12); ctx.stroke();
      };
      if (change.before.d !== change.now.d) way(change.before.d, BAD, true);
      way(change.now.d, change.now.dig ? FIRE : GOOD, false);
    }
    /* quien camina, y hacia dónde irá el explorador */
    glow(ctx, ax, ay, cell * 0.8, 'rgba(' + AGENT + ',.6)', 'rgba(' + AGENT + ',0)');
    ctx.fillStyle = 'rgb(' + AGENT + ')'; ctx.beginPath(); ctx.arc(ax, ay, cell * 0.24, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.3; ctx.stroke();
    const arrow = (d: number, rgb: string): void => {
      const dx = DX[d], dy = DY[d], px = ax + dx * cell * 0.36, py = ay + dy * cell * 0.36;
      ctx.fillStyle = 'rgb(' + rgb + ')'; ctx.beginPath();
      ctx.moveTo(px + dx * cell * 0.18, py + dy * cell * 0.18); ctx.lineTo(px - dy * cell * 0.12, py + dx * cell * 0.12); ctx.lineTo(px + dy * cell * 0.12, py - dx * cell * 0.12); ctx.closePath(); ctx.fill();
    };
    /* la jugada elegida (si no es un túnel, que se marca aparte) */
    if (mode === 'walk' && !v.done && !why.dig && why.d >= 0 && k >= 1) arrow(why.d, why.kind === 'home' ? GOLD : GOOD);
    /* «inicio» y «meta» (debajo de los números, que importan más) */
    const small = Math.max(8, Math.min(11, cell * 0.22));
    ctx.font = font(small); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const name = (text: string, c: number, color: string): void => {
      const half = ctx.measureText(text).width / 2 + 3, x = Math.max(ox + half, Math.min(ox + side - half, CX(c))), y = CY(c) + cell * 0.36;
      ctx.fillStyle = 'rgba(13,13,16,.9)'; rrect(ctx, x - half, y - small / 2 - 2, 2 * half, small + 4, 3); ctx.fill();
      ctx.fillStyle = color; ctx.fillText(text, x, y + 0.5);
    };
    name(T.startMark, m.start, 'rgb(' + AGENT + ')');
    name(T.goalMark, m.goal, '#ffe08a');
    if (!practising && marks?.change && marks.change.cell !== m.start && marks.change.cell !== m.goal) name(T.changeTag, marks.change.cell, 'rgb(' + GOOD + ')');
    /* lo que la red valora en cada pared: un número sobre ella */
    const size = Math.max(9, Math.min(13, cell * 0.27));
    const chip = (text: string, x: number, y: number, rgb: string, strong: boolean): void => {
      ctx.font = font(size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const half = ctx.measureText(text).width / 2 + 4, cx = Math.max(half, Math.min(w - half, x));
      ctx.fillStyle = strong ? 'rgb(' + rgb + ')' : 'rgba(13,13,16,.92)'; rrect(ctx, cx - half, y - size / 2 - 3, 2 * half, size + 6, 5); ctx.fill();
      ctx.strokeStyle = 'rgb(' + rgb + ')'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = strong ? '#14110a' : 'rgb(' + rgb + ')'; ctx.fillText(text, cx, y + 0.5);
    };
    const onWall = (d: number): [number, number] => [CX(v.cell) + DX[d] * cell * 0.58, CY(v.cell) + DY[d] * cell * 0.58];
    /* en cada salida abierta, a cuánto queda la meta (brújula); las descartadas, tachadas y con su motivo; la elegida, rellena */
    const exitChip = (e: Exit): void => {
      const x = CX(v.cell) + DX[e.d] * cell * 0.7, y = CY(v.cell) + DY[e.d] * cell * 0.7, chosen = !why.dig && e.d === why.d;
      const out = !chosen && e.state !== 'ok' && why.kind !== 'home' && why.kind !== 'known', r = Math.max(7, Math.min(12, cell * 0.23));
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
      ctx.fillStyle = chosen ? 'rgb(' + GOOD + ')' : 'rgba(13,13,16,.92)'; ctx.fill();
      ctx.strokeStyle = 'rgb(' + (chosen ? GOOD : out ? BAD : '242,239,230') + ')'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.font = font(r * 1.15); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = chosen ? '#14110a' : out ? 'rgba(' + BAD + ',.75)' : '#f2efe6'; ctx.fillText(String(e.dist), x, y + 0.5);
      if (!out) return;
      ctx.strokeStyle = 'rgb(' + BAD + ')'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - r * 0.8, y + r * 0.8); ctx.lineTo(x + r * 0.8, y - r * 0.8); ctx.stroke();
      if (cell < 30) return;
      const word = T.exitWord[e.state === 'visited' ? 0 : e.state === 'closed' ? 1 : e.state === 'dead' ? 2 : 3];
      ctx.font = font(Math.min(10, cell * 0.22));
      const half = ctx.measureText(word).width / 2 + 2, wy = y + r + 6;
      ctx.fillStyle = 'rgba(13,13,16,.9)'; rrect(ctx, x - half, wy - 6, 2 * half, 12, 3); ctx.fill();
      ctx.fillStyle = 'rgb(' + BAD + ')'; ctx.fillText(word, x, wy + 0.5);
    };
    if (mode === 'walk' && !v.done && k >= 1) why.exits.forEach(exitChip);
    shownValues.forEach((x) => {
      if (x.d === pick) return;
      const [px, py] = onWall(x.d);
      chip(points(x.v), px, py, x.v > 0 ? GOOD : BAD, false);
    });
    if (digging) {
      const [px, py] = onWall(pick);
      glow(ctx, px, py, cell * (0.8 + 0.2 * Math.sin(t * 9)), 'rgba(' + FIRE + ',.75)', 'rgba(' + FIRE + ',0)');
      if (focus) chip(points(focus.v), px, py, GOOD, true);
      chip(T.tunnelTag(COST), px, py + (DY[pick] > 0 ? size + 12 : -(size + 12)), FIRE, true);
    }
    if (flash > 0 && v.tunnels.length) {
      const [, b] = v.tunnels[v.tunnels.length - 1];
      ctx.globalAlpha = flash; chip(T.tunnelTag(COST), CX(b), CY(b) - cell * (0.6 + 0.4 * (1 - flash)), FIRE, true); ctx.globalAlpha = 1;
    }
    /* mientras practica: lo que dio cada uno de los dos intentos */
    if (practising) {
      const r = rewind!;
      chip(T.tunnelTag(COST) + ' → ' + Math.round(100 * r.withIt), w / 2 - side / 4, oy + 10, FIRE, r.withIt > r.without);
      chip('┄ → ' + Math.round(100 * r.without), w / 2 + side / 4, oy + 10, '242,239,230', r.without > r.withIt);
    }
    /* cómo acabó */
    if (!practising && tried && walk.done && mode !== 'practise' && walk.steps > 0) {
      const text = walk.solved ? T.endWin(walk.fuel) : walk.fuel < 1 ? T.endFuel : T.endStuck, big = Math.max(13, Math.min(22, side / 14));
      ctx.font = font(big); ctx.textAlign = 'center';
      const half = ctx.measureText(text).width / 2 + 10, y = oy + side / 2;
      ctx.fillStyle = 'rgba(13,13,16,.88)'; rrect(ctx, w / 2 - half, y - big, 2 * half, 2 * big, 9); ctx.fill();
      ctx.fillStyle = walk.solved ? 'rgb(' + GOOD + ')' : 'rgb(' + BAD + ')'; ctx.fillText(text, w / 2, y + 1);
    }
    /* los rótulos: andando, el motivo de la jugada; si no, qué se está viendo */
    const which = practising ? T.boardTry : marks || (tried && !walk.steps) ? T.boardAgain : T.boardNew;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (mode === 'walk' && !walk.done) {
      const size = Math.max(10, Math.min(13, w / 32));
      ctx.font = font(size); ctx.fillStyle = 'rgb(' + (why.dig ? FIRE : GOLD) + ')';
      wrapText(ctx, reason(true), w / 2, h - foot / 2 - 1, w - 8);
    } else {
      ctx.font = font(10); ctx.fillStyle = 'rgba(' + AGENT + ',.95)'; ctx.fillText(which, w / 2, h - foot + 9);
      ctx.fillStyle = 'rgba(242,239,230,.65)'; ctx.fillText(practising ? T.boardTry : T.boardKey, w / 2, h - 8, w - 6);
    }
    ctx.textAlign = 'left';
  }

  // ---------- dibujo: la red ----------
  const wires = document.createElement('canvas');
  let wiresKey = '', wiresAt = 0;
  function paintWires(w: number, h: number, dpr: number): void {
    const tr = nv.transform;
    const key = [w, h, dpr, wiresDirty, nv.layers.map((l) => l[0].detail.toFixed(1)).join()].join('|');
    const now = performance.now(), sized = wires.width === Math.round(w * dpr) && wires.height === Math.round(h * dpr);
    const settling = !reduced && now - lastPulse < 1500 && now - wiresAt > 200;
    if (sized && !settling && wiresKey && (key === wiresKey || (!reduced && now - wiresAt < 150))) return;
    wiresKey = key; wiresAt = now;
    wires.width = Math.round(w * dpr); wires.height = Math.round(h * dpr);
    const c = wires.getContext('2d') as CanvasRenderingContext2D;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.translate(tr.ox, tr.oy); c.scale(tr.s, tr.s);
    c.lineCap = 'round'; c.lineJoin = 'round';
    nv.drawConnections(c);
  }
  function drawNet(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    if (!w || !h) return;
    nv.fit(w, h);
    const tr = nv.transform, dpr = ctx.canvas.width / w;
    paintWires(w, h, dpr);
    ctx.drawImage(wires, 0, 0, w, h);
    ctx.save(); ctx.translate(tr.ox, tr.oy); ctx.scale(tr.s, tr.s);
    revs.forEach((r) => {
      nv.layers[1].forEach((v, k) => v.drawCorrection(ctx, r.t, r.deltas[1][k], { axon: [0, 0.2], dendrites: [0.2, 0.6], ref: REF }));
      nv.layers[0].forEach((v, k) => v.drawCorrection(ctx, r.t, r.deltas[0][k], { axon: [0.6, 0.7], dendrites: [0.7, 1], ref: REF }));
    });
    nv.neurons.forEach((v) => v.drawBody(ctx, t));
    nv.neurons.forEach((v) => v.drawFront(ctx));
    ctx.restore();
    const X = (x: number): number => tr.ox + x * tr.s, Y = (y: number): number => tr.oy + y * tr.s;
    const tips = nv.layers[0][0].geom.dendrites.map((d) => d.tip), tx = X(tips[0][0]);
    const named = Y(tips[1][1]) - Y(tips[0][1]) >= 10;
    ctx.font = font(10); ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    tips.forEach(([x, y], i) => {
      const v = ve ? ve[i] : 0, on = Math.min(1, Math.abs(v));
      if (v) { ctx.fillStyle = 'rgba(' + (v > 0 ? XRAY : BAD) + ',' + (0.3 + 0.7 * on) + ')'; ctx.beginPath(); ctx.arc(X(x), Y(y), 2 + 2 * on, 0, TAU); ctx.fill(); }
      if (named) { ctx.fillStyle = 'rgba(242,239,230,' + (v ? 0.95 : 0.55) + ')'; ctx.fillText(T.inputs[i], tx - 6, Y(y), tx - 8); }
    });
    ctx.textAlign = 'left';
    const out = nv.layers[1][0], [x, y] = out.geom.terminal;
    const value = mode === 'practise' ? (ve ? session.net.predict(ve)[0] : null) : focus ? focus.v : null;
    const text = value === null ? T.netNoWall : T.netOut(points(value)), rgb = value !== null && value > 0 ? GOOD : '242,239,230';
    glow(ctx, X(x), Y(y), value !== null && value > 0 ? 12 : 6, 'rgba(' + rgb + ',.5)', 'rgba(' + rgb + ',0)');
    ctx.font = font(11); ctx.fillStyle = 'rgb(' + rgb + ')';
    const room = w - X(x) - 10, tw = ctx.measureText(text).width;
    if (tw <= room) ctx.fillText(text, X(x) + 8, Y(y));
    else { ctx.textAlign = 'right'; ctx.fillText(text, w - 3, Y(y) + 20, w - 6); ctx.textAlign = 'left'; }
  }

  const boardLoop = createLoop(bcv, { draw(ctx, w, h, dt, t) { if (!reduced && !pause.paused) tick(dt); drawBoard(ctx, w, h, t); } });
  const netLoop = createLoop(ncv, { draw(ctx, w, h, dt, t) { nv.update(pause.scale(dt)); drawNet(ctx, w, h, t); } });
  const curveLoop = mountLearningCurve(ccv, {
    history: () => session.curve, plateau: () => null, window: 1, minX: 12, yMax: () => 115, empty: T.curveEmpty,
    refs: () => !session.curve.total ? [] : [
      { value: rulePct(), text: T.curveRule + ': ' + T.pct(rulePct()), rgb: XRAY },
      { value: pctOf(fixedStats().never.rate), text: T.curveNever + ': ' + T.pct(pctOf(fixedStats().never.rate)), rgb: BAD, below: true },
    ],
    rgb: GOLD,
    aria: () => T.curveAria(netPct()),
  });
  const meterLoop = mountBrainMeter({
    canvas: mcv, meter, reduced, dt: (dt) => pause.scale(dt), labelSize: 40,
    caption: { el: $('atcount'), text: () => T.curveCaption(session.trained) },
    aria: () => brainAria(meter, null),
  });
  function redraw(): void { boardLoop.redraw(); netLoop.redraw(); meterLoop.redraw(); curveLoop.redraw(); }

  // ---------- controles ----------
  goBtn.addEventListener('click', tryNew);
  againBtn.addEventListener('click', again);
  untilBtn.addEventListener('click', untilSolved);
  stepBtn.addEventListener('click', toggleStep);
  nextBtn.addEventListener('click', advance);
  b1.addEventListener('click', () => practise(FEW));
  b10.addEventListener('click', () => practise(MANY));
  resetBtn.addEventListener('click', () => { fresh(); say(T.resetSay); });
  b1.textContent = T.practise(FEW); b10.textContent = T.practise(MANY);
  // ---------- «Míralo solo»: el guion (src/data/atajoAuto.ts) llama a las MISMAS funciones que los botones ----------
  const auto = new AutoMode({
    section: sec, button: $('atauto'), caption: $('atcap'), link: { id: 'snake', text: T.nextLink }, pager, reduced,
    say, keep: [$('atpause')], paused: () => pause.paused,
    beforeStart: () => cancelRun(),
    onChange: () => paintButtons(),
    onStop: () => { cancelRun(); setStatus(idleStatus()); redraw(); },
  });
  const ctxNow = (): AtajoCtx => {
    const f = fixedStats();
    return { trained: session.trained, walk: walked, net: pctOf(session.stats().rate), never: pctOf(f.never.rate), aim: pctOf(f.aim.rate), rule: rulePct() };
  };
  function autoApi(h: AutoHandle): AtajoApi {
    const done = (): Promise<void> => h.until(() => !busy());
    return {
      reset: () => { fresh(); },
      practise: async (n) => { practise(n); await done(); },
      again: async () => { again(); await done(); },
      tryNew: async () => { tryNew(); await done(); },
      ctx: ctxNow, caption: h.caption, sleep: h.sleep, cancelled: h.dead,
    };
  }
  auto.onPress((h) => runAuto(buildScript(), autoApi(h), { reduced }));

  paintButtons(); setStatus(T.newNet); code.reset(codeState());
  /* medir los 1.000 laberintos cuesta un momento: después de pintar la página */
  setTimeout(() => { session.stats(); paintScores(); redraw(); }, 90);
  pager.followCenter(sec, (here) => pause.setHere(here));
}
