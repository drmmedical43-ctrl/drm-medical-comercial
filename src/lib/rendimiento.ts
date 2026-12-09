export interface PuntoSerie { fecha: string; ventas: number; documentos: number }
export interface DatosRendimiento {
  desde: string; hasta: string; vendedor_id: string | null; general: boolean; agrupado: 'dia' | 'mes';
  ventas: number; ventas_sin_iva: number; documentos: number; facturas: number; facturas_a8: number; remisiones: number; ticket_promedio: number;
  cotizaciones: number; cotizaciones_confirmadas: number; cotizaciones_en_espera: number; cotizaciones_canceladas: number; monto_cotizado: number; conversion_pct: number;
  solicitudes: number; cirugias: number; con_credito: number; clientes_nuevos: number; cobrado: number; clientes_que_liquidaron: number;
  cartera_abierta: number; cartera_vencida: number; serie: PuntoSerie[];
  top_productos: { codigo: number; nombre: string; cantidad: number; importe: number }[];
  por_vendedor: { vendedor_id: string; nombre: string; ventas: number; documentos: number; cotizaciones: number; confirmadas: number }[] | null;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** «8 dic» por día, «dic 2026» por mes (sin pasar por la zona horaria del navegador). */
export function etiquetaSerie(iso: string, agrupado: 'dia' | 'mes'): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return agrupado === 'mes' ? `${MESES[m - 1]} ${a}` : `${d} ${MESES[m - 1]}`;
}

/** Eje de la gráfica: $950, $12.5 mil, $1.2 M. */
export function pesosCortos(n: number): string {
  const v = Number(n);
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')} M`;
  if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(1).replace(/\.0$/, '')} mil`;
  return `$${v.toFixed(0)}`;
}
