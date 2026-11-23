# Session Handoff

## Current Objective
- **Goal:** Completada y certificada **`feat-030`** (retiro total de la promoción fija de 3 pósters medianos `3xQ165` en Nueva Venta de Mostrador), y diagnosticada en modo 100% solo-lectura + declarada en el arnés la tarea **`feat-031`** (`not-started`, `P0`) para separar las jornadas del Sábado 14 y Domingo 15 de noviembre en Cayalá (que se habían fusionado visualmente en `Q 12,909` bajo el domingo 15 debido a que el `CashClosing` del sábado 14 tenía un `closingDate` matutino anterior a las ventas del sábado).
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..030` en `done`; `feat-031` declarada en `not-started`; `Overall: 100/100`).
- **Branch / commit:** `main` (`feat-030` en `done` y `feat-031` declarada con `0 CRLF`).

## Completed This Session
- [x] Implementada y certificada **`feat-030`**: eliminado el motor automático de combos `3xQ165` en `src/components/manual-sale/hooks/useManualSaleCart.js` y el banner promocional en `src/components/manual-sale/PaymentSummaryBar.jsx` y `src/components/FastManualSaleForm.jsx`, más actualización de `tests/sales/phase6-combos-offline-accelerators.test.js` (`265/265` unit tests PASS, `HARNESS_PASS`).
- [x] Ejecutado diagnóstico forense en **solo-lectura** sobre la fusión del Sábado 14 y Domingo 15 de noviembre en Cayalá: confirmado que todas las ventas existen intactas en la tabla `sales` con sus fechas reales y que la fusión ocurría únicamente en el cálculo de `isPostClosingRollover` (`EventSalesModal.jsx` / `saleKpiService.js` / `midnightClosingService.js`) cuando un cierre `CashClosing` del día `D` tenía un `closingDate` matutino (anterior a las ventas del día o cuyo `closingDate` no fue refrescado por el antiguo `prisma.cashClosing.update`).
- [x] Declarada **`feat-031`** (`not-started`, `P0`) en `feature_list.json`, `sprint-contract.md` y `progress.md` con especificación quirúrgica y guardarraíl de **cero riesgo para los datos de ventas** (`0` borrados o alteraciones sobre `Sale`, `SaleItem` o `SalePayment`).

## Blockers / Risks
- Ninguno activo (`0` lectura de `.env`; `0` modificaciones a `prisma/schema.prisma`; `0` riesgo sobre registros de ventas; `Overall: 100/100`).

## Files Touched
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`
- `src/components/manual-sale/hooks/useManualSaleCart.js`
- `src/components/manual-sale/PaymentSummaryBar.jsx`
- `src/components/FastManualSaleForm.jsx`
- `tests/sales/phase6-combos-offline-accelerators.test.js`

## Recommended Next Step
- En la nueva sesión limpia, iniciar con `bash ./init.sh`, pasar **`feat-031`** a `in-progress` (`WIP = 1`) y ejecutar la implementación descrita en `sprint-contract.md`:
  1. En `src/components/events/modals/EventSalesModal.jsx` (`<= 380L`), pre-contabilizar las ventas por `rawDateStr` y permitir `isPostClosingRollover` (`shiftGuatemalaDateStr(rawDateStr, 1)`) únicamente cuando el cierre `dayClosing` sea un corte vespertino válido posterior a ventas reales del día (`preClosingCount > 0`, `preClosingCount >= postClosingCount` y `!(Number(dayClosing.totalSalesCount || 0) >= rawDaySales.length)`), conservando las subcadenas literales auditadas por `daily-shift-closing-rollover.test.js` test 5.
  2. Aplicar la misma validación de elegibilidad de rollover en `server/services/sales/saleKpiService.js` (`<= 520L`) y `server/services/sales/midnightClosingService.js`.
  3. Agregar las pruebas de regresión del escenario Cayalá (Sábado 14 + Domingo 15 = `Q 12,909` separados en 2 jornadas independientes) en `tests/events/event-full-jornadas-and-accurate-totals.test.js` y `tests/sales/daily-shift-closing-rollover.test.js`, y certificar con `npm run harness:check` y `bash ./init.sh`.
