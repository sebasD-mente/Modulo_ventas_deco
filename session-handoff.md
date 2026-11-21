# Session Handoff

## Current Objective
- **Goal:** Planificadas y declaradas en el arnés (`sesion-037`) las tareas **`feat-026`** y **`feat-027`** para que la siguiente sesión ejecutora implemente: (1) reconciliación autoritativa de borrados/estados con `decovintage.online` (`status=ALL` + webhooks `web_order.deleted` / `web_order.status_updated`) de modo que pedidos borrados en la Web desaparezcan en `Modulo_Ventas`; y (2) botón `'Archivar'` a la par de `'Cargar al Formulario'`, decremento inmediato del contador en título y notificaciones tanto al cerrar venta como al archivar, y panel inferior `'Pedidos Archivados'` justo hasta abajo con opción `'Revivir pedido'`.
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..025` en `done`; `feat-026` y `feat-027` en `not-started`; `Overall: 100/100`).
- **Branch / commit:** `main` (última app desplegada `b544394` + declaración limpia de tareas `feat-026..027` con `0 CRLF`).

## Completed This Session
- [x] Diagnosticada en solo lectura la causa exacta por la que borrar pedidos en `decovintage.online/admin` no los limpiaba en `Modulo_Ventas`: `syncWebOrdersFromWeb` solo hacía `upsert` aditivo (sin purgar registros ausentes en el snapshot `status=ALL` de la Web) y `deleteCustomOrder` en `Web Deco Vintage` no emitía webhook `web_order.deleted`.
- [x] Declaradas en `feature_list.json` las tareas secuenciales `feat-026` (`not-started`, P0) y `feat-027` (`not-started`, P0, `dependencies: ["feat-026"]`), y documentado el contrato técnico en `sprint-contract.md`.
- [x] Entregado el informe complementario para el agente del proyecto vecino en `C:\Users\sebas\Documents\nuve DRIVE\Comunicacion entre agentes\2026-11-20_INFORME_SINCRONIZACION_BORRADO_Y_ESTADOS_WEB_DECO_VINTAGE.md`.

## Blockers / Risks
- Ninguno activo. Cuidar en `feat-027` los techos de líneas: `ArchivedWebOrdersSection.jsx <= 150L`, `WebOrdersImportModal.jsx <= 280L`, `WebOrdersInboxView.jsx <= 280L`, `useWebOrderImport.js <= 280L`, `FastManualSaleForm.jsx <= 350L`, `App.jsx <= 420L`.

## Files Touched
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Iniciar la sesión ejecutora con `bash ./init.sh`, pasar **`feat-026`** a `"in-progress"` (`WIP = 1`), implementar y certificar, y luego ejecutar **`feat-027`** bajo `WIP = 1`.
