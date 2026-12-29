import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

if (!url || !key) console.error('Faltan VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY en .env.local');
if (key && /service_role|^sb_secret_/.test(key)) throw new Error('La app nunca debe usar la clave secreta (service_role).');

export const supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });

/** Traduce errores de Postgres/Supabase a un mensaje legible. Las funciones de la base ya mandan texto en español. */
export function mensajeError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e);
  if (m.includes('clientes_rfc_check')) return 'RFC inválido: revisa formato y fecha (AAMMDD).';
  if (m.includes('clientes_telefono_check')) return 'El teléfono debe tener 10 dígitos.';
  if (m.includes('clientes_contacto_check')) return 'Clínica u hospital: falta el nombre del contacto y su puesto.';
  if (m.includes('clientes_direccion_check')) return 'Falta la dirección.';
  if (m.includes('clientes_correo_check')) return 'Correo inválido.';
  if (m.includes('clientes_rfc_unico')) return 'Ya existe un cliente con ese RFC.';
  if (m.includes('coti_descuento_a_la_baja')) return 'El precio no puede ser mayor al de lista.';
  if (m.includes('Invalid login credentials')) return 'Correo o contraseña incorrectos.';
  if (m.includes('row-level security')) return 'Tu puesto no tiene permiso para esta acción.';
  if (m.includes('permission denied')) return 'Tu puesto no tiene permiso para esta acción.';
  return m;
}

/** Mensaje legible de un error al llamar una Edge Function. */
export async function errorFuncion(e: unknown, nombre: string): Promise<string> {
  const ctx = (e as { context?: Response }).context;
  if (ctx && typeof ctx.json === 'function') {
    try { const j = await ctx.json(); if (j?.error) return j.error; } catch { /* sin cuerpo */ }
  }
  const m = (e as Error).message ?? String(e);
  if (/Failed to send|not found|404/i.test(m)) return `No se pudo llamar la función ${nombre}. ¿Ya está publicada en Supabase?`;
  return m;
}
