// Pantallas de la Fase 6 (Renta de equipo, Checklist del día y avisos) en Chrome real con Supabase simulado.
// Las reglas (traslapes, foto, componentes, avisos, cuentas a crédito) las prueba la base aparte (12_casos_fase6.sql).
// Uso: PW=<ruta playwright> node e2e/fase6.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');

const [, , BASE, OUT] = process.argv;
const U = {
  gerente_comercial: '00000000-0000-0000-0000-0000000000a1',
  vendedor: '00000000-0000-0000-0000-0000000000b2', director: '00000000-0000-0000-0000-0000000000d1',
  almacen: '00000000-0000-0000-0000-0000000000c1', cobranza: '00000000-0000-0000-0000-0000000000e1',
};
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: rol === 'vendedor' ? 'Vendedor Dos' : rol + ' prueba', usuario: rol, rol, activo: true, creado_en: '2026-12-08' }));
perfiles.push({ id: '00000000-0000-0000-0000-0000000000b1', nombre: 'Vendedor Uno', usuario: 'vendedor1', rol: 'vendedor', activo: true, creado_en: '2026-12-08' });
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mazatlan', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dia = (n) => { const d = new Date(hoy + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// PNG 8×8 válido (para que el navegador lo pueda reducir antes de subirlo)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAIAQMAAAD+wSzIAAAABlBMVEX///+/v7+jQ3Y5AAAADklEQVQI12P4AIX8EAgALgAD/aNpbtEAAAAASUVORK5CYII=', 'base64');

