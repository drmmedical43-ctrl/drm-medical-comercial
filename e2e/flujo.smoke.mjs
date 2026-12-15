// Flujo de trabajo (vendedora, cobranza, gerente), pedidos de contado con 1 semana y prospectos, en Chrome real con Supabase simulado.
// Uso: PW=<ruta playwright> node e2e/flujo.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');

const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', cobranza: '00000000-0000-0000-0000-0000000000c1', gerente_comercial: '00000000-0000-0000-0000-0000000000a1', director: '00000000-0000-0000-0000-0000000000d1' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: { vendedor: 'Ana Vendedora', cobranza: 'Cobranza', gerente_comercial: 'Gerente', director: 'Director' }[rol], usuario: rol, rol, activo: true, creado_en: '2026-12-01' }));
const hace = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
const clientes = [
  { id: 1, nombre: 'Prospecto Mostrador', tipo_persona: null, telefono: '6697770001', correo: null, direccion: 'Calle 1', rfc: null, direccion_fiscal: null, vendedor_id: U.vendedor, activo: true, creado_en: hace(3), prospecto: true },
  { id: 2, nombre: 'Hospital Confirmado', tipo_persona: 'PM', telefono: '6697770002', correo: null, direccion: 'Calle 2', rfc: 'HAC010101AB1', direccion_fiscal: 'Calle 2', vendedor_id: U.vendedor, activo: true, creado_en: hace(30), prospecto: false },
];
const sol = (o) => ({ tipo: 'remision', flujo: 'venta_directa', vendedor_id: U.vendedor, cotizacion_id: null, fecha: '2026-12-05', metodo_pago: 'Contado', uso_cfdi: null, forma_pago: 'Efectivo',
  con_credito: false, con_anticipo: false, anticipo: 0, subtotal: 950, iva: 0, total: 950, monto_financiado: 0, fecha_procedimiento: null, notas_procedimiento: null,
  estado: 'pendiente', autorizada_por: null, autorizada_en: null, cancelada_motivo: null, ...o });
const solicitudes = [
  sol({ id: 21, folio: 'REM-0021', cliente_id: 1, creado_en: hace(2) }),
  sol({ id: 22, folio: 'REM-0022', cliente_id: 1, creado_en: hace(6.5) }),
  sol({ id: 23, folio: 'FACT-0023', tipo: 'factura', cliente_id: 2, con_credito: true, total: 40000, subtotal: 34482.76, iva: 5517.24, monto_financiado: 40000, creado_en: hace(3) }),
  sol({ id: 24, folio: 'FACT-0024', tipo: 'factura', cliente_id: 2, con_credito: true, total: 30000, subtotal: 25862.07, iva: 4137.93, monto_financiado: 30000, creado_en: hace(4) }),
  sol({ id: 19, folio: 'REM-0019', cliente_id: 1, estado: 'cancelada', cancelada_motivo: 'Venció la semana sin pago: vuelve a subir la cotización.', creado_en: hace(9) }),
];
const cred = (o) => ({ cliente_id: 2, nivel: 'B', plazo_dias: 60, monto_financiado: 40000, requiere_autorizacion_especial: false, autorizacion_especial_por: null, decidido_por: null, decidido_en: null,
  monto_aprobado: null, plazo_aprobado: null, notas_para_vendedor: null, aviso_importante: false, vendedor_visto_en: null, ajuste_en: null, creado_en: hace(3), ...o });
const creditos = [cred({ id: 7, solicitud_id: 23, estado: 'en_revision' }), cred({ id: 8, solicitud_id: 24, estado: 'aceptado', monto_financiado: 30000, plazo_aprobado: 60, decidido_en: hace(1), vendedor_visto_en: hace(1) })];
const cotizaciones = [{ id: 5, folio: 'COT-0005', cliente_id: 1, vendedor_id: U.vendedor, fecha: '2026-12-07', estado: 'en_espera', con_iva: false, subtotal: 1900, iva: 0, total: 1900, creado_en: hace(2) }];

