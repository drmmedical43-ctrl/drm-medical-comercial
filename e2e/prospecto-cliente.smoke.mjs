// Pasar entre prospectos y clientes desde «Editar datos»: la vendedora pide, el gerente confirma (script 36).
// Uso: PW=<ruta playwright> node e2e/prospecto-cliente.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', gerente_comercial: '00000000-0000-0000-0000-0000000000a1' };
const NOM = { vendedor: 'Vendedora Prueba', gerente_comercial: 'Gerente Prueba' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: NOM[rol], usuario: rol, rol, activo: true, creado_en: '2026-12-01' }));
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// Una sola «base» simulada para las dos personas
const base = { nombre: '', tipo_persona: null, telefono: '6697770001', correo: null, direccion: 'Calle 1 Mazatlán', rfc: null, direccion_fiscal: null, vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-10', compras_previas: null, monto_facturado_previo: null };
const clientes = [{ ...base, id: 1, nombre: 'Clínica Ejemplo', prospecto: false }, { ...base, id: 2, nombre: 'Dr. Ejemplo', prospecto: true }];
let cambios = [];
async function abrir(rol, viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/functions/v1/**', (r) => r.fulfill({ json: { ok: false } }));
  await page.route('**/rest/v1/**', (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? x[0] ?? null : x });
    const b = req.method() === 'POST' ? req.postDataJSON() : null;
    if (t === 'papeleria_estado') return r.fulfill({ json: [{ tipo_persona: null, faltantes: [], completa: false }] });
    if (t === 'solicitar_cambio_tipo_cliente') {
      const directo = rol !== 'vendedor';
      const k = { id: cambios.length + 1, cliente_id: b.p_cliente, a_prospecto: b.p_a_prospecto, motivo: b.p_motivo, estado: directo ? 'aprobado' : 'pendiente', solicitado_por: U[rol], solicitado_en: '2026-12-22T20:00:00Z', resuelto_por: null, resuelto_en: null, nota: null };
      if (directo) clientes.find((c) => c.id === k.cliente_id).prospecto = k.a_prospecto;
      cambios = [k, ...cambios]; return r.fulfill({ json: k });
    }
    if (t === 'resolver_cambio_tipo_cliente') {
      const k = cambios.find((x) => x.id === b.p_cambio); k.estado = b.p_confirmar ? 'aprobado' : 'rechazado'; k.nota = b.p_nota;
      if (b.p_confirmar) clientes.find((c) => c.id === k.cliente_id).prospecto = k.a_prospecto;
      return r.fulfill({ json: k });
    }
    if (u.pathname.includes('/rpc/')) return r.fulfill({ json: null });
    if (t === 'cliente_cambios_tipo') return send(cambios);
    if (t === 'clientes') return send(clientes);
    if (t === 'perfiles') return send(u.searchParams.get('id') ? perfiles.filter((x) => x.id === U[rol]) : perfiles);
    return send([]);
  });
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)),
    { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: U[rol], aud: 'authenticated', role: 'authenticated', email: `${rol}@prueba.mx` } });
  return page;
}
const editar = async (page, nombre) => {
  await page.locator('tr.clic', { hasText: nombre }).click();
  await page.getByRole('button', { name: 'Editar datos' }).click();
  return page.getByRole('dialog', { name: 'Editar cliente' });
};
const cerrar = async (page, nombre) => {
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await page.getByRole('dialog', { name: nombre }).getByRole('button', { name: 'Cerrar' }).click();
};

// Vendedora en celular: cliente → prospectos
const v = await abrir('vendedor', { width: 390, height: 844 });
await v.goto(BASE + '/clientes');
let f = await editar(v, 'Clínica Ejemplo');
await f.locator('input[inputmode="tel"]').fill('6691112233');
await f.getByRole('button', { name: 'Pasar a prospectos' }).click();
const pedir = f.getByRole('button', { name: 'Pedir confirmación al gerente' });
ok(await pedir.isDisabled(), 'Vendedora: sin motivo no deja pedir el cambio');
await f.getByLabel('Motivo *').fill('Lo capturé en la lista equivocada');
await v.screenshot({ path: `${OUT}/37_vendedora_pide_cambio.png` });
await pedir.click();
await f.getByText('Falta que lo confirme el gerente').waitFor();
ok(clientes[0].prospecto === false && cambios[0].a_prospecto === true, 'Vendedora: queda pedido y el cliente no se mueve todavía');
ok(await f.locator('input[inputmode="tel"]').inputValue() === '6691112233', 'Vendedora: no se pierde lo que estaba editando');
ok(await f.getByRole('button', { name: 'Pasar a prospectos' }).count() === 0, 'Vendedora: no puede pedirlo dos veces');
await cerrar(v, 'Clínica Ejemplo');
ok((await v.locator('tr.clic').innerText()).includes('Por pasar a prospectos'), 'Vendedora: la lista lo marca «Por pasar a prospectos»');
ok(await v.getByTestId('cambios-tipo').count() === 0, 'Vendedora: no ve los botones para confirmar');

// Prospecto → clientes
await v.getByRole('button', { name: /^Prospectos/ }).click();
f = await editar(v, 'Dr. Ejemplo');
await f.getByRole('button', { name: 'Pasar a clientes' }).click();
await f.getByLabel('Motivo *').fill('Ya nos compraba antes');
await f.getByRole('button', { name: 'Pedir confirmación al gerente' }).click();
await f.getByText('Falta que lo confirme el gerente').waitFor();
ok(clientes[1].prospecto === true, 'Vendedora: el prospecto tampoco se mueve sin confirmar');

// Gerente
const g = await abrir('gerente_comercial', { width: 1280, height: 900 });
await g.goto(BASE + '/flujo');
const caja = g.getByTestId('cambios-tipo');
await caja.getByText('Clínica Ejemplo').waitFor();
await g.screenshot({ path: `${OUT}/38_gerente_confirma_cambio.png` });
await caja.locator('.tarjeta', { hasText: 'Clínica Ejemplo' }).getByRole('button', { name: 'Confirmar' }).click();
await g.getByText('«Clínica Ejemplo» pasó a prospectos.').waitFor();
ok(clientes[0].prospecto === true, 'Gerente: al confirmar en Flujo de trabajo pasa a prospectos');
await g.goto(BASE + '/clientes');
const dr = g.getByTestId('cambios-tipo').locator('.tarjeta', { hasText: 'Dr. Ejemplo' });
await dr.getByRole('button', { name: 'No aceptar' }).click();
ok(await dr.getByRole('button', { name: 'No aceptar' }).isDisabled(), 'Gerente: no aceptar pide decir por qué');
await dr.getByLabel('Por qué no: Dr. Ejemplo').fill('Aún no tiene compras');
await dr.getByRole('button', { name: 'No aceptar' }).click();
await g.getByText('se queda en prospectos').waitFor();
await g.getByTestId('cambios-tipo').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
ok(clientes[1].prospecto === true && await g.getByTestId('cambios-tipo').count() === 0, 'Gerente: no aceptado, se queda en prospectos y sale de pendientes');

// La vendedora ve la respuesta
await v.goto(BASE + '/clientes');
await v.getByRole('button', { name: 'Prospectos (2)' }).click();
f = await editar(v, 'Dr. Ejemplo');
ok(await f.getByText('Aún no tiene compras').isVisible(), 'Vendedora: ve por qué no se aceptó');

// Gerente directo
await g.getByRole('button', { name: /^Prospectos/ }).click();
f = await editar(g, 'Clínica Ejemplo');
await f.getByRole('button', { name: 'Pasar a clientes' }).click();
await f.getByLabel('Motivo *').fill('Sí era cliente');
await f.getByRole('button', { name: 'Sí, pasar a clientes' }).click();
await f.getByText('Listo: ya está en clientes.').waitFor();
ok(clientes[0].prospecto === false && await f.getByRole('button', { name: 'Pasar a prospectos' }).isVisible(), 'Gerente: desde «Editar datos» lo pasa en el momento');
await browser.close();
console.log(resultados.join('\n'));
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
