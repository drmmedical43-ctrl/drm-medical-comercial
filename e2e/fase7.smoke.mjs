// Pantallas de la Fase 7 (documento formal PDF, WhatsApp, correo y tipo de cambio) en Chrome real con Supabase simulado.
// Uso: PW=<ruta playwright> node e2e/fase7.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
import { readFileSync } from 'node:fs';

const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', gerente_comercial: '00000000-0000-0000-0000-0000000000a1' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: rol === 'vendedor' ? 'Vendedor Uno' : 'Gerente', usuario: rol, rol, activo: true, creado_en: '2026-12-08' }));
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mazatlan', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const clientes = [
  { id: 1, nombre: 'Hospital Ángeles Culiacán', tipo_persona: 'PM', telefono: '6671234567', correo: 'compras@hospital.mx', direccion: 'Blvd. Sinaloa 1', rfc: 'HAC010101AB1', direccion_fiscal: 'Blvd. Sinaloa 1, Culiacán', vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-01' },
];
const cot = { id: 7, folio: 'COT-0007', cliente_id: 1, vendedor_id: U.vendedor, fecha: hoy, estado: 'confirmada', con_iva: true, subtotal: 720, iva: 115.2, total: 835.2 };
const items = [{ id: 1, cotizacion_id: 7, producto_codigo: 620, descripcion: 'Aguja de Veres', cantidad: 2, precio_lista: 400, precio_aplicado: 360, descuento_pct: 10, importe: 720 }];
const productos = [
  { codigo: 102, nombre: 'Electrodo de prueba 102', precio_lista: 950, descuento_pct: 0, stock: 10, stock_minimo: 5, activo: true },
  { codigo: 620, nombre: 'Aguja de Veres', precio_lista: 400, descuento_pct: 0, stock: 10, stock_minimo: 2, activo: true },
];

