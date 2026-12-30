# Fase 7 · Conexiones finales y revisión completa de casos (v12)

**Resultado:** todas las pruebas pasan sobre bases nuevas con los scripts 01 a 18.

| Prueba | Casos |
|---|---|
| Base de datos, fases 1 a 7 (11 archivos) | 311 |
| Folios con capturas simultáneas (2 vendedores × 200 solicitudes) | 404 folios consecutivos, ninguno repetido |
| Pantallas, fases 2 a 7 | 140 |
| Lógica de la app (vitest) | 29 |

Resultados completos: `docs/fase7/resultado_base_datos_todas.txt` y `docs/fase7/resultado_pantallas_todas.txt`.

## Qué se construyó

### Tipo de cambio del dólar (script 18 y función `tipo-cambio`)
- **Fuente oficial:** Banxico, tipo de cambio FIX (serie SF43718, API SIE). Lo trae una Edge Function de Supabase y lo guarda en `tipo_cambio`. La clave de servicio solo vive en el servidor de Supabase, nunca en la app.
- **Cuándo se actualiza:** de lunes a viernes a las 12:30 de Mazatlán (pg_cron + pg_net), y además la app lo pide una vez si el dato no es del día.
- **Respaldo:** si no hay dato del día se usa el último oficial, con su fecha y «hace N días». Si nunca hubo uno, el 17.34 del Excel, etiquetado «Respaldo del Excel (17.34)» y en aviso amarillo.
- **Dónde se ve:** Catálogo (aviso arriba y columna «USD ref.») y el pie del documento formal (con la referencia en dólares del total).

### Documento formal y compartir en PNG
- **Cotización:** botón «Documento formal · PNG, WhatsApp y correo». El documento lleva:
  - logo real y banda celeste #00b0f0 con «COTIZACIÓN» y el folio;
  - datos del cliente (RFC y dirección fiscal si los tiene) y quién atiende;
  - renglones con el precio aplicado (con descuento), subtotal, IVA y total;
  - tipo de cambio con su fuente y fecha.
- **Solicitud:** el mismo documento como SOL. FACTURA (banda turquesa) o SOL. REMISIÓN (banda ámbar, sin IVA), con método y forma de pago, uso CFDI y anticipo.
- **Botones:**
  - «Compartir PNG»: en el celular abre la hoja de compartir (WhatsApp, correo, etc.) con la imagen.
  - «Descargar PNG»: imagen al doble de resolución.
  - «WhatsApp»: abre el chat del cliente (52 + sus 10 dígitos) con el mensaje.
  - «Correo»: abre un correo al cliente con asunto y mensaje. Solo aparece activo si el cliente tiene correo.

### WhatsApp y correo en Cobranza
En el detalle de una cuenta abierta, «Recordar por WhatsApp» y «Recordar por correo» abren el chat o el correo del cliente con el folio, el saldo y el vencimiento.

## Publicación en Vercel y Supabase (lo haces tú: desde aquí no tengo acceso a tus cuentas)

1. **Extensiones** (Database › Extensions): activa `pg_cron` y `pg_net`. Con eso, las checklists se generan solas a las 6:00 y el tipo de cambio se actualiza a las 12:30.
2. **SQL:** en el SQL Editor de Supabase corre `17_ajustes_fase6.sql` y luego `18_fase7_tipo_cambio.sql`. Si activas las extensiones después, vuelve a correr el 17 y el 18; los dos se pueden correr de nuevo sin error.
3. **Token de Banxico:** pide el token gratuito en banxico.org.mx › SieAPIRest › «Token». Guárdalo en Supabase › Edge Functions › Secrets como `BANXICO_TOKEN`.
4. **Edge Function:** con la CLI de Supabase, corre `supabase functions deploy tipo-cambio --no-verify-jwt`. La carpeta es `supabase/functions/tipo-cambio`, con `index.ts` y `banxico.ts`. Va sin JWT porque solo escribe el dato oficial de Banxico y la llama el cron.
5. **Vercel:**
   - New Project › importa `drmmedical43-ctrl/drm-medical-comercial`. Vercel detecta Vite: Build `npm run build`, Output `dist`.
   - En Environment Variables pon solo `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (los de `.env.example`). Nunca pongas la service_role.
   - `vercel.json` ya redirige las rutas internas (/cobranza, /renta…) a la app.
6. **Supabase Auth** (Authentication › URL Configuration): pon como Site URL el dominio de Vercel (por ejemplo `https://drm-medical-comercial.vercel.app`) y agrégalo a Redirect URLs.
7. **Probar en el celular:** abre el dominio, inicia sesión y usa «Agregar a pantalla de inicio» para instalarla como app (PWA).

