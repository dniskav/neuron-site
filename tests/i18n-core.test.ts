import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, localePath, toLocale } from '../src/i18n/core';

describe('idioma por defecto', () => {
  it('es inglés, sin prefijo; los demás llevan el suyo', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(toLocale(undefined)).toBe('en');
    expect(toLocale('de')).toBe('en');
    expect(localePath('en', '/')).toBe('/');
    expect(localePath('es', '/neuron-site')).toBe('/neuron-site/es/');
  });
});
