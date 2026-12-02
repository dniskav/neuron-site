/** El ritmo con el que se ve andar al agente en las pantallas con laberinto (Laberinto y Atajo), en segundos. */
export const WALK = {
  /** Antes del primer paso. */
  start: 0.3,
  /** Cada paso; pasados `fastAfter`, más deprisa (ya se ve que da vueltas). */
  step: 0.11,
  fast: 0.045,
  fastAfter: 30,
  /** La pausa cuando decide abrir un túnel (o cambia algo al repetir), para que se vea. */
  decide: 0.7,
  /** Al acabar, antes de decir cómo fue. */
  end: 0.2,
};
/** Por dónde va (0..1) un paso que empezó hace `elapsed` y dura `time`: el dibujo se desliza, no salta. */
export const glide = (elapsed: number, time: number): number => Math.max(0, Math.min(1, elapsed / time));