## Revisión completa de casos v10 + v12

Cada caso del documento, con la prueba que lo cubre y su resultado. Todas las pruebas se corrieron hoy sobre bases nuevas.

| Caso | Números exactos | Prueba | Resultado |
|---|---|---|---|
| **v10** Código 102 a $950 (no $1,300) | lista $950 | I4, Q3 (06) | PASA |
| **v10** Código 2 a $1,500 (no $4,200) | lista $1,500 | I5, Q4 (06) | PASA |
| **v10** FACT-0002 por $928 | $800 + $128 | V1, R1-2 (07) | PASA |
| **v10** Código 176 | $59.28 + $9.48 = $68.76 | Q2 (06) | PASA |
| **v10** Cotización 620/210 | 3 × 620 + 2 × 210 = $4,200 | Q1 (06) | PASA |
| **v10** Descuento $360 contra lista $400 y rechazo arriba de lista | $835.20; $401 rechazado | Q5, Q6 (06), R1a (03) | PASA |
| **v10** Entrega con foto obligatoria | | V4, V5, V8 (07); pantalla Envíos (F3) | PASA |
| **v10** Cobranza FACT-0002 $2,436 con anticipo $436, abono $500 y liquidación $1,500 | financiado $2,000 | R2-4 (08) | PASA. Con R2 (confirmado por ti el 2026-12-08) $2,000 financiados son contado y no nace cuenta. El abono y la liquidación exacta se prueban con S2 a S6 (08). |
| **v10** Papelería PF/PM y su reutilización | | S2 (02), E3 a E7 (06) | PASA |
| **v10** Procedimientos y «Re-utilizar» | A8 11 × $1,500 + IVA = $19,140 | P1 a P9 (07, 08) | PASA. El folio de la prueba es otro, porque depende del orden de captura. |
| **v10** Reestructuras 60→90 y 90→30, rechazo a gerente | | RE1, RE3 (08), RE (02) | PASA |
| **R1** Desde cotización 2 × 620 a $360 | $720 + $115.20 = $835.20 | R1-1 (07), R1b (03) | PASA |
| **R1** Sin cotización, lista $400 | $800 + $128 = $928 | R1-2 (07), R1c (03) | PASA |
| **R1** Editar precio en la solicitud | rechazado | R1-3a, R1-3c (07) | PASA |
| **R1** Cirugía 3 × 620 a $360, consumo 2 | A8 $720 + $115.20 = $835.20 | R1-4, R1-5 (07) | PASA |
| **R2** $30,000 − $8,000 | $22,000 → C, 30 días | R2-1 (08) | PASA |
| **R2** $60,000 − $15,000 | $45,000 → B, 60 días | R2-2 (08) | PASA |
| **R2** $12,000 − $3,000 | $9,000 → contado | R2-3 (08) | PASA |
| **R3** $69,600 abierto, crédito de $20,000 | nace con autorización especial | R3-1 (08) | PASA |
| **R3** Gerente intenta autorizar | rechazado | R3-2 (08), R3 (02) | PASA |
| **R3** Cobranza aprueba con motivo | bitácora con quién, cuándo, motivo, $69,600 y $20,000 | R3-4, R3-6 (08) | PASA |
| **R4** Rangos | $10,000.00 contado · $10,000.01 C · $50,000.00 B · $50,000.50 A | R4-1 a R4-4 (08) | PASA |
| **Seguridad** Vendedor lee `producto_costos` | 0 filas, escritura rechazada | S1, S1b (02), I9 (06) | PASA |
| **Seguridad** Vendedor abre fotos del expediente | sin acceso | S2b, S2c (02), E6 (06) | PASA |
| **Cuenta** $20,000 vencida + abono $5,000 | saldo $15,000, EXTREMA cerrada, vencida sigue | C0, C2 (02), S1, S2 (08) | PASA |
| **Folios** Dos usuarios al mismo tiempo | 404 consecutivos y sin repetirse | `04_folios_concurrentes.sh` | PASA |
| **Renta** Torre del 10 al 11 de diciembre y otra el 11 | rechazada por traslape | RN1 (12) | PASA |
| **Renta** Regreso sin foto | rechazado | RG1 (12) | PASA |
| **Renta** Regreso con componente faltante | en revisión y aviso a gerente_comercial y director | RG2 a RG4 (12); pantalla (F6) | PASA |
| **Checklist** Almacén abre la app en la mañana | ve su checklist del día primero | CK2 (12); pantalla (F6) | PASA |
| **Fase 7** Tipo de cambio oficial con fecha y respaldo 17.34 | | TC1 a TC6 (14); pantalla (F7) | PASA |

