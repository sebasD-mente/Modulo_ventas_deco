# Sprint Contract (Contrato de Ejecución de Tarea — `deko-eventsales`)

Este documento materializa la **Observabilidad de Proceso (Antes de Codificar)**. El Planificador y el Ejecutor (*Maker*) acuerdan el alcance exacto y los criterios verificables de éxito antes de iniciar la implementación, evitando desviaciones de alcance (*Scope Creep*) o interpretaciones ambiguas.

---

## Estado Actual del Contrato (`WIP = 0` — Tareas `feat-028` y `feat-029` Declaradas para Próxima Sesión Limpia)
- **Última tarea certificada:** `feat-027` (`done`, P0 — Botón `'Archivar'` junto a `'Cargar al Formulario'`, Decremento Exacto de Contador en Título/Notificaciones y Panel Inferior `'Pedidos Archivados'` con `'Revivir pedido'`).
- **Tareas planificadas para la siguiente sesión ejecutora (`WIP = 1` secuencial):**
  - **`feat-028` (`not-started`, P0):** Desbloqueo del Límite de 50 Transacciones en Eventos, Carga Completa de Todas las Jornadas y Resumen Contable Autoritativo de Recaudación.
  - **`feat-029` (`not-started`, P0, `dependencies: ["feat-028"]`):** Rediseño del Encabezado del Evento (Nombre y Ubicación como Título sin `'Radar Financiero Ferial'`, `'20%'` ni Badge `'FASE 2...'`), Recaudación Inferior Exacta y Vista Completa por Jornada.

---

## Especificación Ejecutable para la Próxima Sesión (`feat-028` -> `feat-029`)

### Tarea 1: `feat-028` — Desbloqueo del Límite de 50 Transacciones, Carga de Todas las Jornadas y Resumen Autoritativo de Recaudación
1. **Causa raíz diagnosticada:**
   - En `server/services/sales/saleKpiService.js` (`getEventSalesList`, línea 338), `limit` tenía un valor por defecto de `50` (`const parsedLimit = Math.min(500, Math.max(1, parseInt(limit, 10) || 50));`).
   - En `src/components/events/hooks/useEventsManager.js` (`viewEventSales`, línea 59), se invocaba `authFetch('/api/sales/events/${event.id}')` sin parámetro `limit`, por lo que el backend truncaba la respuesta a las 50 transacciones más recientes (`take: 50`, `orderBy: { createdAt: 'desc' }`).
   - Como consecuencia directa: si hoy había 46 ventas y ayer p. ej. 40 ventas (más días anteriores), el modal solo recibía las 46 ventas de hoy y 4 de ayer, omitiendo el resto del día de ayer y todas las jornadas previas. Al calcular `EventSalesModal.jsx` los totales del día de ayer (`groupedDays`) y la fila inferior de `Recaudación` (`overallPaymentTotals`) únicamente sobre las 50 filas visibles en memoria, mostraba totales falsos para el día de ayer y datos equivocados/limitados en la recaudación general de la tarjeta superior.
   - Adicionalmente, en `getEventSalesList` cuando `!date && !month && isStand`, el filtro `where.OR = [{ eventId }, { pickupEventId: eventId }]` incluía pedidos remotos con `balanceDue > 0` aún no cobrados en el stand.
2. **Solución de ingeniería (`saleKpiService.js <= 520L`, `saleController.js <= 160L`, `useEventsManager.js <= 230L`):**
   - En `getEventSalesList` (`server/services/sales/saleKpiService.js`):
     - Elevar el límite por defecto a `5000` y el tope máximo a `10000` (soportando también `limit === 'all'`), de modo que ninguna consulta de ventas de un evento o jornada quede truncada en 50 transacciones.
     - En consulta histórica completa de stand (`!date && !month && isStand`), filtrar `where.OR` para incluir `{ eventId }` y, en retiros de redes (`pickupEventId: eventId`), únicamente aquellos ya liquidados en el stand (`balanceDue: { lte: 0 }, payments: { some: { reference: { contains: '[SALDO]' } } }`), asegurando que su aporte contable al stand sea exclusivamente `standCollectedAmount` y `standCollectedPayments` (los pagos `[SALDO]`).
     - Calcular y retornar en `getEventSalesList` (y exponer en `getEventSalesList` de `server/controllers/saleController.js`) un bloque `summary: { totalTransactions, totalSold, paymentTotals: { EFECTIVO, TARJETA, TRANSFERENCIA, OTRO } }` agregado sobre el 100% de las ventas válidas del evento.
   - En `viewEventSales` (`src/components/events/hooks/useEventsManager.js`):
     - Consultar `/api/sales/events/${event.id}?limit=5000` (y si `pagination?.hasNext` es `true`, recorrer las páginas siguientes hasta completar el 100% de los registros) y almacenar `eventSalesSummary` (`salesJson.summary || null`).
   - Crear `tests/events/event-full-jornadas-and-accurate-totals.test.js` verificando con >150 ventas multi-día que se devuelven todas las jornadas, todas las ventas de cada día y los totales exactos al centavo sin truncamiento en 50.

