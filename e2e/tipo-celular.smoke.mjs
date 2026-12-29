// Clínica/hospital o persona física, contacto y alta sin celular (script 37).
// Uso: PW=<ruta playwright> node e2e/tipo-celular.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
const [, , BASE, OUT] = process.argv;
const YO = '00000000-0000-0000-0000-0000000000b1';
const perfiles = [{ id: YO, nombre: 'Vendedora Prueba', usuario: 'v', rol: 'vendedor', activo: true, creado_en: '2026-12-01' }];
const productos = [{ codigo: 620, nombre: 'Insumo de prueba', precio_lista: 400, venta_usd_ref: null, descuento_distribuidores_pct: null, stock: 50, stock_minimo: 5, activo: true, actualizado_en: '2026-12-01' }];
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const clientes = []; const cotizaciones = [];
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
page.setDefaultTimeout(8000);
const caidas = []; page.on('pageerror', (e) => caidas.push(e.message));
await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
await page.route('**/functions/v1/**', (r) => r.fulfill({ json: { ok: false } }));
await page.route('**/rest/v1/**', (r) => {
  const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop(); const m = req.method();
  const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
  const send = (x) => r.fulfill({ json: one ? x[0] ?? null : x });
  if (t === 'papeleria_estado') return r.fulfill({ json: [{ tipo_persona: null, faltantes: [], completa: false }] });
  if (t === 'marcar_cliente_existente') { const c = clientes.find((x) => x.id === req.postDataJSON().p_id); c.prospecto = false; return r.fulfill({ json: c }); }
  if (t === 'guardar_cotizacion') { cotizaciones.push(req.postDataJSON()); return r.fulfill({ status: 400, json: { message: 'fin de la prueba' } }); }
  if (u.pathname.includes('/rpc/')) return r.fulfill({ json: null });
  if (t === 'clientes' && m === 'POST') { const c = { id: clientes.length + 1, vendedor_id: YO, activo: true, prospecto: true, creado_en: '2026-12-29', compras_previas: null, monto_facturado_previo: null, ...req.postDataJSON() }; clientes.push(c); return send([c]); }
  if (t === 'clientes' && m === 'PATCH') { const c = clientes.find((x) => `eq.${x.id}` === u.searchParams.get('id')); Object.assign(c, req.postDataJSON()); return send([c]); }
  if (t === 'clientes') return send(clientes);
  if (t === 'perfiles') return send(perfiles);
  if (t === 'productos') return send(productos);
  return send([]);
});
await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)),
  { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: YO, aud: 'authenticated', role: 'authenticated', email: 'v@prueba.mx' } });

const campo = (f, t) => f.locator('.campo', { hasText: t }).locator('input').first();
const guardar = (f) => f.getByRole('button', { name: 'Guardar cliente' }).click();
await page.goto(BASE + '/clientes');

// Captura del formulario lleno
await page.getByRole('button', { name: '+ Nuevo cliente' }).click();
let f = page.getByRole('dialog', { name: 'Nuevo cliente' });
await f.getByRole('button', { name: 'Nuevo (prospecto)' }).click();
await f.getByRole('button', { name: 'Clínica u hospital' }).click();
await campo(f, 'Nombre de la clínica').fill('Clínica Betesda');
await f.getByLabel('¿Con quién tienes contacto? *').fill('Raúl Camacho');
await f.getByLabel('Puesto del contacto *').selectOption('Doctor(a)');
await f.getByLabel('Guardar sin celular por ahora').check();
await page.screenshot({ path: `${OUT}/39_alta_clinica_sin_celular.png`, fullPage: true });
await f.getByRole('button', { name: 'Cancelar' }).click();