// Filtros PostgREST básicos: eq., like., gte., in.
function filtra(filas, params) {
  return filas.filter((f) => [...params.entries()].every(([k, v]) => {
    if (['select', 'order', 'limit', 'offset'].includes(k)) return true;
    if (v === 'is.null') return f[k] == null;
    if (v === 'not.is.null') return f[k] != null;
    if (v.startsWith('not.in.')) return !v.slice(7).replace(/[()]/g, '').split(',').includes(String(f[k]));
    if (!(k in f)) return true;
    const [op, ...r] = v.split('.'); const val = r.join('.');
    if (op === 'eq') return String(f[k]) === val;
    if (op === 'like') return new RegExp('^' + val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$').test(f[k] ?? '');
    if (op === 'gte') return String(f[k]) >= val;
    if (op === 'in') return val.replace(/[()]/g, '').split(',').includes(String(f[k]));
    return true;
  }));
}
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

async function sesion(page, rol) {
  const uid = U[rol]; const log = [];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) { log.push({ t, b: req.postDataJSON() }); return r.fulfill({ json: t === 'cancelar_pedidos_vencidos' ? 0 : null }); }
    const p = u.searchParams;
    if (t === 'perfiles') return send(p.get('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    const vis = (filas) => (rol === 'vendedor' ? filas.filter((f) => f.vendedor_id === uid) : filas);
    if (t === 'clientes') return send(filtra(vis(clientes), p));
    if (t === 'solicitudes') return send(filtra(vis(solicitudes), p));
    if (t === 'creditos') return send(filtra(creditos, p));
    if (t === 'cotizaciones') return send(rol === 'cobranza' ? [] : filtra(vis(cotizaciones), p));
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return log;
}

// ---------- Vendedora ----------
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/flujo');
  await page.getByRole('heading', { name: 'Pedidos de contado esperando pago' }).waitFor();
  ok(log.some((x) => x.t === 'cancelar_pedidos_vencidos'), 'Al abrir, la app pide a la base cancelar lo vencido (por si el reloj no ha pasado)');
  const contado = page.getByTestId('flujo-contado');
  ok(await contado.getByText('REM-0021').count() === 1 && await contado.getByText('REM-0022').count() === 1 && await contado.getByText('FACT-0023').count() === 0,
    'Vendedora: ve sus pedidos de contado pendientes (no los financiados)');
  ok(await contado.locator('.tarjeta', { hasText: 'REM-0021' }).getByText('Vence en 5 días').count() === 1 && await contado.locator('.tarjeta', { hasText: 'REM-0022' }).getByText('Vence en 1 día').count() === 1,
    'Cada pedido dice cuántos días le quedan de la semana');
  ok(await contado.getByRole('button', { name: /Aceptar pedido/ }).count() === 0, 'La vendedora no puede aceptar pedidos');
  ok(await page.getByTestId('flujo-vencidas').getByText('REM-0019').count() === 1, 'Ve los cancelados por falta de pago para volver a subir la cotización');
  ok(await page.getByTestId('flujo-cotizaciones').getByText('COT-0005').count() === 1, 'Ve sus cotizaciones en espera');
  ok(await page.getByText('FACT-0023').count() === 1, 'Y sigue viendo su crédito en revisión');
  await page.screenshot({ path: `${OUT}/F1_vendedora_flujo_celular.png`, fullPage: true });
  await page.goto(BASE + '/clientes');
  await page.getByRole('button', { name: /Prospectos \(1\)/ }).waitFor();
  ok(await page.getByRole('cell', { name: /Prospecto Mostrador/ }).count() === 0 && await page.getByRole('cell', { name: /Hospital Confirmado/ }).count() === 1, 'Clientes: el prospecto no aparece en la base de clientes');
  await page.getByRole('button', { name: /Prospectos \(1\)/ }).click();
  ok(await page.getByRole('cell', { name: /Prospecto Mostrador/ }).count() === 1, 'Lo ve en su pestaña Prospectos');
  await page.close();
}

// ---------- Cobranza ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'cobranza');
  await page.goto(BASE + '/flujo');
  await page.getByRole('heading', { name: 'Pedidos de contado por aceptar' }).waitFor();
  ok(await page.locator('.menu-lateral').getByText('Flujo de trabajo').count() === 1, 'Cobranza tiene «Flujo de trabajo» en el menú');
  ok(await page.getByTestId('flujo-creditos').getByText('Hospital Confirmado').count() === 1, 'Cobranza ve los créditos por revisar');
  ok(await page.getByTestId('flujo-cotizaciones').count() === 0 && await page.getByTestId('flujo-autorizar').count() === 0, 'Cobranza no ve cotizaciones ni la lista de financiados por autorizar');
  const t = page.getByTestId('flujo-contado').locator('.tarjeta', { hasText: 'REM-0022' });
  ok(await t.getByText('Ana Vendedora').count() === 1, 'Cada pedido dice qué vendedora lo subió');
  await t.getByLabel('Nota de pago REM-0022').fill('Transferencia recibida');
  await page.screenshot({ path: `${OUT}/F2_cobranza_flujo.png`, fullPage: true });
  await t.getByRole('button', { name: /Aceptar pedido/ }).click(); await page.waitForTimeout(400);
  const a = log.find((x) => x.t === 'aceptar_pedido');
  ok(a && a.b.p_id === 22 && a.b.p_nota === 'Transferencia recibida', 'Cobranza acepta el pedido con su nota de pago (la base valida y lo pasa a almacén)');
  await page.getByTestId('flujo-contado').locator('.tarjeta', { hasText: 'REM-0021' }).getByRole('button', { name: 'Ver solicitud' }).click();
  ok(await page.getByRole('button', { name: /Aceptar pedido \(pago recibido\)/ }).waitFor({ timeout: 5000 }).then(() => true, () => false), 'En el detalle de la solicitud de contado, Cobranza tiene «Aceptar pedido»');
  await page.keyboard.press('Escape');
  await page.goto(BASE + '/clientes');
  await page.getByRole('cell', { name: /Hospital Confirmado/ }).waitFor();
  ok(await page.getByRole('button', { name: /Prospectos/ }).count() === 0 && await page.getByRole('cell', { name: /Prospecto Mostrador/ }).count() === 0, 'Cobranza no ve prospectos en Clientes');
  await page.close();
}

