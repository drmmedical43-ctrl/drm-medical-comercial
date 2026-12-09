// Pantallas de la Fase 5 (Rendimiento) en Chrome real con Supabase simulado. Los números los calcula la base (probados aparte).
// Uso: PW=<ruta playwright> node e2e/fase5.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');

const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b2', director: '00000000-0000-0000-0000-0000000000d1', gerente_comercial: '00000000-0000-0000-0000-0000000000a1' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: rol + ' prueba', usuario: rol, rol, activo: true, creado_en: '2026-12-08' }));
const vendedores = [{ id: '00000000-0000-0000-0000-0000000000b1', nombre: 'Vendedor Uno' }, { id: U.vendedor, nombre: 'Vendedor Dos' }];
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mazatlan', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function datos({ p_desde, p_hasta, p_vendedor }, rol) {
  const general = rol !== 'vendedor' && !p_vendedor;
  const dias = []; for (let d = new Date(p_desde + 'T12:00:00Z'); d <= new Date(p_hasta + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) dias.push(d.toISOString().slice(0, 10));
  const serie = dias.map((f, i) => ({ fecha: f, ventas: f === hoy ? (general ? 308233.2 : 1264) : (i % 3 === 0 ? 4500 : 0), documentos: f === hoy ? 2 : (i % 3 === 0 ? 1 : 0) }));
  const ventas = serie.reduce((s, p) => s + p.ventas, 0);
  return { desde: p_desde, hasta: p_hasta, vendedor_id: rol === 'vendedor' ? U.vendedor : p_vendedor, general, agrupado: 'dia', ventas, ventas_sin_iva: ventas / 1.16,
    documentos: 2, facturas: 1, facturas_a8: 0, remisiones: 1, ticket_promedio: 632, cotizaciones: 3, cotizaciones_confirmadas: 1, cotizaciones_en_espera: 1, cotizaciones_canceladas: 1,
    monto_cotizado: 7424, conversion_pct: 50, solicitudes: 2, cirugias: 0, con_credito: 0, clientes_nuevos: 1, cobrado: general ? 20000 : 0, clientes_que_liquidaron: general ? 2 : 0,
    cartera_abierta: general ? 182540 : 0, cartera_vencida: 0, serie,
    top_productos: [{ codigo: 620, nombre: 'Aguja de Veres', cantidad: 3, importe: 1200 }],
    por_vendedor: general ? [{ vendedor_id: vendedores[0].id, nombre: 'Vendedor Uno', ventas: 306969.2, documentos: 14, cotizaciones: 7, confirmadas: 5 }, { vendedor_id: U.vendedor, nombre: 'Vendedor Dos', ventas: 1264, documentos: 2, cotizaciones: 3, confirmadas: 1 }] : null };
}