## Pendientes que siguen marcados (no se inventaron pantallas)

Lote, caducidad, FEFO, reserva de producto, compatibilidad y conciliación general.

## Ajuste: alta de usuarios, contraseñas y clientes por vendedor (2026-12-09)

**Alta desde la app.** Usuarios › «+ Nuevo usuario» (director y gerente_comercial; el gerente no puede dar puesto de director ni gerente).
La cuenta la crea la Edge Function `crear-usuario` (la clave service_role solo vive en Supabase); después la app asigna nombre, puesto y
activación con `admin_guardar_usuario` (bitácora con motivo). Se muestra la contraseña temporal para compartirla.

**Contraseñas.** Menú › «Cambiar contraseña». En el inicio de sesión, «¿Olvidaste tu contraseña?» manda un enlace por correo;
al abrirlo la app pide crear la contraseña nueva (también con enlaces de invitación).

**Clientes (script 20).** Vendedor: solo sus clientes. Director, gerente_comercial y cobranza: todos. Almacén y entrega: solo los clientes
de lo que les acaba de llegar (solicitud autorizada o surtida, cirugía entregada que espera consumo, renta reservada o en curso) y de lo
que esa persona surtió, entregó o registró en renta. Envíos: almacén y entrega ven los que están en camino y los suyos; cobranza ve todos.
Cada solicitud muestra quién vendió, autorizó, sacó de almacén y entregó. En «Nuevo usuario» ya no se ofrece el puesto de director
(ya está registrado); el director sí da de alta gerentes comerciales.

### Pasos en Supabase
1. SQL Editor: correr `supabase/v12/19_usuarios_acceso.sql` (permite a la función leer perfiles; solo lectura).
2. Edge Functions › Deploy a new function › Via editor: cambiar el nombre a exactamente `crear-usuario` **antes** de Deploy y pegar
   `supabase/functions/crear-usuario/index.ts`. «Verify JWT» puede quedar encendido o apagado: la función revisa sesión y puesto.
3. Authentication › URL Configuration: Site URL = dominio de Vercel y agregarlo en Redirect URLs (para el enlace de «Olvidé mi contraseña»).
4. SQL Editor: correr `supabase/v12/20_clientes_almacen_entrega.sql`.
5. Vercel redepliega solo al subir a main.

Pruebas: `e2e/usuarios.smoke.mjs` 17/17; `15_casos_clientes_operacion.sql` 14/14; base 311 + 14; pantallas 141 + 17; vitest 29/29.

## Ajuste: eliminar clientes, prospectos y pedidos de contado (2026-12-09)

- **Eliminar cliente (script 21):** solo el director, con nota obligatoria (bitácora con copia de los datos). Si el cliente tiene
  solicitudes, facturas/remisiones, créditos, cuentas, saldos a favor o rentas, la base no lo deja borrar.
