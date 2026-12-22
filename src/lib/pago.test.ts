import { describe, expect, it } from 'vitest';
import { formasPago, validaFormas } from './pago';

describe('dos formas de pago', () => {
  const s = { forma_pago: '01 Efectivo', forma_pago_2: '03 Transferencia', monto_forma_2: 264, total: 464 };
  it('la primera forma es el resto del total', () => expect(formasPago(s)).toBe('01 Efectivo $200.00 + 03 Transferencia $264.00'));
  it('sin importe muestra solo las formas; con una sola, esa', () => {
    expect(formasPago({ ...s, monto_forma_2: null })).toBe('01 Efectivo + 03 Transferencia');
    expect(formasPago({ ...s, forma_pago_2: null, monto_forma_2: null })).toBe('01 Efectivo');
  });
  it('valida que sean distintas y que el importe quepa en el total', () => {
    const f = { forma: '01 Efectivo', forma2: '03 Transferencia', monto2: '264', dos: true };
    expect(validaFormas(f, 464)).toBeNull();
    expect(validaFormas({ ...f, monto2: '464' }, 464)).toContain('menor al total');
    expect(validaFormas({ ...f, forma2: '01 Efectivo' }, 464)).toContain('distintas');
    expect(validaFormas({ ...f, forma2: '' }, 464)).toContain('Elige las dos');
  });
});
