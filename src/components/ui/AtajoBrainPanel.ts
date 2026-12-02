import type { NetworkN } from '@dniskav/neuron';
import { HIDDEN, IN_N } from '../../data/atajo';
import { brainText } from '../../data/atajoCode';
import { atajoText } from '../../i18n/atajo';
import { sharedText } from '../../i18n/shared';
import { highlight } from '../../viz/highlight';
import { Panel, bindCopy } from './Panel';

export interface AtajoBrainState { net: NetworkN; trained: boolean }

/**
 * Panel del cerebro del atajo: cuántos números tiene la red, cuánto escucha a cada uno de sus 16 datos (media de |peso| hacia las
 * neuronas de en medio) y el código con TODOS sus números reales.
 */
export class AtajoBrainPanel {
  readonly panel: Panel;
  private body: HTMLElement;
  private pre: HTMLElement;
  private lastKey = '';
  private lastText = '';
  private timer = 0;

  constructor(els: { btn: HTMLElement; panel: HTMLElement; wrap: HTMLElement; copy: HTMLElement; root: HTMLElement }, private getState: () => AtajoBrainState) {
    this.body = els.root.querySelector('#atbbody') as HTMLElement;
    this.pre = els.root.querySelector('#atbcode') as HTMLElement;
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
    const T = atajoText(), f = sharedText().barValue;
    let html = '<p class="bhead">' + T.brainHead(fl.length) + '</p><p class="bnote">' + (trained ? T.brainTrained : T.brainBlank) + '</p>';
    const first = net.layers[0].neurons;
    const means = Array.from({ length: IN_N }, (_, i) => first.reduce((s, n) => s + Math.abs(n.weights[i]), 0) / HIDDEN);
    const top = Math.max(...means, 1e-9);
    html += '<p class="bsec">' + T.brainBars + '</p><div class="bars">' + means.map((m, i) =>
      '<div class="brow" style="--c:106,167,255"><span class="bl">' + T.inputs[i] + '</span><span class="bt"><i class="bb" style="left:0;width:' + (100 * m) / top + '%"></i></span><span class="bv">' + f(m) + '</span></div>').join('') + '</div>';
    this.body.innerHTML = html;
    this.lastText = brainText(fl, trained);
    this.pre.innerHTML = brainText(fl, trained, true).split('\n').map((l) => '<span class="ln">' + (highlight(l) || ' ') + '</span>').join('');
  }
}
