# Session Handoff

## Current Objective
- **Goal:** Completada y certificada **`feat-034`** (`done`, `P1`) en Modo Diario Ágil (`WIP = 1 -> 0`): en el listado inferior **"Ventas de Hoy"** de Nueva Venta de un evento ferial, cualquier vendedor asignado al stand visualiza ahora todas las ventas cobradas durante el día en ese mismo evento (incluyendo las de sus compañeros con el nombre del vendedor visible para controlar el stock disponible), sin mezclar jamás ventas de otros eventos ni ventas de redes sociales y protegiendo la edición por propietario con etiqueta neutra `Solo lectura`.
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..034` en `done`; `Overall: 100/100`; `HARNESS_PASS`).
- **Branch / commit:** `main` (lista para despliegue o siguiente requerimiento del usuario, `0 CRLF`, `0` cambios en backend/BD).

## Completed This Session
- [x] Ejecutado el Startup Workflow completo (`pwd`, `AGENTS.md`, `progress.md`, `session-handoff.md`, `feature_list.json`, `git log`, `bash ./init.sh` `100/100`).
- [x] Implementada y verificada **`feat-034`** bajo `WIP = 1` con **cero cambios en backend (`server/`) ni `prisma/schema.prisma`**:
  1. `src/utils/counterSalesFilter.js` (`159L <= 180L`, `0 CRLF`): en `partitionEventSalesForPos` para stands físicos (`isStandPos === true`), eliminada la restricción por `sellerId === user.id` y `didSellerCollectStandBalance(s, user)` en `defaultSales` para compartir todas las ventas cobradas hoy en ese mismo evento (`!isRemoteOrder && (!s.eventId || s.eventId === eventId)` y retiros liquidados en ese mismo stand hoy), manteniendo exclusión estricta de otros eventos, ventas de redes no liquidadas y órdenes con `balanceDue > 0`, preservando `pendingSales` (`feat-033`) y `didSellerCollectStandBalance`, y exportando `canUserEditStandSale(sale, { user, isSuperAdmin })`.
  2. `src/components/RecentSalesList.jsx` (`234L <= 240L`, `0 CRLF`): cableados `currentUser={user}` e `isSuperAdmin={isSuperAdmin}` hacia `RecentSaleRow`, preservando `Ventas de Hoy ({defaultSales.length})` y el botón único `⏳ Con Saldo ({pendingCount})`.
  3. `src/components/sales/RecentSaleRow.jsx` (`254L <= 260L`, `0 CRLF`): incorporado badge neutro compacto `Vendedor: {sale.seller.fullName}` y protección de edición `isSaleEditableInOpenShift(sale, standEventId) && canUserEditStandSale(sale, { user: currentUser, isSuperAdmin })`, mostrando `Solo lectura` en ventas de otros compañeros del turno abierto y conservando intactos `Cerrada`, `Liquidada`, `↪ Jornada siguiente`, `ImageIcon`, `min-h-[44px]` y desgloses de pago/envío/descuento.
  4. `tests/sales/counter-sales-pending-balance-segregation.test.js`: ampliada la cobertura para visibilidad compartida en el mismo evento, exclusión de otros eventos/redes no liquidadas/`balanceDue > 0`, `canUserEditStandSale`, `didSellerCollectStandBalance`, contratos de `RecentSalesList`/`RecentSaleRow` y techos de líneas/CRLF (`77/77 PASS` en suites dirigidas, `266/266` unit tests PASS, `npm run harness:check` `HARNESS_PASS`, `bash ./init.sh` `100/100`).

## Blockers / Risks
- Ninguno activo (`0` lectura de `.env`; `0` cambios en `server/` ni `prisma/schema.prisma`; `0` riesgo sobre registros de ventas; `Overall: 100/100`).

## Files Touched
- `src/utils/counterSalesFilter.js`
- `src/components/RecentSalesList.jsx`
- `src/components/sales/RecentSaleRow.jsx`
- `tests/sales/counter-sales-pending-balance-segregation.test.js`
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Desplegar `feat-034` a producción si el usuario lo solicita o registrar la siguiente mejora funcional en `feature_list.json` bajo `WIP = 1`.
