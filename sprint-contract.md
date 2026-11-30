# Sprint Contract (Contrato de Ejecución de Tarea — `deko-eventsales`)

Este documento materializa la **Observabilidad de Proceso (Antes de Codificar)**. El Planificador y el Ejecutor (*Maker*) acuerdan el alcance exacto y los criterios verificables de éxito antes de iniciar la implementación, evitando desviaciones de alcance (*Scope Creep*) o interpretaciones ambiguas.

---

## Estado Actual del Contrato (`WIP = 0` — `feat-034` Completada y Certificada `done`)
- **Última tarea certificada:** `feat-034` (`done`, P1 — Visibilidad Compartida de Ventas del Día entre Vendedores del Mismo Evento en Nueva Venta, sin mezclar otros eventos ni ventas de redes).
- **Cola de tareas:** Todas las tareas declaradas (`feat-000..034`) están en `done` (`WIP = 0`). Listo para recibir nuevos requerimientos del usuario.

---

## Especificación Ejecutable para la Próxima Sesión Limpia (`feat-034`)

### 1. Diagnóstico en Solo-Lectura
1. El backend (`getEventSalesList` en `server/services/sales/saleKpiService.js`) **ya devuelve** todas las ventas de la jornada activa del evento consultado (`where.OR[0]` + saldos liquidados en el stand `where.OR[2]`), con aislamiento estricto de evento (`requireEventAccess` en `authMiddleware.js` + 3 ramas exactas de `feat-033`), incluyendo `seller: { select: { fullName: true, email: true } }`.
2. El único filtro que ocultaba las ventas de compañeros del mismo stand en la lista inferior **"Ventas de Hoy"** vive en `src/utils/counterSalesFilter.js` (líneas 67, 90-92 y 101-103):
   - Para `isCounterSellerOnly` (`isStandPos && isVendedor && !isSuperAdmin`), `partitionEventSalesForPos` filtraba `s.sellerId === user.id` en ventas propias del stand y `didSellerCollectStandBalance(s, user)` en saldos liquidados, impidiendo que un vendedor del mismo evento viera qué pósters vendió otro vendedor del stock disponible del puesto.
3. Además, `server/services/sales/saleUpdateService.js` (líneas 29-37) rechaza con `HTTP 403` si un `VENDEDOR` intenta editar una venta registrada por otro vendedor. Al hacer visibles las ventas de compañeros en `RecentSalesList.jsx`, `RecentSaleRow.jsx` debe identificar al vendedor (`sale.seller?.fullName`) y ocultar el botón `Editar` en ventas de otros compañeros (mostrando un estado neutro de solo lectura) para evitar errores `403`, manteniendo editable toda venta propia en turno abierto y todo acceso de `SUPER_ADMIN`.

---

### 2. Alcance Incluido y Solución de Ingeniería Cero-Riesgo (`feat-034`)

1. **Partición Compartida por Evento en `src/utils/counterSalesFilter.js` (`<= 180` líneas, Capa 1 `utils`)**:
   - En `partitionEventSalesForPos` cuando `isStandPos === true`:
     - **`defaultSales` (Ventas de Hoy del mismo evento)**:
       - Excluir estrictamente ventas `ANULADA` y cualquier orden con `Number(s.balanceDue || 0) > 0`.
       - Para ventas de mostrador (`!isRemoteOrder`): exigir estrictamente `!s.eventId || s.eventId === eventId` (cero ventas de otros eventos), **sin filtrar por `s.sellerId === user.id`**, de modo que cualquier vendedor asignado al evento vea todas las ventas cobradas hoy en ese mismo evento.
       - Para retiros remotos ya liquidados en ese stand hoy (`isRemoteOrder`): exigir estrictamente `(!s.pickupEventId || s.pickupEventId === eventId)` y `collectedInStand` (`Number(s.standCollectedAmount || 0) > 0 || standPayments.length > 0`) —jamás ventas de redes sin cobro de saldo en este stand ni pedidos de otros eventos—, **sin filtrar por `didSellerCollectStandBalance(s, user)`**.
     - **`pendingSales` (`⏳ Con Saldo`)**: conservar **100% intacto** el filtro estricto de `feat-033` (`Number(s.balanceDue || 0) > 0 && (s.pickupEventId === eventId || s.eventId === eventId)`).
     - **Canal digital (`isStandPos === false`, `evt-ventas-redes-online`)**: conservar **100% intacto** (`defaultSales: list.filter((s) => !s.isHistoricalPendingOnly)`, `pendingSales`).
   - Conservar exportada la función pura `didSellerCollectStandBalance(sale, user)` (compatibilidad de exports) y añadir el export puro:
     ```js
     export function canUserEditStandSale(sale, { user = null, isSuperAdmin = false } = {}) {
       if (isSuperAdmin) return true;
       if (!user?.id || !sale?.sellerId) return true;
       return sale.sellerId === user.id;
     }
     ```

