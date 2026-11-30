# Session Handoff

## Current Objective
- **Goal:** Completada y certificada **`feat-035`** (`done`, `P1`) — Visualización directa de los diseños y tamaños comprados (miniatura, cantidad, nombre limpio, badge de tamaño exacto con dimensiones, material y estado de producción) en cada tarjeta de la ventana de **Seguimiento de Pedidos** (`OrderTrackingCard.jsx`), sin requerir expandir manualmente y con proyección de catálogo (`product.imageUrl`) en `orderTrackingService.js`. Lista para despliegue a producción (`feat-033`, `feat-034` y `feat-035`) con verificación 100% solo-lectura.
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..035` en `done`; `Overall: 100/100`; `HARNESS_PASS`).
- **Branch / commit:** `main` (`0 CRLF`, `0` cambios en `prisma/schema.prisma`, `0` riesgo sobre datos de producción).

## Completed This Session
- [x] Declaradas en el arnés **`feat-033`** (aislamiento estricto de `⏳ Con Saldo` por `pickupEventId === eventId`) y **`feat-034`** (visibilidad compartida de ventas del día entre vendedores del mismo stand) para su ejecución previa.
- [x] Declarada, implementada y certificada **`feat-035`** bajo `WIP = 1 -> 0`:
  1. `src/utils/posterSizeDisplay.js` (`128L <= 140L`, Capa 1 `utils`, `0` imports superiores): extracción determinista de títulos limpios, tallas canónicas con medidas (`Mini · 14×21 cm` .. `Gigante · 60×100 cm`), medidas personalizadas con decimales (`42.2 x 30 cm`), respaldo por precio oficial, material legible y miniatura (`customImageUrl || product.imageUrl`).
  2. `server/services/sales/orderTrackingService.js` (`210L <= 240L`): añadidos `isCustom: true` y `product: { select: { id, name, sku, imageUrl } }` en `items.select` de `queryOrderTrackingList`.
  3. `src/components/orders/OrderTrackingCard.jsx` (`270L <= 270L`): sección siempre visible **`Diseños y Tamaños`** (`data-testid="tracking-order-items"`) con badge `data-testid="tracking-item-size-badge"`, `line-clamp-2 break-words`, hasta 4 ítems inline y botón accesible `min-h-[44px]` para expandir pedidos > 4 obras.
  4. `tests/orders/order-tracking-items-designs-sizes.test.js`: `29/29 PASS` con suites dirigidas, `266/266` unit tests PASS, `npm run harness:check` `HARNESS_PASS`, `bash ./init.sh` `100/100`.

## Blockers / Risks
- Ninguno activo (`0` lectura de `.env`; `0` cambios en `prisma/schema.prisma`; `0` escritura/alteración en producción).

## Files Touched
- `src/utils/posterSizeDisplay.js`
- `server/services/sales/orderTrackingService.js`
- `src/components/orders/OrderTrackingCard.jsx`
- `tests/orders/order-tracking-items-designs-sizes.test.js`
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Ejecutar `npm run deploy` para subir `feat-033..035` a `https://ventas.decovintage.online` y verificar el despliegue únicamente con consultas **solo-lectura** (`GET`), dejando intactos todos los datos del evento en vivo.
