// Alta de usuarios desde la app, eliminar clientes (director), «Cambiar contraseña» y «Olvidé mi contraseña», en Chrome real con Supabase simulado.
// Uso: PW=<ruta playwright> node e2e/usuarios.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');

const [, , BASE, OUT] = process.argv;
const U = { director: '00000000-0000-0000-0000-0000000000d1', gerente_comercial: '00000000-0000-0000-0000-0000000000a1', vendedor: '00000000-0000-0000-0000-0000000000b1' };
const NUEVO = '00000000-0000-0000-0000-0000000000e9';
const base = () => Object.entries(U).map(([rol, id]) => ({ id, nombre: rol === 'director' ? 'Director' : rol === 'vendedor' ? 'Vendedor Uno' : 'Gerente', usuario: rol, rol, activo: true, creado_en: '2026-12-08' }));

const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

const clientesBase = () => [
  { id: 1, nombre: 'Cliente de ejemplo', tipo_persona: null, telefono: '6691230000', correo: null, direccion: 'Calle Prueba 1', rfc: null, direccion_fiscal: null, vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-08' },
  { id: 2, nombre: 'Hospital con ventas', tipo_persona: 'PM', telefono: '6691112222', correo: null, direccion: 'Av. Siempre 2', rfc: 'HAC010101AB1', direccion_fiscal: 'Av. Siempre 2', vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-08' },
];
async function sesion(page, rol, { funcion, hash = '' } = {}) {
  const uid = U[rol]; const log = { funcion: [], rpc: [], auth: [], storage: [] };
  let clientes = clientesBase();
  await page.route('**/storage/v1/**', async (r) => { log.storage.push({ metodo: r.request().method(), url: r.request().url(), cuerpo: r.request().postDataJSON?.() ?? null }); return r.fulfill({ json: [] }); });
  let perfiles = base();
  await page.route('**/auth/v1/**', async (r) => {
    const req = r.request(); log.auth.push({ metodo: req.method(), ruta: new URL(req.url()).pathname, cuerpo: req.postDataJSON?.() ?? null, url: req.url() });
    if (req.url().includes('/user')) return r.fulfill({ json: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } });
    return r.fulfill({ json: {} });
  });
  await page.route('**/functions/v1/**', async (r) => {
    const req = r.request(); log.funcion.push({ ruta: new URL(req.url()).pathname, cuerpo: req.postDataJSON(), auth: req.headers()['authorization'] });
    const [status, json] = funcion ?? [200, { id: NUEVO, correo: 'nueva@drm.mx' }];
    return r.fulfill({ status, json });
  });
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) {
      const b = req.postDataJSON(); log.rpc.push({ t, b });
      if (t === 'eliminar_cliente') {
        if (b.p_id === 2) return r.fulfill({ status: 400, json: { code: 'P0001', message: 'No se puede eliminar: Hospital con ventas tiene solicitudes registradas y se perdería el historial de ventas y cobranza.' } });
        clientes = clientes.filter((c) => c.id !== b.p_id); return r.fulfill({ json: ['1/ine_frente-1.jpg'] });
      }
      if (t === 'admin_guardar_usuario') perfiles = [...perfiles.filter((p) => p.id !== b.p_id), { id: b.p_id, nombre: b.p_nombre, usuario: 'nueva', rol: b.p_rol, activo: b.p_activo, creado_en: '2026-12-09' }];
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') return send(u.searchParams.get('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'clientes') return send(clientes);
    return send([]);
  });
  if (rol) {
    const ses = { access_token: 'tok-' + rol, refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
    await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  }
  return log;
}

