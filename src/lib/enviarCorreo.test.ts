import { describe, expect, it } from 'vitest';
import { htmlCotizacion, revisarCoincidencia } from '../../supabase/functions/enviar-cotizacion/correo';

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
  it('la paquetería sale como renglón y no cuenta como producto', () => {
    const c = { ...base, paqueteria: 600, subtotal: 1600, iva: 256, total: 1856 };
    expect(htmlCotizacion(c)).toContain('Paquetería / envío'); expect(htmlCotizacion(c)).toContain('$600.00');
    expect(htmlCotizacion(base)).not.toContain('Paquetería');
    expect(revisarCoincidencia({ ...c, productos: base.productos }, c)).toBeNull();
  });
  it('el correo lleva productos, cantidades, precios y total, y escapa HTML', () => {
    const h = htmlCotizacion(base);
    expect(h).toContain('COT-0007'); expect(h).toContain('Gasa'); expect(h).toContain('$1,160.00');
    expect(h).toContain('Hospital &lt;Sur&gt;'); expect(h).not.toContain('<Sur>');
  });
});
