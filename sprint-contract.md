# Sprint Contract (Contrato de Ejecución de Tarea — `deko-eventsales`)

Este documento materializa la **Observabilidad de Proceso (Antes de Codificar)**. El Planificador y el Ejecutor (*Maker*) acuerdan el alcance exacto y los criterios verificables de éxito antes de iniciar la implementación, evitando desviaciones de alcance (*Scope Creep*) o interpretaciones ambiguas.

---

## Estado Actual del Contrato (`WIP = 0` — `feat-030` Completada y Certificada)
- **Última tarea certificada:** `feat-030` (`done`, P0 — Retiro Total de la Promoción Automática de 3 Pósters Medianos `3xQ165` en Nueva Venta de Mostrador).
- **Tareas en ejecución (`WIP = 0`):**
  - Ninguna pendiente (`feat-000..030` en `done`).

---

## Alcance Incluido (`Scope` — `feat-030`)

1. **Retiro del motor automático de combos en el carrito de mostrador (`src/components/manual-sale/hooks/useManualSaleCart.js`)**:
   - Eliminar el bloque de cálculo automático de `mediumCount`, `comboSavings` (`Math.floor(mediumCount / 3) * 30`), `hasActiveCombo`, `comboTrios` y `effectiveDiscount`.
   - Calcular `grandTotal` exclusivamente sobre el subtotal de productos menos el descuento manual explícito (`Math.max(0, subtotal - (Number(discount) || 0))`).
   - En `confirmSale`, enviar en `salePayload.discount` estrictamente `Number(discount) || 0` (`0` por defecto), garantizando que al vender 3 pósters medianos (`3 × Q65.00`) el total cobrado sea `Q 195.00` con descuento `Q 0.00`.
   - Retirar `effectiveDiscount`, `hasActiveCombo`, `comboSavings`, `comboTrios` y `mediumCount` del objeto retornado por `useManualSaleCart`.
2. **Retiro del banner y props de promoción en la interfaz de mostrador (`src/components/manual-sale/PaymentSummaryBar.jsx` y `src/components/FastManualSaleForm.jsx`)**:
   - En `PaymentSummaryBar.jsx`, eliminar las props `hasActiveCombo`, `comboSavings`, `comboTrios` y `mediumCount`, y retirar por completo el bloque JSX `{hasActiveCombo && (...)}` (`"🎉 Promo 3xQ165 aplicada..."`).
   - En `FastManualSaleForm.jsx` (`<= 350` líneas), pasar `discount={cart.discount}` directamente a `<PaymentSummaryBar />` y retirar las props `hasActiveCombo`, `comboSavings`, `comboTrios` y `mediumCount`.
3. **Actualización de la suite de pruebas (`tests/sales/phase6-combos-offline-accelerators.test.js`)**:
   - Actualizar el bloque 1 de `tests/sales/phase6-combos-offline-accelerators.test.js` para certificar la política de precios 100% fijos sin descuentos promocionales automáticos al vender 3 o 6 pósters medianos (`3 × Q65 = Q195`, `6 × Q65 = Q390`, `discount = 0`) y verificar estáticamente que `useManualSaleCart.js`, `PaymentSummaryBar.jsx` y `FastManualSaleForm.jsx` no contengan ningún rastro de `3xQ165`, `Promo 3x`, `hasActiveCombo`, `comboSavings` ni `comboTrios`.

## Exclusiones Explícitas (`Out of Scope`)
- No eliminar los campos de descuento manual autorizado (`Monto de descuento` y `Motivo / Autorización`) en `PaymentSummaryBar.jsx` (requeridos por `surgery-060`).
- No modificar `prisma/schema.prisma`, `.env`, ni flujos de eventos o producción ajenos a la tarea.

## Criterios Verificables de Éxito
- `node --test tests/sales/phase6-combos-offline-accelerators.test.js tests/ai/combos-engine.test.js tests/adversarial/surgery-060-ui-stand-header-discount-catalog.test.js tests/adversarial/surgery-064-ui-sales-edit-design-and-white-selectors.test.js` pasa al 100%.
- `npm run test:unit`, `bash ./init.sh`, `bash scripts/check-architecture.sh`, `node scripts/validate-harness.mjs --min-score 100` y `npm run harness:check` en verde (`100/100`, `0 CRLF`).
