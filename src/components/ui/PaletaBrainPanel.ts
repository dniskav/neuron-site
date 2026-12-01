import type { NetworkN } from '@dniskav/neuron';
import { brainText, verdictOf } from '../../data/paletaCode';
import { HIDDEN, IN_N, inputNames, paramCount, TEAM, type Kind, type Team } from '../../data/paleta';
import { paletaText } from '../../i18n/paleta';
import { highlight } from '../../viz/highlight';
import { Panel, bindCopy } from './Panel';

export interface PaletaBrainState { net: NetworkN | null; kind: Kind; trained: boolean; team?: Team }

const f2 = (v: number): string => (v < 0 ? '−' : '+') + paletaText().num(Math.abs(v));
const WM = 1.5;
const bar = (v: number, label: string, text: string, rgb: string): string => {
  const wd = Math.min(1, Math.abs(v) / WM) * 50;
  return '<div class="brow' + (v < 0 ? ' neg' : '') + '" style="--c:' + rgb + '"><span class="bl">' + label + '</span><span class="bt"><i class="bz"></i><i class="bb" style="left:' + (v >= 0 ? 50 : 50 - wd) + '%;width:' + wd + '%"></i></span><span class="bv">' + text + '</span></div>';
};

/**
 * Panel del cerebro de «¿Dónde caerá?»: los números REALES de la red en vivo (los de la neurona sola o los del equipo),
 * una frase sacada de ellos y el código para copiarlos.
 */
export class PaletaBrainPanel {
  readonly panel: Panel;
  private body: HTMLElement;
  private pre: HTMLElement;
  private lastKey = '';
  private lastText = '';
  private timer = 0;

  constructor(els: { btn: HTMLElement; panel: HTMLElement; wrap: HTMLElement; copy: HTMLElement; root: HTMLElement }, private getState: () => PaletaBrainState) {
    this.body = els.root.querySelector('#pabbody') as HTMLElement;
    this.pre = els.root.querySelector('#pabcode') as HTMLElement;
    this.panel = new Panel({
      btn: els.btn, panel: els.panel, wrap: els.wrap,
      onOpen: () => { this.lastKey = ''; this.refresh(); this.timer = window.setInterval(() => this.refresh(), 200); },
      onClose: () => clearInterval(this.timer),
    });
    bindCopy(els.copy, () => this.lastText);
  }

  refresh(): void {
    const { net, kind, trained, team = TEAM } = this.getState();
    if (!net) return;
    const fl = net.getWeights(), key = kind + '|' + team.curve + team.bounded + '|' + trained + '|' + fl.join(',');
    if (key === this.lastKey) return;
    this.lastKey = key;
    const n = paramCount(kind), T = paletaText().brain, names = inputNames();
    let html = '<p class="bhead">' + T.head(n) + '</p>';
    if (kind === 'solo') {
      const [wx, wi, wy, b] = fl;
      html += '<p class="bnote">' + (trained ? T.soloNote : T.untrained) + '</p><div class="bars">';
      html += bar(wx, names[0], f2(wx), '110,214,196') + bar(wi, names[1], f2(wi), '200,150,255') + bar(wy, names[2], f2(wy), '255,200,130') + bar(b, T.bias, f2(b), '255,224,138') + '</div>';
    } else {
      html += '<p class="bnote">' + (trained ? T.teamNote(HIDDEN, IN_N + 1, HIDDEN + 1) : T.untrained) + '</p><div class="bars">';
      for (let j = 0; j < HIDDEN; j++) html += bar(fl[j * (IN_N + 1)], T.helper(j + 1), T.weights(f2(fl[j * (IN_N + 1)]), f2(fl[j * (IN_N + 1) + 1]), f2(fl[j * (IN_N + 1) + 2])), '110,214,196');
      html += '</div>';
    }
    this.body.innerHTML = html;
    const txt = brainText(kind, fl, verdictOf(kind, fl, team), trained, team);
    this.lastText = txt;
    this.pre.innerHTML = txt.split('\n').map((l) => '<span class="ln">' + (highlight(l) || ' ') + '</span>').join('');
  }
}
