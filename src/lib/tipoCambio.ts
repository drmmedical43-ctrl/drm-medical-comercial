import { supabase } from './supabase';
import { hoyMx } from './periodos';

export interface TipoCambio { fecha: string | null; valor: number; fuente: string; es_respaldo: boolean; dias_atraso: number | null }

let pedido = false;
/** Tipo de cambio vigente (lo calcula la base). Si el oficial no es de hoy, pide una vez por sesión a la función que lo actualice. */
export async function cargarTipoCambio(): Promise<TipoCambio> {
  const leer = async () => {
    const { data, error } = await supabase.rpc('tipo_cambio_vigente');
    if (error) throw new Error(error.message);
    return (Array.isArray(data) ? data[0] : data) as TipoCambio;
  };
  let tc = await leer();
  if (!pedido && tc && tc.fecha !== hoyMx()) {
    pedido = true;
    try { await supabase.functions.invoke('tipo-cambio'); tc = await leer(); } catch { /* se queda el último dato o el respaldo */ }
  }
  return tc;
}

export const enDolares = (pesos: number, tc: Pick<TipoCambio, 'valor'>) => Math.round((pesos / tc.valor) * 100) / 100;
export const dolares = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD', currencyDisplay: 'code' }).format(n);
