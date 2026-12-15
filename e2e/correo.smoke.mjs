// Enviar cotización por correo (Edge Function enviar-cotizacion con Gmail) y su historial en bitácora.
// Uso: PW=<ruta playwright> node e2e/correo.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
const [, , BASE, OUT] = process.argv;
const V = '00000000-0000-0000-0000-0000000000b1'; const D = '00000000-0000-0000-0000-0000000000d1';
const perfiles = [{ id: V, nombre: 'Ana Vendedora', usuario: 'vendedor', rol: 'vendedor', activo: true, creado_en: '2026-12-01' }, { id: D, nombre: 'Director', usuario: 'director', rol: 'director', activo: true, creado_en: '2026-12-01' }];
const hoy = '2026-12-09';
const cli = (o) => ({ tipo_persona: 'PM', telefono: '6671234567', direccion: 'Blvd 1', rfc: null, direccion_fiscal: null, vendedor_id: V, activo: true, creado_en: '2026-12-01', prospecto: false, ...o });
const clientes = [cli({ id: 1, nombre: 'Hospital Ángeles', correo: 'compras@h.mx' }), cli({ id: 2, nombre: 'Clínica Sin Correo', correo: '' })];
const cot = (o) => ({ cliente_id: 1, vendedor_id: V, fecha: hoy, estado: 'en_espera', con_iva: true, subtotal: 720, iva: 115.2, total: 835.2, ...o });
const cotizaciones = [cot({ id: 7, folio: 'COT-0007' }), cot({ id: 8, folio: 'COT-0008', cliente_id: 2 }), cot({ id: 9, folio: 'COT-0009', estado: 'cancelada' })];
const items = [7, 8, 9].map((c) => ({ id: c * 10, cotizacion_id: c, producto_codigo: 620, descripcion: 'Aguja de Veres', cantidad: 2, precio_lista: 400, precio_aplicado: 360, descuento_pct: 10, importe: 720 }));
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function sesion(page, respuesta, uid = V) {
  const st = { cuerpo: null, envios: [], rpc: [] };
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/functions/v1/enviar-cotizacion', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, body: 'ok' });
    st.cuerpo = r.request().postDataJSON();
    st.envios.unshift({ fecha: new Date().toISOString(), enviado_por: 'Ana Vendedora', correo: st.cuerpo.correo, resultado: respuesta.status === 200 ? 'exito' : 'error', detalle: respuesta.json.error ?? 'Resend id abc' });
    return r.fulfill(respuesta);
  });
  await page.route('**/functions/v1/tipo-cambio', (r) => r.fulfill({ json: { ok: false } }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop(); const p = (k) => u.searchParams.get(k);
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) {
      st.rpc.push({ t, b: req.postDataJSON() });
      if (t === 'envios_cotizacion') return r.fulfill({ json: st.envios });
      if (t === 'tipo_cambio_vigente') return r.fulfill({ json: [{ fecha: hoy, valor: 18.2, fuente: 'Banxico FIX', es_respaldo: false, dias_atraso: 0 }] });
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') return send(p('id') ? perfiles.filter((x) => `eq.${x.id}` === p('id')) : perfiles);
    if (t === 'clientes') return send(clientes);
    if (t === 'productos') return send([]);
    if (t === 'cotizaciones') { let x = cotizaciones; if (p('id')) x = x.filter((c) => `eq.${c.id}` === p('id')); return send(x); }
    if (t === 'cotizacion_items') return send(items.filter((i) => `eq.${i.cotizacion_id}` === p('cotizacion_id')));
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: 'v@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return st;
}
async function abrir(page, folio) {
  await page.goto(BASE + '/cotizaciones');
  await page.getByText(folio).click();
  await page.getByRole('heading', { name: new RegExp(`Cotización ${folio}`) }).waitFor();
  await page.waitForTimeout(300);
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const st = await sesion(page, { status: 200, json: { ok: true, id: 'abc', correo: 'compras@h.mx', modo: 'prueba' } });
  await abrir(page, 'COT-0007');
  const btn = page.getByRole('button', { name: '✉ Enviar por correo' });
  ok(await btn.count() === 1, 'Cliente con correo: aparece «Enviar por correo»');
  await btn.click();
  await page.getByText('Cotización COT-0007 enviada a compras@h.mx.').waitFor();
  const b = st.cuerpo;
  ok(b && b.cotizacion_id === 7 && b.correo === 'compras@h.mx' && b.folio === 'COT-0007' && b.cliente === 'Hospital Ángeles' && b.total === 835.2,
    'Manda a la función: correo, folio, nombre del cliente y total');
  ok(b && b.productos.length === 1 && b.productos[0].descripcion === 'Aguja de Veres' && b.productos[0].cantidad === 2 && b.productos[0].precio === 360,
    'Manda productos, cantidades y precios');
  ok(b && typeof b.pdf_base64 === 'string' && b.pdf_base64.startsWith('JVBER') && b.pdf_base64.length > 20000, 'Manda el PDF de la cotización para adjuntarlo');
  ok(!JSON.stringify(b).toLowerCase().includes('re_') && !JSON.stringify(b).includes('GMAIL'), 'La contraseña de Gmail no viaja desde la app');
  await page.getByTestId('enviar-correo').getByText('✓ Enviado').waitFor();
  ok(true, 'El historial muestra el envío con éxito');
  await page.screenshot({ path: `${OUT}/C1_enviado.png` });
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, { status: 400, json: { error: 'Modo prueba: solo se puede enviar a yo@gmail.com.' } });
  await abrir(page, 'COT-0007');
  await page.getByRole('button', { name: '✉ Enviar por correo' }).click();
  await page.locator('.errores').getByText('Modo prueba: solo se puede enviar a yo@gmail.com.').waitFor();
  ok(true, 'Si Gmail lo rechaza, se ve el error');
  ok(await page.getByTestId('enviar-correo').getByText(/✗ Error/).count() === 1, 'Y queda en el historial como error');
  await page.screenshot({ path: `${OUT}/C2_error.png` });
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, { status: 200, json: { ok: true } });
  await abrir(page, 'COT-0008');
  ok(await page.getByRole('button', { name: '✉ Enviar por correo' }).count() === 0, 'Cliente sin correo: no aparece el botón');
  await abrir(page, 'COT-0009');
  ok(await page.getByRole('button', { name: '✉ Enviar por correo' }).count() === 0, 'Cotización cancelada: no aparece el botón');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const st = await sesion(page, { status: 200, json: { ok: true } }, D);
  page.on('dialog', (d) => d.accept());
  await abrir(page, 'COT-0007');
  const b = page.getByRole('button', { name: '🗑 Eliminar cotización' });
  ok(await b.isDisabled(), 'Director: «Eliminar cotización» pide nota primero');
  await page.getByLabel('Nota para eliminar la cotización').fill('Prueba');
  await b.click(); await page.getByRole('heading', { name: 'Cotizaciones', exact: true }).waitFor();
  const e = st.rpc.find((x) => x.t === 'eliminar_cotizacion');
  ok(e && e.b.p_id === 7 && e.b.p_motivo === 'Prueba', 'Elimina con la nota y regresa a la lista');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, { status: 200, json: { ok: true } });
  await abrir(page, 'COT-0007');
  ok(await page.getByTestId('eliminar-cotizacion').count() === 0, 'La vendedora no ve «Eliminar cotización»');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} pasan`);
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
