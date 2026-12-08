import { ZONA } from './format';

export type TipoPeriodo = 'dia' | 'semana' | 'mes' | 'personalizado';
export interface Periodo { desde: string; hasta: string }

/** Fecha de hoy (AAAA-MM-DD) en la zona de la operación, no en la del navegador. */
export function hoyMx(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

const aFecha = (iso: string) => new Date(iso + 'T12:00:00Z');
const aIso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Día = hoy; Semana = lunes a hoy; Mes = día 1 a hoy; Personalizado = las fechas que elija la persona.
 * Las fechas van completas (desde y hasta incluidos), igual que kpi_cobranza() en la base.
 */
export function periodo(tipo: TipoPeriodo, hoy: string, desde?: string, hasta?: string): Periodo {
  if (tipo === 'dia') return { desde: hoy, hasta: hoy };
  if (tipo === 'semana') {
    const d = aFecha(hoy);
    const dow = (d.getUTCDay() + 6) % 7; // lunes = 0
    d.setUTCDate(d.getUTCDate() - dow);
    return { desde: aIso(d), hasta: hoy };
  }
  if (tipo === 'mes') return { desde: hoy.slice(0, 8) + '01', hasta: hoy };
  if (!desde || !hasta) throw new Error('Elige la fecha inicial y la final.');
  if (hasta < desde) throw new Error('La fecha final no puede ser anterior a la inicial.');
  return { desde, hasta };
}
