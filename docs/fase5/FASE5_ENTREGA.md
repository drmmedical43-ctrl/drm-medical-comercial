# Fase 5 · Rendimiento (v12), más los ajustes de la Fase 4

**Resultado:** pasaron todas las pruebas.

| Prueba | Casos |
|---|---|
| Ajustes de la Fase 4 (base de datos) | 15 |
| Rendimiento (base de datos) | 22 |
| Pantallas de Rendimiento | 16 |
| Pantallas de Cobranza (con saldos a favor) | 33 |

Todas las pruebas de base de las fases 1 a 4 se volvieron a correr sobre una base nueva y siguen pasando: 34, 14, 39, 35 y 71 casos.

## Cómo instalar

En el SQL Editor de Supabase corre estos dos scripts, en este orden y después del 12. Los dos se pueden volver a correr sin error.

1. **`13_ajustes_fase4.sql`**
2. **`14_fase5_rendimiento.sql`**

Si algún día vuelves a correr el 11 o el 12, corre otra vez el 12 y el 13, en ese orden.

## Ajustes de la Fase 4 (script 13, según tus respuestas)

| Tema | Cómo quedó |
|---|---|
| Saldo a favor | El cliente decide si se aplica a otra de sus cuentas o se le devuelve. Cobranza o Director lo autorizan anotando qué decidió el cliente. Si se aplica, entra a la cuenta como pago con origen «saldo a favor». No suma a «Cobrado», porque no es dinero nuevo, y el KPI lo muestra aparte. Quedan historial y bitácora. En pantalla está en la pestaña nueva **Cobranza › Saldos a favor**. |
| Monto menor que queda en $10,000 o menos | Si Cobranza ya aprobó el crédito y, con más anticipo, lo financiado baja a $10,000 o menos, la cuenta **se abre igual con nivel C (30 días)**. Al crear una solicitud, R2 sigue igual: $12,000 con $3,000 de anticipo es contado. |
| Plazo después de la A8 (punto 4, mi criterio) | El plazo se recalcula con R4 sobre lo financiado real, es decir, el consumo menos el anticipo, con mínimo C. Ejemplo probado: el estimado de $52,200 era nivel A (90 días); con un consumo real de $17,400 queda nivel C (30 días). Después de la A8, el plazo solo cambia con «Restructurar plazo». |

## Rendimiento (script 14 y pantallas)

- **Función `rendimiento(desde, hasta, vendedor)`**
  - **Vendedor:** solo ve su rendimiento personal. Si pide el de otro vendedor, la base le regresa el suyo.
  - **Director y gerente_comercial:** ven el general o el de un vendedor. El general trae un comparativo por vendedor.
  - **Almacén, Entrega y Cobranza:** rechazados.
- **Qué mide:**
  - **Ventas:** facturas (incluidas las A8) y remisiones no canceladas, con IVA y sin IVA, más el número de documentos y el ticket promedio.
  - **Cotizaciones:** cuántas se hicieron y la conversión, que es confirmadas entre confirmadas más canceladas (las que siguen en espera no cuentan).
  - **Solicitudes:** cuántas hubo, cuántas cirugías y cuántas a crédito.
  - **Clientes nuevos.**
  - **Cobrado** y **Clientes que liquidaron**, que cuenta solo al liquidar.
  - **Cartera:** abierta y vencida.
  - **Gráficas y listas:** gráfica de ventas por día, que pasa a ir por mes si el periodo es de más de 62 días, y los 5 productos más vendidos.
- **Sin costos ni utilidades.**
- **Periodos:** Día, Semana (de lunes a hoy), Mes (del día 1 a hoy) y Personalizado (máximo 2 años), en hora de Mazatlán.
- **Pantalla:**
  - **Vendedor:** abre en «Mi rendimiento».
  - **Director y gerente_comercial:** abren en «Rendimiento general», con un filtro por vendedor.
  - Cada gráfica tiene un botón «Ver tabla».
  - En celular todo va en una sola columna.

## Casos de Rendimiento (base de datos)

| Caso | Resultado |
|---|---|
| Ventas del día del vendedor 2: remisión de $800 + factura de $464 = $1,264 en 2 documentos; la factura cancelada no cuenta | PASA |
| Ticket promedio de $632; conversión de 50% (1 confirmada, 1 cancelada, 1 en espera) | PASA |
| Producto más vendido: el 620, con 3 piezas y $1,200 sin IVA | PASA |
| Un vendedor pide el rendimiento de otro y la base le regresa solo el suyo; no ve el comparativo | PASA |
| El total general es igual a la suma por vendedor; dirección filtra a un vendedor | PASA |
| gerente_comercial ve cobrado de $20,000 y 2 clientes que liquidaron; el saldo a favor aplicado no cuenta como cobro | PASA |
| Día da 1 punto; 7 días dan 7 puntos con $0 donde no hubo venta; un año se agrupa por mes; periodo inválido o de más de 2 años se rechaza | PASA |
| Almacén y Cobranza son rechazados; no aparecen costos ni utilidades | PASA |

## Pendientes que necesito que me confirmes

1. **Metas por vendedor.** Hoy no hay metas en el panel. ¿Quieres metas mensuales por vendedor? Si sí, ¿quién las captura?
2. **Indicadores.** Si en la v10 había algún indicador de Rendimiento que no esté en la lista de arriba, dime cuál y lo agrego.
