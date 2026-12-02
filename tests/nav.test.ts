import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCREENS } from '../src/data/nav';
import { ensenaleText } from '../src/i18n/ensenale';
import { equipoText } from '../src/i18n/equipo';
import { paletaText } from '../src/i18n/paleta';

const read = (f: string): string => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('Orden de las pantallas', () => {
  it('Equipo es la 04, Paleta la 05, Snake la 06, Laberinto la 07 y Atajo la 08 (de menos a más complejo); Colores ya no está en la navegación; Juegos e Historia son 09 y 10', () => {
    expect(SCREENS.map((s) => s.id)).toEqual(['inicio', 'neurona', 'ensenale', 'equipo', 'paleta', 'snake', 'laberinto', 'atajo', 'juegos', 'historia']);
    expect((SCREENS.map((s) => s.id) as string[]).includes('colores')).toBe(false);
    expect(SCREENS.findIndex((s) => s.id === 'equipo') + 1).toBe(4);
    expect(SCREENS.findIndex((s) => s.id === 'paleta') + 1).toBe(5);
    expect(SCREENS.findIndex((s) => s.id === 'laberinto') + 1).toBe(7);
    expect(SCREENS.findIndex((s) => s.id === 'atajo') + 1).toBe(8);
    expect(SCREENS.findIndex((s) => s.id === 'snake') + 1).toBe(6);
  });
  it('la página compone las pantallas en el mismo orden', () => {
    const home = read('src/components/Home.astro'), order = [...home.matchAll(/^<(\w+) \/>$/gm)].map((m) => m[1].toLowerCase());
    expect(order).toEqual(['hero', 'neurona', 'ensenale', 'equipo', 'paleta', 'snake', 'laberinto', 'atajo', 'juegos', 'historia']);
  });
  it('las etiquetas de cada pantalla llevan su número', () => {
    expect(ensenaleText('es').eyebrow).toContain('03 · ');
    expect(read('src/components/screens/Ensenale.astro')).toContain('{T.eyebrow}');
    expect(equipoText('es').eyebrow).toBe('04 · en equipo');
    expect(read('src/components/screens/Equipo.astro')).toContain('{T.eyebrow}');
    expect(paletaText('es').page.eyebrow).toContain('05 · ');
    expect(read('src/components/screens/Paleta.astro')).toContain('{P.eyebrow}');
    expect(read('src/components/screens/Laberinto.astro')).toContain('07 · ');
    expect(read('src/components/screens/Atajo.astro')).toContain('08 · ');
    expect(read('src/components/screens/Snake.astro')).toContain('06 · ');
    expect(read('src/components/screens/Juegos.astro')).toContain('>09<');
    expect(read('src/components/screens/Historia.astro')).toContain('>10<');
  });
  it('el texto de Equipo enlaza con Enséñale (ya no con la paleta), la paleta recuerda Equipo, y Colores sigue en disco pero fuera de la página', () => {
    expect(equipoText('es').sub).toContain('En Enséñale, una neurona sola bastaba');
    expect(read('src/components/screens/Equipo.astro')).toContain('{T.sub}');
    const equipo = read('src/components/screens/Equipo.astro') + read('src/i18n/equipo.ts');
    expect(equipo).not.toContain('paredes');
    expect(JSON.stringify(paletaText('es'))).toContain('como ya viste en Equipo');
    expect(equipo).not.toContain('neurona naranja');
    expect(read('src/components/Home.astro')).not.toMatch(/Colores/);
    expect(read('src/components/screens/Colores.astro')).toContain('04 · ponerle nombre');
  });
});
