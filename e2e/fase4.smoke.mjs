// Pantallas de la Fase 4 (crédito y cobranza) en Chrome real con Supabase simulado.
// La base (saldo, alertas, R2/R3/R4, monto menor) se prueba aparte en PostgreSQL: aquí se prueba lo que ve y manda cada puesto.
// Uso: PW=<ruta playwright> node e2e/fase4.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
import { readFileSync } from 'node:fs';
const ExcelJS = (await import('exceljs')).default;

const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', cobranza: '00000000-0000-0000-0000-0000000000c1', gerente_comercial: '00000000-0000-0000-0000-0000000000a1' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: rol === 'vendedor' ? 'Vendedor Uno' : rol + ' prueba', usuario: rol, rol, activo: true, creado_en: '2026-12-08' }));
const cli = (id, nombre) => ({ id, nombre, tipo_persona: 'PF', telefono: '6691000000', correo: null, direccion: 'Calle 1, Mazatlán', rfc: 'PEPJ800101AB1', direccion_fiscal: 'Calle 1', vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-08' });
const clientes = [cli(1, 'Hospital R3'), cli(2, 'Clínica Monto Menor'), cli(3, 'Clínica R2'), cli(4, 'Clínica Recorte')];
const cuenta = (o) => ({ origen: 'venta', documento_id: 1, renta_id: null, vendedor_id: U.vendedor, vendedor: 'Vendedor Uno', anticipo: 0, pagado: 0, pagos_registrados: 0,
  seccion: '30', plazo_dias: 30, liquidada_en: null, alerta_por_vencer: false, alerta_vencida: false, alerta_extrema: false, dias_vencida: 0, provisional: false, creado_en: '2026-12-08', ...o });
const cuentas = [
  cuenta({ id: 1, folio: 'FACT-0013', solicitud_id: 13, cliente_id: 1, cliente: 'Hospital R3', total: 20000, saldo: 20000, fecha_inicio: '2026-10-29', fecha_vencimiento: '2026-11-28', estado: 'vencida', alerta_vencida: true, alerta_extrema: true, dias_vencida: 10 }),
  cuenta({ id: 2, folio: 'FACT-0015', solicitud_id: 15, cliente_id: 2, cliente: 'Clínica Monto Menor', total: 30000, anticipo: 8000, saldo: 22000, pagos_registrados: 1, fecha_inicio: '2026-11-10', fecha_vencimiento: '2026-12-10', estado: 'por_vencer', alerta_por_vencer: true }),
  cuenta({ id: 3, folio: 'FACT-0012', solicitud_id: 12, cliente_id: 1, cliente: 'Hospital R3', total: 69600, saldo: 69600, plazo_dias: 90, seccion: '90', fecha_inicio: null, fecha_vencimiento: null, estado: 'sin_entrega' }),
  cuenta({ id: 4, folio: 'FACT-0009', solicitud_id: 9, cliente_id: 3, cliente: 'Clínica R2', total: 60000, anticipo: 15000, saldo: 0, pagado: 45000, plazo_dias: 60, seccion: '60', fecha_inicio: '2026-10-01', fecha_vencimiento: '2026-11-30', liquidada_en: '2026-11-20', estado: 'liquidada' }),
];
const sol = (o) => ({ tipo: 'factura', flujo: 'venta_directa', vendedor_id: U.vendedor, cotizacion_id: null, fecha: '2026-12-08', metodo_pago: 'PPD', uso_cfdi: 'G03', forma_pago: '99', con_credito: true,
  con_anticipo: false, anticipo: 0, iva: 0, fecha_procedimiento: null, notas_procedimiento: null, estado: 'pendiente', creado_en: '2026-12-08', autorizada_en: null, cancelada_motivo: null, ...o });
const sols = [
  sol({ id: 13, folio: 'FACT-0013', cliente_id: 1, subtotal: 17241.38, iva: 2758.62, total: 20000, monto_financiado: 20000 }),
  sol({ id: 15, folio: 'FACT-0015', cliente_id: 2, subtotal: 25862.07, iva: 4137.93, total: 30000, monto_financiado: 30000 }),
  sol({ id: 16, folio: 'FACT-0016', cliente_id: 3, subtotal: 25862.07, iva: 4137.93, total: 30000, anticipo: 8000, con_anticipo: true, monto_financiado: 22000 }),
  sol({ id: 17, folio: 'FACT-0017', cliente_id: 4, subtotal: 30000, iva: 4800, total: 34800, monto_financiado: 34800 }),
  sol({ id: 18, folio: 'FACT-0018', cliente_id: 3, subtotal: 51724.14, iva: 8275.86, total: 60000, anticipo: 15000, con_anticipo: true, monto_financiado: 45000 }),
];
const cr = (o) => ({ requiere_autorizacion_especial: false, saldo_abierto_al_solicitar: 0, autorizacion_especial_por: null, autorizacion_especial_en: null, autorizacion_especial_motivo: null,
  monto_aprobado: null, nivel_aprobado: null, plazo_aprobado: null, decidido_por: null, decidido_en: null, notas_para_vendedor: null, creado_en: '2026-12-08T17:00:00Z',
  aviso_importante: false, vendedor_visto_en: null, financiado_final: null, nivel_final: null, plazo_final: null, ajuste_forma: null, ajuste_en: null, ...o });
const creditos = [
  cr({ id: 13, solicitud_id: 13, cliente_id: 1, monto_financiado: 20000, nivel: 'C', plazo_dias: 30, estado: 'en_revision', requiere_autorizacion_especial: true, saldo_abierto_al_solicitar: 69600 }),
  cr({ id: 15, solicitud_id: 15, cliente_id: 2, monto_financiado: 30000, nivel: 'B', plazo_dias: 60, estado: 'aceptado_monto_menor', monto_aprobado: 22000, nivel_aprobado: 'C', plazo_aprobado: 30, decidido_en: '2026-12-08T18:00:00Z', notas_para_vendedor: 'Aprobamos $22,000: completa con anticipo o recorta', aviso_importante: true }),
  cr({ id: 16, solicitud_id: 16, cliente_id: 3, monto_financiado: 22000, nivel: 'C', plazo_dias: 30, estado: 'no_aceptado', decidido_en: '2026-12-08T18:00:00Z', notas_para_vendedor: 'Falta comprobante de domicilio reciente', aviso_importante: true }),
  cr({ id: 17, solicitud_id: 17, cliente_id: 4, monto_financiado: 34800, nivel: 'B', plazo_dias: 60, estado: 'aceptado_monto_menor', monto_aprobado: 20000, nivel_aprobado: 'C', plazo_aprobado: 30, decidido_en: '2026-12-08T18:00:00Z', notas_para_vendedor: 'Aprobamos $20,000' }),
  cr({ id: 18, solicitud_id: 18, cliente_id: 3, monto_financiado: 45000, nivel: 'B', plazo_dias: 60, estado: 'aceptado', decidido_en: '2026-12-08T18:00:00Z' }),
];
const items = { 15: [{ id: 150, solicitud_id: 15, producto_codigo: 9001, descripcion: 'Producto de prueba', cantidad: 1, precio_unitario: 25862.07, precio_origen: 'lista', precio_lista_ref: 25862.07, descuento_heredado_pct: 0, importe: 25862.07, cantidad_surtida: 0, cantidad_consumida: null, devuelta_buen_estado: 0, devuelta_danada: 0 }],
  17: [{ id: 170, solicitud_id: 17, producto_codigo: 2, descripcion: 'Trocar 5 mm', cantidad: 20, precio_unitario: 1500, precio_origen: 'lista', precio_lista_ref: 1500, descuento_heredado_pct: 0, importe: 30000, cantidad_surtida: 0, cantidad_consumida: null, devuelta_buen_estado: 0, devuelta_danada: 0 }] };
const kpi = (d, h) => ({ desde: d, hasta: h, cobrado: 20000, num_pagos: 2, anticipos: 3480, cuentas_liquidadas: 2, clientes_que_liquidaron: 2, creditos_nuevos: 9, creditos_aceptados: 8,
  creditos_no_aceptados: 1, cartera_abierta: 182540, cuentas_abiertas: 5, saldo_vencido: 20000, por_vencer: 1, vencidas: 1, extremas: 1, en_revision: 1 });

const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
let rpcs = [];
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mazatlan', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function sesion(page, rol) {
  const uid = U[rol];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/storage/v1/**', (r) => r.fulfill({ status: 403, json: { message: 'sin acceso' } }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    const p = (k) => u.searchParams.get(k);
    if (req.method() === 'HEAD') return r.fulfill({ status: 200, headers: { 'content-range': `0-0/${creditos.filter((c) => c.estado === 'en_revision').length}` }, body: '' });
    if (u.pathname.includes('/rpc/')) {
      const body = req.postDataJSON(); rpcs.push({ fn: t, body });
      if (t === 'kpi_cobranza') return r.fulfill({ json: kpi(body.p_desde, body.p_hasta) });
      if (t === 'historial_credito_cliente') return r.fulfill({ json: { liquidadas: 0, a_tiempo: 0, tarde: 0, dias_promedio: null, monto_liquidado: 0, abiertas: 1, saldo_abierto: 69600, vencidas: 0, saldo_vencido: 0, recomendacion: 'precaucion', saldo_a_favor: 0 } });
      if (t === 'papeleria_estado') return r.fulfill({ json: [{ tipo_persona: 'PF', faltantes: [], completa: true }] });
      return r.fulfill({ json: null });
    }
    const filtraId = (arr, campo = 'id') => { const v = p(campo); if (!v) return arr; if (v.startsWith('eq.')) return arr.filter((x) => String(x[campo]) === v.slice(3)); if (v.startsWith('in.')) { const ids = v.slice(4, -1).split(','); return arr.filter((x) => ids.includes(String(x[campo]))); } return arr; };
    if (t === 'perfiles') return send(p('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'clientes') return send(filtraId(clientes));
    if (t === 'v_saldos_favor') return send([{ id: 1, cliente_id: 1, cliente: 'Hospital R3', folio: 'FACT-0020', monto: 2520, aplicado: 0, devuelto: 0, disponible: 2520, creado_en: '2026-12-08T18:00:00Z' }]);
    if (t === 'v_cobranza_cuentas') return send(rol === 'vendedor' ? [] : filtraId(cuentas));
    if (t === 'cobranza_pagos' || t === 'cobranza_restructuras') return send([]);
    if (t === 'creditos') {
      let x = creditos;
      if (rol === 'vendedor') x = x.filter((c) => sols.find((s) => s.id === c.solicitud_id)?.vendedor_id === uid);
      if (p('estado')) x = x.filter((c) => `eq.${c.estado}` === p('estado'));
      return send(filtraId(x, 'solicitud_id').filter((c) => !p('id') || filtraId([c]).length));
    }
    if (t === 'solicitudes') {
      let x = filtraId(sols);
      for (const k of ['estado', 'vendedor_id']) if (p(k)) x = x.filter((sv) => `eq.${sv[k]}` === p(k));
      if (p('cancelada_motivo')) x = x.filter((sv) => (sv.cancelada_motivo ?? '').startsWith(p('cancelada_motivo').slice(5, -1)));
      return send(x);
    }
    if (t === 'solicitud_items') { const v = p('solicitud_id'); return send(v ? items[v.slice(3)] ?? [] : []); }
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// ---------- Cobranza: cuentas seccionadas, alertas, pago, restructura y Excel de deudores ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await sesion(page, 'cobranza');
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Cobranza' }).waitFor();
  ok(page.url().endsWith('/cobranza'), 'Cobranza abre en su pantalla de trabajo (Cobranza)');
  await page.getByText(/FACT-0013/).first().waitFor();
  ok(await page.getByText('1 cuenta(s) EXTREMA', { exact: false }).count() === 1, 'Aviso de cuentas EXTREMA arriba de la lista');
  ok(await page.getByRole('cell', { name: /FACT-0013/ }).count() === 1 && await page.getByRole('cell', { name: /FACT-0012/ }).count() === 0, 'Sección 30 días muestra solo sus cuentas (la de 90 va en su sección)');
  ok(await page.getByText('EXTREMA · 10 d sin ningún pago').count() === 1, 'La alerta EXTREMA se muestra tal como la derivó la vista');
  await page.screenshot({ path: `${OUT}/10_cobranza_cuentas_30_dias.png`, fullPage: true });
  await page.getByRole('button', { name: /90 días/ }).click();
  ok(await page.getByRole('cell', { name: /FACT-0012/ }).count() === 1, 'Sección 90 días muestra la cuenta de $69,600');
  await page.getByRole('button', { name: /^30 días/ }).click();

  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ Excel de deudores' }).click()]);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(readFileSync(await dl.path()));
  const ws = wb.getWorksheet('Deudores');
  const filas = []; ws.eachRow((r, n) => { if (n > 3) filas.push(r.values.slice(1)); });
  ok(dl.suggestedFilename() === `deudores_${hoy}.xlsx`, `Excel de deudores se descarga como deudores_${hoy}.xlsx`);
  ok(filas.length === 4 && filas[0][1] === 'FACT-0013' && filas[0][13].startsWith('EXTREMA') && filas.every((f) => f[1] !== 'FACT-0009'),
    'Excel: 3 deudores (EXTREMA primero) + renglón TOTAL; la cuenta liquidada no aparece');
  ok(filas[3][0] === 'TOTAL' && filas[3][8] === 111600, 'Excel: total de saldos $20,000 + $22,000 + $69,600 = $111,600');

  await page.getByRole('cell', { name: /FACT-0013/ }).click();
  await page.getByText('Registrar pago').waitFor();
  const wa = await page.getByRole('link', { name: 'Recordar por WhatsApp' }).getAttribute('href');
  ok(wa?.startsWith('https://wa.me/526691000000?text=') && decodeURIComponent(wa.split('text=')[1]).includes('FACT-0013 tiene un saldo de $20,000.00, vencido desde el'),
    'Fase 7: «Recordar por WhatsApp» abre el chat del cliente con su saldo y vencimiento');
  ok(await page.getByRole('link', { name: 'Recordar por correo' }).count() === 0, 'Fase 7: sin correo registrado no ofrece «Recordar por correo»');
  await page.getByLabel('Monto del pago').fill('5000');
  await page.getByRole('button', { name: 'Registrar', exact: true }).click(); await page.waitForTimeout(300);
  const pago = rpcs.find((x) => x.fn === 'registrar_pago');
  ok(pago && pago.body.p_tipo === 'abono' && pago.body.p_monto === 5000 && pago.body.p_cuenta_id === 1, 'Abono de $5,000: la app manda cuenta, tipo y monto (el saldo lo recalcula la vista)');
  await page.getByRole('button', { name: 'Liquidación' }).click();
  ok(await page.getByLabel('Monto del pago').inputValue() === '20000' && await page.getByLabel('Monto del pago').getAttribute('readonly') !== null, 'Liquidación: el monto es el saldo exacto y no se edita');
  await page.getByLabel('Plazo nuevo').selectOption('90');
  await page.getByPlaceholder('Motivo (obligatorio)').fill('Cliente pidió más tiempo');
  await page.getByRole('button', { name: 'Restructurar plazo' }).click(); await page.waitForTimeout(300);
  const re = rpcs.find((x) => x.fn === 'restructurar_plazo');
  ok(re && re.body.p_plazo_nuevo === 90 && re.body.p_motivo === 'Cliente pidió más tiempo', 'Restructurar plazo 30 → 90 con motivo');
  await page.screenshot({ path: `${OUT}/11_cobranza_detalle_cuenta.png`, fullPage: true });
  await page.keyboard.press('Escape');
  await page.close();
}

// ---------- Cobranza: «Créditos nuevos» con R3, historial y monto menor ----------
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'cobranza');
  await page.goto(BASE + '/cobranza');
  await page.getByRole('button', { name: /Créditos nuevos/ }).click();
  await page.getByText('FACT-0013').first().waitFor();
  ok(await page.getByText(/Requiere autorización especial · abierto \$69,600/).count() === 1, 'R3: el crédito nuevo muestra «requiere autorización especial» con el saldo abierto de $69,600');
  await page.getByText('FACT-0013').first().click();
  await page.getByText('Historial (solo cuentas liquidadas)').waitFor();
  ok(await page.getByText('Precaución', { exact: true }).count() === 1, 'Historial: $69,600 abierto sin liquidar → recomendación «Precaución»');
  ok(await page.getByRole('button', { name: 'Aceptar', exact: true }).isDisabled(), 'R3: «Aceptar» bloqueado hasta dar la autorización especial');
  await page.getByPlaceholder('Motivo de la autorización especial (obligatorio)').fill('Cliente con 5 años de pagos puntuales');
  await page.getByRole('button', { name: 'Dar autorización especial' }).click(); await page.waitForTimeout(300);
  const ae = rpcs.find((x) => x.fn === 'autorizar_especial');
  ok(ae && ae.body.p_credito === 13 && ae.body.p_motivo.startsWith('Cliente con 5 años'), 'R3: Cobranza da la autorización especial con motivo');
  await page.getByLabel('Monto aprobado').fill('15000');
  await page.getByPlaceholder(/Nota para el vendedor/).fill('Aprobamos $15,000');
  await page.screenshot({ path: `${OUT}/12_cobranza_creditos_nuevos_r3.png`, fullPage: true });
  await page.close();
}

// ---------- Saldo a favor: el cliente decide, Cobranza autoriza ----------
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'cobranza');
  await page.goto(BASE + '/cobranza');
  await page.getByRole('button', { name: 'Saldos a favor' }).click();
  await page.getByRole('button', { name: 'Usar' }).click();
  await page.getByLabel('Cuenta a la que se aplica').selectOption({ label: 'FACT-0013 · saldo $20,000.00' });
  await page.getByLabel('Monto a usar').fill('1000');
  ok(await page.getByRole('button', { name: 'Autorizar' }).isDisabled(), 'Saldo a favor: sin anotar la decisión del cliente no se puede autorizar');
  await page.getByPlaceholder('Qué decidió el cliente (obligatorio)').fill('El cliente pidió aplicarlo a su factura');
  await page.screenshot({ path: `${OUT}/15_cobranza_saldo_a_favor.png`, fullPage: true });
  await page.getByRole('button', { name: 'Autorizar' }).click(); await page.waitForTimeout(300);
  const us = rpcs.find((x) => x.fn === 'usar_saldo_favor');
  ok(us && us.body.p_tipo === 'aplicacion' && us.body.p_monto === 1000 && us.body.p_cuenta === 1 && us.body.p_decision_cliente.startsWith('El cliente'), 'Saldo a favor: Cobranza aplica $1,000 a una cuenta del mismo cliente con la decisión del cliente');
  await page.close();
}

// ---------- Gerente comercial: ve, pero no decide ni restructura ----------
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'gerente_comercial');
  await page.goto(BASE + '/cobranza');
  await page.getByRole('button', { name: /Créditos nuevos/ }).click();
  await page.getByText('FACT-0013').first().click();
  await page.getByText('Solo Cobranza o Director deciden créditos y dan la autorización especial.').waitFor();
  ok(await page.getByRole('button', { name: 'Aceptar', exact: true }).count() === 0 && await page.getByRole('button', { name: 'Dar autorización especial' }).count() === 0, 'gerente_comercial no ve botones para decidir ni para R3');
  await page.getByRole('button', { name: 'Saldos a favor' }).click();
  await page.getByText('FACT-0020').waitFor();
  ok(await page.getByRole('button', { name: 'Usar' }).count() === 0, 'gerente_comercial ve los saldos a favor pero no autoriza su uso');
  await page.getByRole('button', { name: 'Cuentas' }).click();
  await page.getByRole('cell', { name: /FACT-0013/ }).click();
  await page.getByText('Registrar pago').waitFor();
  ok(await page.getByRole('button', { name: 'Restructurar plazo' }).count() === 0 && await page.getByText('«Restructurar plazo» es solo para Cobranza o Director.').count() === 1, 'gerente_comercial no puede restructurar');
  await page.close();
}

// ---------- KPI con Día / Semana / Mes / Personalizado ----------
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'cobranza');
  await page.goto(BASE + '/cobranza');
  await page.getByRole('button', { name: 'KPI' }).click();
  await page.getByText('Clientes que liquidaron', { exact: true }).waitFor();
  const k = () => rpcs.filter((x) => x.fn === 'kpi_cobranza').at(-1).body;
  ok(k().p_desde === hoy && k().p_hasta === hoy, `KPI Día: ${hoy} a ${hoy}`);
  await page.getByRole('button', { name: 'Semana' }).click(); await page.waitForTimeout(300);
  const d = new Date(hoy + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  ok(k().p_desde === d.toISOString().slice(0, 10) && k().p_hasta === hoy, 'KPI Semana: del lunes a hoy');
  await page.getByRole('button', { name: 'Mes' }).click(); await page.waitForTimeout(300);
  ok(k().p_desde === hoy.slice(0, 8) + '01', 'KPI Mes: del día 1 a hoy');
  await page.getByRole('button', { name: 'Personalizado' }).click();
  await page.getByLabel('Desde').fill('2026-11-01'); await page.getByLabel('Hasta').fill('2026-11-30'); await page.waitForTimeout(400);
  ok(k().p_desde === '2026-11-01' && k().p_hasta === '2026-11-30', 'KPI Personalizado: 1 al 30 de noviembre');
  await page.screenshot({ path: `${OUT}/13_cobranza_kpi.png`, fullPage: true });
  await page.close();
}

// ---------- Vendedor: «Flujo de trabajo» y cubrir el monto menor (celular) ----------
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/flujo');
  await page.getByRole('heading', { name: 'Flujo de trabajo' }).waitFor();
  await page.getByText('FACT-0015').waitFor();
  ok(await page.getByText('FACT-0013').count() === 1 && await page.getByText('FACT-0016').count() === 1 && await page.getByText('FACT-0018').count() === 0,
    'Flujo de trabajo: en revisión, no aceptado y monto menor sí; el «aceptado» sin aviso no aparece');
  ok(await page.getByText('📝 Falta comprobante de domicilio reciente').count() === 1, 'La nota de Cobranza llega al vendedor');
  const tarjeta = page.locator('.tarjeta', { hasText: 'FACT-0015' }).first();
  await tarjeta.getByLabel('Anticipo nuevo').fill('5000');
  ok(await tarjeta.getByText(/aún pasa del aprobado por \$3,000/).count() === 1 && await tarjeta.getByRole('button', { name: 'Cubrir diferencia' }).isDisabled(), 'Monto menor: $5,000 de anticipo no alcanza (faltan $3,000)');
  await tarjeta.getByLabel('Anticipo nuevo').fill('8000');
  await tarjeta.getByPlaceholder(/Motivo/).fill('El cliente da $8,000 de anticipo');
  ok(await tarjeta.getByText(/nivel C, 30 días/).count() === 1, 'Con $8,000: financiado $22,000 → nivel C, 30 días');
  await page.screenshot({ path: `${OUT}/14_vendedor_flujo_monto_menor_celular.png`, fullPage: true });
  await tarjeta.getByRole('button', { name: 'Cubrir diferencia' }).click(); await page.waitForTimeout(300);
  const cu = rpcs.find((x) => x.fn === 'cubrir_monto_menor');
  ok(cu && cu.body.p_solicitud === 15 && cu.body.p_anticipo === 8000 && cu.body.p_cantidades === null, 'Monto menor: la app manda el anticipo nuevo; la base valida');
  rpcs = [];
  const t2 = page.locator('.tarjeta', { hasText: 'FACT-0017' }).first();
  await t2.getByRole('button', { name: 'Recortar pedido' }).click();
  await t2.getByLabel('Cantidad 2').fill('12');
  ok(await t2.getByText(/aún pasa del aprobado por \$880/).count() === 1, 'Recorte a 12 piezas: aún pasa por $880');
  await t2.getByLabel('Cantidad 2').fill('11');
  await t2.getByPlaceholder(/Motivo/).fill('Sin anticipo: se recorta');
  await t2.getByRole('button', { name: 'Cubrir diferencia' }).click(); await page.waitForTimeout(300);
  const rc = rpcs.find((x) => x.fn === 'cubrir_monto_menor');
  ok(rc && rc.body.p_anticipo === null && rc.body.p_cantidades[0].cantidad === 11 && !('precio_unitario' in rc.body.p_cantidades[0]), 'Recorte a 11 piezas: manda solo cantidades (precio congelado)');
  const t3 = page.locator('.tarjeta', { hasText: 'FACT-0016' }).first();
  await t3.getByRole('button', { name: 'Enterado' }).click(); await page.waitForTimeout(300);
  ok(rpcs.some((x) => x.fn === 'marcar_aviso_credito_visto' && x.body.p_credito === 16), '«Enterado» marca el aviso como visto');
  await page.getByRole('button', { name: '☰ Menú' }).click();
  ok(await page.getByRole('link', { name: /Cobranza/ }).count() === 0 && await page.getByRole('link', { name: /Flujo de trabajo/ }).count() === 1, 'El vendedor no tiene Cobranza en su menú');
  await page.close();
}

await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length} de ${resultados.length} casos de pantalla pasan`);
