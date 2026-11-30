# Session Handoff

## Current Objective
- **Goal:** Diagnosticada en **modo 100% solo-lectura** la fuga introducida por `feat-032` (`528a070`) donde todas las ventas con saldo pendiente aparecen mezcladas en el evento físico activo (`Interfer`), y declarada en el arnés la tarea **`feat-033`** (`not-started`, `P0`) para restaurar el aislamiento estricto por asignación explícita al evento (`pickupEventId === eventId`) con **cero riesgo sobre datos de ventas**.
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..032` en `done`; `feat-033` declarada en `not-started`; `Overall: 100/100`).
- **Branch / commit:** `main` (`7c7e627` en producción + `feat-033` declarada en el arnés con `0 CRLF`).

## Completed This Session
- [x] Verificada línea base del repositorio con `bash ./init.sh` (`CLEAN STATE`, `Overall: 100/100`, `13/13` Zero-Trust, `vite build` PASS).
- [x] Auditada en **solo-lectura** la causa raíz de la fuga en `feat-032` (`528a070`):
  1. `server/services/sales/standPickupFilterService.js` (`buildUnassignedStandPickupBranches` y `extractStandSearchKeywords`): añadía ramas comodín para cualquier `REDES_PERSONALIZADO` con `pickupEventId: null` en `PUNTO_VENTA`/`RETIRO_EVENTO`/`Stand` y buscaba palabras de `event.location`/`event.id` en `customer.deliveryAddress`/`notes`/`shippingCourier`, arrastrando envíos generales a `Interfer`.
  2. `server/services/sales/standPickupFilterService.js` (`enrichStandSale`): hidrataba artificialmente `pickupEventId = eventId` en pedidos con `pickupEventId: null`.
  3. `src/utils/counterSalesFilter.js` (`partitionEventSalesForPos` y `resolveRemoteStandPickup`): dejaba pasar `(!s.pickupEventId && s.orderType === 'REDES_PERSONALIZADO')` en stands físicos y auto-asignaba `availablePickupEvents[0]` (`Interfer`) en `PUNTO_VENTA` o por coincidencia de palabras de `location`.
  4. `server/middleware/authMiddleware.js` (`requireEventAccess`): abría autorización a cualquier `VENDEDOR` de stand sobre pedidos `REDES_PERSONALIZADO` con `pickupEventId: null`.
- [x] Declarada **`feat-033`** (`not-started`, `P0`) en `feature_list.json`, `sprint-contract.md`, `progress.md` y `session-handoff.md` sin modificar código fuente (`src/`, `server/`, `tests/`).

## Blockers / Risks
- Ninguno activo (`0` lectura de `.env`; `0` modificaciones a código de producción ni a `prisma/schema.prisma`; `0` riesgo sobre registros de ventas; `Overall: 100/100`).

## Files Touched
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Iniciar una sesión nueva de ejecución bajo `WIP = 1`, cambiar **`feat-033`** a `in-progress`, implementar estrictamente el alcance definido en `sprint-contract.md` (aislamiento estricto `pickupEventId === eventId` en backend, middleware y frontend preservando `evt-ventas-redes-online` y `OrderDeliveryModal.jsx`), verificar con las suites dirigidas + `bash ./init.sh` + `npm run harness:check`, y certificar en `done`.
