/**
 * Pantalla «¿Aprendió o se lo sabe de memoria?»: una red REAL (`NetworkN([16, 24, 4])` de @dniskav/neuron) aprende sola, probando,
 * a recorrer laberintos de 6×6 con las marcas que lleva el programa, y se la ve andar, en uno practicado o en uno nuevo. Esta
 * pantalla es el DIRECTOR; los laberintos, las marcas, los puntos, el entrenamiento y los marcadores viven en
 * `src/data/maze.ts`; lo que se dibuja de cada neurona, en NeuronView/NetworkView.
 */
import {
  BRAIN_SCALE, CAP, CELLS, DIRS, DX, DY, ENTRY, HIDDEN, IN_N, MAX_PRACTISED, OUT_N, PRESS_STEPS, SIZE, STATE_RGB, Session, netPolicy, statsOf, TRIED, Trial, Walk,
  closedBranch, draw, goalDir, instinctStats, isOpen, odds, options, passage, pctOf, ruleStats, ruledOut, shortestMean, see, shortestSteps, sightOutline, stepCell, type Maze,
} from '../../data/maze';
import { newMazeCodeState, rawText, renderCodeHtml, type MazeCodeState } from '../../data/mazeCode';
import { buildScript, runAuto, type AutoApi, type AutoCtx } from '../../data/mazeAuto';
import { currentLocale } from '../../i18n/core';
import { mazeText } from '../../i18n/maze';
import { TAU, font, glow, rrect } from '../../viz/core/canvas';
import { createLoop } from '../../viz/core/loop';
import { reducedMotion } from '../../viz/core/motion';
import { BrainMeter } from '../../viz/BrainMeter';
import { columnsLayout, type NetworkLayout } from '../../viz/geometry';
import { NetworkView } from '../../viz/NetworkView';
import type { NeuronViewOptions } from '../../viz/NeuronView';
import type { NeuronDelta } from '../../viz/observe';
import { drawWalls, wrapText } from '../../viz/mazeDraw';
import { getPager } from '../../viz/Pager';
import { WALK, glide } from '../../viz/walkPace';
import { AutoMode, type AutoHandle } from '../ui/AutoMode';
import { CodePanel } from '../ui/CodePanel';
import { dockEls, linkPanels } from '../ui/dock';
import { mountLearningCurve } from '../ui/LearningCurve';
import { MazeBrainPanel } from '../ui/MazeBrainPanel';
import { brainAria, mountBrainMeter } from '../ui/mountMeter';
import { Narrator } from '../ui/Narrator';
import { PauseControl } from '../ui/PauseControl';

type Mode = 'idle' | 'walk' | 'practise';
/** Qué laberinto se ve: el intento que hay encima, si es uno practicado (`own` = su número, desde 1) o nuevo (0) y si es un intento de la práctica. */
interface Shown { walk: Walk; own: number; trying: boolean }

const GOLD = '255,224,138', AGENT = '110,214,196';
const ARROW = ['↑', '→', '↓', '←'];
/** Práctica: como mucho tantos pasos por fotograma (para que se vea) y tanto trabajo (ms), para no congelar la página. */
const PER_FRAME = 60, BUDGET_MS = 9;
/** Mientras practica, cada cuántos fotogramas se cambia la foto del intento que se ve. */
const SNAP_EVERY = 8;
/** Cuánto cambio medio de un peso cuenta como «máximo» al pulsar la corrección (ver `NeuronView.learn`). */
const REF = 0.1;
/* el dibujo de la red: ancho lógico, dónde caen las entradas y lo que sobra a la derecha para los nombres de las salidas */
const NET_W = 820, NET_LEFT = 270, NET_PAD = 120;

const rgbOf = (s: string): [number, number, number] => s.split(',').map(Number) as [number, number, number];