// Clínica, prospecto, sin celular
await page.getByRole('button', { name: '+ Nuevo cliente' }).click();
f = page.getByRole('dialog', { name: 'Nuevo cliente' });
await f.getByRole('button', { name: 'Nuevo (prospecto)' }).click();
ok(await f.getByLabel('¿Con quién tienes contacto? *').count() === 0, 'Antes de elegir clínica no sale el contacto');
await campo(f, 'Nombre o razón social').fill('Clínica Betesda');
await campo(f, 'Dirección de entrega').fill('Calle Ejemplo 1, Mazatlán');
await f.getByLabel('Guardar sin celular por ahora').check();
await guardar(f);
await f.getByText('Indica si es clínica u hospital, o persona física.').waitFor();
ok(clientes.length === 0, 'Pide elegir clínica/hospital o persona física');
await f.getByRole('button', { name: 'Clínica u hospital' }).click();
await guardar(f);
await f.getByText('Falta el nombre de tu contacto').waitFor();
ok(await f.getByText('Falta el puesto de tu contacto.').isVisible() && clientes.length === 0, 'Clínica: pide nombre y puesto del contacto');
await f.getByLabel('¿Con quién tienes contacto? *').fill('Raúl Camacho');
await f.getByLabel('Puesto del contacto *').selectOption('Doctor(a)');
ok(await f.getByText('Debes registrar el celular para hacer cotizaciones y solicitudes.').isVisible(), 'Sin celular: advierte que habrá que agregarlo');
await guardar(f);
await f.waitFor({ state: 'detached' });
ok(clientes[0].telefono === null && clientes[0].tipo_cliente === 'clinica' && clientes[0].contacto_nombre === 'Raúl Camacho' && clientes[0].contacto_puesto === 'Doctor(a)', 'Se guarda sin celular, con contacto y puesto');

// Persona física, ya era cliente
await page.getByRole('button', { name: '+ Nuevo cliente' }).click();
f = page.getByRole('dialog', { name: 'Nuevo cliente' });
await f.getByRole('button', { name: 'Ya era cliente (base de datos)' }).click();
await f.getByRole('button', { name: 'Persona física' }).click();
ok(await f.getByLabel('¿Con quién tienes contacto? *').count() === 0, 'Persona física: no pide contacto');
await campo(f, 'Nombre o razón social').fill('Dra. Ejemplo');
await campo(f, 'Dirección de entrega').fill('Calle Ejemplo 2, Mazatlán');
await f.getByLabel('Guardar sin celular por ahora').check();
await f.locator('input[inputmode="tel"]').fill('6691112233');
ok(!await f.getByLabel('Guardar sin celular por ahora').isChecked(), 'Si escribe el celular, la casilla se quita sola');
await f.getByLabel('Guardar sin celular por ahora').check();
await guardar(f);
await f.waitFor({ state: 'detached' });
ok(clientes[1].prospecto === false && clientes[1].telefono === null && clientes[1].tipo_persona === 'PF' && clientes[1].contacto_nombre === null, 'Cliente que ya existía también se guarda sin celular');
await page.locator('tr.clic', { hasText: 'Dra. Ejemplo' }).getByText('Falta celular').waitFor();
await page.locator('input.caja').first().fill('dra');
ok(await page.locator('tr.clic').count() === 1, 'La lista marca «Falta celular» y el buscador funciona sin teléfono');

// Cotización: no deja sin celular y se agrega ahí mismo
await page.goto(BASE + '/cotizaciones');
await page.getByRole('button', { name: /Nueva cotización/ }).click();
await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('betesda');
await page.locator('.res', { hasText: 'Clínica Betesda' }).click();
await page.getByTestId('falta-celular').waitFor();
await page.getByRole('button', { name: 'En espera' }).click();
await page.getByRole('button', { name: 'Guardar cotización' }).click();
await page.getByText('Falta el celular del cliente').waitFor();
ok(cotizaciones.length === 0, 'Cotización: no se guarda sin celular');
await page.getByTestId('falta-celular').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/40_cotizacion_falta_celular.png` });
await page.getByLabel('Celular de Clínica Betesda').fill('669');
await page.getByRole('button', { name: 'Guardar celular' }).click();
await page.getByText('El celular debe tener 10 dígitos.').waitFor();
ok(clientes[0].telefono === null, 'Un celular incompleto no se guarda');
await page.getByLabel('Celular de Clínica Betesda').fill('6691112233');
await page.getByRole('button', { name: 'Guardar celular' }).click();
await page.getByTestId('falta-celular').waitFor({ state: 'detached' });
await page.getByRole('button', { name: 'Guardar cotización' }).click();
await page.getByText('Agrega al menos un insumo.').waitFor();
ok(clientes[0].telefono === '6691112233', 'Al agregarlo ahí mismo, desaparece la advertencia y deja seguir');

// Solicitud (factura o remisión)
await page.goto(BASE + '/solicitudes');
await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('dra');
await page.locator('.res', { hasText: 'Dra. Ejemplo' }).click();
await page.getByRole('button', { name: 'Guardar solicitud' }).click();
await page.getByText('Falta el celular del cliente').waitFor();
ok(true, 'Factura o remisión: tampoco se guarda sin celular');

// Ficha y edición
await page.goto(BASE + '/clientes');
await page.locator('tr.clic', { hasText: 'Dra. Ejemplo' }).click();
await page.getByLabel('Celular de Dra. Ejemplo').fill('6694445566');
await page.getByRole('button', { name: 'Guardar celular' }).click();
await page.getByText('Celular guardado.').first().waitFor();
ok(clientes[1].telefono === '6694445566' && await page.getByTestId('falta-celular').count() === 0, 'Ficha: se agrega el celular y se quita la advertencia');
await page.getByRole('button', { name: 'Editar datos' }).click();
f = page.getByRole('dialog', { name: 'Editar cliente' });
const casilla = f.getByLabel('Guardar sin celular por ahora');
await casilla.check(); await casilla.uncheck();
ok(await f.locator('input[inputmode="tel"]').inputValue() === '6694445566', 'Editar: si se arrepiente, regresa el celular que tenía');
await casilla.check();
await casilla.scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/42_editar_sin_celular.png` });
await guardar(f);
await f.waitFor({ state: 'detached' });
await page.getByTestId('falta-celular').waitFor();
ok(clientes[1].telefono === null, 'Editar: un cliente que ya tenía celular también se guarda sin él, con la alerta');

