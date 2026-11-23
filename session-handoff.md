# Session Handoff

## Current Objective
- **Goal:** Completada y certificada **`feat-027`** (Botón `'Archivar'` junto a `'Cargar al Formulario'`, decremento inmediato del contador en título y notificaciones tanto al cerrar venta como al archivar, y panel inferior `'Pedidos Archivados'` con `'Revivir pedido'`), cerrando en estado limpio todo el bloque `feat-026..027`.
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..027` en `done`; `Overall: 100/100`).
- **Branch / commit:** `main` (`feat-027` certificada con `0 CRLF`).

## Completed This Session
- [x] Creado `src/components/manual-sale/ArchivedWebOrdersSection.jsx` (`131L <= 150L`, `min-h-[44px]`, `0` clases `amber-*`/`orange-*`) con panel inferior plegable `'Pedidos Archivados (N)'` y botón `'Revivir pedido'`.
- [x] Actualizado `src/components/manual-sale/hooks/useWebOrderImport.js` (`278L <= 280L`) con soporte para `pendingOrders`, `archivedOrders`, reconciliación silenciosa con throttle de 20s al abrir el modal, `archiveWebOrder` y `reviveWebOrder`.
- [x] Integrado el botón `'Archivar'` a la par de `'Cargar al Formulario'` y el panel inferior `'Pedidos Archivados'` en `src/components/manual-sale/WebOrdersImportModal.jsx` (`278L <= 280L`), `src/components/WebOrdersInboxView.jsx` (`274L <= 280L`), `src/components/FastManualSaleForm.jsx` (`340L <= 350L`) y `src/App.jsx` (`395L <= 420L`).
- [x] Creada la suite `tests/sales/web-orders-archive-and-revive-ui.test.js` y alineada `tests/sales/web-orders-import-ui.test.js` (`31/31 PASS` en suites de pedidos web; `265/265` unit tests PASS; `npm run harness:check` `HARNESS_PASS`).

## Blockers / Risks
- Ninguno activo (`0` lectura de `.env`; `0` modificaciones al repositorio vecino; `Overall: 100/100`).

## Files Touched
- `src/components/manual-sale/ArchivedWebOrdersSection.jsx`
- `src/components/manual-sale/hooks/useWebOrderImport.js`
- `src/components/manual-sale/WebOrdersImportModal.jsx`
- `src/components/WebOrdersInboxView.jsx`
- `src/components/FastManualSaleForm.jsx`
- `src/App.jsx`
- `tests/sales/web-orders-archive-and-revive-ui.test.js`
- `tests/sales/web-orders-import-ui.test.js`
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Repositorio en `clean-state` (`WIP = 0`; `feat-000..027` en `done`). Listo para recibir la siguiente solicitud del usuario o desplegar a producción.