// ---------- Director: alta completa ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'director');
  await page.goto(BASE + '/usuarios');
  await page.getByRole('button', { name: '+ Nuevo usuario' }).click();
  const opciones = await page.locator('#nu-rol option').allInnerTexts();
  ok(opciones.length === 6 && opciones.some((o) => /Gerente/.test(o)) && !opciones.some((o) => /Director/.test(o)), 'Director da de alta gerentes comerciales; el puesto de director ya no se ofrece (ya está registrado)');
  const pass0 = await page.locator('#nu-pass').inputValue();
  await page.getByRole('button', { name: 'Generar' }).click();
  const pass1 = await page.locator('#nu-pass').inputValue();
  ok(pass0.length === 10 && pass1.length === 10 && pass0 !== pass1, 'Genera contraseña temporal de 10 caracteres y «Generar» la cambia');
  await page.locator('#nu-nombre').fill('Ana Ventas');
  await page.locator('#nu-correo').fill('Nueva@DRM.mx');
  await page.locator('#nu-rol').selectOption('vendedor');
  ok(await page.getByRole('button', { name: 'Crear usuario' }).isDisabled(), 'Sin motivo no deja crear (bitácora)');
  await page.locator('#nu-motivo').fill('Ingreso de vendedora');
  await page.screenshot({ path: `${OUT}/U1_nuevo_usuario.png` });
  await page.getByRole('button', { name: 'Crear usuario' }).click();
  await page.getByText('Usuario creado').waitFor();
  const f = log.funcion[0];
  ok(log.funcion.length === 1 && f.ruta.endsWith('/functions/v1/crear-usuario') && f.cuerpo.correo === 'Nueva@DRM.mx' && f.cuerpo.password === pass1 && f.cuerpo.nombre === 'Ana Ventas',
    'Llama a la función crear-usuario con correo, contraseña temporal y nombre');
  ok(f.auth === 'Bearer tok-director', 'La función recibe el token de la sesión del director (no la clave secreta)');
  const g = log.rpc.find((x) => x.t === 'admin_guardar_usuario');
  ok(g && g.b.p_id === NUEVO && g.b.p_rol === 'vendedor' && g.b.p_activo === true && g.b.p_motivo === 'Ingreso de vendedora', 'Luego asigna puesto, lo activa y deja motivo con admin_guardar_usuario');
  const txt = await page.locator('.modal, [role=dialog]').first().innerText().catch(() => page.locator('body').innerText());
  ok(txt.includes('nueva@drm.mx') && txt.includes(pass1), 'Muestra correo y contraseña temporal para compartir');
  await page.screenshot({ path: `${OUT}/U2_usuario_creado.png` });
  await page.getByRole('button', { name: 'Listo' }).click();
  await page.getByRole('cell', { name: 'Ana Ventas' }).waitFor();
  ok(await page.getByText('Usuario nueva@drm.mx creado.').count() === 1, 'La lista se recarga con el usuario nuevo activo');
  ok(!(await page.content()).includes('Authentication › Add user'), 'Ya no pide crear la cuenta en el panel de Supabase');
  await page.close();
}

// ---------- Gerente: puestos limitados y error de la función ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'gerente_comercial', { funcion: [400, { error: 'Ya existe un usuario con ese correo.' }] });
  await page.goto(BASE + '/usuarios');
  await page.getByRole('button', { name: '+ Nuevo usuario' }).click();
  const opciones = await page.locator('#nu-rol option').allInnerTexts();
  ok(opciones.length === 5 && !opciones.some((o) => /Director|Gerente/i.test(o)), 'Gerente comercial no puede dar puesto de director ni gerente');
  await page.locator('#nu-nombre').fill('Repetido');
  await page.locator('#nu-correo').fill('vendedor@prueba.mx');
  await page.locator('#nu-rol').selectOption('almacen');
  await page.locator('#nu-motivo').fill('Prueba');
  await page.getByRole('button', { name: 'Crear usuario' }).click();
  await page.getByText('Ya existe un usuario con ese correo.').waitFor();
  ok(!log.rpc.some((x) => x.t === 'admin_guardar_usuario'), 'Si la función falla, muestra su mensaje y no asigna puesto');
  await page.close();
}

