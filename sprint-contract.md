# Sprint Contract (Contrato de Ejecución de Tarea — `deko-eventsales`)

Este documento materializa la **Observabilidad de Proceso (Antes de Codificar)**. El Planificador y el Ejecutor (*Maker*) acuerdan el alcance exacto y los criterios verificables de éxito antes de iniciar la implementación, evitando desviaciones de alcance (*Scope Creep*) o interpretaciones ambiguas.

---

## Estado Actual del Contrato (`WIP = 0` — `feat-033` Declarada en `not-started`)
- **Última tarea certificada:** `feat-032` (`done`, P0 — desplegada en `528a070`).
- **Siguiente tarea lista para ejecutar (`not-started`, P0):**
  - **`feat-033`**: Aislamiento Estricto de Ventas con Saldo Pendiente en Stands Feriales (Únicamente Pedidos Asignados Explícitamente a Ese Evento).

---

## Especificación Ejecutable para la Próxima Sesión Limpia (`feat-033`)

### 1. Diagnóstico Forense de Causa Raíz (Verificado en Solo-Lectura)
Al implementar `feat-032` (`528a070`), se introdujeron 4 reglas excesivamente permisivas para intentar recuperar pedidos con `pickupEventId: null`, provocando que **todas** las ventas con saldo pendiente aparezcan mezcladas en el evento físico activo (p. ej. **`Interfer`**):

1. **Ramas comodín y búsqueda por palabras genéricas de ubicación (`server/services/sales/standPickupFilterService.js`, líneas 22-90)**:
   - `buildUnassignedStandPickupBranches` añadió cláusulas `where.OR` para **cualquier** pedido `REDES_PERSONALIZADO` con `balanceDue > 0` y `pickupEventId: null` cuyo `deliveryMethod` fuera `PUNTO_VENTA` o `RETIRO_EVENTO`, o cuyo `shippingCourier` contuviera `'Stand'`, sin verificar si corresponde a ese evento.
   - Además, `extractStandSearchKeywords` extrajo palabras de `event.location` y `event.id` y las buscó en `customer.deliveryAddress`, `notes` y `shippingCourier`: cualquier término común de ubicación (como calle, avenida, salón, etc.) hace match con direcciones de envíos por courier en todo el país y los arrastra al stand activo.
2. **Hidratación artificial de `pickupEventId` (`server/services/sales/standPickupFilterService.js`, líneas 157-162)**:
   - `enrichStandSale` sobrescribía en memoria `pickupEventId: eventId` sobre cualquier orden con saldo pendiente que regresara con `pickupEventId: null`.
3. **Filtro permisivo y auto-asignación silenciosa en frontend (`src/utils/counterSalesFilter.js`, líneas 19-90)**:
   - `partitionEventSalesForPos` aceptaba `(!s.pickupEventId && s.orderType === 'REDES_PERSONALIZADO')` en `pendingSales` de cualquier stand físico.
   - `resolveRemoteStandPickup` asignaba silenciosamente `availablePickupEvents[0]?.id` (el primer stand activo, es decir `Interfer`) a cualquier pedido creado con `deliveryMethod === 'PUNTO_VENTA'` (aunque `PUNTO_VENTA` no muestra selector de evento) y reasignaba pedidos `ENVIO_COURIER` con flete `Q0` mediante coincidencia de tokens de `location`.
4. **Autorización abierta en middleware (`server/middleware/authMiddleware.js`, línea 189)**:
   - `requireEventAccess` permitía a cualquier `VENDEDOR` de stand acceder/cobrar pedidos `REDES_PERSONALIZADO` con `pickupEventId: null`.

---

### 2. Alcance Incluido y Solución de Ingeniería Cero-Riesgo (`feat-033`)

