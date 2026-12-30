import type { Renglon } from './types';

export const IVA = 0.16;
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Misma regla que la base: importe = precio × cantidad, más la paquetería; IVA 16 % sobre el subtotal (redondeo a centavos). */
export function totales(renglones: Pick<Renglon, 'cantidad' | 'precio_aplicado'>[], conIva: boolean, paqueteria = 0) {
  const subtotal = r2(renglones.reduce((s, r) => s + r2(r.precio_aplicado * r.cantidad), 0) + paqueteria);
  const iva = conIva ? r2(subtotal * IVA) : 0;
  return { subtotal, iva, total: r2(subtotal + iva) };
}

export const descuentoPct = (lista: number, aplicado: number) => (lista > 0 ? r2((1 - aplicado / lista) * 100) : 0);
