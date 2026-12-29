import type { Cliente, TipoPersona } from './types';

/** RFC: 3 letras (moral) o 4 (física) + AAMMDD real + homoclave de 3. Igual que valida_rfc() en la base. */
export function validaRFC(rfc: string): boolean {
  const m = /^([A-ZÑ&]{3,4})(\d{2})(\d{2})(\d{2})([A-Z0-9]{3})$/.exec(rfc.trim().toUpperCase());
  if (!m) return false;
  const yy = +m[2], mm = +m[3], dd = +m[4];
  const anio = yy <= 49 ? 2000 + yy : 1900 + yy;
  const d = new Date(Date.UTC(anio, mm - 1, dd));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mm - 1 && d.getUTCDate() === dd;
}

export const celularValido = (t: string) => { const n = t.replace(/\D/g, '').length; return n >= 10 && n <= 13; };

export interface DatosCliente {
  /** Se guarda sin celular por ahora; se pide al cotizar o facturar. */
  sin_celular?: boolean;
  nombre: string; tipo_persona: TipoPersona | ''; telefono: string; correo: string; direccion: string; rfc: string; direccion_fiscal: string;
}

/**
 * Regla RFC 2026-12-08: el RFC solo es obligatorio para factura o financiamiento.
 * Cliente de contado: sin RFC ni dirección fiscal (se le vende con remisión). Si se captura RFC, debe ser válido.
 * RFC sin dirección fiscal se puede guardar (2026-12-29): queda como información pendiente y se exige al facturar.
 */
export function validaCliente(c: DatosCliente): string[] {
  const e: string[] = [];
  if (c.nombre.trim().length < 2) e.push('Falta el nombre.');
  if (!c.sin_celular && !celularValido(c.telefono)) e.push('El teléfono debe tener 10 dígitos.');
  if (c.direccion.trim().length < 5) e.push('Falta la dirección.');
  if (c.rfc.trim() && !validaRFC(c.rfc)) e.push('RFC inválido: revisa formato y fecha (AAMMDD).');
  if (c.rfc.trim() && c.tipo_persona) {
    const largo = c.rfc.trim().length;
    if (c.tipo_persona === 'PF' && largo !== 13) e.push('Persona física: el RFC tiene 13 caracteres.');
    if (c.tipo_persona === 'PM' && largo !== 12) e.push('Persona moral: el RFC tiene 12 caracteres.');
  }
  if (c.correo && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.correo)) e.push('Correo inválido.');
  return e;
}

/** Lo que le falta a la ficha de un cliente o prospecto. No tener RFC no cuenta: el de contado no lo necesita. */
export function infoPendiente(c: Cliente): string[] {
  const p: string[] = [];
  if (!c.telefono) p.push('celular');
  if (c.rfc && !c.direccion_fiscal) p.push('dirección fiscal');
  if (c.direccion_fiscal && !c.rfc) p.push('RFC');
  if (!c.tipo_cliente) p.push('tipo de cliente');
  if (c.direccion.startsWith('Sin dirección')) p.push('dirección de entrega');   // así entra desde la cartera importada
  return p;
}

export const puedeFacturar = (c: { rfc: string | null; direccion_fiscal: string | null }) => !!c.rfc && !!c.direccion_fiscal;
