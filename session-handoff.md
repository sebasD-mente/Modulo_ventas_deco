# Session Handoff

## Current Objective
- **Goal:** Desplegados a producción **`feat-030`** y **`feat-031`** (commit en vivo `13a25de` en `https://ventas.decovintage.online`), diagnosticada en **modo 100% solo-lectura** la causa por la que algunos pedidos de redes sociales con entrega en **`Interfer`** no aparecían en la pestaña **`⏳ Con Saldo`** de Nueva Venta, y declarada en el arnés la tarea **`feat-032`** (`not-started`, `P0`) para que una sesión limpia la ejecute sin riesgo para ningún dato de ventas.
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..031` en `done`; `feat-032` declarada en `not-started`; `Overall: 100/100`).
- **Branch / commit:** `main` (`13a25de` desplegado en producción + `feat-032` declarada con `0 CRLF`).

## Completed This Session
- [x] Desplegados los commits `ea53e1e..13a25de` (`feat-030` y `feat-031`) a producción (`https://ventas.decovintage.online`, recibo `DEPLOY_SUCCESS` con `remoteCommit: "13a25de"`).
- [x] Ejecutado diagnóstico en **solo-lectura** sobre la pestaña **`⏳ Con Saldo`**:
  1. En `server/services/sales/saleKpiService.js`, para `evt-ventas-redes-online` (`isStand === false`) la consulta filtraba estrictamente por `createdAt = hoy`, ocultando pedidos con saldo de días anteriores.
  2. En `useRemoteSaleForm.js` y `OrderDeliveryModal.jsx`, los pedidos donde el vendedor seleccionó `'Punto de Venta'` (`PUNTO_VENTA`), `'Entrega en Stand'` o escribió `'Interfer'` en Dirección de Entrega / Notas dejando `'Envío por Courier'` (flete Q0) se guardaban con `pickupEventId: null`, por lo que al filtrar el stand `Interfer` únicamente por `{ pickupEventId: eventId, balanceDue: { gt: 0 } }` no aparecían en `'⏳ Con Saldo'`.
- [x] Declarada **`feat-032`** (`not-started`, `P0`) en `feature_list.json`, `sprint-contract.md` y `progress.md` con especificación completa y guardarraíles de techos de líneas y contratos de pruebas.

## Blockers / Risks
- Ninguno activo (`0` lectura de `.env`; `0` modificaciones a `prisma/schema.prisma`; `0` riesgo sobre registros de ventas; `Overall: 100/100`).

## Files Touched
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- En la nueva sesión limpia, iniciar con `bash ./init.sh`, pasar **`feat-032`** a `in-progress` (`WIP = 1`) y ejecutar la implementación descrita en `sprint-contract.md`:
  1. Crear `server/services/sales/standPickupFilterService.js` (Capa 3) e integrarlo en `getEventSalesList` (`server/services/sales/saleKpiService.js <= 520L`) preservando `where.OR[0..2]` intactos, añadiendo ramas para pedidos `REDES_PERSONALIZADO` con `balanceDue > 0` y `pickupEventId: null` que coincidan con el nombre/ubicación del stand (`'Interfer'`) o `PUNTO_VENTA` / `'Entrega en Stand'`, e incluyendo `{ eventId, balanceDue: { gt: 0 } }` en `evt-ventas-redes-online`.
  2. Actualizar `server/middleware/authMiddleware.js`, `src/utils/counterSalesFilter.js`, `src/components/manual-sale/hooks/useRemoteSaleForm.js` (`<= 350L`), `src/components/orders/OrderDeliveryModal.jsx`, `server/services/sales/orderTrackingService.js` y `server/controllers/saleController.js` (`<= 160L`).
  3. Crear y certificar `tests/sales/pending-balance-stand-pickup-visibility.test.js` junto con `npm run harness:check` y `bash ./init.sh`.
