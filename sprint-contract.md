# Sprint Contract (Contrato de Ejecución de Tarea — `deko-eventsales`)

Este documento materializa la **Observabilidad de Proceso (Antes de Codificar)**. El Planificador y el Ejecutor (*Maker*) acuerdan el alcance exacto y los criterios verificables de éxito antes de iniciar la implementación, evitando desviaciones de alcance (*Scope Creep*) o interpretaciones ambiguas.

---

## Estado Actual del Contrato (`WIP = 0` — `feat-031` Completada y Certificada)
- **Última tarea certificada:** `feat-031` (`done`, P0 — Separación Exacta de Jornadas Históricas Sábado 14 vs Domingo 15 en Cayalá y Guardarraíl Anti-Fusión de Días por Cierres Matutinos o Sobrescritos).
- **Tareas en ejecución (`WIP = 0`):**
  - Ninguna activa (`feat-000..031` en `done`).
- **Exclusiones explícitas cumplidas (`Out of Scope`):**
  - `0` ejecuciones de `DELETE`, `UPDATE` o mutación sobre `Sale`, `SaleItem`, `SalePayment` o `CashClosing` en la base de datos.
  - `0` alteraciones a `prisma/schema.prisma`.

---

## Especificación Ejecutable para la Próxima Sesión Limpia (`feat-031`)

### 1. Diagnóstico Forense de Causa Raíz (Verificado en Solo-Lectura)
- **Qué ocurrió en Cayalá (Sábado 14 y Domingo 15 de noviembre)**:
  1. Todas las ventas del sábado 14 de noviembre (`2026-11-14`) y del domingo 15 de noviembre (`2026-11-15`) existen intactas en la tabla `sales` con sus fechas y horas `createdAt` reales. **Ninguna venta se perdió ni se alteró en PostgreSQL.**
  2. Sin embargo, el registro de `CashClosing` asociado al sábado `2026-11-14` quedó con un `closingDate` temprano (de la mañana del sábado, ya sea por cerrar la caja pendiente de la noche anterior al iniciar el sábado o porque antes de `feat-013` el `prisma.cashClosing.update` nocturno actualizaba los montos `grossTotal` / `totalSalesCount` pero **no** actualizaba `closingDate`).
  3. En `src/components/events/modals/EventSalesModal.jsx` (líneas 80-93), la condición actual:
     ```js
     const isPostClosingRollover = Boolean(
       dayClosing?.closingDate &&
       (sale.standCollectedAt
         ? new Date(sale.standCollectedAt).getTime() > new Date(dayClosing.closingDate).getTime()
         : (sale.createdAt && new Date(sale.createdAt).getTime() > new Date(dayClosing.closingDate).getTime()))
     );
     const dateStr = isPostClosingRollover ? shiftGuatemalaDateStr(rawDateStr, 1) : rawDateStr;
     ```
     evaluó `sale.createdAt > dayClosing.closingDate` como `true` para **el 100% de las ventas del sábado 14 de noviembre**, desplazándolas todas con `shiftGuatemalaDateStr('2026-11-14', 1)` hacia el **`2026-11-15` (Domingo 15 de noviembre)**.
  4. Como consecuencia, el mapa `groups` dejó al `2026-11-14` sin ventas (ocultando la tarjeta del sábado 14) y sumó las ventas del sábado 14 + domingo 15 en una sola tarjeta del domingo 15 (`Q 12,909.00`).