const clientes = [{ id: 1, nombre: 'Hospital Ángeles Culiacán', tipo_persona: 'PM', telefono: '6671234567', correo: null, direccion: 'Blvd. Sinaloa 1', rfc: 'HAC010101AB1', direccion_fiscal: 'Blvd. Sinaloa 1', vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-01' }];
const componentes = [
  { id: 11, equipo_id: 1, nombre: 'Cámara 1688', cantidad: 1, activo: true },
  { id: 12, equipo_id: 1, nombre: 'Cable de luz', cantidad: 2, activo: true },
  { id: 13, equipo_id: 1, nombre: 'Monitor 4K', cantidad: 1, activo: true },
];
const rentas = [
  { id: 5, folio: 'REN-0005', equipo_id: 1, equipo: 'Torre Stryker 1688', cliente_id: 1, cliente: 'Hospital Ángeles Culiacán', vendedor_id: U.vendedor, fecha_inicio: dia(3), fecha_fin: dia(5), estado: 'reservada', importe: 15000, con_credito: false, anticipo: 0 },
  { id: 6, folio: 'REN-0006', equipo_id: 1, equipo: 'Torre Stryker 1688', cliente_id: 2, cliente: 'Clínica del Valle', vendedor_id: '00000000-0000-0000-0000-0000000000b1', fecha_inicio: dia(-1), fecha_fin: dia(1), estado: 'en_curso', importe: 30000, con_credito: true, anticipo: 5000 },
];
const movs = [{ id: 1, renta_id: 6, tipo: 'salida', foto_path: 'rentas/6/salida/1.jpg', completo: true, notas: null, registrado_en: dia(-1) + 'T15:00:00Z' }];

const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
let rpcs = []; let escrituras = []; let subidas = [];

async function sesion(page, rol, { equipoEstado = 'disponible', checklist = [], avisos = [] } = {}) {
  const uid = U[rol];
  const estado = { checklist: structuredClone(checklist), avisos: structuredClone(avisos) };
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/storage/v1/**', (r) => { subidas.push(new URL(r.request().url()).pathname); return r.fulfill({ json: { Key: 'evidencias/x', Id: 'x' } }); });
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop(); const m = req.method();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    if (u.pathname.includes('/rpc/')) {
      const body = req.postDataJSON(); rpcs.push({ fn: t, body });
      if (t === 'mi_checklist_hoy') return r.fulfill({ json: estado.checklist });
      if (t === 'marcar_checklist') {
        const x = estado.checklist.find((c) => c.marca_id === body.p_marca);
        Object.assign(x, { hecho: body.p_hecho, marcado_por: rol + ' prueba', marcado_en: new Date().toISOString() });
        return r.fulfill({ json: null });
      }
      if (t === 'checklists_pendientes') return r.fulfill({ json: [
        { rol: 'almacen', usuario_id: U.almacen, nombre: 'Almacén Uno', total: 3, hechos: 1, no_hechos: 1, sin_marcar: 1, pendientes: [{ texto: 'Revisar caducidades', origen: 'puesto', estado: 'no_hecho' }, { texto: 'Preparar la salida de Torre Stryker 1688 (REN-0005, 11/12)', origen: 'auto', estado: 'sin_marcar' }] },
        { rol: 'vendedor', usuario_id: U.vendedor, nombre: 'Vendedor Dos', total: 2, hechos: 2, no_hechos: 0, sin_marcar: 0, pendientes: [] },
        { rol: 'vendedor', usuario_id: '00000000-0000-0000-0000-0000000000b1', nombre: 'Vendedor Uno', total: 3, hechos: 1, no_hechos: 0, sin_marcar: 2, pendientes: [{ texto: 'Revisar agenda de cirugías', origen: 'puesto', estado: 'sin_marcar' }, { texto: 'Atender 1 pendiente(s) de tu Flujo de trabajo', origen: 'auto', estado: 'sin_marcar' }] }] });
      if (t === 'ocupacion_equipo') return r.fulfill({ json: rentas.map((x) => ({ fecha_inicio: x.fecha_inicio, fecha_fin: x.fecha_fin, estado: x.estado })) });
      if (t === 'crear_renta') return r.fulfill({ json: { id: 7, folio: 'REN-0007' } });
      return r.fulfill({ json: null });
    }
    if (m !== 'GET') { escrituras.push({ t, m, body: req.postDataJSON(), q: u.search });
      if (t === 'avisos') estado.avisos = [];
      return r.fulfill({ status: m === 'POST' ? 201 : 204, body: '' }); }
    if (t === 'perfiles') { const x = (one || u.searchParams.get('id')) ? perfiles.filter((p) => p.id === uid) : perfiles; return r.fulfill({ json: one ? x[0] : x }); }
    if (t === 'avisos') return r.fulfill({ json: estado.avisos });
    if (t === 'equipos') return r.fulfill({ json: [{ id: 1, nombre: 'Torre Stryker 1688', numero_serie: 'S-1688-01', descripcion: 'Torre de laparoscopía', estado: equipoEstado, tarifa: equipoEstado === 'disponible' ? 15000 : null }] });
    if (t === 'equipo_componentes') return r.fulfill({ json: componentes });
    if (t === 'v_calendario_rentas') return r.fulfill({ json: rol === 'vendedor' ? rentas.filter((x) => x.vendedor_id === uid) : rentas });
    if (t === 'renta_movimientos') return r.fulfill({ json: movs });
    if (t === 'clientes') return r.fulfill({ json: rol === 'vendedor' ? clientes : clientes });
    if (t === 'checklist_puntos') return r.fulfill({ json: [{ id: 1, rol: 'vendedor', texto: 'Revisar agenda de cirugías', orden: 10, activo: true }] });
    return r.fulfill({ json: one ? null : [] });
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
}
const ult = (fn) => rpcs.filter((x) => x.fn === fn).at(-1)?.body;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// ---------- Vendedor (celular): abre en su checklist, la marca; renta para su cliente ----------
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await sesion(page, 'vendedor', { checklist: [
    { marca_id: 1, texto: 'Revisar agenda de cirugías', orden: 10, hecho: null, marcado_por: null, marcado_en: null, origen: 'puesto' },
    { marca_id: 3, texto: 'Tus ventas van bajas (62% de lo esperado a hoy para tu meta): busca prospectos nuevos', orden: 1004, hecho: null, marcado_por: null, marcado_en: null, origen: 'auto' },
    { marca_id: 2, texto: 'Visitar Hospital Ángeles', orden: 20, hecho: true, marcado_por: 'vendedor prueba', marcado_en: hoy + 'T15:10:00Z', origen: 'personal' }] });
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Checklist del día' }).waitFor();
  ok(page.url().endsWith('/checklist'), 'Con puntos sin marcar, la app abre primero en la Checklist del día');
  await page.getByText('Te faltan').waitFor();
  ok(await page.getByText('Te faltan 2 de 3 puntos por marcar.').count() === 1, 'Muestra cuántos puntos faltan');
  ok((await page.locator('.check-punto', { hasText: 'busca prospectos' }).innerText()).includes('La app') && (await page.locator('.check-punto', { hasText: 'Visitar Hospital' }).innerText()).includes('Personal'),
    'Se distinguen los puntos del puesto, los personales y los que pone la app (ventas bajas → prospectos)');
  ok(await page.getByRole('tab').count() === 0 && await page.getByRole('button', { name: 'Pendientes por puesto' }).count() === 0, 'El vendedor solo ve su checklist (no la de otros puestos)');
  await page.screenshot({ path: `${OUT}/20_vendedor_checklist_celular.png`, fullPage: true });
  await page.getByRole('group', { name: 'Revisar agenda de cirugías' }).getByRole('button', { name: '✓ Hecho' }).click();
  await page.getByRole('group', { name: /busca prospectos/ }).getByRole('button', { name: '✓ Hecho' }).click();
  await page.getByText('Checklist de hoy completa.').waitFor();
  ok(rpcs.some((x) => x.fn === 'marcar_checklist' && x.body.p_marca === 1 && x.body.p_hecho === true), 'Marca «Hecho» con la función de la base (quién y hora los pone la base)');
  ok((await page.locator('.check-punto', { hasText: 'Revisar agenda' }).innerText()).includes('vendedor prueba'), 'Se ve quién lo marcó y a qué hora');

  await page.goto(BASE + '/renta');
  await page.getByRole('heading', { name: 'Renta de equipo' }).waitFor();
  await page.getByText('REN-0005', { exact: true }).waitFor();
  ok(await page.getByText('REN-0006').count() === 0, 'El vendedor solo ve sus rentas');
  if (dia(3).slice(5, 7) !== hoy.slice(5, 7)) await page.getByRole('button', { name: 'Mes siguiente' }).click();
  await page.getByRole('gridcell', { name: `${Number(dia(3).slice(8))} reservado` }).first().waitFor({ timeout: 3000 }).catch(() => {});
  ok(await page.getByRole('gridcell', { name: `${Number(dia(3).slice(8))} reservado` }).count() >= 1, 'Calendario: los días de su renta salen como reservados');
  if (dia(3).slice(5, 7) !== hoy.slice(5, 7)) await page.getByRole('button', { name: 'Mes anterior' }).click();
  ok(await page.getByRole('button', { name: 'Registrar salida' }).count() === 0 && await page.getByRole('button', { name: 'Equipos y componentes' }).count() === 0,
    'El vendedor no registra salida/regreso ni administra equipos');
  await page.screenshot({ path: `${OUT}/21_vendedor_renta_calendario_celular.png`, fullPage: true });
  await page.getByRole('button', { name: '+ Nueva renta' }).click();
  await page.getByPlaceholder(/Buscar cliente/).fill('Hosp'); await page.getByRole('dialog').locator('.res', { hasText: 'Hospital Ángeles Culiacán' }).click();
  await page.getByLabel('Inicio').fill(dia(4)); await page.getByLabel('Fin').fill(dia(6));
  ok(await page.getByText('El equipo ya está ocupado en parte de esas fechas').count() === 1 && await page.getByRole('button', { name: 'Registrar renta' }).isDisabled(),
    'Fechas que chocan con otra renta: avisa y no deja registrar');
  await page.getByLabel('Inicio').fill(dia(10)); await page.getByLabel('Fin').fill(dia(12));
  ok(await page.getByLabel('Importe de la renta').inputValue() === '15000', 'El importe viene con la tarifa fija que puso el director ($15,000)');
  await page.getByLabel('Importe de la renta').fill('');
  await page.getByRole('button', { name: 'Registrar renta' }).click();
  ok(await page.getByText('Captura el importe de la renta.').count() === 1, 'Sin importe no se registra');
  await page.getByLabel('Importe de la renta').fill('18000');
  await page.getByLabel(/A crédito/).check(); await page.getByLabel('Anticipo').fill('3000');
  await page.getByRole('button', { name: 'Registrar renta' }).click();
  ok(await page.getByText('El importe es distinto a la tarifa: anota el motivo').count() === 1, 'Importe distinto a la tarifa: pide el motivo');
  await page.getByLabel('Motivo del importe distinto a la tarifa').fill('Cotización especial por 2 días');
  await page.getByLabel('El cliente pide IVA').check();
  ok((await page.getByRole('dialog').innerText()).includes('Total: $20,880.00 ($18,000.00 + IVA $2,880.00)'), 'El cliente pide IVA: total $20,880 ($18,000 + IVA)');
  await page.screenshot({ path: `${OUT}/27_vendedor_nueva_renta_tarifa_iva_celular.png`, fullPage: true });
  await page.getByRole('button', { name: 'Registrar renta' }).click();
  await page.getByText('Renta REN-0007 registrada.').waitFor();
  const cr = ult('crear_renta');
  ok(cr.p_equipo === 1 && cr.p_cliente === 1 && cr.p_inicio === dia(10) && cr.p_fin === dia(12) && cr.p_importe === 18000 && cr.p_con_credito === true && cr.p_anticipo === 3000 && cr.p_con_iva === true && cr.p_notas === 'Cotización especial por 2 días',
    'Nueva renta a crédito con IVA: importe $18,000, anticipo $3,000 y el motivo');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Cancelar renta' }).click();
  ok(await page.getByText('El motivo es obligatorio.').count() === 1, 'Cancelar pide motivo');
  await page.getByLabel('Motivo').fill('El hospital pospuso la cirugía');
  await page.getByRole('button', { name: 'Cancelar renta' }).click();
  await page.getByText('Renta REN-0005 cancelada.').waitFor();
  ok(ult('cancelar_renta')?.p_renta === 5 && ult('cancelar_renta')?.p_motivo === 'El hospital pospuso la cirugía', 'El vendedor cancela su renta reservada con motivo');
  await page.close();
}

// ---------- Almacén: salida y regreso con foto y revisión de componentes ----------
{
  rpcs = []; subidas = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'almacen', { checklist: [{ marca_id: 9, texto: 'Revisar caducidades', orden: 10, hecho: true, marcado_por: 'almacen prueba', marcado_en: hoy + 'T14:00:00Z', origen: 'puesto' }] });
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Almacén' }).first().waitFor();
  ok(page.url().endsWith('/almacen'), 'Con la checklist ya marcada, almacén abre en su pantalla de trabajo');
  await page.goto(BASE + '/renta');
  await page.getByText('REN-0006', { exact: true }).waitFor();
  ok(await page.getByRole('button', { name: 'Cancelar', exact: true }).count() === 0, 'Almacén no cancela rentas');
  await page.getByRole('button', { name: 'Registrar salida' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar salida' }).click();
  ok(await page.getByText('La foto es obligatoria.').count() === 1, 'Salida sin foto: no se registra');
  await page.getByLabel('Foto del equipo').setInputFiles({ name: 'torre.png', mimeType: 'image/png', buffer: PNG });
  await page.getByLabel('Presentes de Cámara 1688').fill('1');
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar salida' }).click();
  ok(await page.getByText('Revisa todos los componentes.').count() === 1, 'Salida con componentes sin revisar: no se registra');
  await page.getByLabel('Presentes de Cable de luz').fill('1'); await page.getByLabel('Presentes de Monitor 4K').fill('1');
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar salida' }).click();
  ok(await page.getByText('El equipo no sale incompleto').count() === 1, 'Salida incompleta (1 de 2 cables): no sale');
  await page.locator('tr', { hasText: 'Cable de luz' }).getByRole('button', { name: 'Completo' }).click();
  await page.screenshot({ path: `${OUT}/22_almacen_salida_renta.png`, fullPage: true });
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar salida' }).click();
  await page.getByText('Salida de REN-0005 registrada.').waitFor();
  const sal = ult('registrar_salida_renta');
  ok(subidas.some((p) => p.includes('/evidencias/rentas/5/salida/') && p.endsWith('.jpg')) && sal.p_foto.startsWith('rentas/5/salida/'),
    'La foto se sube reducida a evidencias/rentas/5/salida/ y se manda su ruta');
  ok(sal.p_revision.length === 3 && sal.p_revision.find((x) => x.componente_id === 12).cantidad_presente === 2, 'Manda la revisión de los 3 componentes');

  await page.getByRole('button', { name: 'Registrar regreso' }).click();
  await page.getByLabel('Foto del equipo').setInputFiles({ name: 'torre.png', mimeType: 'image/png', buffer: PNG });
  for (const c of ['Cámara 1688', 'Monitor 4K']) await page.locator('tr', { hasText: c }).getByRole('button', { name: 'Completo' }).click();
  await page.getByLabel('Presentes de Cable de luz').fill('1'); await page.getByLabel('Notas de Cable de luz').fill('El hospital se quedó un cable');
  ok(await page.getByText(/Regreso incompleto: falta Cable de luz/).count() === 1, 'Regreso con faltante: avisa que el equipo quedará en revisión');
  await page.screenshot({ path: `${OUT}/23_almacen_regreso_incompleto.png`, fullPage: true });
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar regreso' }).click();
  await page.getByText(/Regreso de REN-0006 registrado INCOMPLETO/).waitFor();
  const reg = ult('registrar_regreso_renta');
  ok(reg.p_renta === 6 && reg.p_foto.startsWith('rentas/6/regreso/') && reg.p_revision.find((x) => x.componente_id === 12).cantidad_presente === 1
    && reg.p_revision.find((x) => x.componente_id === 12).notas === 'El hospital se quedó un cable', 'El regreso incompleto se registra con foto, faltante y nota');
  await page.close();
}

// ---------- Director: aviso de regreso incompleto, liberar equipo, componentes y checklists de todos ----------
{
  rpcs = []; escrituras = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'director', { equipoEstado: 'en_revision', checklist: [{ marca_id: 20, texto: 'Poner la tarifa fija de renta de Torre Stryker 1688', orden: 1001, hecho: null, marcado_por: null, marcado_en: null, origen: 'auto' }],
    avisos: [{ id: 1, tipo: 'regreso_incompleto_renta', titulo: 'Torre Stryker 1688 regresó incompleta · REN-0006', mensaje: 'Falta: Cable de luz (1 de 2). El equipo quedó en revisión.', creado_en: hoy + 'T18:00:00Z' }] });
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Checklist del día' }).waitFor();
  ok(page.url().endsWith('/checklist'), 'El director también abre en su checklist si tiene puntos sin marcar');
  ok(await page.getByRole('region', { name: 'Avisos' }).getByText('Torre Stryker 1688 regresó incompleta · REN-0006').count() === 1, 'Banner de aviso: la torre regresó incompleta');
  await page.getByRole('button', { name: 'Pendientes por puesto' }).click();
  await page.getByText('Revisar caducidades').waitFor();
  ok((await page.locator('.tarjeta', { hasText: 'Almacén Uno' }).innerText()).includes('1 de 3 hechos') && (await page.locator('.tarjeta', { hasText: 'Almacén Uno' }).innerText()).includes('marcado «no hecho»'),
    'Pendientes al cierre por persona: Almacén Uno 1 de 3, con lo no hecho y lo sin marcar');
  ok(await page.locator('.tarjeta', { hasText: 'Vendedor Uno' }).count() === 1 && await page.locator('.tarjeta', { hasText: 'Vendedor Dos' }).count() === 1 && await page.getByText('1 de 3 personas con su checklist completa.').count() === 1,
    'Cada vendedor tiene su propia checklist (personal y por puesto)');
  await page.screenshot({ path: `${OUT}/24_director_checklists_pendientes.png`, fullPage: true });
  await page.getByRole('button', { name: 'Puntos de cada puesto' }).click();
  await page.getByLabel('Para').selectOption({ label: 'Solo Vendedor Dos' });
  await page.getByLabel('Nuevo punto').fill('Confirmar cirugías de mañana');
  await page.getByRole('button', { name: 'Agregar', exact: true }).click();
  await page.getByText('Punto agregado').waitFor();
  const pt = escrituras.find((x) => x.t === 'checklist_puntos');
  ok(pt?.m === 'POST' && pt.body.rol === 'vendedor' && pt.body.usuario_id === U.vendedor && pt.body.texto === 'Confirmar cirugías de mañana' && ult('generar_checklists') !== undefined,
    'Dirección captura un punto personal para Vendedor Dos y se agrega a su checklist de hoy');

  await page.goto(BASE + '/renta');
  await page.getByText('REN-0006', { exact: true }).waitFor();
  ok(await page.getByText('Regresó incompleto: no se puede rentar').count() === 1 && await page.getByText('En revisión', { exact: true }).count() >= 1, 'El equipo se ve «En revisión»');
  ok(await page.locator('tr', { hasText: 'REN-0006' }).getByRole('button', { name: /📷 Salida/ }).count() === 1, 'Se puede ver la foto de la salida');
  await page.screenshot({ path: `${OUT}/25_director_renta_en_revision.png`, fullPage: true });
  await page.getByRole('button', { name: 'Liberar equipo' }).click();
  await page.getByLabel('Motivo').fill('Se repuso el cable de luz');
  await page.getByRole('dialog').getByRole('button', { name: 'Liberar equipo' }).click();
  await page.getByText('Torre Stryker 1688 está disponible de nuevo.').waitFor();
  ok(ult('liberar_equipo')?.p_equipo === 1 && ult('liberar_equipo')?.p_motivo === 'Se repuso el cable de luz', 'Director libera el equipo con motivo');
  await page.getByRole('region', { name: 'Avisos' }).getByRole('button', { name: 'Atendido' }).click();
  await page.waitForTimeout(400);
  const av = escrituras.find((x) => x.t === 'avisos');
  ok(av?.m === 'PATCH' && av.body.atendido_por === U.director && av.q.includes('id=eq.1') && await page.getByRole('region', { name: 'Avisos' }).count() === 0, '«Atendido» quita el aviso del banner');

  await page.getByRole('button', { name: 'Equipos y componentes' }).click();
  await page.getByLabel('Nueva tarifa').fill('15000');
  await page.getByRole('button', { name: 'Guardar tarifa' }).click(); await page.waitForTimeout(300);
  ok(ult('fijar_tarifa_equipo')?.p_equipo === 1 && ult('fijar_tarifa_equipo')?.p_tarifa === 15000, 'El director pone la tarifa fija de la torre ($15,000)');
  await page.getByLabel('Nuevo componente').fill('Insuflador'); await page.getByLabel('Cantidad').fill('1');
  await page.getByRole('button', { name: 'Agregar componente' }).click(); await page.waitForTimeout(300);
  const cp = escrituras.find((x) => x.t === 'equipo_componentes');
  ok(cp?.m === 'POST' && cp.body.equipo_id === 1 && cp.body.nombre === 'Insuflador' && cp.body.cantidad === 1, 'Director agrega un componente a la torre');
  await page.screenshot({ path: `${OUT}/26_director_equipos_componentes.png`, fullPage: true });
  await page.close();
}

// ---------- Gerente comercial: ve la tarifa pero no la pone ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'gerente_comercial', { checklist: [] });
  await page.goto(BASE + '/renta');
  await page.getByRole('button', { name: 'Equipos y componentes' }).click();
  ok(await page.getByLabel('Nueva tarifa').count() === 0 && await page.getByText('Tarifa fija de renta:').count() === 1, 'gerente_comercial ve la tarifa pero solo el director la pone');
  await page.close();
}

// ---------- Cobranza: no ve Renta; checklist completa → abre en Cobranza ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'cobranza', { checklist: [{ marca_id: 30, texto: 'Llamar a cuentas vencidas', orden: 10, hecho: false, marcado_por: 'cobranza prueba', marcado_en: hoy + 'T15:00:00Z', origen: 'puesto' }] });
  await page.goto(BASE + '/');
  await page.waitForURL(/\/cobranza$/);
  ok(page.url().endsWith('/cobranza'), 'Checklist marcada (aunque sea «no hecho»): cobranza abre en Cobranza');
  ok(await page.getByRole('link', { name: /Checklist del día/ }).count() === 1 && await page.getByRole('link', { name: /Renta de equipo/ }).count() === 0, 'Cobranza tiene Checklist en el menú y no Renta');
  await page.close();
}

await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length} de ${resultados.length} casos de pantalla pasan`);
