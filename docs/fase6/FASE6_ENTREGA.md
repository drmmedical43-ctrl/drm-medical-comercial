# Fase 6 · Renta de equipo y checklists diarias (v12), más metas de venta

**Resultado:** pasaron todas las pruebas.

| Prueba | Casos |
|---|---|
| Metas semanales y mensuales (base de datos) | 13 |
| Renta de equipo y checklists (base de datos) | 35 |
| Pantallas de Renta, Checklist del día y avisos | 33 |

Todas las pruebas de las fases anteriores se volvieron a correr sobre una base nueva y siguen pasando (base: 34, 14, 39, 35, 71, 15 y 22 casos; pantallas: 12, 33 y 22).

## Cómo instalar

En el SQL Editor de Supabase corre estos dos scripts, en este orden y después del 14. Los dos se pueden volver a correr sin error.

1. **`15_fase5_metas.sql`**: metas de venta por vendedor.
2. **`16_fase6_renta_checklists.sql`**: renta de equipo y checklists.

La checklist se genera sola cada día a las 6:00 de Mazatlán si el proyecto tiene activa la extensión **pg_cron** (Database › Extensions). Si no está activa, se genera igual la primera vez que alguien abre la app ese día.

## Metas (script 15, según tu respuesta)

- El **gerente_comercial** pone a cada vendedor una meta semanal (de lunes a domingo) y una mensual, en **Rendimiento › Metas de ventas**.
- El **vendedor** ve en «Mis metas» cuánto lleva de cada meta, su crecimiento contra el mes pasado al mismo día (con flecha ▲/▼) y una gráfica de este mes contra el mes pasado, con la línea de la meta.
- El director ve el avance de todos, pero no captura metas.

## Renta de equipo (menú «Renta de equipo»)

| Quién | Qué hace |
|---|---|
| Dirección (director y gerente_comercial) | Da de alta equipos (la torre Stryker) y sus componentes. Registra rentas, cancela y libera un equipo en revisión. |
| Vendedor | Ve el calendario del equipo (solo fechas ocupadas, sin datos de otros clientes), registra rentas para sus clientes y cancela las suyas mientras estén reservadas. |
| Almacén, Entrega y Director | Registran la salida y el regreso. |

- **Calendario por equipo:** muestra los días libres, reservados, en curso y ya regresados. La base rechaza cualquier renta que se traslape, y la pantalla avisa antes de guardar.
- **Alta:** folio REN-, cliente, fechas, importe y si es de contado o a crédito. A crédito pide RFC y papelería completa, igual que una venta.
- **Salida y regreso:** foto obligatoria (se toma con la cámara y se sube reducida a la carpeta privada de evidencias) y revisión de cada componente. El equipo no puede salir incompleto.
- **Regreso incompleto:**
  - El equipo queda **En revisión** y no se puede rentar.
  - Se crea un aviso para gerente_comercial y director, que les aparece como banner arriba de cualquier pantalla con el botón «Atendido».
  - Queda en bitácora con lo que faltó.
  - Dirección lo regresa a «Disponible» con «Liberar equipo» y un motivo; eso también cierra el aviso.
- **Cobro:** una renta a crédito abre su cuenta en Cobranza al salir el equipo. El plazo se calcula con R4 sobre importe menos anticipo, con mínimo C (30 días).

## Checklists diarias (menú «Checklist del día»)

- Cada puesto tiene su checklist del día y marca cada punto como **Hecho** o **No hecho**. La base guarda quién lo marcó y a qué hora. Solo se marca la del día y la de tu puesto.
- **Al abrir la app**, si tu checklist tiene puntos sin marcar, entras primero a ella. Si ya está marcada, entras a tu pantalla de siempre.
- **Dirección** ve en «Pendientes por puesto» cuántos puntos lleva cada puesto, lo marcado como no hecho y lo que quedó sin marcar, de hoy o de cualquier día anterior.
- **Dirección** captura los puntos de cada puesto en «Puntos de cada puesto». Un punto nuevo aparece en la checklist de hoy; uno desactivado deja de salir desde el día siguiente.

## Pendientes que no inventé

1. **Tarifa de renta:** por ahora el importe se captura en cada renta. ¿Hay una tarifa fija por día o por cirugía?
2. **IVA en la renta:** ¿el importe lleva IVA o se le suma?
3. **Quién registra:** las rentas las registran vendedor y dirección; la salida y el regreso, almacén, entrega y director. ¿Está bien así?
4. **Puntos de cada checklist:** la app ya permite capturarlos, pero no capturé ninguno. ¿Me los pasas o los captura dirección?
5. **Checklist del vendedor:** hoy es una por puesto (todos los vendedores comparten la misma). ¿Debe ser una por persona?

## Archivos

- `supabase/v12/15_fase5_metas.sql`, `supabase/v12/16_fase6_renta_checklists.sql`
- Pruebas de base: `supabase/pruebas/11_casos_metas.sql`, `supabase/pruebas/12_casos_fase6.sql` y sus resultados `resultado_11_metas.txt`, `resultado_12_fase6.txt`
- Pantallas: `src/pages/Renta.tsx`, `src/pages/Checklist.tsx`, banner de avisos en `src/components/Layout.tsx`; prueba `e2e/fase6.smoke.mjs` y resultado `docs/fase6/resultado_pantallas_fase6.txt`
- Capturas: `docs/fase6/capturas/`
