# DRM Medical v12 · Fase 3: Solicitudes, facturas, almacén y envíos

Estado: **construida y probada**. Base de datos en PostgreSQL 16 local con simulador de Supabase. Pantallas en Chrome real con Supabase simulado.

## Qué instalar
- Supabase › SQL Editor: corre `supabase/v12/11_fase3_solicitudes_almacen_envios.sql`, después del 01–10.
- App: `git pull` y `npm install`. Hay menús nuevos: Solicitudes, Procedimientos, Facturas y remisiones, Almacén y Envíos.

## Qué se construyó

**Base de datos (script 11)**: cada paso es una función que valida puesto y estado.
| Paso | Función | Quién |
|---|---|---|
| Crear solicitud (desde cotización o manual), con anticipo y crédito (R2) | `crear_solicitud` | vendedor, dirección |
| Autorizar. Venta directa: nace la factura o remisión (folio = folio de la solicitud) y, si hay crédito aceptado, su cuenta con el anticipo aplicado. Cirugía: nace la cuenta **provisional** | `autorizar_solicitud` | director, gerente_comercial |
| Cancelar, con motivo | `cancelar_solicitud` | dirección, o el vendedor mientras está pendiente |
| Surtir (descuenta stock y nace el envío). Cirugía: solo con crédito confirmado, y se puede surtir más o menos que el estimado | `surtir_solicitud` | almacén, dirección |
| Regresar a sin surtir (repone stock) | `deshacer_surtido` | almacén, dirección |
| Entregar con **foto obligatoria**, que se verifica en el bucket privado. Arranca el plazo de crédito | `marcar_entregado` | solo Entrega |
| Cirugía: consumo real y devolución. Lo bueno reingresa al stock; lo dañado no | `registrar_consumo` | almacén, dirección |
| Factura **A8** solo por lo consumido, al precio congelado. La cuenta provisional pasa a definitiva. Si el consumo supera lo autorizado, exige «Re-utilizar» | `generar_a8` | dirección, cobranza |
| Folio y UUID de CONTPAQi | `capturar_contpaqi` | dirección, cobranza (provisional) |

- **R1:** la app nunca manda precios; la base los hereda de la cotización o de la lista y los congela. Editar un precio en solicitud, factura o A8 se rechaza, aun como administrador de la base.
- Una cotización genera como máximo una solicitud vigente.
- Vista `v_productos_enviados` con la tabla de productos enviados.
- **621 y 1000:** si capturas su precio en la app (Catálogo › Editar, con motivo), reimportar el Excel con $0 ya no lo borra.

**App**
- **Solicitudes:** desde «Generar solicitud» de una cotización confirmada, los renglones llegan bloqueados con su precio heredado. También se pueden crear manualmente con el selector fijo y el precio de lista. Incluye factura o remisión, venta directa o cirugía programada, método y forma de pago, uso de CFDI, crédito y anticipo, con vista previa del financiado y el nivel (la base confirma). A un cliente sin RFC solo se le hace remisión.
- **Detalle de solicitud:** muestra el precio congelado y su origen (cotización con descuento, o lista), el estado del crédito, los documentos con CONTPAQi, el envío y su foto. Los botones cambian según el puesto y el estado.
- **Procedimientos:** las cirugías ordenadas por fecha del procedimiento.
- **Facturas y remisiones:** incluye las A8, con filtro «sin UUID CONTPAQi».
- **Almacén:** pestañas Por surtir, Surtidas, Cirugías por registrar consumo y Alertas de stock.
- **Envíos:** «📷 Marcar entregado» solo para Entrega, con la cámara del celular. Pestaña «Productos enviados» con quién entregó y la foto.

## Resultados de las pruebas (0 fallas)

**Base de datos: 34 casos** (`resultado_base_datos.txt`). Las Fases 1 y 2 siguen en 34 + 14 + 39.
- **R1:** desde la cotización 2 × 620 a $360 sale **FACT-0001 por $720 + $115.20 = $835.20**. Sin cotización, a lista $400, sale **FACT-0002 por $800 + $128 = $928**. Editar el precio del renglón se rechaza, aun como administrador. Una segunda solicitud de la misma cotización se rechaza.
- **R1 cirugía:** cotización de 3 × 620 a $360, se surten 3, se consumen 2 y se devuelve 1 en buen estado (reingresa: 45 → 46). La **A8 sale por 2 × $360 = $720 + $115.20 = $835.20**. Editar el precio de la A8 se rechaza.
- **Venta directa:** el vendedor no autoriza. La factura FACT-0002 sale por $928 con CONTPAQi en nulo. Surtir descuenta stock (50 → 48). Entregar sin foto se rechaza, y con una foto que no se subió también. El vendedor no marca ni sube fotos. Con la foto correcta, la venta aparece en productos enviados.
- **Remisión:** factura a un cliente sin RFC se rechaza. La REM sale sin IVA: código 102 a $950.
- **Crédito (R2):** autorizar con el crédito en revisión se rechaza. La cuenta nace con el anticipo aplicado: $34,800 − $8,000 = **$26,800**.
- **Cirugía a crédito:** la cuenta provisional no tiene alertas y rechaza pagos. Lo dañado no reingresa. Si el consumo ($19,140) supera lo autorizado ($17,400), la A8 se rechaza. Después de «Re-utilizar» de Cobranza, la A8 sale por $19,140 y la cuenta pasa a definitiva.
- **CONTPAQi:** un UUID inválido se rechaza, el vendedor no puede capturar y los folios internos quedan ligados.
- **Catálogo:** el 621 con precio de $12,500 capturado en la app se conserva al reimportar el Excel.

**Pantallas en Chrome: 12 casos** (`resultado_pantallas.txt`, capturas en `capturas/`). La Fase 2 sigue en 19 de 19.
- La solicitud desde cotización muestra el precio bloqueado y $835.20. La app manda solo código, cantidad y renglón de cotización, **nunca precio**.
- Con crédito y anticipo de $8,000 sobre $34,800 muestra «Financiado $26,800.00 → nivel B, 60 días».
- Para un cliente sin RFC, la factura queda deshabilitada.
- Entrega abre en Envíos, sube la foto a `evidencias/envios/9/…` y la base la verifica.
- Almacén abre en Almacén y registra el consumo 2 + 1 devuelto.

## Decisiones que tomé (dímelas si no van)
- Autorizan solicitudes **director y gerente_comercial** (como en la versión anterior).
- Consumo y devolución de cirugía los registra **almacén** (o dirección). La **A8** la genera dirección o cobranza.
- En cirugía, el plazo del crédito corre **desde la A8**; en venta directa, desde la entrega.

## Pendientes que necesito que definas
1. **Crédito aceptado por monto menor:** ¿el cliente paga la diferencia como anticipo adicional? Por ahora la base no deja autorizar esas solicitudes.
2. **Caso v10 de cobranza contra R4:** «FACT-0002 $2,436 con anticipo $436» deja un financiado de **$2,000**, y con R4 eso es contado, sin crédito ni cuenta. ¿Ajusto ese caso a montos arriba de $10,000 o tiene otra regla?
3. **Anticipo que cubre todo el consumo de una cirugía** (saldo a favor del cliente): ¿qué se hace?
4. Quién captura CONTPAQi (por ahora dirección y cobranza).
