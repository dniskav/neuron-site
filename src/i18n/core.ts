/**
 * Idiomas del sitio. `es` es el idioma por defecto (sin prefijo); `en`, `pt` y `fr` viven en /en/, /pt/ y /fr/.
 *
 * Cómo se usa:
 * - Un diccionario por zona en `src/i18n/<zona>.ts`: se escribe `es` primero y los demás se declaran con su mismo tipo,
 *   así TypeScript no deja que falte ni sobre una clave.
 * - En el navegador: `snakeText()` lee el idioma de `<html lang>`.
 * - Al construir las páginas (.astro): NO hay `document`; hay que pasar el idioma: `snakeText(toLocale(Astro.currentLocale))`.
 *   Por eso ningún módulo que importe un .astro puede guardar texto traducido en una constante de módulo.
 */
export const LOCALES = ['es', 'en', 'pt', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'es';
/** Nombre de cada idioma en su propio idioma (para el selector). */
export const LOCALE_NAMES: Record<Locale, string> = { es: 'Español', en: 'English', pt: 'Português', fr: 'Français' };

export function toLocale(s: string | null | undefined): Locale {
  const l = (s ?? '').slice(0, 2).toLowerCase();
  return (LOCALES as readonly string[]).includes(l) ? (l as Locale) : DEFAULT_LOCALE;
}

export function currentLocale(): Locale {
  return typeof document !== 'undefined' ? toLocale(document.documentElement?.lang) : DEFAULT_LOCALE;
}

export function dict<T>(d: Record<Locale, T>): (l?: Locale) => T {
  return (l = currentLocale()) => d[l];
}

const THOUSANDS: Record<Locale, string> = { es: '.', en: ',', pt: '.', fr: ' ' };

/** Entero con separador de miles (desde 1000, igual que `fmtCount`). */
export function fmtInt(n: number, l: Locale = currentLocale()): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS[l]);
}
/** Decimal con coma (es, pt, fr) o punto (en). */
export function fmtDec(n: number, digits = 1, l: Locale = currentLocale()): string {
  const s = n.toFixed(digits);
  return l === 'en' ? s : s.replace('.', ',');
}
/** Porcentaje: «87 %» en es y fr, «87%» en en y pt. */
export function fmtPct(n: number | string, l: Locale = currentLocale()): string {
  return l === 'es' || l === 'fr' ? `${n} %` : `${n}%`;
}

/** Ruta de la portada de cada idioma, respetando `base` (GitHub Pages sirve el sitio bajo /neuron-site/). */
export function localePath(l: Locale, base = '/'): string {
  const root = base.replace(/\/?$/, '/');
  return l === DEFAULT_LOCALE ? root : `${root}${l}/`;
}