// Alta desde cotización y desde solicitud
for (const [ruta, boton] of [['/cotizaciones', /Nueva cotización/], ['/solicitudes', '+ Solicitud sin cotización']]) {
  await page.goto(BASE + ruta);
  await page.getByRole('button', { name: boton }).click();
  await page.getByRole('button', { name: '+ Nuevo', exact: true }).click();
  f = page.getByRole('dialog', { name: 'Registrar cliente' });
  await f.getByRole('button', { name: 'Nuevo (prospecto)' }).click();
  await f.getByRole('button', { name: 'Persona física' }).click();
  await campo(f, 'Nombre o razón social').fill('Alta desde ' + ruta);
  await campo(f, 'Dirección de entrega').fill('Calle Ejemplo 9, Mazatlán');
  await f.getByLabel('Guardar sin celular por ahora').check();
  await guardar(f);
  await f.waitFor({ state: 'detached' });
  await page.getByTestId('falta-celular').waitFor();
  ok(clientes.at(-1).telefono === null && clientes.at(-1).nombre === 'Alta desde ' + ruta, `Alta desde ${ruta}: se guarda sin celular y queda la alerta`);
}

// Cliente que ya estaba antes del script 37: se le elige tipo, contacto y puesto
clientes.push({ id: clientes.length + 1, nombre: 'Hospital Anterior', telefono: '6690001122', direccion: 'Calle Ejemplo 3, Mazatlán', correo: null, rfc: null, direccion_fiscal: null, tipo_persona: 'PM', tipo_cliente: null, contacto_nombre: null, contacto_puesto: null, vendedor_id: YO, activo: true, prospecto: false, creado_en: '2026-12-10', compras_previas: null, monto_facturado_previo: null });
await page.goto(BASE + '/clientes');
await page.locator('tr.clic', { hasText: 'Hospital Anterior' }).click();
await page.getByRole('button', { name: 'Elegir clínica o persona física' }).click();
f = page.getByRole('dialog', { name: 'Editar cliente' });
await f.getByRole('button', { name: 'Clínica u hospital' }).click();
await f.getByLabel('¿Con quién tienes contacto? *').fill('Ana Ejemplo');
await f.getByLabel('Puesto del contacto *').selectOption('Otro');
await f.getByLabel('¿Cuál puesto?').fill('Compras');
await page.screenshot({ path: `${OUT}/41_editar_cliente_anterior.png` });
await guardar(f);
await f.waitFor({ state: 'detached' });
ok(clientes.at(-1).tipo_cliente === 'clinica' && clientes.at(-1).contacto_nombre === 'Ana Ejemplo' && clientes.at(-1).contacto_puesto === 'Compras' && clientes.at(-1).telefono === '6690001122' && clientes.at(-1).tipo_persona === 'PM', 'Cliente que ya estaba: se le pone clínica, contacto y puesto sin perder sus datos');
await page.getByRole('dialog', { name: 'Hospital Anterior' }).getByRole('button', { name: 'Editar datos' }).click();
f = page.getByRole('dialog', { name: 'Editar cliente' });
ok(await f.getByLabel('¿Cuál puesto?').inputValue() === 'Compras', 'Al volver a editar, trae el contacto y el puesto guardados');
await f.getByRole('button', { name: 'Persona física' }).click();
await guardar(f);
await f.waitFor({ state: 'detached' });
ok(clientes.at(-1).tipo_cliente === 'persona' && clientes.at(-1).contacto_nombre === null, 'También se puede cambiar a persona física');
// RFC sin dirección fiscal e información pendiente
const comun = { telefono: '6690003344', direccion: 'Calle Ejemplo 5, Mazatlán', correo: null, contacto_nombre: null, contacto_puesto: null, vendedor_id: YO, activo: true, creado_en: '2026-12-10', compras_previas: null, monto_facturado_previo: null };
clientes.length = 0;
clientes.push({ ...comun, id: 1, nombre: 'Sin Fiscal', rfc: 'PEPJ800101AB1', direccion_fiscal: null, tipo_persona: 'PF', tipo_cliente: 'persona', prospecto: false },
  { ...comun, id: 2, nombre: 'Cliente Completo', rfc: null, direccion_fiscal: null, tipo_persona: 'PF', tipo_cliente: 'persona', prospecto: false },
  { ...comun, id: 3, nombre: 'Prospecto Sin Tipo', rfc: null, direccion_fiscal: null, tipo_persona: null, tipo_cliente: null, prospecto: true });
