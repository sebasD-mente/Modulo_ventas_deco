# Session Handoff

## Current Objective
- **Goal:** Completada y verificada **`feat-033`** (`done`, `P0`) — Aislamiento estricto de ventas con saldo pendiente en stands feriales (como `Interfer`), mostrando exclusivamente pedidos asignados explícitamente con `pickupEventId === eventId` (cero heurísticas por texto, cero ramas comodín de `pickupEventId: null`, cero auto-asignación silenciosa en `PUNTO_VENTA`/`ENVIO_COURIER` y cero riesgo sobre datos de ventas).
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..033` en `done`; `Overall: 100/100`; `HARNESS_PASS`).
- **Branch / commit:** `main` (lista para `git commit` descriptivo de `feat-033`, `0 CRLF`).

## Completed This Session
- [x] **Backend Consulta y Enriquecimiento (`standPickupFilterService.js` `78L <= 240L`, `saleKpiService.js` `480L <= 520L`)**:
  - Restaurado `where.OR` en `getEventSalesList` para stands físicos con **exactamente 3 ramas estrictas**: ventas propias del stand en jornada activa (`where.OR[0]`), pedidos asignados explícitamente `{ pickupEventId: eventId, balanceDue: { gt: 0 } }` (`where.OR[1]`), y saldos liquidados `[SALDO]` en la jornada activa (`where.OR[2]`).
  - Eliminadas todas las ramas comodín (`PUNTO_VENTA`, `RETIRO_EVENTO`, `Stand` con `pickupEventId: null`), búsquedas por keywords de ubicación/dirección/notas y la hidratación artificial de `pickupEventId` en `enrichStandSale`.
  - Preservada intacta la visibilidad completa de pedidos con saldo (incluyendo días previos con `isHistoricalPendingOnly: true`) en el canal digital `evt-ventas-redes-online`.
- [x] **Backend Autorización (`authMiddleware.js` `218L <= 240L`)**:
  - Retirada la excepción permisiva `(!sale.pickupEventId && sale.orderType === 'REDES_PERSONALIZADO')` en `requireEventAccess` y añadido rechazo explícito `HTTP 403` para `VENDEDOR` sobre ventas que no correspondan a su `eventId`, `pickupEventId` o `sellerId`.
- [x] **Frontend Filtro y Asignación Explícita (`counterSalesFilter.js` `160L <= 180L`, `useRemoteSaleForm.js` `327L <= 350L`)**:
  - En `partitionEventSalesForPos` para stands físicos, restringido `pendingSales` estrictamente a `s.pickupEventId === eventId || s.eventId === eventId`.
  - En `resolveRemoteStandPickup`, permitido `effectivePickupEventId` únicamente cuando `deliveryMethod === 'RETIRO_EVENTO'` con stand seleccionado explícitamente; siempre `null` en `ENVIO_COURIER` y `PUNTO_VENTA`.
  - Preservado intacto `OrderDeliveryModal.jsx` + `updateOrderDeliveryRecord` para asignación explícita desde Seguimiento (`Entrega en Stand`).
- [x] **Verificación Integral**:
  - Suites dirigidas (`pending-balance-stand-pickup-visibility`, `counter-sales-pending-balance-segregation`, `surgery-056`, `daily-shift-closing-rollover`, `m4-closing-immutability-thumbnails`): **`65/65 PASS`**.
  - `npm run harness:check`: **`HARNESS_PASS`** (`266/266` unit tests PASS, `13/13` zero-trust PASS, `295` JS syntax OK, `206` secrets OK, `vite build` PASS).
  - `bash ./init.sh`: **`CLEAN STATE` (`Overall: 100/100`)**.

## Blockers / Risks
- Ninguno activo (`0` lectura de `.env`; `0` cambios en `prisma/schema.prisma`; `0` borrados o alteraciones sobre ventas en PostgreSQL; `0 CRLF`).

## Files Touched
- `server/services/sales/standPickupFilterService.js`
- `server/services/sales/saleKpiService.js`
- `server/middleware/authMiddleware.js`
- `src/utils/counterSalesFilter.js`
- `src/components/manual-sale/hooks/useRemoteSaleForm.js`
- `tests/sales/pending-balance-stand-pickup-visibility.test.js`
- `tests/sales/counter-sales-pending-balance-segregation.test.js`
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Todas las tareas declaradas (`feat-000..033`) están en `done`. Cuando el usuario lo indique, desplegar `feat-033` a producción o registrar una nueva tarea en `feature_list.json`.
