# Fase 4 · Crédito y cobranza (v12)

**Resultado:** 71 de 71 casos de base de datos y 30 de 30 casos de pantalla pasan. Las pruebas de las fases 1 a 3 se volvieron a correr completas sobre una base nueva con el script 12 y siguen pasando (34 + 14 + 39 + 35).

## Cómo instalar

1. En el SQL Editor de Supabase corre **`supabase/v12/12_fase4_credito_cobranza.sql`**, después del 11.
2. El script se puede volver a correr completo sin error.
3. **Importante:** si algún día vuelves a correr el 11, corre el 12 otra vez después, porque el 12 reemplaza `autorizar_solicitud`, `generar_a8` y `capturar_contpaqi`.

## Qué se construyó

### Base de datos (script 12)

| Pieza | Qué hace |
|---|---|
| `decidir_credito` | Respuesta aceptado, no aceptado o aceptado por monto menor. Solo Cobranza o Director. «No aceptado» y «monto menor» exigen nota para el vendedor. Un monto menor tiene que ser menor a lo pedido y mayor a $10,000. Una decisión no se cambia. |
| `autorizar_especial` | R3: solo Cobranza o Director, con motivo obligatorio. Queda en bitácora quién, cuándo, el motivo, el saldo abierto y el monto. El gerente_comercial es rechazado por la base. |
| `cubrir_monto_menor` | Regla del 8 de diciembre: el vendedor sube el anticipo o recorta el pedido. El recorte solo baja cantidades y el precio sigue congelado. La base rechaza si el financiado que queda pasa del monto aprobado y dice cuánto falta. El nivel se recalcula con R4 sobre lo que queda. Queda en bitácora. |
| `autorizar_solicitud` | Ahora acepta el monto menor una vez cubierto. |
| `generar_a8` | Si el anticipo cubre todo el consumo, la cuenta se cierra sin saldo y el sobrante queda en la tabla nueva `saldos_favor`. |
| `reutilizar` | «Re-utilizar»: solo Cobranza o Director. La base calcula el consumo real. Se rechaza si el consumo no supera lo autorizado. |
| `restructurar_plazo` | Solo Cobranza o Director, con motivo, historial y bitácora. |
| `historial_credito_cliente` | Historial y recomendación calculados **solo con cuentas liquidadas**. También muestra el saldo abierto, lo vencido y el saldo a favor. |
| `kpi_cobranza(desde, hasta)` | Cobrado, «Clientes que liquidaron» (cuenta solo al liquidar), anticipos, créditos nuevos, aceptados y no aceptados, cartera abierta, saldo vencido, por vencer, vencidas y EXTREMA. Las cuentas provisionales no entran. |
| `capturar_contpaqi` | Solo dirección y gerente_comercial (regla del 8 de diciembre). |
| `v_cobranza_cuentas` | Agrega la fecha real de liquidación y el nombre del vendedor. El saldo sigue sin capturarse en ningún lado. |
| Permisos | Créditos, pagos, restructuras y Re-utilizar ya **solo** se mueven con estas funciones: se quitaron los insert y update directos. |

### Pantallas

- **Cobranza › Cuentas**
  - Secciones 30, 60 y 90 días, y «Otros plazos».
  - Aviso arriba con las cuentas EXTREMA, vencidas y por vencer.
  - Filtros: con saldo, con alerta, liquidadas y provisionales.
  - Detalle de cada cuenta con sus pagos.
  - Abono, o liquidación por el saldo exacto, que la pantalla llena sola y no deja editar.
  - «Restructurar plazo» con historial, solo para Cobranza o Director.
  - **⬇ Excel de deudores** (`deudores_AAAA-MM-DD.xlsx`): las cuentas EXTREMA van primero y la última fila es el TOTAL.
- **Cobranza › Créditos nuevos**
  - Lista con financiado, nivel, plazo y la marca R3 con el saldo abierto.
  - Historial y recomendación, y papelería PF/PM.
  - Botones para dar la autorización especial y para aceptar, no aceptar o aceptar por monto menor, con nota y casilla de «Aviso importante».
  - El gerente_comercial la ve, pero sin botones.