const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
let funciones = 0;
async function sesion(page, rol, tc) {
  const uid = U[rol];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/functions/v1/**', (r) => { funciones++; return r.fulfill({ json: { ok: false, error: 'Falta el secreto BANXICO_TOKEN' } }); });
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) {
      if (t === 'tipo_cambio_vigente') return r.fulfill({ json: [tc] });
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') return send(u.searchParams.get('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'clientes') return send(clientes);
    if (t === 'cotizaciones') return send([cot]);
    if (t === 'cotizacion_items') return send(items);
    if (t === 'productos') return send(productos);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
}
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// ---------- Vendedor: catálogo con dólar de respaldo ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'vendedor', { fecha: null, valor: 17.34, fuente: 'Respaldo del Excel (17.34): aún no hay dato oficial', es_respaldo: true, dias_atraso: null });
  await page.goto(BASE + '/catalogo');
  await page.getByTestId('tipo-cambio').getByText('17.3400').waitFor();
  ok((await page.getByTestId('tipo-cambio').innerText()).includes('Respaldo del Excel (17.34)') && await page.getByTestId('tipo-cambio').evaluate((n) => n.className) === 'aviso',
    'Sin dato oficial: el catálogo muestra el 17.34 del Excel etiquetado como respaldo (en aviso)');
  ok(await page.locator('tr', { hasText: 'Electrodo de prueba 102' }).getByText('USD 54.79').count() === 1, 'Código 102 ($950) en dólares de referencia: USD 54.79');
  ok(funciones === 1, 'Como el dato no es de hoy, la app pide una vez la actualización a la función de Banxico');
  await page.close();
}

// ---------- Vendedor: documento formal de la cotización, PNG, WhatsApp y correo ----------
{
  funciones = 0;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await sesion(page, 'vendedor', { fecha: hoy, valor: 18.2345, fuente: 'Banxico FIX (serie SF43718)', es_respaldo: false, dias_atraso: 0 });
  await page.goto(BASE + '/cotizaciones');
  await page.getByRole('cell', { name: 'COT-0007' }).click();
  await page.getByRole('button', { name: /Documento formal/ }).click();
  const doc = page.getByTestId('doc-formal');
  await doc.getByText('Hospital Ángeles Culiacán').waitFor();
  const txt = (await doc.innerText()).replace(/\u00a0/g, ' ');
  ok(['DRM MEDICAL', 'Distribución de Insumos Médicos y Quirúrgicos', 'Monterrey, Nuevo León, México', 'COTIZACIÓN', 'Cliente: Hospital Ángeles Culiacán', 'Vigencia de la cotización: 15 días naturales', 'Forma de pago: A convenir', 'Tiempo de entrega: A convenir'].every((x) => txt.includes(x)), 'Cotización con el formato original: encabezado, cliente, vigencia, forma de pago y entrega');
  ok(txt.includes('$360.00') && txt.includes('$720.00') && txt.includes('$115.20') && txt.includes('$835.20'), 'Documento formal: 2 × 620 a $360 = $720 + IVA $115.20 = $835.20');
  ok(txt.includes('Felix Medrano — Director General') && txt.includes('www.drmmedical.com.mx') && !txt.includes('USD') && !txt.includes('HAC010101AB1'), 'Firma y contacto del original; sin dólares ni RFC');
  ok(await doc.locator('th').first().evaluate((n) => getComputedStyle(n).backgroundColor) === 'rgb(31, 56, 100)', 'Encabezado de la tabla azul #1f3864, como el original');
  ok(funciones === 0, 'Con el dato oficial de hoy no vuelve a pedir la actualización');
  await page.screenshot({ path: `${OUT}/30_vendedor_cotizacion_formal.png`, fullPage: true });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ Descargar PDF' }).click()]);
  const ruta = `${OUT}/31_COT-0007.pdf`; await dl.saveAs(ruta);
  const pdfb = readFileSync(ruta);
  ok(dl.suggestedFilename() === 'COT-0007.pdf' && pdfb.subarray(0, 5).toString() === '%PDF-' && await page.getByRole('button', { name: /PNG/ }).count() === 0, 'Descarga COT-0007.pdf (ya no hay botones de imagen)');
  const wa = await page.getByRole('link', { name: 'WhatsApp' }).getAttribute('href');
  ok(wa === 'https://wa.me/526671234567?text=' + encodeURIComponent('Hola, Hospital Ángeles Culiacán. Le compartimos su cotización COT-0007 de DRM Medical por $835.20.'), 'WhatsApp abre el chat del cliente (52 + 10 dígitos) con el mensaje');
  const mail = await page.getByRole('link', { name: 'Correo' }).getAttribute('href');
  ok(mail.startsWith('mailto:compras@hospital.mx?subject=') && decodeURIComponent(mail).includes('Cotización COT-0007 · DRM Medical'), 'Correo abre un correo al cliente con asunto y mensaje');
  await page.close();
}

// ---------- Celular: compartir con la hoja del sistema ----------
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await sesion(page, 'vendedor', { fecha: hoy, valor: 18.2345, fuente: 'Banxico FIX (serie SF43718)', es_respaldo: false, dias_atraso: 0 });
  await page.addInitScript(() => {
    window.__compartido = null;
    navigator.canShare = (d) => !!d?.files?.length;
    navigator.share = async (d) => { window.__compartido = { n: d.files.length, nombre: d.files[0].name, tipo: d.files[0].type, tam: d.files[0].size, texto: d.text }; };
  });
  await page.goto(BASE + '/cotizaciones');
  await page.getByRole('cell', { name: 'COT-0007' }).click();
  await page.getByRole('button', { name: /Documento formal/ }).click();
  await page.getByTestId('doc-formal').getByText('Hospital Ángeles Culiacán').waitFor();
  await page.getByRole('button', { name: '📤 Compartir PDF' }).click();
  await page.getByText('Listo para compartir.').waitFor();
  const c = await page.evaluate(() => window.__compartido);
  ok(c?.n === 1 && c.nombre === 'COT-0007.pdf' && c.tipo === 'application/pdf' && c.tam > 10000 && c.texto.includes('$835.20'), 'Celular: «Compartir PDF» manda el PDF a la hoja de compartir (WhatsApp, correo…)');
  await page.screenshot({ path: `${OUT}/32_vendedor_compartir_celular.png`, fullPage: true });
  await page.close();
}

await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length} de ${resultados.length} casos de pantalla pasan`);
