# Sprint Contract (Contrato de Ejecución de Tarea — `deko-eventsales`)

Este documento materializa la **Observabilidad de Proceso (Antes de Codificar)**. El Planificador y el Ejecutor (*Maker*) acuerdan el alcance exacto y los criterios verificables de éxito antes de iniciar la implementación, evitando desviaciones de alcance (*Scope Creep*) o interpretaciones ambiguas.

---

## Estado Actual del Contrato (`WIP = 0` — `feat-035` Certificada en `done`)
- **Última tarea certificada:** `feat-035` (`done`, P1 — Visualización Directa de Diseños y Tamaños Comprados en Cada Tarjeta de Seguimiento de Pedidos).
- **Tareas en ejecución (`WIP = 0`):**
  - Ninguna activa (`feat-000..035` en `done`).

---

## Especificación Ejecutable (`feat-035`)

### 1. Diagnóstico en Solo-Lectura
1. En `src/components/orders/OrderTrackingCard.jsx` (líneas 18 y 174-199):
   - Los diseños comprados por el cliente estaban ocultos por defecto (`isExpanded = false`) detrás del botón `"N obras"`, obligando a abrir manualmente cada tarjeta para ver qué compró el cliente.
   - Al expandirse, mostraba `it.customDimensions || it.material || 'Estándar'`, por lo que todos los pósters de catálogo aparecían genéricamente como **`Estándar`** sin mostrar su tamaño real (Mini, Pequeño, Portada de Álbum, Mediano, Grande, Gigante).
   - Solo leía `it.customImageUrl` sin respaldo hacia `it.product?.imageUrl`, dejando sin miniatura a los pósters de catálogo.
2. En `server/services/sales/orderTrackingService.js` (líneas 55-60):
   - `queryOrderTrackingList` no proyectaba `isCustom: true` ni `product: { select: { id: true, name: true, sku: true, imageUrl: true } }` en `items.select`.

---

### 2. Alcance Incluido (`feat-035`)
1. **Capa 1 `src/utils/posterSizeDisplay.js` (`<= 140` líneas, `0` imports superiores)**:
   - Exportar `extractPosterSizeInfo(item)` y `resolveOrderItemVisuals(item)`:
     - Extrae tamaño canónico y dimensiones (`Mini · 14×21 cm`, `Pequeño · 21×27 cm`, `Portada de Álbum · 30×30 cm`, `Mediano · 30×45 cm`, `Grande · 45×60 cm`, `Gigante · 60×100 cm`) desde `description`, medidas personalizadas con decimales desde `customDimensions` o `description` (ej. `42.2 x 30 cm`), y fallback por precio oficial cuando `!item.isCustom`.
     - Limpia el título (`displayTitle`) retirando sufijos redundantes de tamaño y texto literal `undefined`.
     - Formatea material (`MDF_5_5MM -> MDF 5.5mm`, `PVC_5MM -> PVC 5mm`, `VINILO_SOLO -> Vinilo Solo`) y resuelve imagen (`customImageUrl || product?.imageUrl || imageUrl || null`).
2. **Capa 3 `server/services/sales/orderTrackingService.js` (`<= 240` líneas)**:
   - Añadir `isCustom: true` y `product: { select: { id: true, name: true, sku: true, imageUrl: true } }` en `items.select` de `queryOrderTrackingList`.
3. **Capa 5 `src/components/orders/OrderTrackingCard.jsx` (`<= 270` líneas)**:
   - Renderizar **siempre visible** en cada tarjeta el bloque **`Diseños y Tamaños`** (`data-testid="tracking-order-items"`) con hasta 4 obras directamente visibles (y botón accesible `min-h-[44px]` para expandir/contraer el resto si el pedido tiene > 4 obras).
   - Cada fila muestra miniatura (`imageUrl` con fallback `<Package />`), cantidad (`{quantity}x`), nombre limpio (`line-clamp-2 break-words`), badge de tamaño (`data-testid="tracking-item-size-badge"`, `shrink-0`) con tamaño y medidas exactas, material opcional y estado de producción.
   - Conservar `min-h-[44px]` (contrato de `phase5-frontend-ergonomics-resilience.test.js` línea 141) y los botones existentes (`Cobrar Saldo`, `Guía / Despacho`, `WhatsApp`).
4. **Suite de Pruebas `tests/orders/order-tracking-items-designs-sizes.test.js`**:
   - Probar `extractPosterSizeInfo` y `resolveOrderItemVisuals` (tallas estándar, personalizados decimales, fallback por precio, miniatura de catálogo vs personalizado, sanitización `undefined`).
   - Probar proyección `isCustom` + `product` en `queryOrderTrackingList`.
   - Probar contratos UI de `OrderTrackingCard.jsx`, techos de líneas y `0 CRLF`.

---

### 3. Exclusiones Explícitas (Out of Scope)
- **Prohibido** modificar `prisma/schema.prisma`, tablas o registros en PostgreSQL.
- **Prohibido** crear, editar o borrar ventas o clientes de prueba en el sitio de producción en vivo durante la verificación post-despliegue (auditoría 100% solo-lectura).
- **Prohibido** leer `.env` o alterar módulos fuera de Seguimiento de Pedidos.

---

## Guardarraíles Innegociables y Techos de Líneas
- `src/utils/posterSizeDisplay.js <= 140` líneas (Capa 1 `utils`, `0` imports superiores).
- `server/services/sales/orderTrackingService.js <= 240` líneas (auditado por `tests/sales/pending-balance-stand-pickup-visibility.test.js`).
- `src/components/orders/OrderTrackingCard.jsx <= 270` líneas (preservar `min-h-[44px]`).
- `0 CRLF` en todos los archivos tocados; superar `bash ./init.sh` (`100/100`), `npm run test:unit` y `npm run harness:check` (`HARNESS_PASS`).
