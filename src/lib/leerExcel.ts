import type { Hoja } from './importarCatalogo';

/** Convierte un .xlsx a matrices de valores (resultado de fórmulas, texto plano). Se carga solo al importar. */
export async function leerHojas(datos: ArrayBuffer): Promise<Hoja[]> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(datos);
  return wb.worksheets.map((ws) => {
    const filas: unknown[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const vals: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => { vals[c - 1] = valor(cell.value); });
      filas[n - 1] = vals;
    });
    for (let i = 0; i < filas.length; i++) if (!filas[i]) filas[i] = [];
    return { nombre: ws.name, filas };
  });
}

function valor(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object' || v instanceof Date) return v;
  const o = v as Record<string, unknown>;
  if ('result' in o) return valor(o.result);
  if ('richText' in o && Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
  if ('text' in o) return o.text;
  if ('error' in o) return null;
  return null;
}