- **Prospectos (script 22):** todo cliente nuevo nace como prospecto; solo lo ve su vendedora (pestaña Prospectos) y dirección.
  Pasa a Clientes cuando se autoriza un pedido suyo (contado aceptado por Cobranza o financiado autorizado) o sale una renta.
  Si la cotización se cancela o vence, sigue como prospecto. La app no puede cambiar ese dato.
- **Pedido de contado:** la vendedora genera la solicitud y aparece en Flujo de trabajo. Cobranza (o el director) da «Aceptar pedido»
  al recibir el pago (con nota opcional): reemplaza la autorización de director/gerente y pasa directo a almacén. Si en 7 días
  no se acepta, la base cancela la solicitud y su cotización (reloj `drm-pedidos-vencidos` cada hora y al abrir Flujo de trabajo).
- **Financiado:** sin cambios (cobranza/director deciden el crédito; director o gerente autorizan).
- **Flujo de trabajo:** vendedora (cotizaciones en espera, pedidos de contado con días restantes, cancelados por falta de pago,
  avisos de crédito), cobranza (pedidos por aceptar, créditos por revisar), director y gerente (todo lo anterior más financiados
  listos para autorizar).

Pasos: SQL Editor → correr `21_eliminar_cliente.sql` (si no se ha corrido) y `22_prospectos_pedidos_contado.sql`.
Pruebas: base 16_casos_eliminar_cliente (10) y 17_casos_prospectos_contado (15); pantallas e2e/flujo.smoke.mjs (20).

## Ajuste: cadena de checklists, reasignar clientes y producto apartado (script 23, 2026-12-09)

- **Reasignar:** `reasignar_clientes(de, a, motivo)` (director/gerente) pasa todos los clientes y cotizaciones en espera de un vendedor
  a otro activo; aviso en Clientes y punto en la checklist de director y gerente.
- **Apartado:** `stock_disponible()`; lo autorizado sin surtir queda apartado; la existencia baja al surtir. Catálogo y Almacén muestran
  Existencia / Apartado / Disponible; la alerta de mínimo usa lo disponible.
- **Cadena de checklists:** puntos automáticos nuevos (generar pedido, recordar pago, aceptar pedido, autorización especial,
  autorizar financiado, consumo, A8, CONTPAQi, cuentas por vencer, stock mínimo, reasignar). Se actualizan al abrir la checklist y se
  marcan solos cuando ya no hay pendiente (lo que marcó la persona se respeta). Mapa «Cómo se conecta» en Checklist.
Pruebas: 18_casos_cadena_stock (18), e2e/cadena.smoke.mjs (9).

## Ajuste: importar existencias y precio inicial (script 24, 2026-12-09)

- Catálogo › «Importar stock (Excel)» (almacén y dirección): busca encabezados CÓDIGO/CLAVE y EXISTENCIA/STOCK/CANTIDAD, vista previa,
  `importar_stock` (movimiento «importacion»), avisa códigos que no están en el catálogo y lista los productos activos en 0 para
  corroborar («Ajustar stock» o «Dar de baja» = inactivo con `baja_producto`). Filtro «Solo en cero».
- «Poner precio» (`poner_precio_inicial`): almacén o dirección, solo para artículos en $0 (621 y 1000); los cambios de precio siguen
  siendo de dirección.
- La carga inicial del catálogo se entrega aparte (trae costos, no va al repo): usa `importar_productos` a nombre del director.
Pruebas: 19_casos_importar_stock (13), e2e/stock.smoke.mjs (8), vitest importarStock (3).

## Ajuste: PDF, facturar desde cotización, nota del vendedor (script 25)
- Cotización / solicitud: «Compartir PDF» y «Descargar PDF» (el cliente lo abre como PDF). El correo indica que el PDF va adjunto.
- Facturación muestra «Cotizaciones confirmadas por facturar»: solo las confirmadas que aún no tienen solicitud, para no duplicar facturas. «Facturar» abre la solicitud ya cargada.
- Cantidades vacías con «1» de ejemplo; no se guarda un renglón en 0.
- «Nota para cobranza» del vendedor en la solicitud (script `25_nota_vendedor.sql`, correr después del 24).