// ---------- Gerente comercial ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'gerente_comercial');
  await page.goto(BASE + '/flujo');
  await page.getByRole('heading', { name: 'Financiados listos para autorizar' }).waitFor();
  ok(await page.getByTestId('flujo-autorizar').getByText('FACT-0024').count() === 1, 'Gerente ve los financiados con crédito aceptado, listos para autorizar');
  ok(await page.getByTestId('flujo-contado').getByRole('button', { name: /Aceptar pedido/ }).count() === 0 && await page.getByTestId('flujo-contado').getByText('REM-0021').count() === 1,
    'Gerente ve los pedidos de contado pero no los acepta (eso es de Cobranza)');
  ok(await page.getByTestId('flujo-cotizaciones').getByText('Ana Vendedora').count() === 1, 'Gerente ve las cotizaciones en espera de todas las vendedoras');
  await page.screenshot({ path: `${OUT}/F3_gerente_flujo.png`, fullPage: true });
  await page.getByTestId('flujo-contado').locator('.tarjeta', { hasText: 'REM-0021' }).getByRole('button', { name: 'Ver solicitud' }).click();
  await page.getByText('De contado: lo acepta Cobranza al recibir el pago.').waitFor();
  ok(await page.getByRole('button', { name: 'Autorizar', exact: true }).count() === 0, 'En el detalle de contado, gerente ya no tiene «Autorizar»');
  await page.close();
}

await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