- **Cobranza › KPI** con Día, Semana (lunes a hoy), Mes (del día 1 a hoy) y Personalizado, en hora de Mazatlán.
- **Flujo de trabajo** (vendedor, menú nuevo)
  - Solo muestra lo que está en revisión y las respuestas que necesitan algo: no aceptado, monto menor por cubrir o aviso importante.
  - Un «aceptado» normal no aparece.
  - Para el monto menor trae la calculadora «Más anticipo» o «Recortar pedido» antes de mandar.
  - Botón «Enterado».
- **Detalle de solicitud**
  - Botón «Re-utilizar» para Cobranza o Director.
  - Etiquetas de autorización especial y de monto menor.
  - CONTPAQi solo para dirección.

## Casos de prueba (base de datos, `supabase/pruebas/08_casos_fase4.sql`)

| Caso | Resultado |
|---|---|
| R4: $10,000.00 → contado · $10,000.01 → C · $50,000.00 → B · $50,000.50 → A | PASA |
| R2: $30,000 − $8,000 = $22,000 → C · $60,000 − $15,000 = $45,000 → B · $12,000 − $3,000 = $9,000 → contado | PASA |
| v10: $2,436 con anticipo $436 → $2,000 financiado = contado, sin cuenta | PASA |
| R3: con $69,600 abierto, el crédito de $20,000 nace marcado; el gerente es rechazado; Cobranza lo aprueba con motivo y la bitácora guarda quién, cuándo, motivo, $69,600 y $20,000; la solicitud sigue su flujo | PASA |
| Historial: $69,600 abierto con $0 pagados no cuenta como liquidado → «precaución» | PASA |
| Saldo/EXTREMA: cuenta de $20,000 vencida sin pagos → EXTREMA; abono de $5,000 → saldo $15,000, la EXTREMA desaparece y la vencida sigue | PASA |
| Liquidación solo por el saldo exacto; un abono que liquida se rechaza; ya liquidada no recibe pagos | PASA |
| KPI: antes de liquidar, «Clientes que liquidaron» = 0 y cobrado $5,000; al liquidar = 1 y cobrado $20,000 | PASA |
| Restructuras v10: 60 → 90 (Cobranza) y 90 → 30 (Director); el gerente es rechazado; sin motivo se rechaza; historial y bitácora | PASA |
| Monto menor con anticipo: aprobado $22,000 de $30,000; con $5,000 faltan $3,000; con $8,000 queda $22,000 → C a 30 días; la cuenta nace en $22,000 | PASA |
| Monto menor con recorte: aprobado $20,000 de $34,800; con 12 piezas faltan $880; con 11 piezas queda $19,140 con el mismo precio congelado | PASA |
| Saldo a favor: cirugía con anticipo de $6,000 y consumo de $3,480 → cuenta cerrada sin saldo y saldo a favor de $2,520 | PASA |
| «Re-utilizar»: el gerente es rechazado; sin exceso de consumo se rechaza | PASA |
| CONTPAQi: Cobranza es rechazada; gerente_comercial captura | PASA |

El detalle de los 71 casos está en `resultado_base_datos.txt`, y los 30 de pantallas en `resultado_pantallas.txt`.

## Pendientes que necesito que me confirmes

1. **Uso del saldo a favor.** Hoy queda registrado y visible en el historial del cliente. ¿Se aplica a su siguiente compra, se le devuelve, o las dos según el caso?
2. **Criterio de la recomendación de crédito** (mi propuesta, ya funcionando):
   - **Precaución:** tiene algo vencido, o tiene saldo abierto y ninguna cuenta liquidada.
   - **Favorable:** pagó a tiempo todas sus cuentas liquidadas.
   - **Revisar:** alguna se pagó tarde.
   - **Sin historial:** no tiene cuentas liquidadas ni saldo abierto.
3. **Monto menor que baja a contado.** Si después de subir el anticipo el financiado queda en $10,000 o menos, lo tomé como contado (R4): no se abre cuenta en Cobranza.
4. **Plazo después de «Re-utilizar».** Si el consumo real cambia el nivel (por ejemplo de C a B), hoy la cuenta conserva el plazo que se aprobó. ¿Se recalcula con el consumo real?