## Ajuste: enviar cotización por correo con Gmail (script 26)
1. Correr `supabase/v12/26_envio_correo_cotizacion.sql` (después del 25).
2. En la cuenta de Gmail que enviará: Verificación en 2 pasos y una «Contraseña de aplicación» (myaccount.google.com/apppasswords).
3. Secretos en Supabase › Edge Functions › Secrets: `GMAIL_USUARIO` (la cuenta) y `GMAIL_APP_PASSWORD` (las 16 letras). Opcional `CORREO_NOMBRE`.
4. Publicar la función `enviar-cotizacion` (Via Editor: escribir el nombre antes de Deploy y pegar `enviar-cotizacion-un-archivo.ts`).
5. En Cotizaciones aparece «✉ Enviar por correo» solo si el cliente tiene correo. Cada intento queda en bitácora (quién, a qué correo, fecha y hora, éxito o error) y se ve en la misma cotización. Gmail permite unos 500 destinatarios al día. Usa el puerto 465 (Supabase bloquea 25 y 587).

## Ajuste: papelería al facturar, pago a 15 días y celular (script 27)
- Factura para un cliente NUEVO (prospecto): pide la papelería según el tipo de persona (PF: INE frente y reverso, constancia fiscal, comprobante de domicilio; PM: además acta constitutiva). Se sube ahí mismo en la solicitud. Un cliente que ya está en la base usa lo de su expediente.
- «Pago a 15 días (sin financiamiento)»: la vendedora lo marca al generar un pedido de contado; Cobranza (o el director) lo acepta en Flujo de trabajo › «Aceptar con pago a 15 días» sin recibir el pago. Pasa a almacén y se abre una cuenta a 15 días en Cobranza (corre desde la entrega). Queda en bitácora. Sin monto máximo.
- El alta de cliente dice «Celular (WhatsApp) *» (ya era obligatorio, 10 dígitos).
- Correr `27_papeleria_factura_pago15.sql` después del 26.

## Ajuste: el director elimina solicitudes canceladas (script 28)
- En el detalle de una solicitud **cancelada**, el director ve «🗑 Eliminar solicitud» (pide nota). Se borran sus renglones, su factura o remisión cancelada, su crédito y su cuenta. La bitácora guarda la nota y una copia.
- No se elimina si tuvo envío, pagos, saldo a favor o re-utilización. Si venía de una cotización confirmada, esa cotización vuelve a «por facturar».
- Correr `28_eliminar_solicitud.sql` después del 27.

## Ajuste: el director elimina cotizaciones (script 29)
- En cualquier cotización (incluida confirmada) el director ve «🗑 Eliminar cotización» (pide nota). Se borran sus renglones; la bitácora guarda la nota y una copia.
- Si ya tiene solicitud, primero hay que cancelar y eliminar la solicitud (script 28).
- Correr `29_eliminar_cotizacion.sql` después del 28.

## Ajuste: importar cartera y clientes, remisión de contado, datos fiscales al facturar y PDF (script 30)
- Cobranza › Cuentas › «📥 Importar cartera (Excel)» (cobranza y director): un renglón por factura con adeudo. Obligatorias Cliente, Folio, Fecha (desde cuándo corre el plazo) y Total; opcionales Pagado o Saldo, Plazo (vacío = R4 por monto), Celular, RFC, Correo, Vendedor. Cada adeudo queda como cuenta «importada» con vencimiento y estado calculados; lo ya pagado entra como pago «importado» (no cuenta en el KPI del periodo). El mismo folio no se duplica. Plantilla: `/plantillas/plantilla_cartera.xlsx`.
- Clientes › «📥 Importar clientes (Excel)»: entran como clientes en base de datos (no prospectos). Obligatorias Nombre, Celular, Dirección. Plantilla: `/plantillas/plantilla_clientes.xlsx`.
- Alta de cliente: «Nuevo (prospecto)» o «Ya era cliente (base de datos)». Datos fiscales opcionales (se piden al facturar).
- Solicitud: la remisión es solo de contado (no hereda «parciales» de la factura; desde el 22/12/2026 sí puede pedir pago a 15 días, ver abajo). Si un cliente sin RFC pide factura, sus datos fiscales se capturan ahí mismo.
- Documento formal: solo PDF (se quitaron los botones de imagen). «Enviar por correo» adjunta el PDF: volver a publicar `enviar-cotizacion`.
- Correr `30_importar_cartera_clientes.sql` después del 29.

