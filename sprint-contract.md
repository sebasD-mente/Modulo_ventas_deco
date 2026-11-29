# Sprint Contract (Contrato de Ejecución de Tarea — `deko-eventsales`)

Este documento materializa la **Observabilidad de Proceso (Antes de Codificar)**. El Planificador y el Ejecutor (*Maker*) acuerdan el alcance exacto y los criterios verificables de éxito antes de iniciar la implementación, evitando desviaciones de alcance (*Scope Creep*) o interpretaciones ambiguas.

---

## Estado Actual del Contrato (`WIP = 0` — `feat-032` Declarada para Próxima Sesión Limpia)
- **Última tarea certificada:** `feat-031` (`done`, P0 — Separación Exacta de Jornadas Históricas Sábado 14 vs Domingo 15 en Cayalá y Guardarraíl Anti-Fusión de Días por Cierres Matutinos o Sobrescritos).
- **Tareas en ejecución (`WIP = 0`):**
  - Ninguna activa en este turno (`feat-000..031` en `done`).
- **Siguiente tarea lista para ejecutar en sesión limpia (`not-started`):**
  - **`feat-032`** (P0): Visibilidad Completa de Pedidos de Redes con Saldo en Stand (`Interfer`) y Canal Digital en la Pestaña `'⏳ Con Saldo'` de Nueva Venta.

---

## Especificación Ejecutable para la Próxima Sesión Limpia (`feat-032`)

### 1. Diagnóstico Forense de Causa Raíz (Verificado en Solo-Lectura)
1. **En el canal digital (`evt-ventas-redes-online`, vista de `VENDEDOR_REDES`), `getEventSalesList` filtraba `⏳ Con Saldo` únicamente por la fecha de HOY**:
   - En `server/services/sales/saleKpiService.js` (líneas 429-432), cuando `isStand === false` (`eventId === 'evt-ventas-redes-online'`) y `RecentSalesList.jsx` consulta `/api/sales/events/evt-ventas-redes-online?date=${todayStr}`, el backend ejecutaba:
     ```js
     where.eventId = eventId;
     where.createdAt = dayWindow.createdAtFilter; // <-- ¡SOLO HOY!
     ```
   - Esto descartaba todos los pedidos de redes con `balanceDue > 0` registrados ayer o en días previos, mostrando únicamente el pedido recién subido hoy.
2. **Al tomar pedidos de redes con ubicación de entrega `Interfer`, tres flujos dejaban `pickupEventId = null` en la base de datos**:
   - **A) Botón `'Punto de Venta'` (`PUNTO_VENTA`) vs `'Retiro en Stand'` (`RETIRO_EVENTO`)**: en `src/components/manual-sale/hooks/useRemoteSaleForm.js` (línea 262), `pickupEventId: deliveryMethod === 'RETIRO_EVENTO' ? pickupEventId : null` borraba `pickupEventId` a `null` si el vendedor tocaba `'Punto de Venta'`.
   - **B) `'Interfer'` escrito en `Dirección de Entrega` (`customerData.deliveryAddress`) o en notas con `'Envío por Courier'` (flete Q0) por defecto o al importar Pedido Web**: el formulario inicia en `'ENVIO_COURIER'`; si el vendedor escribe `"Interfer"` en Dirección de Entrega o Notas sin cambiar el selector inferior a `'Retiro en Stand'`, la venta se guarda con `pickupEventId: null` y dirección/nota `"Interfer"`.
   - **C) Botón `'Entrega en Stand'` en `Seguimiento -> Guía / Despacho` (`OrderDeliveryModal.jsx`)**: solo guardaba el string `"Entrega en Stand"` en `shippingCourier`, sin asignar `pickupEventId` al stand `Interfer`.
3. **Cuando el stand `Interfer` (`isStand === true`) está seleccionado, `getEventSalesList` y `counterSalesFilter.js` exigían `pickupEventId === eventId` de forma rígida**:
   - En `saleKpiService.js` (línea 416), la rama 2 de `where.OR` solo buscaba `{ pickupEventId: eventId, balanceDue: { gt: 0 } }`, ignorando los pedidos con `balanceDue > 0` y `pickupEventId: null` cuya dirección (`customer.deliveryAddress`), notas (`notes`) o modalidad (`shippingCourier` / `PUNTO_VENTA`) indican entrega en `Interfer`.