1. **Backend Consulta Estricta por `pickupEventId === eventId` (`server/services/sales/saleKpiService.js <= 520L` y `server/services/sales/standPickupFilterService.js <= 240L`)**:
   - En `getEventSalesList` cuando `date` está presente y `isStand === true`:
     - Dejar `where.OR` **estrictamente** con las 3 ramas exactas (eliminar `resolveStandPickupContext` y `...(pickupCtx?.unassignedBranches || [])`):
       - `where.OR[0]`: `{ eventId, createdAt: dayWindow.createdAtFilter }` (ventas propias del stand en la jornada activa).
       - `where.OR[1]`: `{ pickupEventId: eventId, balanceDue: { gt: 0 } }` (pedidos remotos asignados explícitamente a **este** stand con saldo pendiente — preserva `surgery-056` test `4.2`).
       - `where.OR[2]`: `{ pickupEventId: eventId, balanceDue: { lte: 0 }, payments: { some: { reference: { contains: '[SALDO]' }, createdAt: dayWindow.createdAtFilter } } }` (saldos liquidados en este stand en la jornada activa — preserva `counter-sales-pending-balance-segregation` test `3.1`).
   - En `standPickupFilterService.js`:
     - En `enrichStandSale`, cuando `isStand === true` y `Number(s.balanceDue || 0) > 0`, **NO** hidratar ni alterar `pickupEventId` (devolver `s` sin modificar).
     - Eliminar toda heurística comodín (`PUNTO_VENTA`, `RETIRO_EVENTO`, `Stand` con `pickupEventId: null` y búsqueda de keywords por dirección/notas/ubicación): `buildUnassignedStandPickupBranches` debe retornar `[]` y `matchesUnassignedStandPickup` debe retornar `false` (o limpiar funciones obsoletas asegurando cero referencias rotas en `server/` y `tests/`).
   - **Conservar intacto** el canal digital (`isStand === false`, `evt-ventas-redes-online`): `where.OR = [{ eventId, createdAt: dayWindow.createdAtFilter }, { eventId, balanceDue: { gt: 0 } }]` + `isHistoricalPendingOnly: true` para días previos, de modo que `VENDEDOR_REDES` siga viendo todos sus pedidos con saldo en su propio canal digital.

2. **Backend Autorización Estricta de Stand (`server/middleware/authMiddleware.js <= 240L`)**:
   - En `requireEventAccess`, retirar `(!sale.pickupEventId && sale.orderType === 'REDES_PERSONALIZADO')` de la condición de autorización de `VENDEDOR`.
   - Mantener estrictamente:
     `sale.eventId === req.user.assignedEventId || sale.pickupEventId === req.user.assignedEventId || sale.sellerId === req.user.id`.
   - Un vendedor asignado a `Interfer` solo puede operar/cobrar saldos de pedidos asignados explícitamente a `Interfer` (o ventas propias).

3. **Frontend Doble Defensa y Asignación 100% Explícita (`src/utils/counterSalesFilter.js <= 180L` y `src/components/manual-sale/hooks/useRemoteSaleForm.js <= 350L`)**:
   - En `partitionEventSalesForPos` (`src/utils/counterSalesFilter.js`):
     - Para `isStandPos === true`, `pendingSales` debe aceptar **únicamente** órdenes con `Number(s.balanceDue || 0) > 0` donde `s.pickupEventId === eventId || s.eventId === eventId`, **eliminando** `|| (!s.pickupEventId && s.orderType === 'REDES_PERSONALIZADO')`.
   - En `resolveRemoteStandPickup` (`src/utils/counterSalesFilter.js`) y `confirmRemoteSale` (`src/components/manual-sale/hooks/useRemoteSaleForm.js`):
     - Si `deliveryMethod === 'RETIRO_EVENTO'`: conservar `effectiveDeliveryMethod: 'RETIRO_EVENTO'` y `effectivePickupEventId: pickupEventId ? String(pickupEventId).trim() : null` (solo si el vendedor seleccionó explícitamente el evento; jamás adivinar ni usar `availablePickupEvents[0]` si el usuario eligió otro método).
     - Si `deliveryMethod === 'ENVIO_COURIER'` o `deliveryMethod === 'PUNTO_VENTA'`: devolver siempre `{ effectiveDeliveryMethod: deliveryMethod, effectivePickupEventId: null }` (**cero** auto-asignación silenciosa al primer stand en `PUNTO_VENTA` y **cero** detección por palabras en dirección o notas).
   - **Conservar intacto** `OrderDeliveryModal.jsx` + `updateOrderDeliveryRecord` (`server/services/sales/orderTrackingService.js`): si un pedido histórico necesitara reasignarse a `Interfer`, el vendedor/admin lo asigna explícitamente desde *Seguimiento -> Logística -> Entrega en Stand -> Interfer*, lo que persiste `pickupEventId` real en PostgreSQL.