2. **Listado y Fila con Atribución de Vendedor y Protección de Edición (`src/components/RecentSalesList.jsx <= 240L` y `src/components/sales/RecentSaleRow.jsx <= 260L`)**:
   - En `src/components/RecentSalesList.jsx`:
     - Pasar `currentUser={user}` e `isSuperAdmin={isSuperAdmin}` a `<RecentSaleRow />`.
     - Mantener intactos `Ventas de Hoy ({defaultSales.length})`, el botón único `⏳ Con Saldo ({pendingCount})` con `aria-pressed` y `min-h-[44px]`, y sin pestaña `"Todas"`.
   - En `src/components/sales/RecentSaleRow.jsx` (**TECHO ESTRICTO `<= 260` líneas** auditado por `m4-closing-immutability-thumbnails.test.js` línea 230):
     - Aceptar `currentUser = null` e `isSuperAdmin = false` en props.
     - Mostrar un badge neutro compacto con `sale.seller?.fullName` cuando exista (para que el equipo en el stand vea rápidamente qué vendedor registró cada venta y qué salió del stock).
     - Al decidir si renderizar el botón `Editar`, conservar literalmente `isSaleEditableInOpenShift(sale, standEventId)` (requerido por `daily-shift-closing-rollover.test.js` línea 716) combinado con `canUserEditStandSale(sale, { user: currentUser, isSuperAdmin })`:
       - Si es editable en turno abierto **y** el usuario puede editarla (propia o `SUPER_ADMIN`), mostrar el botón `Editar`.
       - Si la jornada está abierta pero la venta fue registrada por otro vendedor (y el usuario no es `SUPER_ADMIN`), mostrar una insignia neutra de solo lectura (p. ej. `Solo lectura` con `title="Venta registrada por otro vendedor del stand"`) en lugar del botón `Editar`.
       - Si la jornada está cerrada, mantener `Cerrada`.
     - **Conservar todos los contratos existentes en `RecentSaleRow.jsx`**: fallback `ImageIcon`, sanitización de `"undefined"`, múltiples pagos + envío + descuento, botones táctiles `min-h-[44px]` / `min-w-[44px]`, badge `↪ Jornada siguiente`, `Saldo cobrado:` y `displayedAmount`.

3. **Pruebas de Regresión (`tests/sales/counter-sales-pending-balance-segregation.test.js`)**:
   - Actualizar el bloque `1` para certificar que:
     - Un `VENDEDOR` del stand (`sellerA` en `evt-feria-cayala`) ve en `defaultSales` **todas** las ventas del día del mismo evento (propias `VENT-0001`, `VENT-0006` y las de su compañero `sellerB`: `VENT-0002`, `VENT-0007`).
     - **Aislamiento estricto garantizado**: ventas de **otro evento** (ej. `eventId: 'evt-feria-miraflores'`), ventas de **redes sociales** (`eventId: 'evt-ventas-redes-online'` sin saldo liquidado en este stand) y órdenes con `balanceDue > 0` (`VENT-0004`, `VENT-0005`, o con `pickupEventId: null`) quedan **100% excluidas** de `defaultSales`, y `pendingSales` solo lista órdenes asignadas explícitamente a ese evento (`['VENT-0004']`).
     - `canUserEditStandSale` retorna `true` para ventas propias y para `SUPER_ADMIN`, y `false` para ventas de otro vendedor.
     - `didSellerCollectStandBalance` sigue operando correctamente como utilidad pura.
     - `RecentSaleRow.jsx` respeta el techo `<= 260L`, muestra `sale.seller?.fullName` y protege `Editar` con `canUserEditStandSale`.

---

### 3. Exclusiones Explícitas (Out of Scope)
- **Prohibido** modificar archivos del backend (`server/`), `prisma/schema.prisma`, o registros de ventas en PostgreSQL.
- **Prohibido** relajar el aislamiento de eventos en `saleKpiService.js` o `authMiddleware.js` (las 3 ramas exactas de `feat-033` y el rechazo `403` cross-event quedan 100% intactos).
- **Prohibido** permitir que un `VENDEDOR` edite o anule ventas registradas por otro vendedor (`saleUpdateService.js` conserva su bloqueo `403`).
- **Prohibido** mezclar ventas de otros eventos, ventas de días cerrados o ventas de redes sociales en `Ventas de Hoy`.
- **Prohibido** leer `.env` o tocar módulos ajenos.

---

## Guardarraíles Innegociables y Techos de Líneas
- **CERO RIESGO PARA DATOS DE VENTAS**: 0 cambios en backend/BD y 0 cambios en `prisma/schema.prisma`.
- Techos de líneas obligatorios:
  - `src/utils/counterSalesFilter.js <= 180` líneas.
  - `src/components/RecentSalesList.jsx <= 240` líneas.
  - `src/components/sales/RecentSaleRow.jsx <= 260` líneas (**crítico**: auditado por `tests/adversarial/m4-closing-immutability-thumbnails.test.js` línea 230).
- Preservar en `RecentSaleRow.jsx` las expresiones auditadas estáticamente: `isSaleEditableInOpenShift(sale, standEventId)`, `↪ Jornada siguiente`, `ImageIcon`, `min-h-[44px]`, `Saldo cobrado:` y sanitización de `undefined`.
- Mantener `0 CRLF` en todos los archivos modificados y superar todas las suites dirigidas, `npm run test:unit`, `bash ./init.sh`, `bash scripts/check-architecture.sh`, `node scripts/validate-harness.mjs --min-score 100` y `npm run harness:check` (`HARNESS_PASS`).