---

### 2. Solución de Ingeniería Cero-Riesgo (`feat-032`)

1. **Helper Modular Capa 3 `server/services/sales/standPickupFilterService.js` + Integración en `server/services/sales/saleKpiService.js` (`<= 520` líneas)**:
   - Crear `server/services/sales/standPickupFilterService.js` (Capa 3 `services`, importando solo `prisma` si es necesario) con:
     - `extractStandSearchKeywords(event)`: extrae palabras clave distintivas (`>= 4` letras, sin acentos, excluyendo palabras genéricas como `'feria'`, `'stand'`, `'evento'`, `'centro'`, `'comercial'`, `'guatemala'`, `'zona'`, `'ventas'`, `'redes'`, `'linea'`, `'online'`) a partir de `event.name` y `event.location` (p. ej. para `"Feria Interfer"` o `"Interfer Zona 8"` extrae `['interfer']`).
     - `buildUnassignedStandPickupBranches(standKeywords)`: construye cláusulas Prisma para pedidos `{ pickupEventId: null, orderType: 'REDES_PERSONALIZADO', balanceDue: { gt: 0 } }` que coincidan por palabra clave del stand en `customer.deliveryAddress`, `notes` o `shippingCourier`, o que tengan `deliveryMethod: { in: ['RETIRO_EVENTO', 'PUNTO_VENTA'] }` / `shippingCourier: { contains: 'Stand', mode: 'insensitive' }`.
   - En `getEventSalesList` (`server/services/sales/saleKpiService.js <= 520L`):
     - **Cuando `date` está presente y `isStand === true`**:
       - **MANTENER INTACTOS los índices `0`, `1` y `2` de `where.OR`**:
         - `where.OR[0]`: `{ eventId, createdAt: dayWindow.createdAtFilter }`
         - `where.OR[1]`: `{ pickupEventId: eventId, balanceDue: { gt: 0 } }` (contrato de `surgery-056` test `4.2`)
         - `where.OR[2]`: `{ pickupEventId: eventId, balanceDue: { lte: 0 }, payments: { some: { reference: { contains: '[SALDO]' }, createdAt: dayWindow.createdAtFilter } } }` (contrato de `counter-sales-pending-balance-segregation.test.js` test `3.1`)
       - Añadir a partir de `where.OR[3]` las ramas de `buildUnassignedStandPickupBranches(standKeywords)`.
       - En `enrichStandSale` (o al mapear `sales`), si una venta con ` Number(s.balanceDue || 0) > 0` tiene `!s.pickupEventId` y estamos en `isStand`, hidratar `pickupEventId: eventId` en el objeto retornado para que el frontend la asocie limpiamente al stand activo.
     - **Cuando `date` está presente y `isStand === false` (`evt-ventas-redes-online`)**:
       - Usar `where.OR = [{ eventId, createdAt: dayWindow.createdAtFilter }, { eventId, balanceDue: { gt: 0 } }]` para que la pestaña `'⏳ Con Saldo'` del Vendedor de Redes muestre todos los pedidos con saldo pendiente sin importar en qué fecha fueron creados.
2. **Autorización de Cobro de Saldo en Stand para Pedidos con `pickupEventId: null` (`server/middleware/authMiddleware.js`)**:
   - En `requireEventAccess` (`server/middleware/authMiddleware.js`), ampliar la consulta `prisma.sale.findFirst` para seleccionar `{ eventId: true, pickupEventId: true, sellerId: true, orderType: true }` y permitir el paso cuando `(!sale.pickupEventId && sale.orderType === 'REDES_PERSONALIZADO')`, de modo que el vendedor del stand (`VENDEDOR`) pueda cobrar el saldo en `POST /api/sales/:id/balance-payment` (donde `registerBalancePayment` ya asigna automáticamente `pickupEventId: assignedEventId`).
