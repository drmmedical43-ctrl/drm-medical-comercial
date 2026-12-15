/**
 * Lectura de existencias desde un Excel de almacén. Busca en cada hoja un renglón de encabezados con una columna
 * de código (CÓDIGO / CLAVE / COD) y una de cantidad (EXISTENCIA / STOCK / CANTIDAD / INVENTARIO / PIEZAS).
 * Columna opcional MÍNIMO (stock mínimo): si viene, se pone; vacía = el producto conserva el suyo.
 * Usa la primera hoja que los tenga. Códigos repetidos se suman (con aviso).
 */
import type { Hoja } from './importarCatalogo';

export interface FilaStock { codigo: number; stock: number; minimo?: number | null }
export interface LecturaStock { filas: FilaStock[]; errores: string[]; avisos: string[]; hoja: string | null }

const txt = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const RE_COD = /^(c[oó]d(igo)?\.?|clave|sku)$/i;
const RE_MIN = /^((stock )?m[ií]n(imo)?\.?( de stock)?)$/i;
const RE_CANT = /^(existencias?|stock|cantidad|inventario|piezas|exist\.?)$/i;

export function leerStock(hojas: Hoja[]): LecturaStock {
  const errores: string[] = []; const avisos: string[] = [];
  for (const h of hojas) {
    const iCab = h.filas.findIndex((r) => r.some((c) => RE_COD.test(txt(c))) && r.some((c) => RE_CANT.test(txt(c))));
    if (iCab < 0) continue;
    const cab = h.filas[iCab].map(txt);
    const iCod = cab.findIndex((c) => RE_COD.test(c)); const iCant = cab.findIndex((c) => RE_CANT.test(c));
    const iMin = cab.findIndex((c) => RE_MIN.test(c));
    const suma = new Map<number, number>(); const minimos = new Map<number, number>();
    h.filas.slice(iCab + 1).forEach((r, k) => {
      const renglon = iCab + k + 2;
      const cod = num(r[iCod]); const cant = num(r[iCant]);
      if (cod === null && (r[iCant] === null || r[iCant] === undefined || txt(r[iCant]) === '')) return;   // renglón vacío
      if (cod === null || !Number.isInteger(cod)) { errores.push(`Renglón ${renglon}: código inválido («${txt(r[iCod])}»).`); return; }
      if (cant === null) { avisos.push(`Código ${cod} (renglón ${renglon}) sin cantidad: se toma como 0.`); }
      const c = cant ?? 0;
      if (c < 0 || !Number.isInteger(c)) { errores.push(`Código ${cod} (renglón ${renglon}): la existencia debe ser un entero de 0 o más («${txt(r[iCant])}»).`); return; }
      if (iMin >= 0) {
        const m = num(r[iMin]);
        if (m !== null && (m < 0 || !Number.isInteger(m))) { errores.push(`Código ${cod} (renglón ${renglon}): el mínimo debe ser un entero de 0 o más («${txt(r[iMin])}»).`); return; }
        if (m !== null) minimos.set(cod, m);
      }
      if (suma.has(cod)) avisos.push(`El código ${cod} viene repetido: se suman las cantidades.`);
      suma.set(cod, (suma.get(cod) ?? 0) + c);
    });
    if (!suma.size && !errores.length) errores.push(`La hoja «${h.nombre}» no trae renglones con código y existencia.`);
    return { filas: [...suma].map(([codigo, stock]) => (iMin >= 0 ? { codigo, stock, minimo: minimos.get(codigo) ?? null } : { codigo, stock })), errores, avisos, hoja: h.nombre };
  }
  return { filas: [], errores: ['No encontré encabezados de código y existencia (por ejemplo «CÓDIGO» y «EXISTENCIA»).'], avisos, hoja: null };
}