await page.goto(BASE + '/clientes');
const burbuja = page.getByRole('button', { name: /Información pendiente/ });
await burbuja.waitFor();
ok((await burbuja.innerText()).includes('2') && await page.locator('tr.clic').count() === 2, 'Lista: la burbuja cuenta los que tienen información pendiente');
await burbuja.click();
ok(await page.locator('tr.clic').count() === 1 && (await page.locator('tr.clic').innerText()).includes('Falta: dirección fiscal'), 'Al dar clic quedan solo los incompletos y dice qué falta');
ok(await page.getByRole('button', { name: 'Prospectos (1)' }).count() === 1, 'También filtra los prospectos');
await page.screenshot({ path: `${OUT}/43_informacion_pendiente.png` });
await page.locator('tr.clic').click();
await page.getByTestId('info-pendiente').getByRole('button', { name: 'Completar' }).click();
f = page.getByRole('dialog', { name: 'Editar cliente' });
await campo(f, 'Dirección de entrega').fill('Calle Cambiada 6, Mazatlán');
const avisoFiscal = f.getByText('Falta la dirección fiscal. Puedes guardar así');
await avisoFiscal.scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/44_editar_sin_direccion_fiscal.png` });
await guardar(f);
await f.waitFor({ state: 'detached' });
ok(clientes[0].direccion === 'Calle Cambiada 6, Mazatlán' && clientes[0].direccion_fiscal === null && clientes[0].rfc === 'PEPJ800101AB1', 'Con RFC y sin dirección fiscal sí se guarda la edición');
ok(await page.getByTestId('info-pendiente').isVisible(), 'La ficha conserva la alerta de lo que falta');
await page.getByTestId('info-pendiente').getByRole('button', { name: 'Completar' }).click();
await campo(f, 'Dirección fiscal').fill('Calle Fiscal 7, Mazatlán');
await guardar(f);
await f.waitFor({ state: 'detached' });
await page.getByTestId('info-pendiente').waitFor({ state: 'detached' });
await page.getByRole('dialog', { name: 'Sin Fiscal' }).getByRole('button', { name: 'Cerrar' }).click();
await page.getByText('Sin clientes con información pendiente.').waitFor();
ok((await burbuja.innerText()).includes('1'), 'Al completarlo sale de la lista de pendientes');
await burbuja.click();
ok(await page.locator('tr.clic').count() === 2, 'Otro clic vuelve a mostrar todos');
ok(caidas.length === 0, `Sin errores de la app ${caidas.join(' | ')}`);
await browser.close();
console.log(resultados.join('\n'));
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
