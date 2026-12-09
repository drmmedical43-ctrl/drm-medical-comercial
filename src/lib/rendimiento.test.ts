import { describe, expect, it } from 'vitest';
import { etiquetaSerie, pesosCortos } from './rendimiento';

describe('Rendimiento: etiquetas de la gráfica', () => {
  it('Día', () => expect(etiquetaSerie('2026-12-08', 'dia')).toBe('8 dic'));
  it('Mes', () => expect(etiquetaSerie('2026-01-01', 'mes')).toBe('ene 2026'));
  it('Pesos cortos', () => {
    expect(pesosCortos(950)).toBe('$950');
    expect(pesosCortos(12500)).toBe('$12.5 mil');
    expect(pesosCortos(306969.2)).toBe('$307 mil');
    expect(pesosCortos(1200000)).toBe('$1.2 M');
  });
});
