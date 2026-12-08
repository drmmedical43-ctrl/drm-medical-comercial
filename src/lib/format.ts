const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 });
export const pesos = (n: number | null | undefined) => mxn.format(Number(n ?? 0));
export const pct = (n: number | null | undefined, dec = 2) => `${Number(n ?? 0).toFixed(dec)}%`;

/** Zona horaria de la operación (pendiente de confirmar con DRM; igual que hoy_mx() en la base). */
export const ZONA = 'America/Mazatlan';
export const fecha = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('es-MX', { timeZone: ZONA, day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const ESTADO_COT: Record<string, string> = { en_espera: 'En espera', confirmada: 'Confirmada', cancelada: 'Cancelada' };
export const ROL_TXT: Record<string, string> = {
  vendedor: 'Vendedor', gerente_comercial: 'Gerente comercial', director: 'Director', almacen: 'Almacén', entrega: 'Entrega', cobranza: 'Cobranza',
};
export const DOC_TXT: Record<string, string> = {
  ine_frente: 'INE (frente)', ine_reverso: 'INE (reverso)', constancia_fiscal: 'Constancia de situación fiscal',
  comprobante_domicilio: 'Comprobante de domicilio', acta_constitutiva: 'Acta constitutiva', tipo_persona: 'Tipo de persona (PF/PM)',
};
