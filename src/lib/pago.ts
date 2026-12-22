import { pesos } from './format';
import type { Solicitud } from './types';

export interface Formas { forma: string; forma2: string; monto2: string; dos: boolean }

/** «01 Efectivo $200.00 + 03 Transferencia $264.00»: se guarda el importe de la segunda; la primera es el resto del total. */
export function formasPago(s: Pick<Solicitud, 'forma_pago' | 'forma_pago_2' | 'monto_forma_2' | 'total'>): string | null {
  if (!s.forma_pago_2) return s.forma_pago;
  const m2 = Number(s.monto_forma_2) || 0;
  const resto = Math.round((Number(s.total) - m2) * 100) / 100;
  return m2 > 0 && resto > 0 ? `${s.forma_pago} ${pesos(resto)} + ${s.forma_pago_2} ${pesos(m2)}` : `${s.forma_pago} + ${s.forma_pago_2}`;
}

/** Mensaje de error antes de guardar (la base vuelve a validar). total = null: no se reparte por importe. */
export function validaFormas(f: Formas, total: number | null): string | null {
  if (!f.dos) return null;
  if (!f.forma.trim() || !f.forma2.trim()) return 'Elige las dos formas de pago o quita la segunda.';
  if (f.forma.trim() === f.forma2.trim()) return 'Las dos formas de pago deben ser distintas.';
  if (total !== null && f.monto2 !== '' && !(Number(f.monto2) > 0 && Number(f.monto2) < total)) return `El importe de la segunda forma de pago debe ser mayor a $0 y menor al total (${pesos(total)}).`;
  return null;
}
