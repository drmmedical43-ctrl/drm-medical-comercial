import { describe, expect, it } from 'vitest';
import { elegirProveedor, htmlCotizacion, revisarCoincidencia, revisarModoPrueba, REMITENTE_PRUEBA } from '../../supabase/functions/enviar-cotizacion/correo';

const base = { folio: 'COT-0007', cliente: 'Hospital <Sur>', correo: 'compras@hospital.mx', total: 1160, subtotal: 1000, iva: 160,
  productos: [{ descripcion: 'Gasa', cantidad: 10, precio: 100, importe: 1000 }] };

describe('enviar-cotizacion', () => {
  it('acepta los datos que coinciden con la base', () => {
    expect(revisarCoincidencia({ ...base, correo: ' Compras@Hospital.mx ' }, base)).toBeNull();
  });
  it('rechaza correo, total o precio cambiados', () => {
    expect(revisarCoincidencia({ ...base, correo: 'otro@x.mx' }, base)).toMatch(/correo/);
    expect(revisarCoincidencia({ ...base, total: 1 }, base)).toMatch(/total/);
    expect(revisarCoincidencia({ ...base, productos: [{ descripcion: 'Gasa', cantidad: 10, precio: 1 }] }, base)).toMatch(/precios/);
  });
  it('en modo prueba solo envía al correo permitido', () => {
    expect(revisarModoPrueba('prueba', 'compras@hospital.mx', 'yo@gmail.com')).toMatch(/solo se puede enviar a yo@gmail.com/);
    expect(revisarModoPrueba('prueba', 'YO@gmail.com', 'yo@gmail.com')).toBeNull();
    expect(revisarModoPrueba('prueba', 'yo@gmail.com', '')).toMatch(/RESEND_CORREO_PRUEBA/);
    expect(revisarModoPrueba('produccion', 'compras@hospital.mx', '')).toBeNull();
    expect(REMITENTE_PRUEBA).toContain('onboarding@resend.dev');
  });
  it('usa Gmail si están sus secretos, si no Resend', () => {
    expect(elegirProveedor(undefined, true)).toBe('gmail');
    expect(elegirProveedor('', false)).toBe('resend');
    expect(elegirProveedor('resend', true)).toBe('resend');
    expect(elegirProveedor('GMAIL', false)).toBe('gmail');
  });
  it('el correo lleva productos, cantidades, precios y total, y escapa HTML', () => {
    const h = htmlCotizacion(base);
    expect(h).toContain('COT-0007'); expect(h).toContain('Gasa'); expect(h).toContain('$1,160.00');
    expect(h).toContain('Hospital &lt;Sur&gt;'); expect(h).not.toContain('<Sur>');
  });
});