## Ajuste: factura con papelería incompleta, Cobranza pide documentos (script 31)
- La factura de un cliente nuevo ya **no se detiene** si faltan documentos (ninguno, 1 o 2): se envía a Cobranza como siempre. RFC y dirección fiscal siguen siendo obligatorios para factura.
- Cobranza (o dirección) abre la solicitud (Flujo de trabajo › «Ver solicitud», o desde la revisión de crédito en Cobranza) y ve «Papelería del cliente» con sus archivos. Si algo falta o no se lee: escribe la nota y «📄 Pedir documentos a la vendedora».
- A la vendedora le aparece en Flujo de trabajo › «Cobranza te pide documentos»: «Ver y subir», sube al expediente y avisa con «✓ Ya los subí».
- Cobranza lo ve «Por revisar» en su Flujo de trabajo: «✓ Documentos correctos» lo cierra, o vuelve a pedir. Cada pedido queda en bitácora. Pedir documentos no detiene el pedido: Cobranza decide cuándo aceptarlo.
- Correr `31_documentos_cobranza.sql` después del 30.

## Ajuste: stock mínimo al importar y aviso de pedidos que no alcanzan (script 32)
- Importar existencias (Catálogo › Importar stock) acepta el encabezado **SKU** de CONTPAQi y una columna opcional **MÍNIMO**: si trae número se pone ese stock mínimo; vacía = el producto conserva el suyo.
- Regla propuesta del mínimo (`minimo_sugerido`): de 1 a 20 piezas → 35 % redondeado hacia arriba (9 → 4); más de 20 → 25 % hacia arriba, nunca menos de 7 (100 → 25). Existencia 0 y rentas: sin mínimo. Almacén puede cambiar cualquier mínimo en Catálogo.
- Alerta a almacén (ya existía): cuando lo disponible (existencia − apartado) llega al mínimo → Almacén › Alertas de stock, Catálogo y su checklist. Ahora Almacén también ve «Pedidos que no alcanzan».
- Vendedora: al capturar una cotización o solicitud, cada renglón avisa «No alcanza» (sin existencia, o lo que hay ya está apartado). En Flujo de trabajo › «Tus pedidos que no alcanzan» y en el detalle de la solicitud. Cobranza y dirección también los ven. No bloquea: es aviso.
- Correr `32_stock_minimo_faltantes.sql` después del 31.

## Ajuste: historial de compras de un cliente que ya se tenía (script 33)
- Un cliente dado de alta como «Ya era cliente (base de datos)» entra directo a **Clientes** (no a Prospectos).
- Opcional: «Veces que ha comprado» y «Monto facturado en total» (todas sus compras antes de la app). Se capturan al darlo de alta, en «Editar datos» y con esas dos columnas en el Excel de clientes. Se ven en el detalle del cliente («Antes de la app»).
- Es solo informativo: no toca existencias del catálogo, ni ventas, cobranza o rendimiento.
- Correr `33_historial_previo_cliente.sql` después del 32.

