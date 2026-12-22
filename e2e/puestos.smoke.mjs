// Varios puestos por usuario (script 34): alta, edición, menú y acciones sumadas, en Chrome real con Supabase simulado.
// Uso: PW=<ruta playwright> node e2e/puestos.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');

const [, , BASE, OUT] = process.argv;
const DIR = '00000000-0000-0000-0000-0000000000d1'; const ANA = '00000000-0000-0000-0000-0000000000e1'; const NUEVO = '00000000-0000-0000-0000-0000000000e9';
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const persona = (id, nombre, rol, extra = []) => ({ id, nombre, usuario: nombre.toLowerCase(), rol, roles_extra: extra, puestos: [rol, ...extra], activo: true, creado_en: '2026-12-08' });

async function abrir(perfiles, uid, ruta, viewport = { width: 1280, height: 900 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 }); const rpc = [];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: { id: uid, aud: 'authenticated', role: 'authenticated', email: 'x@prueba.mx' } }));
  await page.route('**/functions/v1/**', (r) => r.fulfill({ json: { id: NUEVO, correo: 'nueva@drm.mx' } }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    if (u.pathname.includes('/rpc/')) {
      const b = req.postDataJSON(); rpc.push({ t, b });
      if (t === 'admin_guardar_usuario') perfiles = [...perfiles.filter((p) => p.id !== b.p_id), persona(b.p_id, b.p_nombre, b.p_rol, b.p_roles_extra)];
      return r.fulfill({ json: ['mi_checklist_hoy', 'pedidos_sin_stock', 'vendedores_activos'].includes(t) ? [] : null });
    }
    if (t === 'perfiles') { const x = u.searchParams.get('id') ? perfiles.filter((p) => p.id === uid) : perfiles; return r.fulfill({ json: one ? x[0] : x }); }
    if (t === 'clientes') return r.fulfill({ json: [{ id: 1, nombre: 'Hospital Ejemplo', telefono: '6691230000', direccion: 'Calle 1', vendedor_id: DIR, activo: true }] });
    if (t === 'solicitudes' && u.searchParams.get('estado') === 'eq.pendiente') {
      const propias = u.searchParams.get('vendedor_id');
      return r.fulfill({ json: propias ? [] : [{ id: 5, folio: 'FAC-0005', tipo: 'remision', flujo: 'venta_directa', cliente_id: 1, vendedor_id: DIR, estado: 'pendiente', total: 950, subtotal: 950, creado_en: new Date().toISOString() }] });
    }
    return r.fulfill({ json: one ? null : [] });
  });
  const ses = { access_token: 'tok', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: 'x@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  await page.goto(BASE + ruta);
  return { page, rpc };
}
const menu = async (page) => { await page.locator('.menu-lateral nav a').first().waitFor({ state: 'attached' }); return (await page.locator('.menu-lateral nav a').allInnerTexts()).join('|'); };
const director = persona(DIR, 'Director', 'director');

// ---------- Alta con 3 puestos ----------
{
  const { page, rpc } = await abrir([director], DIR, '/usuarios');
  await page.getByRole('button', { name: '+ Nuevo usuario' }).click();
  await page.locator('#nu-nombre').fill('Ana Tres'); await page.locator('#nu-correo').fill('nueva@drm.mx');
  await page.locator('#nu-rol').selectOption('almacen');
  const g = page.getByRole('group', { name: 'También cubre' });
  ok(await g.getByLabel('Almacén').count() === 0 && await g.getByLabel('Director').count() === 0, 'No repite el principal ni ofrece Director en altas');
  await g.getByLabel('Cobranza').check(); await g.getByLabel('Entrega').check();
  await page.locator('#nu-motivo').fill('Cubre tres áreas');
  await page.screenshot({ path: `${OUT}/V1_alta_varios_puestos.png` });
  await page.getByRole('button', { name: 'Crear usuario' }).click();
  await page.getByRole('button', { name: 'Listo' }).click();
  const b = rpc.find((x) => x.t === 'admin_guardar_usuario').b;
  ok(b.p_rol === 'almacen' && b.p_roles_extra.join() === 'cobranza,entrega', 'Alta: manda el puesto principal y los 2 adicionales');
  await page.getByRole('cell', { name: 'Ana Tres', exact: true }).waitFor();
  ok(/Almacén · Cobranza · Entrega/.test(await page.locator('tr', { hasText: 'Ana Tres' }).innerText()), 'La lista muestra los tres puestos');
  await page.close();
}