// ---------- Cambiar contraseña con sesión ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/');
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await page.locator('#cc-1').fill('corta'); await page.locator('#cc-2').fill('corta');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  ok(await page.getByText('Usa al menos 8 caracteres.').count() === 1, 'Rechaza contraseña de menos de 8 caracteres');
  await page.locator('#cc-1').fill('NuevaClave2026'); await page.locator('#cc-2').fill('NuevaClave2027');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  ok(await page.getByText('Las dos contraseñas no coinciden.').count() === 1, 'Rechaza si no coinciden');
  await page.locator('#cc-2').fill('NuevaClave2026');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await page.getByText('Contraseña guardada.').waitFor();
  const put = log.auth.find((a) => a.metodo === 'PUT' && a.ruta.endsWith('/user'));
  ok(put && put.cuerpo.password === 'NuevaClave2026', 'Guarda la contraseña nueva en Supabase Auth (updateUser)');
  await page.screenshot({ path: `${OUT}/U3_contrasena_cambiada.png` });
  await page.close();
}

// ---------- Olvidé mi contraseña ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, null);
  await page.goto(BASE + '/');
  await page.getByRole('button', { name: '¿Olvidaste tu contraseña?' }).click();
  await page.locator('#rc-correo').fill('Josue@DRM.mx');
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await page.getByText('Te mandamos un correo a').waitFor();
  const rec = log.auth.find((a) => a.ruta.endsWith('/recover'));
  ok(rec && rec.cuerpo.email === 'josue@drm.mx' && decodeURIComponent(rec.url).includes('redirect_to=' + BASE + '/'), 'Pide a Supabase el correo de recuperación con regreso a la app');
  await page.screenshot({ path: `${OUT}/U4_olvide_contrasena.png` });
  await page.close();
}

// ---------- Entrar con el enlace del correo: obliga a crear contraseña ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/#type=recovery');
  await page.getByText('Crea tu contraseña nueva').waitFor();
  ok(await page.getByRole('button', { name: 'Cancelar' }).count() === 0, 'Al entrar desde el enlace del correo pide crear contraseña y no deja cancelar');
  await page.locator('#cc-1').fill('ClaveSegura1'); await page.locator('#cc-2').fill('ClaveSegura1');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await page.getByText('Contraseña guardada.').waitFor();
  ok(!page.url().includes('#'), 'Después de guardar se limpia el enlace y sigue en la app');
  await page.screenshot({ path: `${OUT}/U5_enlace_correo.png` });
  await page.close();
}

// ---------- Director: eliminar cliente con nota ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'director');
  await page.goto(BASE + '/clientes');
  await page.getByText('Hospital con ventas').click();
  await page.getByRole('button', { name: 'Eliminar cliente' }).click();
  ok(await page.getByRole('button', { name: 'Eliminar', exact: true }).isDisabled(), 'Sin nota del motivo no deja eliminar');
  await page.locator('#ec-motivo').fill('Ya no compra');
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await page.getByText(/se perdería el historial/).waitFor();
  ok(log.storage.length === 0, 'Cliente con ventas: la base lo impide, se explica el motivo y no se borra nada');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.keyboard.press('Escape');
  await page.goto(BASE + '/clientes');
  await page.getByText('Cliente de ejemplo').click();
  await page.getByRole('button', { name: 'Eliminar cliente' }).click();
  await page.locator('#ec-motivo').fill('Lo puse de ejemplo');
  await page.screenshot({ path: `${OUT}/U6_eliminar_cliente.png` });
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await page.getByText('Cliente «Cliente de ejemplo» eliminado. La nota quedó en bitácora.').waitFor();
  const rpc = log.rpc.filter((x) => x.t === 'eliminar_cliente').pop();
  ok(rpc.b.p_id === 1 && rpc.b.p_motivo === 'Lo puse de ejemplo', 'Llama a eliminar_cliente con la nota');
  ok(log.storage.some((x) => x.metodo === 'DELETE' && x.url.includes('/expediente')), 'Borra del bucket los archivos del expediente que devolvió la base');
  ok(await page.getByRole('cell', { name: 'Cliente de ejemplo' }).count() === 0, 'La lista ya no muestra al cliente eliminado');
  await page.close();
}
for (const rol of ['gerente_comercial', 'vendedor']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, rol);
  await page.goto(BASE + '/clientes');
  await page.getByText('Cliente de ejemplo').click();
  await page.getByRole('button', { name: 'Editar datos' }).waitFor();
  ok(await page.getByRole('button', { name: 'Eliminar cliente' }).count() === 0, `${rol}: no ve «Eliminar cliente»`);
  await page.close();
}

await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
