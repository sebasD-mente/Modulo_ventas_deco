# Sprint Contract (Contrato de Ejecución de Tarea — `deko-eventsales`)

Este documento materializa la **Observabilidad de Proceso (Antes de Codificar)**. El Planificador y el Ejecutor (*Maker*) acuerdan el alcance exacto y los criterios verificables de éxito antes de iniciar la implementación, evitando desviaciones de alcance (*Scope Creep*) o interpretaciones ambiguas.

---

## Estado Actual del Contrato (`WIP = 0` — `feat-026` y `feat-027` Certificadas)
- **Última tarea certificada:** `feat-027` (`done`, P0 — Botón `'Archivar'` junto a `'Cargar al Formulario'`, Decremento Exacto de Contador en Título/Notificaciones y Panel Inferior `'Pedidos Archivados'` con `'Revivir pedido'`).
- **Tareas completadas del bloque de Bandeja Web:**
  - **`feat-026` (`done`, P0):** Reconciliación Autoritativa de Borrados y Estados con Web Deco Vintage (`Sync Pull status=ALL` + Eventos Webhook `web_order.deleted` y `web_order.status_updated`).
  - **`feat-027` (`done`, P0):** Botón `'Archivar'` junto a `'Cargar al Formulario'`, Decremento Exacto de Contador en Título/Notificaciones y Panel Inferior `'Pedidos Archivados'` con `'Revivir pedido'`.

---

## Especificación Ejecutable para la Próxima Sesión (`feat-026` -> `feat-027`)

### Tarea 1: `feat-026` — Reconciliación Autoritativa Backend con `decovintage.online`
1. **Causa raíz diagnosticada:**
   - `deleteCustomOrder(id)` en `Web Deco Vintage` borra de su PostgreSQL sin emitir webhook de borrado, y `syncWebOrdersFromWeb` en `Modulo_Ventas` solo hacía `upsert` aditivo sobre los pedidos devueltos por la Web (cuando la Web devolvía `[]` tras borrar los 9 pedidos, `Modulo_Ventas` iteraba 0 veces y conservaba los 9 registros huérfanos en `web_order_inbox`).
2. **Solución de ingeniería en `Modulo_Ventas`:**
   - En `server/services/sales/webOrderInboxService.js` (`syncWebOrdersFromWeb`), consultar `GET ${baseUrl}/api/custom-orders/integration/inbox?status=ALL&limit=200` (endpoint ya activo en `decovintage.online` que soporta `status=ALL`):
     - Sincronizar estados remotos (`CANCELADO -> DESCARTADO`, `IMPORTADO -> IMPORTADO`, sin revertir nunca órdenes locales ya `IMPORTADO` o `DESCARTADO`).
     - **Purga de borrados remotos (`purgedCount`)**: eliminar con `deleteMany` todo registro local del `tenantId` con `status !== 'IMPORTADO'` cuyo `orderNumber` ya no exista en el conjunto autoritativo devuelto por `decovintage.online` (si `remoteOrders.length === safeLimit`, acotar purga a `webCreatedAt >= oldestRemoteDate` para no afectar históricos paginados). Jamás borrar órdenes `IMPORTADO` vinculadas a una venta contable real.
   - En `server/validators/webOrderValidators.js`, `webOrderInboxService.js` y `webOrderInboxController.js`: soportar también en `POST /api/webhooks/web-orders` los eventos `{ event: 'web_order.deleted', orderNumber }` y `{ event: 'web_order.status_updated', orderNumber, status }` en coordinación con el informe dejado al agente vecino.
   - Crear `tests/sales/web-orders-bidirectional-reconciliation.test.js`.

### Tarea 2: `feat-027` — Archivado a la Par de Cargar, Contador Exacto y Panel Inferior `'Pedidos Archivados'` con `'Revivir pedido'`
1. **Botón `'Archivar'` a la par de `'Cargar al Formulario'` (`WebOrdersImportModal.jsx <= 280L`)**:
   - En cada tarjeta de pedido pendiente dentro de `WebOrdersImportModal.jsx`, ubicar el botón `'Archivar'` (`min-h-[44px]`, cero `amber-*`/`orange-*`) inmediatamente a la par de `'Cargar al Formulario'`.
   - Alinear también `WebOrdersInboxView.jsx` (`<= 280L`) usando la terminología unificada (`'Archivar'`, `'Archivados'`, `'Revivir pedido'`).
2. **Decremento inmediato del contador en título y notificaciones**:
   - El contador (`Header` badge de notificaciones, badge de `'Bandeja Web'`, banner `'Pedidos de Tienda Web'`, botón `'Importar Pedido Web'` y título `'Pedidos Pendientes en Web (N)'`) cuenta exclusivamente órdenes en estado `PENDIENTE`.
   - Disminuye al instante en ambos casos:
     - **Al archivar** un pedido no efectuado (`archiveWebOrder` -> `PATCH /api/sales/web-orders/:id/discard`; si el pedido estaba vinculado en `linkedWebOrder`, se desvincula).
     - **Al cargar al formulario y certificar la venta cerrada** (`'Registrar Venta'` -> `IMPORTADO`), refrescando `pendingCount` y `webOrdersRefreshKey` en `FastManualSaleForm.jsx` (`<= 350L`) y `App.jsx` (`<= 420L`).
   - Al abrir el modal de importación (`useWebOrderImport.js <= 280L`), ejecutar reconciliación silenciosa con throttle (`20s`) hacia `/api/sales/web-orders/sync` para reflejar automáticamente cualquier borrado hecho en `decovintage.online`.
3. **Panel inferior `'Pedidos Archivados'` con opción `'Revivir pedido'` (`ArchivedWebOrdersSection.jsx <= 150L`)**:
   - Montar justo hasta abajo dentro del listado de `WebOrdersImportModal.jsx` (y al pie de la vista de pendientes en `WebOrdersInboxView.jsx`) el panel plegable `'Pedidos Archivados (N)'`.
   - Cada pedido archivado incluye el botón `'Revivir pedido'` (`min-h-[44px]`, `PATCH /api/sales/web-orders/:id/restore`) que lo devuelve a `PENDIENTE` para cargarlo al formulario si el cliente reaparece tiempo después.
   - Crear `tests/sales/web-orders-archive-and-revive-ui.test.js` y alinear etiquetas en `tests/sales/web-orders-import-ui.test.js` sin debilitar ninguna regla de techos, ergonomía ni `0 CRLF`.

---

## Exclusiones Explícitas (`Out-of-Scope`)
- Cero lectura o modificación de `.env`.
- Cero escritura en el repositorio vecino `C:\Users\sebas\Documents\Antigravity Files\Web Deco Vintage Proyect` (estrictamente solo lectura; la mejora complementaria de webhook Push al borrar queda documentada en `C:\Users\sebas\Documents\nuve DRIVE\Comunicacion entre agentes\`).
- Cero conexión directa entre bases de datos PostgreSQL de ambos proyectos.