## Ajuste: varios puestos por usuario (script 34)
- Usuarios › «+ Nuevo usuario» o «Editar»: un **puesto principal** y, en «También cubre», los demás que cubra la persona. La lista y el menú muestran todos.
- La persona ve las secciones y tiene los permisos de todos sus puestos, una sola checklist con los puntos de todos, y los avisos de cada uno. La app abre en la pantalla del puesto principal. Si uno es de dirección, ese queda como principal.
- Se mantienen las reglas: solo el director da o modifica puestos de dirección (también como adicionales), nadie cambia los suyos, y cada cambio pide motivo y queda en bitácora con todos los puestos.
- Quien tiene Ventas y Cobranza puede aceptar pedidos que esa misma persona vendió.
- Para programar: los permisos se revisan con `tiene_rol(...)` (base) y `tieneRol(perfil, ...)` (app). `mi_rol()` y `perfil.rol` son solo el puesto principal.
- Correr `34_varios_puestos.sql` después del 33 y antes de publicar la app. No hay que volver a publicar funciones.
Pruebas: 29_casos_varios_puestos (28), e2e/puestos.smoke.mjs (12).

## Ajuste: remisión de contado con pago a 15 días, sin datos fiscales
- En «Nueva solicitud», la remisión también muestra «Pago a 15 días». No pide RFC, dirección fiscal ni papelería. La factura los sigue pidiendo.
- Cobranza (o el director) la acepta en Flujo de trabajo con «🗓 Aceptar con pago a 15 días»: pasa a almacén y nace su cuenta a 15 días, que corre desde la entrega.
- Solo cambia la pantalla: no hay script SQL que correr (la base ya lo permitía con el 27).

## Ajuste: cambiar la forma de pago y pagar con dos formas (script 35)
- En el detalle de una solicitud **pendiente**, su vendedora (o dirección) ve «💳 Cambiar forma de pago»: contado, contado a 15 días o crédito. La remisión no lleva crédito. Ya aceptada o autorizada, no se cambia.
- Al pasar a crédito nace la revisión de Cobranza con las reglas de siempre (nivel, plazo, papelería, autorización especial). Un crédito ya decidido no se vuelve a pedir con otro anticipo desde aquí; sí puede pasar a contado.
- Al pasar de crédito a contado se retira el crédito y empieza de nuevo la semana para pagar. El crédito retirado deja de contar en los KPI de créditos; queda copia en la bitácora («cambio_pago»), igual que todo cambio.
- «+ Agregar segunda forma de pago» al crear la solicitud o al cambiar el pago. En venta directa de contado se puede poner cuánto se paga con la segunda (opcional) y la app calcula el resto. En crédito y cirugía se guardan las dos formas sin importe.
- Cobranza ve las dos formas, y «pago modificado» con fecha, en su Flujo de trabajo.
- Correr `35_cambiar_pago_dos_formas.sql` después del 34, **antes** de publicar la app.

## Ajuste: pasar entre prospectos y clientes con confirmación del gerente (script 36)
- Clientes › abrir la ficha › «Editar datos»: arriba dice en qué lista está y trae «⇄ Pasar a prospectos» o «⇄ Pasar a clientes». Pide un motivo.
- **Vendedora:** queda como petición, en los dos sentidos. El cliente no se mueve hasta que gerente_comercial o el director lo confirma. Puede retirarla, y si no se acepta ve por qué.
- **gerente_comercial y director:** la confirman en Flujo de trabajo o en Clientes; «No aceptar» pide decir por qué. Al gerente le sale también en su checklist. Si ellos mismos hacen el cambio en «Editar datos», se aplica al momento.
- Un cliente con pedidos autorizados, rentas, cuentas por cobrar o saldo a favor no regresa a prospectos.
- Sigue igual: al confirmarse un pedido, el prospecto pasa solo a clientes; si había una petición pendiente, se cierra.
- «Ya era cliente» solo se puede marcar al dar de alta (10 minutos, antes 1 día), para que no se use en lugar de esta confirmación.
- Todo queda en bitácora («cambio_tipo_cliente»).
- Correr `36_pasar_prospecto_cliente.sql` después del 35, **antes** de publicar la app.
Pruebas: 32_casos_prospecto_cliente (28), e2e/prospecto-cliente.smoke.mjs (12).

