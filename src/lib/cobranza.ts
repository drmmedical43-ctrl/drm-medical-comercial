/** Cuenta tal como la entrega la vista v_cobranza_cuentas (el saldo y las alertas los calcula la base). */
export interface CuentaCobranza {
  id: number; origen: 'venta' | 'renta'; folio: string | null; solicitud_id: number | null; documento_id: number | null; renta_id: number | null;
  cliente_id: number; cliente: string; vendedor_id: string | null; vendedor: string | null;
  total: number; anticipo: number; pagado: number; saldo: number; pagos_registrados: number;
  plazo_dias: number; seccion: '30' | '60' | '90' | 'otros'; fecha_inicio: string | null; fecha_vencimiento: string | null; liquidada_en: string | null;
  estado: 'provisional' | 'liquidada' | 'sin_entrega' | 'vencida' | 'por_vencer' | 'vigente';
  alerta_por_vencer: boolean; alerta_vencida: boolean; alerta_extrema: boolean; dias_vencida: number; provisional: boolean; creado_en: string;
}
export interface PagoCobranza { id: number; cuenta_id: number; tipo: 'abono' | 'liquidacion'; monto: number; fecha: string; registrado_en: string }
export interface Restructura { id: number; cuenta_id: number; plazo_anterior: number; plazo_nuevo: number; motivo: string; hecho_en: string }

export const SECCIONES: { clave: CuentaCobranza['seccion']; texto: string }[] = [
  { clave: '30', texto: '30 días' }, { clave: '60', texto: '60 días' }, { clave: '90', texto: '90 días' }, { clave: 'otros', texto: 'Otros plazos' },
];

export const ESTADO_CUENTA: Record<CuentaCobranza['estado'], string> = {
  provisional: 'Provisional (cirugía)', liquidada: 'Liquidada', sin_entrega: 'Sin entregar', vencida: 'Vencida', por_vencer: 'Por vencer', vigente: 'Vigente',
};

/** Etiqueta de alerta más grave de una cuenta (solo lectura de lo que derivó la base). */
export function alertaPrincipal(c: CuentaCobranza): { texto: string; clase: string } | null {
  if (c.alerta_extrema) return { texto: `EXTREMA · ${c.dias_vencida} d sin ningún pago`, clase: 'vencida' };
  if (c.alerta_vencida) return { texto: `Vencida · ${c.dias_vencida} d`, clase: 'vencida' };
  if (c.alerta_por_vencer) return { texto: 'Por vencer', clase: 'por_vencer' };
  return null;
}

/** Deudores = cuentas definitivas con saldo. Ordena: EXTREMA, vencidas (más días primero), por vencer, resto. */
export function deudores(cuentas: CuentaCobranza[]): CuentaCobranza[] {
  const peso = (c: CuentaCobranza) => (c.alerta_extrema ? 0 : c.alerta_vencida ? 1 : c.alerta_por_vencer ? 2 : 3);
  return cuentas.filter((c) => !c.provisional && Number(c.saldo) > 0)
    .sort((a, b) => peso(a) - peso(b) || b.dias_vencida - a.dias_vencida || Number(b.saldo) - Number(a.saldo));
}

export const COLUMNAS_DEUDORES = ['Cliente', 'Folio', 'Vendedor', 'Sección', 'Plazo (días)', 'Total', 'Anticipo', 'Pagado', 'Saldo',
  'Inicio del plazo', 'Vencimiento', 'Días vencida', 'Estado', 'Alerta'] as const;

/** Renglones del Excel de deudores (lo que se exporta es exactamente lo que calculó la vista). */
export function filasDeudores(cuentas: CuentaCobranza[]): (string | number)[][] {
  return deudores(cuentas).map((c) => [
    c.cliente, c.folio ?? '', c.vendedor ?? '', c.seccion === 'otros' ? 'Otros plazos' : `${c.seccion} días`, c.plazo_dias,
    Number(c.total), Number(c.anticipo), Number(c.pagado), Number(c.saldo),
    c.fecha_inicio ?? 'Sin entregar', c.fecha_vencimiento ?? '', c.dias_vencida, ESTADO_CUENTA[c.estado], alertaPrincipal(c)?.texto ?? '',
  ]);
}

/** Genera y descarga el .xlsx (exceljs se carga solo al exportar). */
export async function exportarDeudores(cuentas: CuentaCobranza[], hoy: string) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DRM Medical';
  const ws = wb.addWorksheet('Deudores');
  ws.addRow([`DRM Medical · Deudores al ${hoy}`]).font = { bold: true, size: 14, color: { argb: 'FF003060' } };
  ws.addRow([]);
  const cab = ws.addRow([...COLUMNAS_DEUDORES]);
  cab.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF003060' } }; });
  const filas = filasDeudores(cuentas);
  filas.forEach((f) => {
    const r = ws.addRow(f);
    if (String(f[13]).startsWith('EXTREMA')) r.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE3E1' } }; });
  });
  const tot = ws.addRow(['TOTAL', '', '', '', '', '', '', '', filas.reduce((s, f) => s + Number(f[8]), 0)]);
  tot.font = { bold: true };
  [6, 7, 8, 9].forEach((i) => { ws.getColumn(i).numFmt = '"$"#,##0.00'; });
  ws.columns.forEach((c, i) => { c.width = [32, 12, 20, 14, 12, 14, 14, 14, 14, 16, 14, 12, 16, 28][i] ?? 14; });
  ws.views = [{ state: 'frozen', ySplit: 3 }];
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = `deudores_${hoy}.xlsx`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return filas.length;
}
