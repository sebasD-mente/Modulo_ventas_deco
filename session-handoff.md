# Session Handoff

## Current Objective
- **Goal:** Planificadas y declaradas en el arnés (`sesion-040`) las tareas **`feat-028`** y **`feat-029`** para que un agente en una sesión limpia ejecute los ajustes en la sección de Eventos: (1) eliminar el límite de 50 transacciones al consultar las ventas de un evento (`getEventSalesList` y `viewEventSales`), cargar el 100% de las jornadas (días) y ventas sin truncamiento, y calcular un `summary` contable autoritativo (`totalTransactions`, `totalSold`, `paymentTotals`) para que jamás se muestren totales falsos en días pasados ni en la recaudación inferior; y (2) rediseñar el encabezado de la tarjeta dentro del evento (`EventSalesModal.jsx`) colocando el **Nombre y Ubicación del Evento** como título (eliminando `'Radar Financiero Ferial'`, lo del `'20%'` y el badge `'FASE 2: GASTOS...'`), redistribuyendo adecuadamente el espacio, mostrando la recaudación inferior exacta y listando todas las jornadas con su encabezado de datos generales (desglose por métodos de pago, total, etc.) y todas las ventas al entrar a cada día.
- **Current status:** `clean-state` (`WIP = 0`; `feat-000..027` en `done`; `feat-028` y `feat-029` en `not-started`; `Overall: 100/100`).
- **Branch / commit:** `main` (`feat-028` y `feat-029` declaradas en estado limpio con `0 CRLF`).

## Completed This Session
- [x] Diagnosticada en solo lectura la causa raíz por la que al entrar a las ventas de un evento solo se mostraban las ventas de hoy y 4 de ayer con totales falsos tanto en la tarjeta del día de ayer como en la fila inferior de `Recaudación`: `getEventSalesList` (`server/services/sales/saleKpiService.js`) tenía `limit = 50` por defecto y `viewEventSales` (`src/components/events/hooks/useEventsManager.js`) llamaba a `/api/sales/events/${event.id}` sin `limit`, truncando la respuesta a 50 celdas sobre las cuales `EventSalesModal.jsx` sumaba `groupedDays` y `overallPaymentTotals`.
- [x] Declaradas en `feature_list.json` las tareas secuenciales **`feat-028`** (`not-started`, P0) y **`feat-029`** (`not-started`, P0, `dependencies: ["feat-028"]`) con criterios verificables y guardarraíles de líneas.
- [x] Actualizados `sprint-contract.md`, `progress.md` y `session-handoff.md` con la especificación técnica completa lista para ejecución en sesión limpia.

## Blockers / Risks
- Ninguno activo. Cuidar en la ejecución los techos estrictos auditados por `m4-closing-immutability-thumbnails.test.js`: `saleKpiService.js <= 520L`, `saleController.js <= 160L`, `useEventsManager.js <= 230L`, `EventDayCard.jsx <= 180L` y `EventSalesModal.jsx <= 380L`.

## Files Touched
- `feature_list.json`
- `sprint-contract.md`
- `progress.md`
- `session-handoff.md`

## Recommended Next Step
- Iniciar la siguiente sesión limpia ejecutando `bash ./init.sh`, pasar **`feat-028`** a `"in-progress"` (`WIP = 1`), completarla y certificarla, y enseguida ejecutar **`feat-029`** (`WIP = 1`) siguiendo `sprint-contract.md`.