## Ajuste: clínica u hospital / persona física, contacto y alta sin celular (script 37)
- Al registrar un cliente o prospecto se elige **Clínica u hospital** o **Persona física**. Clínica pide con quién se tiene contacto y su puesto (RH, Doctor(a), Dueño(a), Ventas u Otro, que se escribe). Persona física queda igual que antes y toma sola el tipo fiscal PF.
- «Guardar sin celular por ahora»: se guarda sin celular, con la advertencia «⚠ Falta celular» en la lista y en la ficha.
- Sin celular no se guarda una cotización, factura o remisión. Se agrega ahí mismo, en los datos del cliente, sin salir de la pantalla. También lo revisa la base.
- La renta muestra la advertencia pero no se detiene. La importación por Excel sigue pidiendo celular.
- Los clientes que ya estaban dicen «Tipo de cliente: Sin definir» en su ficha, con el botón «Elegir clínica o persona física» (abre «Editar datos», donde se pone tipo, contacto y puesto).
- Correr `37_tipo_contacto_sin_celular.sql` después del 36, **antes** de publicar la app.
Pruebas: 33_casos_tipo_contacto_celular (17), e2e/tipo-celular.smoke.mjs (22).

## Ajuste: guardar sin celular siempre disponible (script 38)
- «Guardar sin celular por ahora» sale en todas las altas y también al editar un cliente que ya tenía celular (antes ahí no salía). Alerta: «Debes registrar el celular para hacer cotizaciones y solicitudes».
- Una cotización en espera cuyo cliente quedó sin celular no se confirma hasta agregarlo; sí se puede cancelar.
- Correr `38_quitar_celular.sql` después del 37. La app se puede publicar antes o después: sin el 38, solo falla quitar un celular ya capturado.

## Ajuste: información pendiente de clientes (sin script)
- Un cliente con RFC y sin dirección fiscal ya se puede guardar. Queda la alerta; la dirección fiscal se sigue pidiendo para facturar o dar crédito.
- Clientes: la burbuja «⚠ Información pendiente» dice cuántos hay entre clientes y prospectos; al dar clic la lista muestra solo esos, con lo que le falta a cada uno. En la ficha, «Completar» abre «Editar datos».
- Cuenta como pendiente: celular, dirección fiscal (si hay RFC), RFC (si hay dirección fiscal), tipo de cliente sin definir y dirección de entrega (los que entraron de la cartera sin ella). No tener RFC no cuenta: el de contado no lo necesita.
Pruebas: e2e/tipo-celular.smoke.mjs (29).

## Cotización con el formato original de DRM (2026-12-29)

- El PDF de la cotización (descargar, compartir y correo) usa el formato de «Cotizacion_Tierra_Santa.pdf»: mismo logo, letra, colores y posiciones, en hoja carta. Las solicitudes de factura y remisión no cambian.
- Textos fijos del original: vigencia de 15 días naturales, forma de pago y entrega «a convenir», notas y firma de Felix Medrano.
- Como en el original, no muestra folio, RFC, celular, vendedor ni dólares; el folio va en el nombre del archivo. Sin IVA, se omiten el renglón y la nota de IVA.
- Si los insumos no caben en una hoja, sigue en otra con el encabezado de la tabla.
- Prueba: `e2e/formato-cotizacion.smoke.mjs`.

## Paquetería en la cotización (script 39, 2026-12-29)

- Campo opcional «Paquetería / envío fuera de la ciudad» (no es el transporte local). Suma al subtotal, lleva IVA si la cotización lo lleva y sale como renglón en el PDF.
- La solicitud y su factura o remisión heredan el monto y no se edita. Se captura solo en la cotización. En cirugía se cobra completa aunque el consumo sea menor. Cuenta dentro de las ventas de Rendimiento y Metas.
- Pasos: correr `supabase/v12/39_paqueteria_cotizacion.sql` y volver a publicar la función `enviar-cotizacion` (sin publicarla, el correo se envía igual con el PDF correcto, pero la tabla del mensaje no muestra el renglón).
- Pruebas: `34_casos_paqueteria.sql` (12) y `e2e/formato-cotizacion.smoke.mjs` (9).