### Tarea 2: `feat-029` — Rediseño del Encabezado del Evento, Recaudación Exacta y Explorador Completo de Jornadas y Ventas
1. **Rediseño del encabezado de la tarjeta superior (`src/components/events/modals/EventSalesModal.jsx <= 380L`)**:
   - Conservar `data-testid="event-modal-financial-radar"` y el botón `data-testid="modal-manage-expenses-btn"`.
   - **Retirar por completo**:
     - El título `"Radar Financiero Ferial (Regla del 20%)"` y las menciones a `"20%"` / `"≤20%"` en títulos y etiquetas (`"Peso Arriendo"`, `"Progreso Meta de Arriendo:"`, `"Ritmo diario requerido:"`).
     - El badge de fase (`"⚪ FASE 2: GASTOS CUBIERTOS • RUMBO AL ≤20%"`, `phaseConfig` / `FASE 1` / `FASE 2` / `FASE 3` / `SIN GASTOS REGISTRADOS`).
   - **Nuevo encabezado y redistribución espacial**:
     - Colocar como título principal de la tarjeta el **Nombre del Evento** (`{event.name}`) y su **Ubicación** (`{event.location}`), con el botón **`Gastos`** limpio a la derecha.
     - Redistribuir y optimizar el espacio de las 4 tarjetas contables (`grid-cols-2 sm:grid-cols-4 gap-2.5`: `Venta Acumulada`, `Gastos Operativos`, `Balance Pre-Prod`, `Peso Arriendo`), la barra de progreso y la cinta de duración/ritmo diario.
2. **Recaudación inferior exacta sin depender de celdas limitadas**:
   - En la sección inferior de la tarjeta superior (`Recaudación: Efectivo Q ..., Tarjeta Q ..., Transferencia Q ...` y `Cortes de caja`), alimentar los totales desde `eventSalesSummary?.paymentTotals` (pasado como prop `salesSummary` desde `EventsManagementView.jsx`) o desde el cálculo completo sobre el 100% de las transacciones del evento (usando `sale.standCollectedPayments || sale.payments`), garantizando que jamás muestre sumas parciales truncadas.
3. **Listado completo de todas las jornadas (días) y de todas las ventas al entrar a cada día (`EventSalesModal.jsx <= 380L` y `EventDayCard.jsx <= 180L`)**:
   - Renderizar todas las jornadas del evento sin límite de extensión (`Movimientos por Jornada (N días)`), agrupando por fecha efectiva `America/Guatemala` (`sale.standCollectedAt || sale.createdAt` y preservando `shiftGuatemalaDateStr(rawDateStr, 1)` para ventas post-cierre `feat-013`).
   - En cada jornada (`EventDayCard.jsx`), totalizar `totalSold` con `sale.standCollectedAmount ?? sale.totalAmount` y `paymentTotals` con `sale.standCollectedPayments || sale.payments` sobre todas las ventas reales de ese día, mostrando en el encabezado del día la fecha, estado de cierre, desglose por métodos de pago (`Efectivo`, `Tarjeta`, `Transferencia`), total del día y número de ventas, y al entrar/desplegar el día mostrar todas sus ventas completas.
   - Corregir el toggle `onToggleExpand` cuando `expandedDate === null` para que el primer día también se pueda contraer/expandir con un solo clic.
   - Alinear `tests/events/events-clean-view-and-modal-radar.test.js` y ampliar `tests/events/event-full-jornadas-and-accurate-totals.test.js`.

---

## Guardarraíles Innegociables y Techos de Líneas
- Techos auditados en `tests/adversarial/m4-closing-immutability-thumbnails.test.js`:
  - `server/services/sales/saleKpiService.js <= 520` líneas.
  - `server/controllers/saleController.js <= 160` líneas.
  - `src/components/events/hooks/useEventsManager.js <= 230` líneas.
  - `src/components/events/daily/EventDayCard.jsx <= 180` líneas.
  - `src/components/events/modals/EventSalesModal.jsx <= 380` líneas (todos los hooks de React antes de `if (!event) return null;`).
- `0` clases `amber-*`/`orange-*` en `EventSalesModal.jsx` y `EventsManagementView.jsx`.
- Conservar `src/components/monitor/EventFinancialRadar.jsx` en disco (`surgery-053` test `1.2`).
- Cero lectura o modificación de `.env`, cero cambios en `prisma/schema.prisma` y `0 CRLF`.
