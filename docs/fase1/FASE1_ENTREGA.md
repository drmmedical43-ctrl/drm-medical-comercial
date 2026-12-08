# DRM Medical v12 · Fase 1: Base de datos y seguridad

Estado: **construida y probada en PostgreSQL 16 local con simulador de Supabase** (Auth, roles anon/authenticated, Storage). Aún **no** se ha corrido en tu proyecto de Supabase.

## Cómo instalar
Supabase › SQL Editor › New query › pega y corre **en orden** (un script por vez):

| # | Script | Qué crea |
|---|---|---|
| 01 | `01_base_perfiles_bitacora.sql` | Roles (`director`, `gerente_comercial`, `vendedor`, `almacen`, `entrega`, `cobranza`), `perfiles` ligada a Supabase Auth, `mi_rol()`, `bitacora` de solo inserción, alta/baja de usuarios con bitácora |
| 02 | `02_catalogo_costos.sql` | `productos` (lista), **`producto_costos` aparte**, cambio de precio con motivo y bitácora, movimientos de stock, alertas de stock, tipo de cambio |
| 03 | `03_clientes_expediente.sql` | `clientes` (RFC opcional; si se captura, válido), expediente `cliente_documentos` PF/PM, `papeleria_estado()` (dice qué falta sin mostrar fotos) |
| 04 | `04_ventas_folios_precios.sql` | Secuencias de folios COT/FACT/REM/REN, cotizaciones (descuento solo a la baja), solicitudes con anticipo (R2) y precio heredado/congelado (R1), facturas/remisiones con `contpaqi_folio` y `contpaqi_uuid`, envíos con foto obligatoria |
| 05 | `05_renta_checklists_avisos.sql` | Equipos y componentes, rentas REN- con **candado de traslape**, salida/regreso con foto obligatoria, avisos por rol, checklists diarias |
| 06 | `06_credito_cobranza.sql` | `nivel_credito()` (R4, única fuente), créditos con R3, cuentas sin columna de saldo, pagos (liquidación solo exacta), restructuras, «Re-utilizar», **vista `v_cobranza_cuentas`** |
| 07 | `07_rls_permisos.sql` | RLS en las 30 tablas, permisos por rol, anon sin acceso |
| 08 | `08_storage.sql` | Buckets **privados** `expediente` y `evidencias` con políticas por rol |

El script 01 se detiene solo si detecta el esquema anterior (v1) en el proyecto.

## Resultados de las pruebas (0 fallas)

**Seguridad: producto_costos**
- Vendedor lee `producto_costos` → **0 filas** (RLS). Intenta escribir o modificar un costo → rechazado.
- Ninguna otra tabla o vista tiene columnas de costo. gerente_comercial sí ve los 2 costos de prueba.
- Sin sesión (anon): catálogo y costos → *permission denied*.

**Seguridad: expediente privado**
- Vendedor sube la INE de su cliente → guardado.
- Vendedor intenta ver o descargar fotos del expediente → **0 archivos visibles**, así que Storage no le firma URL. Tampoco ve los registros del expediente.
- Vendedor sí sabe qué falta: «ine_reverso, constancia_fiscal, comprobante_domicilio».
- Subir a un cliente de otro vendedor → rechazado. Cobranza sí ve la foto; Almacén no.

**Saldo y alerta EXTREMA (`v_cobranza_cuentas`)**
- Cuenta de $20,000, vencida hace 5 días, sin pagos → vencida **y** EXTREMA.
- Abono de $5,000 → saldo **$15,000**, EXTREMA **cerrada**, vencida **sigue**.
- Liquidación por $14,000 (saldo $15,000) → rechazada. Pago de $15,000.01 → rechazado.
- Editar un pago o el total de la cuenta (aun como administrador) → rechazado. Ninguna tabla guarda saldo.
- Vendedor no ve Cobranza ni puede registrar pagos.

**Folios simultáneos**
- El usuario A guarda y tarda 3 s en confirmar; B guarda en medio → A = REM-0001, B = REM-0002.
- Dos vendedores guardan 200 solicitudes cada uno al mismo tiempo → **401 folios, 401 distintos, FACT-0001 a FACT-0401, consecutivos sin huecos**, intercalados entre los dos.
- Un vendedor intenta tomar un folio a mano → rechazado.

**Bitácora de solo inserción**
- Cambio de precio con motivo → registrado (quién, cuándo, antes/después, motivo). Cambio sin motivo → rechazado.
- Modificar, borrar o vaciar la bitácora (aun como administrador) → rechazado. El vendedor no la lee ni escribe.

**Adelantos de fases siguientes (solo el candado de la base; las pantallas y sus pruebas completas van en su fase)**
- R1: cotización 2 × 620 a $360 → solicitud hereda $360 aunque la app mande $999: **$720 + $115.20 = $835.20**; sin cotización: **$928**; editar el precio del renglón → rechazado; $401 contra lista $400 → rechazado.
- RFC: factura a cliente sin RFC → rechazada; el mismo cliente sí compra con remisión.
- R4/R2: $10,000.00 contado · $10,000.01 C · $50,000.00 B · $50,000.50 A · $22,000 C · $45,000 B · $9,000 contado.
- R3: cliente con saldo abierto → crédito nace «requiere autorización especial»; gerente_comercial autoriza, decide o restructura → rechazado; Cobranza acepta sin autorización → rechazado; Cobranza autoriza con motivo → bitácora con saldo abierto y monto.
- Renta: torre del 10 al 11 de dic → otra renta el 11 → **rechazada** por traslape; el 12 sí entra. Regreso sin foto → rechazado.

Archivos de evidencia: `pruebas/resultado_*.txt`.

## Decisiones que tomé (dímelas si no van)
- **Alta de usuarios sin service_role:** la cuenta se crea en Supabase › Authentication › Add user; nace inactiva y sin rol; director o gerente_comercial le asignan rol en la app (con bitácora). Solo un director asigna director o gerente_comercial.
- **Plazo de crédito** corre desde la fecha de entrega (como en la versión anterior).
- **Por vencer** = de 3 días antes hasta el día del vencimiento; **vencida y EXTREMA** desde el día siguiente.

## Pendientes que necesito que definas
1. **Zona horaria del negocio** para «hoy», vencimientos y checklists: usé Mazatlán (la versión anterior usaba Ciudad de México).
2. **Folios:** las secuencias nunca repiten. Solo puede quedar un hueco si un guardado falla *después* de tomar el folio (lo tomo al final para que casi no pase). ¿Está bien, o prefieren un contador que nunca deje hueco aunque sea un poco más lento?
3. **Renta:** quién registra salida y regreso (puse almacén y entrega de forma provisional) y la tarifa de renta.
4. **Checklists:** los puntos de cada puesto, y si la del vendedor es una por persona o una para todo el puesto.
5. **CONTPAQi:** quién captura folio y UUID.
6. **R3:** ¿una cuenta provisional de cirugía cuenta como saldo abierto? Puse que no.
7. **Pagos:** los registran cobranza, director y gerente_comercial (como antes). ¿Se quita a gerente_comercial?
8. Si tu proyecto de Supabase ya tiene los scripts de la versión anterior, avísame antes de correr estos.

Lote, caducidad, FEFO, reserva de producto, compatibilidad y conciliación general: **desarrollo pendiente**, sin tablas ni pantallas.
