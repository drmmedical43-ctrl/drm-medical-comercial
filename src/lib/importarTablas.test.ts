import { describe, expect, it } from 'vitest';
import { COLUMNAS_CARTERA, COLUMNAS_CLIENTES, fechaISO, leerTabla } from './importarTablas';

describe('importar cartera y clientes', () => {
  it('encuentra encabezados con otros nombres, acentos y mayúsculas', () => {
    const r = leerTabla([{ nombre: 'CRM', filas: [['Reporte de cobranza'], ['CLIENTE', 'No. Factura', 'Fecha de factura', 'Importe', 'Abonado', 'Días'],
      ['Hospital Sur', 'F-1', '15/10/2026', '$30,000.00', 10000, '60'], [], ['Clínica', 'F-2', new Date(Date.UTC(2026, 10, 1)), 5000, null, '']] }], COLUMNAS_CARTERA, 'cartera');
    expect(r.errores).toEqual([]);
    expect(r.filas).toEqual([
      { fila: 3, cliente: 'Hospital Sur', folio: 'F-1', fecha: '2026-10-15', total: 30000, pagado: 10000, plazo: '60' },
      { fila: 5, cliente: 'Clínica', folio: 'F-2', fecha: '2026-11-01', total: 5000, pagado: null, plazo: '' },
    ]);
  });
  it('avisa fechas y números inválidos', () => {
    const r = leerTabla([{ nombre: 'h', filas: [['Cliente', 'Folio', 'Fecha', 'Total'], ['A', '1', '31/02/2026', 'mil']] }], COLUMNAS_CARTERA, 'cartera');
    expect(r.errores.length).toBe(2);
  });
  it('sin encabezados pide la plantilla', () => {
    expect(leerTabla([{ nombre: 'h', filas: [['x', 'y']] }], COLUMNAS_CLIENTES, 'clientes').errores[0]).toMatch(/plantilla/);
  });
  it('fechas', () => {
    expect(fechaISO('2026-12-01')).toBe('2026-12-01');
    expect(fechaISO('1/2/26')).toBe('2026-02-01');
    expect(fechaISO(46000)).toBe('2025-12-09');
  });
});
