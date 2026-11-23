# Session Handoff

## Current Objective
- **Goal:** Completada y certificada **`feat-026`** (Reconciliación Autoritativa de Borrados y Estados con Web Deco Vintage: `Sync Pull status=ALL&limit=200` con purga `deleteMany` + eventos webhook `web_order.deleted` / `web_order.status_updated`), dejando el repositorio listo para ejecutar **`feat-027`** (botón `'Archivar'` a la par de `'Cargar al Formulario'`, decremento inmediato del contador en título y notificaciones tanto al cerrar venta como al archivar, y panel inferior `'Pedidos Archivados'` con `'Revivir pedido'`).
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..026` en `done`; `feat-027` en `not-started`; `Overall: 100/100`).
- **Branch / commit:** `main` (`feat-026` certificada con `0 CRLF`).

## Completed This Session
- [x] Extendido `server/validators/webOrderValidators.js` con soporte para `web_order.deleted`, `web_order.status_updated` y `syncWebOrdersSchema` con `status = 'ALL'` y `limit = 200`.
- [x] Implementados en `server/services/sales/webOrderInboxService.js` el borrado físico por webhook (`web_order.deleted`, protegiendo registros `IMPORTADO`), la sincronización de estados (`web_order.status_updated`) y la reconciliación autoritativa `status=ALL` con purga `deleteMany` (`purgedCount`) y guardarraíl `oldestRemoteDate` en `syncWebOrdersFromWeb`.
- [x] Actualizado `server/controllers/webOrderInboxController.js` para reportar `deleted` y `purgedCount` y creada la suite `tests/sales/web-orders-bidirectional-reconciliation.test.js` (`17/17 PASS` junto con `inbox-service` y `pipeline-hardening`).

## Blockers / Risks
- Ninguno activo. Cuidar en `feat-027` los techos de líneas: `ArchivedWebOrdersSection.jsx <= 150L`, `WebOrdersImportModal.jsx <= 280L`, `WebOrdersInboxView.jsx <= 280L`, `useWebOrderImport.js <= 280L`, `FastManualSaleForm.jsx <= 350L`, `App.jsx <= 420L`.

## Files Touched
- `server/validators/webOrderValidators.js`
- `server/services/sales/webOrderInboxService.js`
- `server/controllers/webOrderInboxController.js`
- `tests/sales/web-orders-bidirectional-reconciliation.test.js`
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Pasar **`feat-027`** a `"in-progress"` (`WIP = 1`), implementar el botón `'Archivar'` junto a `'Cargar al Formulario'`, el decremento exacto del contador y el panel inferior `'Pedidos Archivados'` con `'Revivir pedido'`, y verificar con `bash ./init.sh`.