3. **Filtro Frontend, Auto-Detección de Stand en Formulario de Redes y Selector de Stand en Seguimiento**:
   - En `src/utils/counterSalesFilter.js` (`partitionEventSalesForPos`):
     - Para `pendingSales` cuando `isStandPos === true`: aceptar órdenes con `Number(s.balanceDue || 0) > 0` cuando `s.pickupEventId === eventId || s.eventId === eventId || (!s.pickupEventId && s.orderType === 'REDES_PERSONALIZADO')`, manteniendo el rechazo estricto de órdenes que tengan `s.pickupEventId` apuntando a **otro** stand distinto (`VENT-0005` en `evt-feria-miraflores`).
     - Cuando `isStandPos === false` (`evt-ventas-redes-online`): en `defaultSales`, si la venta tiene `Number(s.balanceDue || 0) > 0` y una bandera o fecha de un día anterior fuera de la jornada actual (`s.isHistoricalPendingOnly`), mantenerla en `pendingSales` sin inflar `"Ventas de Hoy"`, preservando intacto el test `1.4` de `counter-sales-pending-balance-segregation.test.js`.
   - En `src/components/manual-sale/hooks/useRemoteSaleForm.js` (`<= 350` líneas):
     - Resolver `resolvedPickupEventId`: si `deliveryMethod === 'RETIRO_EVENTO' || deliveryMethod === 'PUNTO_VENTA'`, usar `pickupEventId || (eventId !== 'evt-ventas-redes-online' ? eventId : availablePickupEvents[0]?.id || null)`.
     - Si `deliveryMethod === 'ENVIO_COURIER'` y `effectiveShippingCost === 0`, verificar si `customerData.deliveryAddress` o `remoteSaleNotes` menciona el nombre de algún stand en `availablePickupEvents` (ej. `"Interfer"`); si coincide, asignar `deliveryMethod: 'RETIRO_EVENTO'` y `pickupEventId: matchedStand.id` automáticamente al enviar.
   - En `src/components/orders/OrderDeliveryModal.jsx`, `server/services/sales/orderTrackingService.js` y `server/controllers/saleController.js` (`<= 160` líneas):
     - Cuando en `OrderDeliveryModal.jsx` se selecciona `'Entrega en Stand'` (o método de retiro en stand), mostrar el selector de stands activos (`/api/events?forPickup=true`) y enviar `pickupEventId` y `deliveryMethod: 'RETIRO_EVENTO'` a `PATCH /api/sales/:id/delivery`, persistiendo `pickupEventId` y `deliveryMethod` en `updateOrderDeliveryRecord`.
4. **Suite de Pruebas (`tests/sales/pending-balance-stand-pickup-visibility.test.js`)**:
   - Verificar que:
     - Pedidos de redes de días anteriores con `balanceDue > 0` para `Interfer` aparecen en `'⏳ Con Saldo'` tanto cuando tienen `pickupEventId = <Interfer ID>` como cuando tienen `pickupEventId = null` pero dicen `"Interfer"` en `customer.deliveryAddress`, `notes` o `shippingCourier`, o fueron creados con `PUNTO_VENTA` / `Entrega en Stand`.
     - Pedidos con `pickupEventId` asignado a **otro** stand distinto (ej. `evt-feria-miraflores`) **jamás** se mezclan en `Interfer`.
     - En `evt-ventas-redes-online`, la pestaña `'⏳ Con Saldo'` incluye pedidos con `balanceDue > 0` de días anteriores además de los de hoy.
     - El vendedor de stand puede cobrar el saldo de esos pedidos y al liquidarlos quedan vinculados a `Interfer`.

---

## Guardarraíles Innegociables y Techos de Líneas
- **CERO RIESGO PARA DATOS DE VENTAS**: Prohibido borrar o alterar destructivamente ventas existentes y prohibido modificar `prisma/schema.prisma`.
- Techos de líneas obligatorios:
  - `server/services/sales/saleKpiService.js <= 520` líneas.
  - `server/controllers/saleController.js <= 160` líneas.
  - `src/components/manual-sale/hooks/useRemoteSaleForm.js <= 350` líneas.
  - `src/components/manual-sale/hooks/useWebOrderImport.js <= 280` líneas.
- Preservar `where.OR[1]` (`{ pickupEventId: eventId, balanceDue: { gt: 0 } }`) y `where.OR[2].balanceDue.lte === 0` en `saleKpiService.js`.
