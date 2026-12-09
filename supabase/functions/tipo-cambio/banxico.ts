// Lectura del tipo de cambio FIX de Banxico (serie SF43718, API SIE). Sin dependencias: lo usa la
// Edge Function (Deno) y lo prueban las pruebas de la app (vitest).
export const SERIE_FIX = 'SF43718';
export const URL_OPORTUNO = `https://www.banxico.org.mx/SieAPIRest/service/v1/series/${SERIE_FIX}/datos/oportuno`;

export interface DatoTC { fecha: string; valor: number }

/** Convierte la respuesta de la API SIE en { fecha AAAA-MM-DD, valor }. Rechaza «N/E» y valores fuera de rango. */
export function leerRespuestaBanxico(json: unknown): DatoTC {
  // deno-lint-ignore no-explicit-any
  const datos = (json as any)?.bmx?.series?.find((s: { idSerie?: string }) => s?.idSerie === SERIE_FIX)?.datos;
  if (!Array.isArray(datos) || datos.length === 0) throw new Error('Banxico no regresó datos de la serie FIX.');
  const ultimo = datos[datos.length - 1];
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(ultimo?.fecha ?? ''));
  if (!m) throw new Error(`Fecha inesperada de Banxico: ${ultimo?.fecha}`);
  const valor = Number(String(ultimo?.dato ?? '').replace(/,/g, ''));
  if (!Number.isFinite(valor) || valor < 5 || valor > 60) throw new Error(`Valor inesperado de Banxico: ${ultimo?.dato}`);
  return { fecha: `${m[3]}-${m[2]}-${m[1]}`, valor: Math.round(valor * 10000) / 10000 };
}