const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
let rpcs = [];
async function sesion(page, rol) {
  const uid = U[rol];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    if (u.pathname.includes('/rpc/')) {
      const body = req.postDataJSON(); rpcs.push({ fn: t, body });
      if (t === 'rendimiento') return r.fulfill({ json: datos(body, rol) });
      if (t === 'avance_metas') {
        const mk = (id, nombre, metaS, metaM, vend, pasado) => ({ vendedor_id: id, nombre, semana_inicio: '2026-12-07', semana_fin: '2026-12-13', meta_semanal: metaS, vendido_semana: vend,
          mes_inicio: '2026-12-01', mes_fin: '2026-12-31', meta_mensual: metaM, vendido_mes: vend, mes_pasado_al_dia: pasado, mes_pasado_total: pasado * 3,
          crecimiento_pct: pasado ? Math.round(1000 * (vend / pasado - 1)) / 10 : null,
          serie: Array.from({ length: 31 }, (_, i) => ({ dia: i + 1, actual: i < 8 ? Math.round(vend * (i + 1) / 8) : null, mes_pasado: Math.round(pasado * 3 * (i + 1) / 30) })) });
        const todos = [mk(vendedores[0].id, 'Vendedor Uno', null, 400000, 306969.2, 250000), mk(U.vendedor, 'Vendedor Dos', 500, 1000, 464, 800)];
        return r.fulfill({ json: { fecha: hoy, vendedores: rol === 'vendedor' ? [todos[1]] : todos.filter((v) => !body.p_vendedor || v.vendedor_id === body.p_vendedor) } });
      }
      if (t === 'vendedores_activos') return r.fulfill({ json: rol === 'vendedor' ? [] : vendedores });
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') { const x = perfiles.filter((p) => p.id === uid); return r.fulfill({ json: one ? x[0] : x }); }
    return r.fulfill({ json: one ? null : [] });
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
}
const ultimo = () => rpcs.filter((x) => x.fn === 'rendimiento').at(-1)?.body;

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// ---------- Vendedor: rendimiento personal (celular) ----------
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Mi rendimiento' }).waitFor();
  await page.getByText('Ventas (con IVA)').waitFor();
  ok(page.url().endsWith('/rendimiento'), 'El vendedor abre en su Rendimiento personal');
  ok(ultimo().p_desde === hoy.slice(0, 8) + '01' && ultimo().p_hasta === hoy && ultimo().p_vendedor === null, 'Por omisión: Mes (del día 1 a hoy), sin pedir otro vendedor');
  ok(await page.getByLabel('Vendedor', { exact: true }).count() === 0 && await page.getByText('Ventas por vendedor').count() === 0, 'El vendedor no tiene filtro de vendedores ni comparativo');
  ok(await page.locator('.recharts-bar-rectangle').count() > 0, 'La gráfica de ventas por día se dibuja');
  await page.getByText('Mis metas').waitFor();
  ok((await page.locator('.kpi', { hasText: 'Meta mensual' }).innerText()).includes('46.4%') && (await page.locator('.kpi', { hasText: 'Meta mensual' }).innerText()).includes('$464.00 de $1,000.00'),
    'Mis metas: lleva $464 de $1,000 (46.4%) del mes');
  ok((await page.locator('.kpi', { hasText: 'Crecimiento contra el mes pasado' }).innerText()).includes('▼ -42.0%'), 'Mis metas: crecimiento ▼ −42% contra el mes pasado (con flecha, no solo color)');
  ok(await page.locator('.recharts-line').count() === 2 && await page.locator('.recharts-reference-line').count() === 1, 'Gráfica de metas: este mes, mes pasado y la línea de la meta');
  ok(await page.getByLabel(/Meta mensual Vendedor/).count() === 0, 'El vendedor no puede ponerse metas');
  await page.screenshot({ path: `${OUT}/18_vendedor_mis_metas_celular.png`, fullPage: true });
  await page.getByRole('button', { name: 'Día', exact: true }).click(); await page.waitForTimeout(300);
  ok(ultimo().p_desde === hoy && ultimo().p_hasta === hoy, 'Día: hoy a hoy');
  ok((await page.locator('.kpi', { hasText: 'Ventas (con IVA)' }).innerText()).includes('$1,264.00'), 'KPI Ventas del día: $1,264.00');
  await page.getByRole('button', { name: 'Semana' }).click(); await page.waitForTimeout(300);
  const d = new Date(hoy + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  ok(ultimo().p_desde === d.toISOString().slice(0, 10), 'Semana: del lunes a hoy');
  await page.screenshot({ path: `${OUT}/16_vendedor_mi_rendimiento_celular.png`, fullPage: true });
  await page.close();
}

// ---------- Director: rendimiento general, por vendedor y personalizado ----------
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'director');
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Rendimiento general' }).waitFor();
  await page.getByText('Ventas por vendedor').waitFor();
  ok(page.url().endsWith('/rendimiento'), 'El director abre en Rendimiento general');
  ok(await page.getByText('Metas de ventas').count() === 1 && await page.getByLabel(/Meta mensual Vendedor/).count() === 0, 'El director ve el avance de metas pero no las captura (solo gerente_comercial)');
  const comp = page.locator('.tarjeta', { hasText: 'Ventas por vendedor' });
  ok(await comp.getByRole('cell', { name: 'Vendedor Uno' }).count() === 1 && await comp.getByRole('cell', { name: 'Vendedor Dos' }).count() === 1, 'Comparativo por vendedor con tabla');
  await page.getByRole('button', { name: 'Personalizado' }).click();
  ok(await page.getByText('Elige la fecha inicial y la final.').count() === 1, 'Personalizado pide las dos fechas antes de consultar');
  await page.getByLabel('Desde').fill('2026-11-01'); await page.getByLabel('Hasta').fill('2026-11-30'); await page.waitForTimeout(400);
  ok(ultimo().p_desde === '2026-11-01' && ultimo().p_hasta === '2026-11-30', 'Personalizado: 1 al 30 de noviembre');
  await page.getByRole('button', { name: 'Ver tabla' }).click();
  ok(await page.locator('.tarjeta', { hasText: 'Ventas por día' }).locator('tbody tr').count() === 30, 'Vista de tabla de la gráfica: 30 días');
  await page.getByRole('button', { name: 'Ver gráfica' }).click();
  await page.getByRole('button', { name: 'Mes' }).click(); await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/17_director_rendimiento_general.png`, fullPage: true });
  await page.getByLabel('Vendedor', { exact: true }).selectOption({ label: 'Vendedor Dos' }); await page.waitForTimeout(400);
  ok(ultimo().p_vendedor === U.vendedor, 'Filtro por vendedor: manda el id del vendedor');
  ok(await page.getByRole('heading', { name: 'Rendimiento de Vendedor Dos' }).count() === 1 && await page.getByText('Ventas por vendedor').count() === 0, 'Con un vendedor elegido, el título cambia y no hay comparativo');
  await page.close();
}

// ---------- Gerente comercial: también rendimiento general ----------
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'gerente_comercial');
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Rendimiento general' }).waitFor();
  ok(page.url().endsWith('/rendimiento') && await page.getByLabel('Vendedor', { exact: true }).count() === 1, 'gerente_comercial abre en Rendimiento general con filtro de vendedor');
  ok(!(await page.locator('body').innerText()).match(/costo|utilidad/i), 'Rendimiento no muestra costos ni utilidades');
  await page.getByLabel('Meta mensual Vendedor Dos').fill('1500');
  await page.getByLabel('Meta semanal Vendedor Dos').fill('400');
  await page.locator('tr', { hasText: 'Vendedor Dos' }).getByRole('button', { name: 'Guardar' }).click(); await page.waitForTimeout(400);
  const gm = rpcs.filter((x) => x.fn === 'guardar_meta');
  ok(gm.length === 2 && gm.some((x) => x.body.p_tipo === 'mensual' && x.body.p_monto === 1500 && x.body.p_inicio === '2026-12-01') && gm.some((x) => x.body.p_tipo === 'semanal' && x.body.p_monto === 400 && x.body.p_inicio === '2026-12-07'),
    'gerente_comercial pone meta semanal ($400) y mensual ($1,500) a Vendedor Dos');
  await page.screenshot({ path: `${OUT}/19_gerente_metas_equipo.png`, fullPage: true });
  await page.close();
}

await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length} de ${resultados.length} casos de pantalla pasan`);
