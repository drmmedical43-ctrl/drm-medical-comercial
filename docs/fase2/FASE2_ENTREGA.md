# DRM Medical v12 · Fase 2: Catálogo, clientes y cotizaciones

Estado: **construida y probada**. Base de datos en PostgreSQL 16 local con simulador de Supabase. Pantallas en Chrome real con respuestas de Supabase simuladas (desde la nube de Claude no hay red hacia tu Supabase).

## Qué instalar
1. **Supabase › SQL Editor:** pega y corre `supabase/v12/09_fase2_catalogo_clientes_cotizaciones.sql`, después de los scripts 01–08 que ya tienes.
2. **Primer director (una vez):** crea la cuenta en Supabase › Authentication › Add user (con «Auto confirm»). Cambia el correo en `supabase/v12/10_primer_director.sql` y córrelo. Los demás usuarios se activan desde la app, en el menú Usuarios.
3. **App:** `npm install`, copia `.env.example` a `.env.local` (solo URL y clave publicable) y corre `npm run dev`. La publicación en Vercel es de la Fase 7.
4. **Catálogo:** entra como director o gerente_comercial › Catálogo › «Importar Excel» › revisa la vista previa › Confirmar.

## Qué se construyó

**Base de datos (script 09)**
- `importar_productos(filas, motivo)`: aplica todo o nada, solo dirección, con motivo en bitácora. No toca existencias (el Excel no trae stock) y regresa las alertas de stock. Un artículo con precio $0 entra **inactivo**.
- `guardar_producto`, `ajustar_stock`: cambio de precio con motivo y bitácora; el ajuste de stock deja su movimiento registrado.
- `buscar_cliente_rfc`: avisa que un RFC ya existe sin mostrar datos de clientes ajenos.
- `registrar_documento`: registra papelería solo si el archivo ya está en el bucket privado. Rechaza el acta constitutiva para persona física.
- `guardar_cotizacion`: guarda todo en una operación. El estado es obligatorio. Confirmada o cancelada ya no se edita, y solo la modifica quien la hizo.
- Se quitaron las escrituras directas a catálogo, costos, expediente y cotizaciones: solo pasan por estas funciones.

**App (React + Vite + TypeScript)**
- Login con correo. Cada puesto abre en su pantalla de trabajo, y las pantallas de fases futuras muestran «se construye en la Fase N».
- **Catálogo:** búsqueda y alertas de stock. Costo y utilidad solo para dirección; para el vendedor, la app ni siquiera pide la tabla de costos. Incluye importación con vista previa (nuevos, cambios con precio anterior y nuevo, avisos y errores que bloquean), edición con motivo y ajuste de stock.
- **Clientes:** RFC opcional, y si se captura debe ser válido. Cada cliente indica si puede facturar o es «solo remisión (contado)». Un RFC duplicado no se da de alta. Dirección puede reasignar el vendedor.
- **Expediente:** papelería PF (INE ambos lados, constancia, comprobante) y PM (INE del representante, constancia, comprobante, acta). Se sube con la cámara del celular y la foto se reduce a 1,600 px. El vendedor sube pero no ve ni descarga; dirección y cobranza ven con URL firmada de 60 s. Al reemplazar un documento, el anterior queda como historial y el expediente completo se reutiliza.
- **Cotizaciones:** selector fijo (sticky) por código o nombre; al elegir, el insumo baja a la lista y el buscador queda limpio. El descuento solo baja el precio y se muestra en %; arriba de lista se marca en rojo y no se guarda. IVA opcional y estado obligatorio.
- **Usuarios:** activar, dar de baja y cambiar puesto con motivo, todo en bitácora.
- Para leer el Excel cambié la librería `xlsx` 0.18.5 (con vulnerabilidades conocidas) por `exceljs`.

## Resultados de las pruebas (0 fallas)

**Base de datos: 39 casos** (`resultado_base_datos.txt`)
- Excel real: **177 artículos** importados (175 activos; 621 y 1000 con precio $0 quedan inactivos). **Código 102 = $950** y **código 2 = $1,500**. Reimportar el mismo archivo deja los 177 sin cambio.
- El vendedor no importa, no cambia precios ni ajusta stock, y sigue viendo 0 costos tras importar. El director ve los 177.
- Cliente de contado sin RFC: registrado. RFC con fecha inválida: rechazado. El mismo RFC dado de alta por otro vendedor: rechazado, con aviso de quién lo tiene.
- Papelería PF completa con 4 documentos. Acta a PF: rechazada. PM sin acta: «falta acta_constitutiva»; con acta: completa. El vendedor subió todo y ve 0 archivos; cobranza ve los 10. Reutilización: el comprobante nuevo reemplaza al viejo y el expediente sigue completo.
- Cotizaciones: **3 × 620 + 2 × 210 = $4,200** sin IVA; **176: $59.28 + $9.48 = $68.76**; 102 a $950; 2 a $1,500; **620 a $360 contra lista $400 (10 %) = $835.20**; **$401 rechazado**; artículo inactivo rechazado; sin estado rechazado; editar una confirmada rechazado; otro vendedor no la ve ni la edita.

**Lógica de la app: 15 casos** (`resultado_logica.txt`): lectura del Excel real (177, 102 = $950, 2 = $1,500), hojas de ejemplo ignoradas, conflicto de precio entre hojas bloquea, totales iguales a la base, RFC opcional.

**Pantallas en Chrome: 19 casos** (`resultado_pantallas.txt`, capturas en `capturas/`)
- Vendedor en celular: abre en Rendimiento, catálogo sin costos, selector fijo visible tras desplazarse, $835.20 con 10 %, $401 en rojo y sin guardar, expediente sin «Ver».
- gerente_comercial en computadora: ve costos, ve la alerta de stock y la vista previa del Excel con avisos de 621 y 1000.

Sin regresiones: Fase 1 sigue en 34 + 14 casos, y los folios simultáneos salen 404 de 404, sin huecos.

## Pendientes que necesito que definas
1. Los artículos **621** (paquete grapadora) y **1000** (catéter multipropósito) vienen en el Excel con precio $0. Quedan inactivos hasta que me des su precio de lista.
2. Hoy cualquier vendedor activo puede cotizar a cualquiera de **sus** clientes. ¿Dirección también cotiza a nombre de un vendedor, o solo a su nombre?
3. Siguen abiertos los de la Fase 1: zona horaria, quién registra la renta y su tarifa, puntos de checklist, quién captura CONTPAQi y si gerente_comercial registra pagos.

Documento formal y compartir en PNG, WhatsApp y correo: **Fase 7**. «Generar solicitud» desde una cotización confirmada: **Fase 3**.