4. **Pruebas de Regresión (`tests/sales/pending-balance-stand-pickup-visibility.test.js` y `tests/sales/counter-sales-pending-balance-segregation.test.js`)**:
   - Certificar que:
     - En `getEventSalesList` para `evt-interfer` con `date`, `where.OR.length === 3` exacto (solo `eventId` hoy, `{ pickupEventId: 'evt-interfer', balanceDue: { gt: 0 } }` y liquidados `[SALDO]`), con **0** cláusulas de `pickupEventId: null`, `PUNTO_VENTA` o búsqueda por palabras de dirección/notas.
     - En `partitionEventSalesForPos` para `evt-interfer`, pedidos con saldo y `pickupEventId: null` (ya sea `ENVIO_COURIER`, `PUNTO_VENTA` o con texto en dirección) y pedidos con `pickupEventId` de otro stand (`evt-feria-miraflores`) quedan **excluidos** de `pendingSales`; solo pasan los asignados explícitamente a `evt-interfer`.
     - `resolveRemoteStandPickup` retorna `effectivePickupEventId: null` tanto para `ENVIO_COURIER` (aun con flete `Q0` y dirección con texto) como para `PUNTO_VENTA`, y solo asigna `pickupEventId` cuando `deliveryMethod === 'RETIRO_EVENTO'` con evento seleccionado explícitamente.
     - `requireEventAccess` rechaza con `403` el acceso de un `VENDEDOR` de `Interfer` a un pedido `REDES_PERSONALIZADO` con `pickupEventId: null` y autoriza cuando `pickupEventId === 'evt-interfer'`.
     - En `evt-ventas-redes-online`, `VENDEDOR_REDES` sigue viendo todos sus pedidos con saldo pendiente (hoy y días anteriores) en `⏳ Con Saldo` sin inflar `Ventas de Hoy`.
     - `updateOrderDeliveryRecord` sigue persistiendo `pickupEventId` al elegir `'Entrega en Stand'`.

---

### 3. Exclusiones Explícitas (Out of Scope)
- **Prohibido** borrar o modificar registros de ventas en PostgreSQL.
- **Prohibido** modificar `prisma/schema.prisma`.
- **Prohibido** eliminar el selector explícito de stand en `OrderDeliveryModal.jsx` o `DeliveryMethodSelector.jsx` (`RETIRO_EVENTO`).
- **Prohibido** romper la visibilidad histórica de `⏳ Con Saldo` en el canal digital `evt-ventas-redes-online`.
- **Prohibido** leer `.env` o tocar módulos ajenos (comisiones, producción, eventos, cierres).

---

## Guardarraíles Innegociables y Techos de Líneas
- **CERO RIESGO PARA DATOS DE VENTAS**: 0 borrados, 0 alteraciones destructivas sobre ventas existentes y 0 cambios a `prisma/schema.prisma`.
- Techos de líneas obligatorios:
  - `server/services/sales/standPickupFilterService.js <= 240` líneas.
  - `server/services/sales/saleKpiService.js <= 520` líneas.
  - `server/middleware/authMiddleware.js <= 240` líneas.
  - `src/utils/counterSalesFilter.js <= 180` líneas.
  - `src/components/manual-sale/hooks/useRemoteSaleForm.js <= 350` líneas.
- Preservar `where.OR[1]` (`{ pickupEventId: eventId, balanceDue: { gt: 0 } }`) para `surgery-056` `4.2` y `where.OR[2].balanceDue.lte === 0` para `counter-sales-pending-balance-segregation` `3.1`.
- Mantener `0 CRLF` en todos los archivos modificados y superar `bash ./init.sh`, `bash scripts/check-architecture.sh`, `node scripts/validate-harness.mjs --min-score 100` y `npm run harness:check` (`HARNESS_PASS`).
