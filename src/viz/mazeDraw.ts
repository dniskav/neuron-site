/** Dibujo común de las pantallas con laberinto de rejilla (Laberinto y Atajo): las paredes y el texto partido en líneas. */

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

/** Las paredes de un laberinto de `size`×`size` (direcciones 0 arriba, 1 derecha, 2 abajo, 3 izquierda), con el color ya puesto. */
export function drawWalls(ctx: CanvasRenderingContext2D, size: number, ox: number, oy: number, cell: number, isOpen: (c: number, d: number) => boolean): void {
  ctx.beginPath();
  for (let c = 0; c < size * size; c++) {
    const x = ox + (c % size) * cell, y = oy + ((c / size) | 0) * cell;
    for (let d = 0; d < 4; d++) {
      if (isOpen(c, d)) continue;
      const x0 = x + (DX[d] > 0 ? cell : 0), y0 = y + (DY[d] > 0 ? cell : 0);
      ctx.moveTo(x0, y0); ctx.lineTo(x0 + (DY[d] ? cell : 0), y0 + (DX[d] ? cell : 0));
    }
  }
  ctx.stroke();
}

/** Texto centrado en (x, y) partido en las líneas que hagan falta para no pasar de `max` px. */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number): void {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const next = lines.length ? lines[lines.length - 1] + ' ' + word : word;
    if (lines.length && ctx.measureText(next).width <= max) lines[lines.length - 1] = next; else lines.push(word);
  }
  lines.forEach((s, i) => ctx.fillText(s, x, y + (i - (lines.length - 1) / 2) * 14));
}
