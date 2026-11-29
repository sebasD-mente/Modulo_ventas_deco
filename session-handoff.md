# Session Handoff

## Current Objective
- **Goal:** Completada, certificada y desplegada a producción **`feat-032`** (commit en vivo `528a070` en `https://ventas.decovintage.online` — Visibilidad Completa de Pedidos de Redes con Saldo en Stand `'Interfer'` y Canal Digital en la Pestaña `'⏳ Con Saldo'` de Nueva Venta) con **cero riesgo sobre datos de ventas**.
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..032` en `done` y en producción; `Overall: 100/100`).
- **Branch / commit:** `main` (`528a070` desplegado en `https://ventas.decovintage.online` con `0 CRLF`).

## Completed This Session
- [x] Creado `server/services/sales/standPickupFilterService.js` (`201L <= 240L`, Capa 3 `services`) e integrado en `getEventSalesList` (`server/services/sales/saleKpiService.js`, `486L <= 520L`), conservando `where.OR[0..2]` intactos, añadiendo ramas para pedidos `REDES_PERSONALIZADO` con `balanceDue > 0` y `pickupEventId: null` que coincidan con el nombre/ubicación del stand (`'Interfer'` en `customer.deliveryAddress`, `notes` o `shippingCourier`) o tengan `deliveryMethod: 'PUNTO_VENTA' | 'RETIRO_EVENTO'` / `'Entrega en Stand'`, hidratando `pickupEventId = eventId`, e incluyendo `{ eventId, balanceDue: { gt: 0 } }` en `evt-ventas-redes-online` sin truncar pedidos de días anteriores.
- [x] Ampliado `requireEventAccess` en `server/middleware/authMiddleware.js` para autorizar al `VENDEDOR` del stand a cobrar el saldo de pedidos `REDES_PERSONALIZADO` con `pickupEventId === null` (que `registerBalancePayment` vincula automáticamente a `assignedEventId`).
- [x] Incorporado `resolveRemoteStandPickup` en `src/utils/counterSalesFilter.js` (Capa 1 `utils`) y conectado en `src/components/manual-sale/hooks/useRemoteSaleForm.js` (`327L <= 350L`) para conservar `pickupEventId` tanto en `'RETIRO_EVENTO'` como en `'PUNTO_VENTA'` y resolver automáticamente el stand cuando la dirección de entrega o notas mencionen el nombre de un stand activo (ej. `'Interfer'`) con flete `Q0`.
- [x] Actualizados `src/components/orders/OrderDeliveryModal.jsx` (`268L <= 280L`), `server/services/sales/orderTrackingService.js` y `server/controllers/saleController.js` (`154L <= 160L`) para mostrar el selector de stands activos y persistir `pickupEventId` y `deliveryMethod: 'RETIRO_EVENTO'` al seleccionar `'Entrega en Stand'`.
- [x] Creada y certificada la suite `tests/sales/pending-balance-stand-pickup-visibility.test.js` (`9/9 PASS`, `69/69` pruebas combinadas PASS, `265/265` unit tests PASS, `npm run harness:check` `HARNESS_PASS`, `bash ./init.sh` `100/100`).

## Blockers / Risks
- Ninguno activo (`0` lectura de `.env`; `0` modificaciones a `prisma/schema.prisma`; `0` riesgo sobre registros de ventas; `Overall: 100/100`).

## Files Touched
- `server/services/sales/standPickupFilterService.js`
- `server/services/sales/saleKpiService.js`
- `server/middleware/authMiddleware.js`
- `server/services/sales/orderTrackingService.js`
- `server/controllers/saleController.js`
- `src/utils/counterSalesFilter.js`
- `src/components/manual-sale/hooks/useRemoteSaleForm.js`
- `src/components/orders/OrderDeliveryModal.jsx`
- `tests/sales/pending-balance-stand-pickup-visibility.test.js`
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Todas las tareas declaradas (`feat-000..032`) están en `done`. Cuando el usuario lo indique, desplegar `feat-032` a producción o registrar el siguiente requerimiento bajo `WIP = 1`.
