// Editar un cliente desde su ficha: la ventana sale enfrente, guarda y la ficha queda con los datos nuevos.
// Uso: PW=<ruta playwright> node e2e/editar-cliente.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', director: '00000000-0000-0000-0000-0000000000d1' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: rol, usuario: rol, rol, activo: true, creado_en: '2026-12-01' }));
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

async function probar(rol, viewport, nombre) {
  let cliente = { id: 1, nombre: 'Clínica Ejemplo', tipo_persona: null, telefono: '6697770001', correo: null, direccion: 'Calle 1 Mazatlán', rfc: null, direccion_fiscal: null, vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-10', prospecto: false, compras_previas: null, monto_facturado_previo: null };
  let fallar = true; const cambios = [];
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/functions/v1/**', (r) => r.fulfill({ json: { ok: false } }));
  await page.route('**/rest/v1/**', (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? x[0] ?? null : x });
    if (t === 'papeleria_estado') return r.fulfill({ json: [{ tipo_persona: cliente.tipo_persona, faltantes: [], completa: false }] });
    if (u.pathname.includes('/rpc/')) return r.fulfill({ json: null });
    if (t === 'clientes' && req.method() === 'PATCH') {
      if (fallar) { fallar = false; return r.fulfill({ status: 400, json: { message: 'Error de prueba', code: 'P0001' } }); }
      cambios.push(req.postDataJSON()); cliente = { ...cliente, ...req.postDataJSON() }; return send([cliente]);
    }
    if (t === 'clientes') return send([cliente]);
    if (t === 'perfiles') return send(u.searchParams.get('id') ? perfiles.filter((x) => x.id === U[rol]) : perfiles);
    return send([]);
  });
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)),
    { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: U[rol], aud: 'authenticated', role: 'authenticated', email: `${rol}@prueba.mx` } });
  await page.goto(BASE + '/clientes');
  await page.locator('tr.clic').click();
  await page.getByRole('button', { name: 'Editar datos' }).click();
  const form = page.getByRole('dialog', { name: 'Editar cliente' });
  await form.waitFor();
  const enfrente = await form.evaluate((el) => {
    const c = el.getBoundingClientRect(); const arriba = document.elementFromPoint(c.left + c.width / 2, c.top + 20);
    return !!arriba && el.contains(arriba);
  });
  ok(enfrente, `${nombre}: «Editar cliente» sale enfrente de la ficha`);
  await page.screenshot({ path: `${OUT}/E1_editar_${rol}.png` });
  if (enfrente) {
    await form.locator('.campo', { hasText: 'Celular (WhatsApp) *' }).locator('input[inputmode="tel"]').fill('6691234567');
    await form.locator('.campo', { hasText: 'Dirección de entrega *' }).locator('input').fill('Av. Nueva 200, Mazatlán');
    await form.getByRole('button', { name: 'Guardar cliente' }).click();
    await form.locator('.errores').waitFor();
    ok(await form.locator('input').nth(1).inputValue() === '6691234567', `${nombre}: si falla el guardado, avisa y no se pierde lo escrito`);
    await form.getByRole('button', { name: 'Guardar cliente' }).click();
    await form.waitFor({ state: 'detached' });
    const ficha = page.getByRole('dialog', { name: 'Clínica Ejemplo' });
    await ficha.getByText('Cliente guardado.').waitFor();
    const txt = await ficha.innerText();
    ok(cambios.length === 1 && cambios[0].telefono === '6691234567', `${nombre}: se guarda el cambio`);
    ok(txt.includes('6691234567') && txt.includes('Av. Nueva 200, Mazatlán'), `${nombre}: la ficha queda abierta con los datos nuevos`);
    await page.screenshot({ path: `${OUT}/E2_ficha_${rol}.png` });
    await ficha.getByRole('button', { name: 'Cerrar' }).click();
    ok((await page.locator('tr.clic').innerText()).includes('6691234567'), `${nombre}: la lista también queda actualizada`);
  }
  await page.close();
}
await probar('director', { width: 1280, height: 900 }, 'Director en computadora');
await probar('vendedor', { width: 390, height: 844 }, 'Vendedora en celular');
await browser.close();
console.log(resultados.join('\n'));
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
