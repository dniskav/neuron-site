import type { NetworkN } from '@dniskav/neuron';
import { HIDDEN, STATE_RGB } from '../../data/maze';
import { brainText } from '../../data/mazeCode';
import { mazeText } from '../../i18n/maze';
import { sharedText } from '../../i18n/shared';
import { highlight } from '../../viz/highlight';
import { Panel, bindCopy } from './Panel';

export interface MazeBrainState { net: NetworkN; trained: boolean }

/**
 * Panel del cerebro del laberinto: cuántos números tiene la red, cuánto escucha a cada marca (media de |peso| hacia las
 * neuronas de en medio) y el código con TODOS sus números reales.
 */
export class MazeBrainPanel {
  readonly panel: Panel;
  private body: HTMLElement;
  private pre: HTMLElement;
  private lastKey = '';
  private lastText = '';
  private timer = 0;

  constructor(els: { btn: HTMLElement; panel: HTMLElement; wrap: HTMLElement; copy: HTMLElement; root: HTMLElement }, private getState: () => MazeBrainState) {
    this.body = els.root.querySelector('#mzbbody') as HTMLElement;
    this.pre = els.root.querySelector('#mzbcode') as HTMLElement;
    this.panel = new Panel({
      btn: els.btn, panel: els.panel, wrap: els.wrap,
      onOpen: () => { this.lastKey = ''; this.refresh(); this.timer = window.setInterval(() => this.refresh(), 500); },
      onClose: () => clearInterval(this.timer),
    });
    bindCopy(els.copy, () => this.lastText);
  }

  refresh(): void {
    const { net, trained } = this.getState();
    const fl = net.getWeights(), key = trained + '|' + fl.join(',');
    if (key === this.lastKey) return;
    this.lastKey = key;
    const T = mazeText(), f = sharedText().barValue;
    let html = '<p class="bhead">' + T.brainHead(fl.length) + '</p><p class="bnote">' + (trained ? T.brainTrained : T.brainBlank) + '</p>';
    const first = net.layers[0].neurons;
    /* la entrada i es la marca i % 4 de la dirección i / 4 */
    const means = [0, 1, 2, 3].map((m) => first.reduce((s, n) => s + n.weights.reduce((a, w, i) => a + (i % 4 === m ? Math.abs(w) : 0), 0), 0) / (HIDDEN * 4));
    const top = Math.max(...means, 1e-9);
    html += '<p class="bsec">' + T.brainBars + '</p><div class="bars">' + means.map((m, g) =>
      '<div class="brow" style="--c:' + STATE_RGB[g] + '"><span class="bl">' + T.states[g] + '</span><span class="bt"><i class="bb" style="left:0;width:' + (100 * m) / top + '%"></i></span><span class="bv">' + f(m) + '</span></div>').join('') + '</div>';
    this.body.innerHTML = html;
    this.lastText = brainText(fl, trained);
    this.pre.innerHTML = brainText(fl, trained, true).split('\n').map((l) => '<span class="ln">' + (highlight(l) || ' ') + '</span>').join('');
  }
}
