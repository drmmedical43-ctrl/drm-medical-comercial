import { describe, expect, it } from 'vitest';
import { leerStock } from './importarStock';

describe('leerStock', () => {
  it('lee código y existencia de la primera hoja con encabezados', () => {
    const r = leerStock([{ nombre: 'Notas', filas: [['hola']] }, { nombre: 'Inventario', filas: [['Inventario dic'], ['Código', 'Producto', 'Existencia'], [620, 'Aguja', 12], [102, 'Electrodo', '3'], [], [621, 'Paquete', null]] }]);
    expect(r.hoja).toBe('Inventario');
    expect(r.errores).toEqual([]);
    expect(r.filas).toEqual([{ codigo: 620, stock: 12 }, { codigo: 102, stock: 3 }, { codigo: 621, stock: 0 }]);
    expect(r.avisos[0]).toMatch(/621.*sin cantidad/);
  });
  it('suma códigos repetidos y rechaza negativos o decimales', () => {
    const r = leerStock([{ nombre: 'H', filas: [['CLAVE', 'STOCK'], [620, 2], [620, 3], [5, -1], [6, 1.5]] }]);
    expect(r.filas).toEqual([{ codigo: 620, stock: 5 }]);
    expect(r.avisos.some((a) => /620 viene repetido/.test(a))).toBe(true);
    expect(r.errores).toHaveLength(2);
  });
  it('lee SKU de CONTPAQi y la columna MÍNIMO (vacía = conserva)', () => {
    const r = leerStock([{ nombre: 'H', filas: [['SKU', 'Descripcion', 'Existencia', 'MÍNIMO'], [711, 'Aguja', 9, 4], [504, 'Drenaje', 0, null], [7, 'x', 2, -1]] }]);
    expect(r.filas).toEqual([{ codigo: 711, stock: 9, minimo: 4 }, { codigo: 504, stock: 0, minimo: null }]);
    expect(r.errores[0]).toMatch(/mínimo/);
  });
  it('avisa si no hay encabezados', () => {
    expect(leerStock([{ nombre: 'H', filas: [['a', 'b'], [1, 2]] }]).errores[0]).toMatch(/No encontré encabezados/);
  });
});