// ---------- Usuario ya creado: agregar y quitar ----------
{
  const { page, rpc } = await abrir([director, persona(ANA, 'Ana', 'almacen')], DIR, '/usuarios');
  const editar = () => page.locator('tr', { hasText: 'Ana' }).getByRole('button', { name: 'Editar' }).click();
  const g = page.getByRole('group', { name: 'También cubre' }); const motivo = page.locator('.campo', { hasText: 'Motivo (bitácora)' }).locator('input');
  await editar(); await g.getByLabel('Cobranza').check(); await motivo.fill('Cubre cobranza');
  await page.screenshot({ path: `${OUT}/V2_editar_varios_puestos.png` });
  await page.getByRole('button', { name: 'Guardar' }).click(); await page.getByText('Usuario guardado.').waitFor();
  ok(rpc.at(-1).b.p_roles_extra?.join() === 'cobranza' || rpc.some((x) => x.b?.p_roles_extra?.join() === 'cobranza'), 'A un usuario ya creado se le agrega Cobranza');
  await page.locator('tr', { hasText: 'Almacén · Cobranza' }).waitFor();
  await editar(); ok(await g.getByLabel('Cobranza').isChecked(), 'Al volver a editar aparece marcada');
  await g.getByLabel('Cobranza').uncheck(); await motivo.fill('Ya no cubre'); await page.getByRole('button', { name: 'Guardar' }).click();
  await page.locator('tr', { hasText: 'Almacén · Cobranza' }).waitFor({ state: 'detached' });
  ok(rpc.filter((x) => x.t === 'admin_guardar_usuario').at(-1).b.p_roles_extra.length === 0, 'Se le puede quitar');
  await page.close();
}

// ---------- La persona con varios puestos ----------
{
  const { page } = await abrir([persona(ANA, 'Ana', 'almacen')], ANA, '/');
  const m = await menu(page); await page.waitForURL('**/almacen');
  ok(!/Cobranza/.test(m) && /Almacén/.test(m), 'Solo Almacén: no ve Cobranza (como hasta hoy)');
  await page.close();
}
{
  const { page } = await abrir([persona(ANA, 'Ana', 'almacen', ['cobranza', 'entrega'])], ANA, '/');
  const m = await menu(page); await page.waitForURL('**/almacen');
  ok(/Almacén/.test(m) && /Cobranza/.test(m) && /Flujo de trabajo/.test(m) && /Envíos/.test(m) && !/Usuarios/.test(m) && !/Cotizaciones/.test(m), 'Almacén + Cobranza + Entrega: ve las secciones de los tres y ninguna de más; abre en Almacén');
  ok(/Almacén · Cobranza · Entrega/.test(await page.locator('.menu-lateral .pie').innerText()), 'El menú dice sus tres puestos');
  await page.screenshot({ path: `${OUT}/V3_menu_tres_puestos.png` });
  await page.getByRole('link', { name: /Cobranza/ }).click(); await page.waitForURL('**/cobranza');
  ok(await page.getByRole('heading', { name: 'Cobranza' }).count() > 0, 'Abre la sección de Cobranza');
  await page.close();
}
{
  const { page } = await abrir([persona(ANA, 'Ana', 'vendedor', ['cobranza']), director], ANA, '/flujo');
  await page.getByText('FAC-0005').waitFor();
  ok(await page.getByRole('button', { name: /Aceptar pedido/ }).count() === 1, 'Ventas + Cobranza: en Flujo de trabajo ve y acepta los pedidos de todas');
  await page.close();
}
{
  const { page } = await abrir([persona(ANA, 'Ana', 'vendedor', ['almacen'])], ANA, '/flujo');
  await page.getByText('Nada pendiente').waitFor();
  ok(await page.getByText('FAC-0005').count() === 0, 'Ventas + Almacén: en Flujo de trabajo solo ve lo suyo');
  await page.close();
}

await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
