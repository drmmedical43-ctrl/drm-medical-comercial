import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compararCatalogo, leerCatalogo } from './importarCatalogo';
import { leerHojas } from './leerExcel';
import { descuentoPct, totales } from './calculos';
import { validaCliente, validaRFC, infoPendiente } from './rfc';

// El Excel real NO se guarda en el repositorio (trae costos). Ruta por variable de entorno.
const EXCEL = process.env.DRM_EXCEL ?? '';

const HAY_EXCEL = !!EXCEL && existsSync(EXCEL);
describe.skipIf(!HAY_EXCEL)('Importación del Excel real de DRM', async () => {
  if (!HAY_EXCEL) return;   // vitest evalúa el cuerpo aunque se salte: sin Excel no se lee nada
  const buf = readFileSync(EXCEL);
  const hojas = await leerHojas(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  const r = leerCatalogo(hojas);
  const p = (c: number) => r.filas.find((f) => f.codigo === c);
  if (process.env.DRM_JSON) writeFileSync(process.env.DRM_JSON, JSON.stringify(r.filas));

  it('lee las hojas Datos y ARTICULOS sin errores: 177 artículos', () => {
    expect(r.errores).toEqual([]);
    expect(r.filas.length).toBe(177);
  });
  it('código 102 = $950 (nunca $1,300 del ejemplo)', () => expect(p(102)?.precio_lista).toBe(950));
  it('código 2 = $1,500 (nunca $4,200 del ejemplo)', () => expect(p(2)?.precio_lista).toBe(1500));
  it('código 176 = $59.28 y código 620 = $400', () => { expect(p(176)?.precio_lista).toBe(59.28); expect(p(620)?.precio_lista).toBe(400); });
  it('avisa los artículos con precio $0 (621 y 1000)', () => {
    expect(r.avisos.filter((a) => a.includes('precio $0')).length).toBe(2);
  });
  it('la vista previa marca nuevos / cambios contra el catálogo actual', () => {
    const c = compararCatalogo(r.filas, [{ codigo: 102, nombre: p(102)!.nombre, precio_lista: 1300, descuento_distribuidores_pct: p(102)!.descuento_pct, venta_usd_ref: p(102)!.venta_usd_ref }], null);
    expect(c.find((x) => x.codigo === 102)).toMatchObject({ estado: 'cambia', precio_anterior: 1300, cambios: ['precio'] });
    expect(c.filter((x) => x.estado === 'nuevo').length).toBe(176);
  });
  it('si la app ya tiene precio para el 621 y el Excel trae $0, se conserva el de la app', () => {
    const c = compararCatalogo(r.filas, [{ codigo: 621, nombre: p(621)!.nombre, precio_lista: 12500, descuento_distribuidores_pct: p(621)!.descuento_pct, venta_usd_ref: p(621)!.venta_usd_ref }], null);
    expect(c.find((x) => x.codigo === 621)).toMatchObject({ estado: 'igual', precio_lista: 12500 });
  });
});

describe('Lectura del catálogo (reglas)', () => {
  const hojas = (datos: unknown[][], art: unknown[][]) => [
    { nombre: 'Datos (no mover)', filas: [[null, 'CODIGO', 'PRODUCTO', 'COSTO UNITARIO', 'VENTA PESO MEX'], ...datos] },
    { nombre: 'ARTICULOS', filas: [['CODIGO', 'PRODUCTO', 'VENTA PESO MEX'], ...art] },
    { nombre: 'SOL. FACTURA', filas: [['CODIGO', 'PRODUCTO', 'VENTA PESO MEX'], [102, 'x', 1300]] },
  ];
  it('ignora las hojas de ejemplo (SOL. FACTURA con $1,300)', () => {
    const r = leerCatalogo(hojas([[null, 102, 'Grapa', 500, 950]], [[102, 'Grapa', 950]]));
    expect(r.filas).toEqual([{ codigo: 102, nombre: 'Grapa', precio_lista: 950, venta_usd_ref: null, descuento_pct: null, costo: 500 }]);
  });
  it('bloquea si el precio no coincide entre Datos y ARTICULOS', () => {
    const r = leerCatalogo(hojas([[null, 102, 'Grapa', 500, 950]], [[102, 'Grapa', 1300]]));
    expect(r.errores[0]).toContain('precio distinto');
  });
  it('exige ambas hojas', () => expect(leerCatalogo([{ nombre: 'ARTICULOS', filas: [] }]).errores[0]).toContain('Datos'));
});

describe('Cálculos de cotización (iguales a la base)', () => {
  it('código 176: $59.28 + IVA $9.48 = $68.76', () => expect(totales([{ cantidad: 1, precio_aplicado: 59.28 }], true)).toEqual({ subtotal: 59.28, iva: 9.48, total: 68.76 }));
  it('3 × 620 ($400) + 2 × 210 ($1,500) = $4,200 sin IVA', () =>
    expect(totales([{ cantidad: 3, precio_aplicado: 400 }, { cantidad: 2, precio_aplicado: 1500 }], false).total).toBe(4200));
  it('2 × 620 a $360: $720 + $115.20 = $835.20; descuento 10 %', () => {
    expect(totales([{ cantidad: 2, precio_aplicado: 360 }], true)).toEqual({ subtotal: 720, iva: 115.2, total: 835.2 });
    expect(descuentoPct(400, 360)).toBe(10);
  });
});

describe('Cliente y RFC (regla 2026-12-08)', () => {
  const base = { nombre: 'Clínica', tipo_persona: '' as const, telefono: '6691234567', correo: '', direccion: 'Calle 1 #100', rfc: '', direccion_fiscal: '' };
  it('cliente de contado sin RFC ni dirección fiscal es válido', () => expect(validaCliente(base)).toEqual([]));
  it('si captura RFC, debe ser válido', () => expect(validaCliente({ ...base, rfc: 'XXX991399AB1', direccion_fiscal: 'Calle 1' })).toContain('RFC inválido: revisa formato y fecha (AAMMDD).'));
  it('RFC sin dirección fiscal se guarda y queda pendiente', () => {
    expect(validaCliente({ ...base, rfc: 'PEPJ800101AB1' })).toEqual([]);
    const c = { ...base, id: 1, tipo_persona: null, correo: null, rfc: 'PEPJ800101AB1', direccion_fiscal: null, vendedor_id: null, activo: true, creado_en: '', tipo_cliente: 'persona' as const };
    expect(infoPendiente(c)).toEqual(['dirección fiscal']);
    expect(infoPendiente({ ...c, rfc: null })).toEqual([]);
    expect(infoPendiente({ ...c, rfc: null, telefono: null, tipo_cliente: null })).toEqual(['celular', 'tipo de cliente']);
  });
  it('RFC válido de PF', () => expect(validaRFC('PEPJ800101AB1')).toBe(true));
});
