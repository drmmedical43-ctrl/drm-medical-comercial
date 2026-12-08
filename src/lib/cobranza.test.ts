import { describe, expect, it } from 'vitest';
import { periodo, hoyMx } from './periodos';
import { deudores, filasDeudores, alertaPrincipal, type CuentaCobranza } from './cobranza';

const base: CuentaCobranza = {
  id: 1, origen: 'venta', folio: 'FACT-0001', solicitud_id: 1, documento_id: 1, renta_id: null, cliente_id: 1, cliente: 'A', vendedor_id: null, vendedor: 'V',
  total: 20000, anticipo: 0, pagado: 0, saldo: 20000, pagos_registrados: 0, plazo_dias: 30, seccion: '30', fecha_inicio: '2026-10-29', fecha_vencimiento: '2026-11-28',
  liquidada_en: null, estado: 'vencida', alerta_por_vencer: false, alerta_vencida: true, alerta_extrema: true, dias_vencida: 10, provisional: false, creado_en: '',
};

describe('Periodos de KPI (Día / Semana / Mes / Personalizado)', () => {
  it('Día es hoy', () => expect(periodo('dia', '2026-12-08')).toEqual({ desde: '2026-12-08', hasta: '2026-12-08' }));
  it('Semana va del lunes a hoy (8 dic 2026 es martes → lunes 7)', () => expect(periodo('semana', '2026-12-08')).toEqual({ desde: '2026-12-07', hasta: '2026-12-08' }));
  it('Semana en domingo regresa al lunes anterior', () => expect(periodo('semana', '2026-12-13').desde).toBe('2026-12-07'));
  it('Mes va del día 1 a hoy', () => expect(periodo('mes', '2026-12-08')).toEqual({ desde: '2026-12-01', hasta: '2026-12-08' }));
  it('Personalizado respeta las fechas', () => expect(periodo('personalizado', '2026-12-08', '2026-11-01', '2026-11-30')).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' }));
  it('Personalizado con final antes del inicio se rechaza', () => expect(() => periodo('personalizado', '2026-12-08', '2026-12-05', '2026-12-01')).toThrow());
  it('Hoy se calcula en Mazatlán: 8 dic 23:30 en Mazatlán ya es 9 dic en UTC', () => expect(hoyMx(new Date('2026-12-09T06:30:00Z'))).toBe('2026-12-08'));
});

describe('Cobranza: alertas y Excel de deudores', () => {
  it('EXTREMA tiene prioridad sobre vencida', () => expect(alertaPrincipal(base)?.texto).toMatch(/^EXTREMA/));
  it('Con un abono la EXTREMA se va y queda vencida (lo decide la vista)', () =>
    expect(alertaPrincipal({ ...base, alerta_extrema: false, saldo: 15000, pagado: 5000 })?.texto).toBe('Vencida · 10 d'));
  it('Deudores excluye liquidadas y provisionales y ordena por gravedad', () => {
    const lista = [
      { ...base, id: 2, alerta_extrema: false, dias_vencida: 3, saldo: 1000 },
      { ...base, id: 3, saldo: 0, estado: 'liquidada' as const, alerta_vencida: false, alerta_extrema: false },
      { ...base, id: 4, provisional: true, estado: 'provisional' as const, alerta_vencida: false, alerta_extrema: false },
      { ...base, id: 1 },
    ];
    expect(deudores(lista).map((c) => c.id)).toEqual([1, 2]);
  });
  it('El Excel lleva el saldo de la vista y la alerta', () => {
    const f = filasDeudores([{ ...base, alerta_extrema: false, pagado: 5000, saldo: 15000 }]);
    expect(f[0][8]).toBe(15000);
    expect(f[0][13]).toBe('Vencida · 10 d');
  });
});
