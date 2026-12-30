import { describe, expect, it } from 'vitest';
import { enlaceCorreo, enlaceWhatsApp } from './compartir';
import { armarPdf, repartirHojas } from './pdf';
import { fechaLarga } from './format';
import { enDolares } from './tipoCambio';
import { leerRespuestaBanxico } from '../../supabase/functions/tipo-cambio/banxico';

describe('Compartir por WhatsApp y correo', () => {
  it('WhatsApp: antepone 52 a un teléfono de 10 dígitos y codifica el texto', () => {
    expect(enlaceWhatsApp('667 123 4567', 'Cotización COT-0001 por $835.20')).toBe('https://wa.me/526671234567?text=Cotizaci%C3%B3n%20COT-0001%20por%20%24835.20');
  });
  it('WhatsApp: si ya trae lada de país, no la duplica', () => {
    expect(enlaceWhatsApp('+52 1 667 123 4567', 'x')).toBe('https://wa.me/5216671234567?text=x');
  });
  it('Correo: mailto con asunto y cuerpo codificados', () => {
    expect(enlaceCorreo('compras@hospital.mx', 'Saldo FACT-0002', 'Saldo de $1,500.00')).toBe('mailto:compras@hospital.mx?subject=Saldo%20FACT-0002&body=Saldo%20de%20%241%2C500.00');
  });
});

describe('Tipo de cambio', () => {
  it('Lee el FIX de Banxico (fecha dd/mm/aaaa → aaaa-mm-dd)', () => {
    const r = leerRespuestaBanxico({ bmx: { series: [{ idSerie: 'SF43718', titulo: 'FIX', datos: [{ fecha: '08/12/2026', dato: '18.2345' }] }] } });
    expect(r).toEqual({ fecha: '2026-12-08', valor: 18.2345 });
  });
  it('Rechaza «N/E» y respuestas sin datos', () => {
    expect(() => leerRespuestaBanxico({ bmx: { series: [{ idSerie: 'SF43718', datos: [{ fecha: '08/12/2026', dato: 'N/E' }] }] } })).toThrow();
    expect(() => leerRespuestaBanxico({ bmx: { series: [] } })).toThrow();
  });
  it('Precio en dólares de referencia: código 102 ($950) con el respaldo 17.34 = 54.79 USD', () => {
    expect(enDolares(950, { valor: 17.34 })).toBe(54.79);
  });
});

describe('Cotización en hojas carta', () => {
  it('Si cabe, es una sola hoja', () => expect(repartirHojas([10, 20], 30, 100, 80)).toEqual([[0, 30]]));
  it('Corta entre filas, nunca a la mitad', () => expect(repartirHojas([40, 90, 130, 160], 200, 100, 80)).toEqual([[0, 90], [90, 160], [160, 200]]));
  it('Fecha con el mes completo', () => expect(fechaLarga('2026-12-09')).toBe('9 de diciembre de 2026'));
  it('El PDF lleva una página por hoja', async () => {
    const p = { jpeg: new Uint8Array([1, 2]), anchoPx: 1, altoPx: 1 };
    const t = await armarPdf([p, p], { anchoPag: 612, altoPag: 792, margen: 0 }).text();
    expect(t).toContain('/Count 2'); expect(t).toContain('/Kids [3 0 R 6 0 R]'); expect(t).toContain('0 9\n');
  });
});