/** El dibujo de la red: cada entrada, del color de su marca (pared, sin probar, ya probada, por aquí llegué). */
function layoutOf(): NetworkLayout {
  const { layout } = columnsLayout([IN_N, HIDDEN, OUT_N], { left: NET_LEFT, width: NET_W });
  layout.size = { w: NET_W + NET_PAD, h: layout.size.h };
  layout.neurons[0].forEach((g, j) => g.dendrites.forEach((d, i) => {
    d.rgb = rgbOf(STATE_RGB[i % 4]);
    d.tipGlow = j === 0; d.branches = [];
  }));
  layout.neurons[1].forEach((g) => g.dendrites.forEach((d) => { d.rgb = [214, 190, 130]; }));
  return layout;
}
const viewOptions = (_l: number, n: number): NeuronViewOptions => ({
  wMax: 3, levelMin: -4, levelMax: 4, phase: 1.3 * (n + 1), chargeGain: 0.5, tint: false, lineLabel: false, bulb: false,
  thick: (w) => 0.5 + 2.6 * Math.min(1, Math.abs(w ?? 1) / 3),
});

export function startLaberinto(): void {
  const reduced = reducedMotion();
  const locale = currentLocale(), T = mazeText(locale);
  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
  const bcv = $<HTMLCanvasElement>('mzboard'), ncv = $<HTMLCanvasElement>('mznet'), mcv = $<HTMLCanvasElement>('mzmeter'), ccv = $<HTMLCanvasElement>('mzcurve'), sec = $('laberinto');
  const goBtn = $<HTMLButtonElement>('mzgo'), retryBtn = $<HTMLButtonElement>('mzretry'), againBtn = $<HTMLButtonElement>('mzagain'), b1 = $<HTMLButtonElement>('mz1'), b10 = $<HTMLButtonElement>('mz10'), resetBtn = $('mzreset');
  const ownEl = $('mzown'), newEl = $('mznew'), ownStepsEl = $('mzownsteps'), newStepsEl = $('mznewsteps');
  const nar = new Narrator({ status: $('mzstatus'), live: $('mzlive') });
  const rule = pctOf(ruleStats().rate), instinct = pctOf(instinctStats().rate), instinctSteps = Math.round(instinctStats().steps), shortest = Math.round(shortestMean());

  let seed = 3;
  /* los laberintos, distintos en cada visita */
  const anyMazes = (): number => (Math.random() * 1e9) | 0;
  let session = new Session(seed, anyMazes());
  const layout = layoutOf();
  let nv = new NetworkView(session.net, viewOptions, layout);
  const neurons = HIDDEN + OUT_N;
  const meter = new BrainMeter(neurons);
  meter.setModel(session.net); meter.track(nv.observed, BRAIN_SCALE);

  let mode: Mode = 'idle';
  let shown: Shown = { walk: new Walk(session.freshMaze()), own: 0, trying: false };
  let walked: AutoCtx['walk'] = null;
  /** El último laberinto de «probar uno nuevo» (se puede repetir) y si el que anda es ese. */
  let trial: Trial | null = null, onTrial = false;
  /** Lo que la red ve ahora (la casilla donde está), lo que opina, la parte del sorteo de cada dirección y la que ha salido. */
  let ve: number[] | null = null, values: number[] | null = null, chances: number[] | null = null, chosen = -1;
  let wait = 0, retryNext = 0, pumping = false;
  /** Desde dónde viene el paso que se está dibujando y hace cuánto empezó (para deslizarlo). */
  let from = -1, since = 0, stepTime = WALK.step;
  /** La práctica en curso: cuántos laberintos nuevos y cuántos fotogramas desde la última foto. */
  let lesson = { added: 0, frames: 0 };
  let revs: { deltas: NeuronDelta[][]; t: number; snapped: boolean }[] = [];
  /** Para rehacer la capa de conexiones del dibujo (cara: son todas) solo cuando cambian. */
  let wiresDirty = 1, lastPulse = 0;

  // ---------- paneles ----------
  const dock = dockEls('mz');
  const codeState = (): Partial<MazeCodeState> => ({ seed: session.seed, attempts: session.attempts });
  const code = new CodePanel<MazeCodeState>(dock.code, { newState: () => ({ ...newMazeCodeState(), ...codeState() }), renderHtml: renderCodeHtml, rawText });
  const brain = new MazeBrainPanel(dock.brain, () => ({ net: session.net, trained: session.trained > 0 }));
  linkPanels(code, brain);
  const pager = getPager();
  const pause = new PauseControl({ button: $('mzpause'), icon: $('mzpi'), section: sec, say: (t) => nar.say(t), onChange: () => redraw(), pager });

  // ---------- marcadores y botones ----------
  /** El % en laberintos nuevos que se ve ahora (medir los 100 en cada fotograma sería demasiado). */
  let shownNew = 0, shownSteps = 0;
  const busy = (): boolean => mode !== 'idle';
  const setStatus = (t: string): void => nar.status(t), say = (t: string): void => nar.say(t);
  /** Los dos marcadores, con los números que la red tiene AHORA (medidos, no estimados). */
  function paintScores(): void {
    const own = session.scorePractised();
    const fresh = session.statsNew();
    shownNew = pctOf(fresh.rate); shownSteps = Math.round(fresh.steps);
    newStepsEl.textContent = T.stepsShort(shownSteps);
    const mine = session.practised.length ? statsOf(session.practised, (rng) => netPolicy(session.net, rng)) : null;
    ownStepsEl.textContent = mine ? T.stepsShort(Math.round(mine.steps)) : '';
    ownEl.textContent = own === null ? '–' : T.pct(pctOf(own));
    newEl.textContent = T.pct(shownNew);
  }
  function paintButtons(): void {
    const dis = busy() && !auto.running;
    goBtn.disabled = dis;
    retryBtn.disabled = dis || !session.practised.length;
    againBtn.disabled = dis || !trial?.last;
    b1.disabled = b10.disabled = dis || !session.room;
    sec.dataset.mode = mode; sec.dataset.practised = String(session.practised.length);
  }
  const caption = (): string => T.curveCaption(session.practised.length);
  /** La línea de estado en reposo. */
  const idleStatus = (): string => {
    const own = session.scorePractised();
    if (own === null || !session.trained) return T.newNet;
    const o = pctOf(own);
    return T.practisedNow(session.practised.length, session.attempts, session.arrived, o, shownNew, shownSteps, instinctSteps) + (o >= 90 && shownNew < 50 ? T.memorised : '');
  };

  // ---------- director ----------
  function look(): void {
    const w = shown.walk;
    ve = see(w);
    values = nv.respond(ve);
    /* ✍ instinto × red, sorteado (ver `odds`) */
    chances = w.done ? null : odds(w, values);
    chosen = chances ? draw(chances, session.walkRng) : -1;
  }
  function cancelRun(): void {
    if (mode === 'practise') { session.stop(); paintScores(); }
    mode = 'idle'; pumping = false; revs = []; wait = 0;
    shown.trying = false;
    nv.neurons.forEach((v) => v.sync(true)); nv.observed.resync(); wiresDirty++;
    code.mode('exam'); paintButtons();
  }
  /** Una red nueva y vacía. */
  function fresh(): void {
    cancelRun();
    session = new Session(++seed, anyMazes());
    nv = new NetworkView(session.net, viewOptions, layout, nv);
    meter.setModel(session.net); meter.track(nv.observed, BRAIN_SCALE);
    shown = { walk: new Walk(session.freshMaze()), own: 0, trying: false };
    walked = null; retryNext = 0; ve = values = chances = null; chosen = -1; wiresDirty++;
    trial = null; onTrial = false;
    code.reset(codeState()); paintScores(); paintButtons(); setStatus(T.newNet); redraw();
  }
  /** Anda un intento paso a paso; `own` = su número entre los practicados (0 = nuevo). */
  function start(walk: Walk, own: number, again = false): void {
    pause.set(false);
    onTrial = !own;
    shown = { walk, own, trying: false };
    walked = null; mode = 'walk'; wait = WALK.start; from = -1;
    code.mode('exam'); look(); paintButtons();
    setStatus((again ? T.startingAgain : T.starting(own > 0)) + (walk.known.size ? T.withNotes(walk.known.size) : '') + (session.trained ? '' : T.blind));
    if (reduced) { while (!shown.walk.done) { shown.walk.move(chosen); look(); } endWalk(); }
    else redraw();
  }
  function tryNew(): void {
    if (busy()) return;
    trial = new Trial(session.freshMaze());
    start(trial.walk(), 0);
  }
  /** El mismo laberinto nuevo otra vez (misma salida y meta). */
  function again(): void { if (!busy() && trial) start(trial.walk(), 0, true); }
  function retry(): void {
    if (busy() || !session.practised.length) return;
    const i = retryNext % session.practised.length;
    retryNext++;
    start(session.repeat(i), i + 1);
  }
  function endWalk(): void {
    const w = shown.walk;
    mode = 'idle';
    walked = { solved: w.solved, steps: w.steps };
    if (shown.own) session.note(shown.own - 1, w);
    const cmp = onTrial && trial ? trial.end(w, session.trained) : null;
    const text = cmp?.before
      ? T.compare(cmp.before.steps, cmp.before.solved, cmp.now.steps, cmp.now.solved) + T.because(cmp.now.notes, cmp.now.trained > cmp.before.trained)
      : (w.solved ? T.solved(w.steps, shortestSteps(w.maze)) : T.lost(CAP)) + (w.known.size ? T.notesKept : '');
    setStatus(text); say(text); paintButtons(); redraw();
  }
  function practise(n: number): void {
    if (busy()) return;
    if (!session.room) { setStatus(T.full(MAX_PRACTISED)); return; }
    pause.set(false);
    const added = session.practise(n);
    lesson = { added: added.length, frames: 0 };
    mode = 'practise'; walked = null; ve = values = chances = null; chosen = -1;
    shown = { walk: new Walk(session.practised[0]), own: 1, trying: true };
    code.mode('learn'); code.patch(codeState()); paintButtons(); paintScores();
    setStatus(T.practising(0, PRESS_STEPS, session.attempts, session.arrived));
    if (reduced) { pumping = true; pump(); }
  }
  /** Mientras practica se ve una foto del intento que está haciendo ahora mismo. */
  function snap(): void {
    if (session.walk) shown = { walk: session.walk.clone(), own: session.walkMaze + 1, trying: true };
  }
  /** Con «menos movimiento» no hay bucle de dibujo: la práctica se reparte con temporizadores. */
  function pump(): void {
    if (!pumping) return;
    runPractice();
    if (mode === 'practise') setTimeout(pump, 0); else redraw();
  }
  function runPractice(): void {
    const t0 = performance.now(), points = session.curve.total;
    let done = 0, last: number[] | null = null;
    while (session.pending > 0 && done < (reduced ? 600 : PER_FRAME) && performance.now() - t0 < BUDGET_MS) { last = session.trainSome(10, true) ?? last; done += 10; if (session.measuring || session.curve.total !== points) break; }
    if (lesson.frames++ % SNAP_EVERY === 0) snap();
    if (last) { ve = last; values = nv.respond(last); }
    /* la corrección que se ve es el cambio REAL de cada neurona desde el último pulso */
    if (!reduced && t0 - lastPulse > 420) { lastPulse = t0; revs = [{ deltas: nv.observed.poll(), t: 0, snapped: false }]; }
    if (session.curve.total !== points) paintScores();
    setStatus(T.practising(PRESS_STEPS - session.pending, PRESS_STEPS, session.attempts, session.arrived));
    if (session.pending <= 0) endPractice();
  }
  function endPractice(): void {
    mode = 'idle'; pumping = false; ve = values = chances = null;
    if (reduced) { nv.observed.poll(); revs = []; }
    nv.neurons.forEach((v) => v.sync(true)); wiresDirty++;
    const first = Math.max(0, session.practised.length - lesson.added);
    shown = { walk: session.repeat(first), own: first + 1, trying: false };
    onTrial = false;
    retryNext = first;
    paintScores(); code.patch(codeState()); code.mode('exam'); paintButtons();
    const text = idleStatus();
    setStatus(text); say(text + (shownNew < rule ? ' ' + T.ruleBetter : '')); redraw();
  }

  // ---------- el tiempo ----------
  function tick(dt: number): void {
    since += dt;
    if (mode === 'walk') {
      wait -= dt;
      if (wait <= 0) {
        const w = shown.walk;
        if (w.done) endWalk();
        else {
          const d = chosen;
          from = w.cell; since = 0;
          w.move(d);
          look();
          stepTime = w.steps > WALK.fastAfter ? WALK.fast : WALK.step;
          /* lo que sobró del paso anterior cuenta: el ritmo no depende de los fotogramas */
          wait = w.done ? stepTime + WALK.end : Math.max(0, wait + stepTime);
          setStatus(T.walking(w.steps, T.dirs[d]) + (goalDir(w.maze, w.cell) >= 0 && !w.done ? T.seesGoal : '') + (w.known.size ? ' ·' + T.notesKept : ''));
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
  function drawBoard(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
    /* con sitio a los lados (móvil), los rótulos van a los lados; si no, arriba y abajo */
    const sides = w - h > 150, top = sides ? 4 : 18, bottom = sides ? 4 : 18;
    const side = Math.min(w - 8, h - top - bottom), cell = side / SIZE, ox = (w - side) / 2, oy = top + (h - top - bottom - side) / 2;
    const walk = shown.walk, m = walk.maze;
    const CX = (c: number): number => ox + ((c % SIZE) + 0.5) * cell, CY = (c: number): number => oy + (((c / SIZE) | 0) + 0.5) * cell;
    ctx.fillStyle = 'rgba(255,255,255,.035)'; rrect(ctx, ox - 2, oy - 2, side + 4, side + 4, 6); ctx.fill();
    /* ✍ lo que alcanza a ver desde donde está (la vista la calcula el programa) */
    ctx.fillStyle = 'rgba(255,238,170,.22)'; ctx.beginPath();
    sightOutline(m, walk.cell).forEach(([x, y], i) => (i ? ctx.lineTo(ox + x * cell, oy + y * cell) : ctx.moveTo(ox + x * cell, oy + y * cell)));
    ctx.closePath(); ctx.fill();
    /* lo que se ve cerrado desde aquí: esas casillas, oscurecidas */
    const dull = DIRS.flatMap((d) => (ruledOut(walk, d) ? closedBranch(m, walk.cell, d) ?? [] : []));
    ctx.fillStyle = 'rgba(13,13,16,.65)';
    dull.forEach((c) => { rrect(ctx, CX(c) - cell * 0.44, CY(c) - cell * 0.44, cell * 0.88, cell * 0.88, cell * 0.12); ctx.fill(); });
    /* el inicio (un cuadro) y la meta (un círculo dorado), cada uno con su nombre */
    ctx.strokeStyle = 'rgba(' + AGENT + ',.95)'; ctx.lineWidth = Math.max(1.5, cell * 0.06);
    rrect(ctx, CX(m.start) - cell * 0.36, CY(m.start) - cell * 0.36, cell * 0.72, cell * 0.72, cell * 0.12); ctx.stroke();
    glow(ctx, CX(m.goal), CY(m.goal), cell * 0.9, 'rgba(' + GOLD + ',.6)', 'rgba(' + GOLD + ',0)');
    ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.arc(CX(m.goal), CY(m.goal), cell * 0.22 * (1 + 0.08 * Math.sin(t * 4)), 0, TAU); ctx.fill();
    /* las marcas: por dónde llegó (seguida) y lo ya probado (a trozos) */
    const trail = walk.trail(), onTrail = new Set(trail.slice(1).map((c, i) => passage(c, trail[i])));
    ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, cell * 0.13);
    /* primero los callejones que el programa ya tenía apuntados (se ven desde el primer paso) */
    new Set([...walk.known, ...walk.used]).forEach((k) => {
      const a = (k / CELLS) | 0, b = k % CELLS, here = onTrail.has(k);
      ctx.strokeStyle = 'rgba(' + STATE_RGB[here ? ENTRY : TRIED] + ',' + (here ? 0.85 : walk.used.has(k) ? 0.75 : 0.45) + ')';
      ctx.setLineDash(here ? [] : [cell * 0.08, cell * 0.2]);
      ctx.beginPath(); ctx.moveTo(CX(a), CY(a)); ctx.lineTo(CX(b), CY(b)); ctx.stroke();
    });
    ctx.setLineDash([]);
    /* las paredes */
    ctx.strokeStyle = 'rgba(242,239,230,.75)'; ctx.lineWidth = Math.max(1.5, cell * 0.07);
    drawWalls(ctx, SIZE, ox, oy, cell, (c, d) => isOpen(m, c, d));
    /* las ramas descartadas, tachadas: una ✕ en cada casilla que ahora ve cerrada y otra pequeña en cada entrada ya descartada */
    const cross = (x: number, y: number, r: number): void => {
      ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
    };
    ctx.strokeStyle = 'rgba(' + STATE_RGB[TRIED] + ',.95)'; ctx.lineWidth = Math.max(2, cell * 0.09); ctx.beginPath();
    dull.forEach((c) => { if (c !== m.start) cross(CX(c), CY(c), cell * 0.17); });
    walk.crossed.forEach((k) => {
      const a = (k / CELLS) | 0, b = k % CELLS;
      cross((CX(a) + CX(b)) / 2, (CY(a) + CY(b)) / 2, cell * 0.11);
    });
    ctx.stroke();
    /* si ve la meta, la línea de su mirada hasta ella */
    if (!walk.solved && goalDir(m, walk.cell) >= 0) {
      ctx.strokeStyle = 'rgba(' + GOLD + ',.95)'; ctx.lineWidth = Math.max(1.5, cell * 0.05); ctx.setLineDash([cell * 0.12, cell * 0.1]);
      ctx.beginPath(); ctx.moveTo(CX(walk.cell), CY(walk.cell)); ctx.lineTo(CX(m.goal), CY(m.goal)); ctx.stroke(); ctx.setLineDash([]);
    }
    /* quien anda, con la flecha de lo que elige */
    const k = mode === 'walk' && from >= 0 && !reduced ? glide(since, stepTime) : 1;
    const ax = k < 1 ? CX(from) + (CX(walk.cell) - CX(from)) * k : CX(walk.cell), ay = k < 1 ? CY(from) + (CY(walk.cell) - CY(from)) * k : CY(walk.cell);
    glow(ctx, ax, ay, cell * 0.85, 'rgba(' + AGENT + ',.6)', 'rgba(' + AGENT + ',0)');
    ctx.fillStyle = 'rgb(' + AGENT + ')'; ctx.beginPath(); ctx.arc(ax, ay, cell * 0.27, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.3; ctx.stroke();
    if (mode === 'walk' && chosen >= 0) {
      const dx = DX[chosen], dy = DY[chosen], px = ax + dx * cell * 0.5, py = ay + dy * cell * 0.5;
      ctx.fillStyle = 'rgb(' + GOLD + ')'; ctx.beginPath();
      ctx.moveTo(px + dx * cell * 0.18, py + dy * cell * 0.18); ctx.lineTo(px - dy * cell * 0.13, py + dx * cell * 0.13); ctx.lineTo(px + dy * cell * 0.13, py - dx * cell * 0.13); ctx.closePath(); ctx.fill();
    }
    /* «inicio» y «meta», encima de todo y con fondo, para que no los tape nada */
    const size = Math.max(8, Math.min(11, cell * 0.24));
    ctx.font = font(size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const name = (text: string, c: number, color: string): void => {
      const half = ctx.measureText(text).width / 2 + 3, x = Math.max(ox + half, Math.min(ox + side - half, CX(c))), y = CY(c) + cell * 0.36;
      ctx.fillStyle = 'rgba(13,13,16,.9)'; rrect(ctx, x - half, y - size / 2 - 2, 2 * half, size + 4, 3); ctx.fill();
      ctx.fillStyle = color; ctx.fillText(text, x, y + 0.5);
    };
    name(T.startMark, m.start, 'rgb(' + AGENT + ')');
    name(T.goalMark, m.goal, '#ffe08a');
    /* los rótulos */
    const which = shown.trying ? T.boardTry(shown.own) : shown.own ? T.boardOwn(shown.own, walk.known.size > 0)
      : onTrial && trial?.last ? T.boardAgain(walk.known.size > 0) : T.boardNew;
    const foot = T.boardSteps(walk.steps, CAP) + ' · ' + T.boardSight;
    ctx.font = font(11); ctx.textBaseline = 'middle';
    const whichRgb = shown.own ? GOLD : AGENT, footStyle = 'rgba(242,239,230,.7)';
    if (sides) {
      const room = ox - 8;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(' + whichRgb + ',.95)'; wrapText(ctx, which, ox / 2, h / 2, room);
      ctx.fillStyle = footStyle; wrapText(ctx, foot, w - ox / 2, h / 2, room);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(' + whichRgb + ',.95)'; ctx.fillText(which, w / 2, oy - 10);
      ctx.fillStyle = footStyle; ctx.fillText(foot, w / 2, oy + side + 11);
    }
    ctx.textAlign = 'left';
  }

  // ---------- dibujo: la red ----------
  const wires = document.createElement('canvas');
  let wiresKey = '', wiresAt = 0;
  /** Todas las conexiones, dibujadas aparte y reutilizadas hasta que cambien (pesos, tamaño o nivel de detalle). */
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
    nv.fit(w, h);
    const tr = nv.transform, dpr = w ? ctx.canvas.width / w : 1;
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
    /* las palabras, en píxeles de verdad (para que se lean a cualquier tamaño) */
    const X = (x: number): number => tr.ox + x * tr.s, Y = (y: number): number => tr.oy + y * tr.s;
    const first = nv.layers[0][0].geom.dendrites, tips = first.map((d) => d.tip), tx = X(tips[0][0]);
    tips.forEach(([x, y], i) => {
      const v = ve ? ve[i] : 0;
      if (v <= 0) return;
      ctx.fillStyle = 'rgba(' + first[i].rgb.join(',') + ',' + (0.35 + 0.65 * v) + ')'; ctx.beginPath(); ctx.arc(X(x), Y(y), 3.2, 0, TAU); ctx.fill();
    });
    ctx.font = font(10); ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    /* con sitio, cada entrada dice su marca; y cada grupo de cuatro, su dirección */
    const named = Y(tips[1][1]) - Y(tips[0][1]) >= 10.5;
    const states = named ? Math.max(...T.states.map((s) => ctx.measureText(s).width)) : 0;
    const full = named && tx - 12 - states - Math.max(...T.dirs.map((s) => ctx.measureText(s).width)) >= 4;
    if (full) tips.forEach(([, y], i) => {
      ctx.fillStyle = 'rgba(' + STATE_RGB[i % 4] + ',' + (ve && ve[i] > 0 ? 1 : 0.55) + ')';
      ctx.fillText(T.states[i % 4], tx - 6, Y(y));
    });
    for (let g = 0; g < 4; g++) {
      const y0 = Y(tips[g * 4][1]) - 1, y1 = Y(tips[g * 4 + 3][1]) + 1, bx = tx - (full ? states + 11 : 7);
      ctx.strokeStyle = 'rgba(242,239,230,.45)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(bx + 3, y0); ctx.lineTo(bx, y0); ctx.lineTo(bx, y1); ctx.lineTo(bx + 3, y1); ctx.stroke();
      ctx.fillStyle = 'rgba(242,239,230,.85)';
      ctx.fillText(ctx.measureText(T.dirs[g]).width <= bx - 4 ? T.dirs[g] : ARROW[g], bx - 4, (y0 + y1) / 2);
    }
    ctx.textAlign = 'left';
    nv.layers[1].forEach((v, k) => {
      const [x, y] = v.geom.terminal, on = chosen === k, part = chances && mode !== 'practise' ? chances[k] : null;
      const ruled = mode !== 'practise' && ruledOut(shown.walk, k);
      const closed = mode !== 'practise' && (!isOpen(shown.walk.maze, shown.walk.cell, k) || ruled || !options(shown.walk).includes(k));
      const rgb = on ? GOLD : '242,239,230';
      glow(ctx, X(x), Y(y), on ? 11 : 6, 'rgba(' + rgb + ',' + (on ? 0.6 : 0.2) + ')', 'rgba(' + rgb + ',0)');
      ctx.fillStyle = 'rgba(' + rgb + ',' + (on ? 1 : closed ? 0.35 : 0.75) + ')';
      ctx.font = font(11);
      ctx.fillText(ARROW[k] + (ruled ? ' ✕' : part === null ? '' : ' ' + T.pct(Math.round(100 * part))), Math.min(X(x) + 7, w - 48), Y(y));
    });
    ctx.textAlign = 'left';
  }

  const boardLoop = createLoop(bcv, { draw(ctx, w, h, dt, t) { if (!reduced && !pause.paused) tick(dt); drawBoard(ctx, w, h, t); } });
  const netLoop = createLoop(ncv, { draw(ctx, w, h, dt, t) { nv.update(pause.scale(dt)); drawNet(ctx, w, h, t); } });
  const curveLoop = mountLearningCurve(ccv, {
    history: () => session.curve, plateau: () => null, window: 1, minX: 10, yMax: () => Math.max(40, ...session.curve.recent.map((v) => v + 4)), empty: T.curveEmpty,
    refs: () => !session.curve.total ? [] : [
      { value: instinctSteps, text: T.curveInstinct + ': ' + instinctSteps, rgb: '255,138,120' },
      { value: shortest, text: T.curveShort + ': ' + shortest, rgb: '106,167,255', below: true },
    ],
    aria: () => T.curveAria(shownSteps),
  });
  const meterLoop = mountBrainMeter({
    canvas: mcv, meter, reduced, dt: (dt) => pause.scale(dt), labelSize: 40,
    caption: { el: $('mzcount'), text: caption },
    aria: () => brainAria(meter, null),
  });
  function redraw(): void { boardLoop.redraw(); netLoop.redraw(); meterLoop.redraw(); curveLoop.redraw(); }

  // ---------- controles ----------
  goBtn.addEventListener('click', tryNew);
  retryBtn.addEventListener('click', retry);
  againBtn.addEventListener('click', again);
  b1.addEventListener('click', () => practise(1));
  b10.addEventListener('click', () => practise(10));
  resetBtn.addEventListener('click', () => { fresh(); say(T.resetSay); });
  // ---------- «Míralo solo»: el guion (src/data/mazeAuto.ts) llama a las MISMAS funciones que los botones ----------
  const auto = new AutoMode({
    section: sec, button: $('mzauto'), caption: $('mzcap'), link: { id: 'atajo', text: T.nextLink }, pager, reduced,
    say, keep: [$('mzpause')], paused: () => pause.paused,
    beforeStart: () => cancelRun(),
    onChange: () => paintButtons(),
    onStop: () => { cancelRun(); setStatus(idleStatus()); redraw(); },
  });
  const ctxNow = (): AutoCtx => {
    const own = session.scorePractised();
    return { practised: session.practised.length, attempts: session.attempts, arrived: session.arrived, own: own === null ? null : pctOf(own), fresh: pctOf(session.scoreNew()), walk: walked, rule, instinct, steps: Math.round(session.statsNew().steps), instinctSteps };
  };
  function autoApi(h: AutoHandle): AutoApi {
    const done = (): Promise<void> => h.until(() => !busy());
    return {
      reset: () => fresh(),
      practise: async (n) => { practise(n); await done(); },
      retry: async () => { retry(); await done(); },
      tryNew: async () => { tryNew(); await done(); },
      ctx: ctxNow, caption: h.caption, sleep: h.sleep, cancelled: h.dead,
    };
  }
  auto.onPress((h) => runAuto(buildScript(), autoApi(h), { reduced }));

  paintButtons(); setStatus(T.newNet); code.reset(codeState());
  /* medir los 100 laberintos cuesta un momento: después de pintar la página */
  setTimeout(() => { paintScores(); redraw(); }, 60);
  pager.followCenter(sec, (here) => pause.setHere(here));
}