### 2. Solución de Ingeniería Cero-Riesgo (`feat-031`)
1. **Guardarraíl de Elegibilidad de Rollover en `src/components/events/modals/EventSalesModal.jsx` (`<= 380` líneas)**:
   - Pre-agrupar o contabilizar primero las ventas por su fecha civil real en `America/Guatemala` (`rawDateStr = getGuatemalaDateStr(sale.standCollectedAt || sale.createdAt)`).
   - Un cierre `dayClosing = closingByDate.get(rawDateStr)` **solo** puede activar `isPostClosingRollover` (`D -> D + 1`) si cumple simultáneamente:
     - `dayClosing?.closingDate` existe y `dayClosing.closingType !== 'AUTOMATICO_MEDIANOCHE'`.
     - **Existen ventas del día `D` previas o iguales al cierre (`preClosingCount > 0`)**: un cierre con `closingDate` anterior a la primera venta del día `D` (cierre matutino) jamás puede vaciar el día `D` enviándolo a `D + 1`.
     - **Las ventas previas al cierre representan la jornada principal (`preClosingCount >= postClosingCount`)**: el rollover post-cierre es exclusivamente para ventas residuales de último minuto tras cerrar la jornada, nunca para desplazar la mayoría de las ventas de un día.
     - **El cierre no incluye ya todas las ventas del día (`!(Number(dayClosing.totalSalesCount || 0) >= rawDaySales.length)`)**: si `dayClosing.totalSalesCount` ya contabilizó todas las ventas del día `D` (por el antiguo `cashClosing.update` que actualizaba `totalSalesCount` y `grossTotal` sin actualizar `closingDate`), ninguna venta de `D` es post-cierre.
   - **Importante (Contrato de Test 5 en `daily-shift-closing-rollover.test.js`)**: conservar literalmente en `EventSalesModal.jsx` las expresiones `shiftGuatemalaDateStr(rawDateStr, 1)` y `new Date(sale.createdAt).getTime() > new Date(dayClosing.closingDate).getTime()`.
2. **Paridad de Guardarraíl en Backend (`server/services/sales/saleKpiService.js <= 520L` y `server/services/sales/midnightClosingService.js`)**:
   - En `resolveStandShiftWindow` (`saleKpiService.js`) y en `runMidnightClosingAudit` (`midnightClosingService.js`), verificar igualmente que un cierre de `D - 1` (o de `D`) solo arrastre ventas post-cierre hacia la jornada siguiente cuando dicho cierre sea un corte válido posterior a ventas reales de su jornada y no haya consolidado ya el 100% de las ventas del día.
3. **Pruebas Unitarias y de Regresión (`tests/events/event-full-jornadas-and-accurate-totals.test.js` y `tests/sales/daily-shift-closing-rollover.test.js`)**:
   - Añadir un caso de prueba que reproduzca exactamente el escenario de Cayalá (Sábado `2026-11-14` y Domingo `2026-11-15` cuya suma combinada es `Q 12,909.00`, con un `CashClosing` en `2026-11-14` con hora matutina `08:30 CST` o con `totalSalesCount` actualizado por el cierre nocturno pero `closingDate` matutino) y verifique que:
     - Aparecen **2 jornadas independientes**: `2026-11-14` (Sábado 14 de noviembre) y `2026-11-15` (Domingo 15 de noviembre).
     - Cada jornada muestra exactamente sus propias ventas y su propio total diario sin mezclarse.
     - El traspaso legítimo `D -> D + 1` de una venta de último minuto posterior al cierre vespertino (`tests/sales/daily-shift-closing-rollover.test.js`) continúa pasando al 100%.

---

## Guardarraíles Innegociables y Seguridad de Datos
- **CERO RIESGO PARA DATOS DE VENTAS**: Prohibido borrar, truncar o alterar registros de `Sale`, `SaleItem` o `SalePayment`, y prohibido modificar `prisma/schema.prisma`.
- Techos de líneas obligatorios:
  - `src/components/events/modals/EventSalesModal.jsx <= 380` líneas.
  - `src/components/events/daily/EventDayCard.jsx <= 180` líneas.
  - `server/services/sales/saleKpiService.js <= 520` líneas.
  - `server/controllers/saleController.js <= 160` líneas.
- `0` clases `amber-*`/`orange-*` en `EventSalesModal.jsx` y `0 CRLF`.
