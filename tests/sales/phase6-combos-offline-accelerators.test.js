import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  savePendingSaleOffline,
  getPendingOfflineSales,
  removePendingOfflineSale,
  clearOfflineSalesQueue,
  syncOfflineSalesQueue,
} from '../../src/services/offlineSalesOutbox.js';

import { getItemAreaCm2 } from '../../src/utils/printSheetDimensions.js';
import { executeCheckInventoryStock } from '../../server/services/ai/aiToolsService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../../');

describe('🎪 FASE 6: POLÍTICA DE PRECIOS FIJOS SIN PROMOCIONES, COLA OFFLINE Y ACELERADORES (HALLAZGOS #86, #87, #88)', () => {

  beforeEach(async () => {
    await clearOfflineSalesQueue();
  });

  // =========================================================================
  // 1. POLÍTICA DE PRECIOS 100% FIJOS (CERO PROMOCIÓN AUTOMÁTICA EN 3 MEDIANOS)
  // =========================================================================
  describe('1. Política de Precios 100% Fijos en Mostrador (Cero Promoción Automática en 3 Pósters Medianos)', () => {
    function calculateCounterTotals(cartItems, manualDiscount = 0) {
      const subtotal = cartItems.reduce((acc, it) => acc + (Number(it.unitPrice) * (Number(it.quantity) || 1)), 0);
      const numericDiscount = Math.max(0, Number(manualDiscount) || 0);
      const grandTotal = Math.max(0, subtotal - numericDiscount);

      return {
        subtotal,
        discount: numericDiscount,
        grandTotal,
      };
    }

    it('1.1: 3 pósters medianos (Q65 c/u = Q195) NO aplican ninguna promoción ni descuento automático (Total Q195, descuento Q0)', () => {
      const items = [
        { description: 'Póster Batman Mediano', size: 'MEDIANO', unitPrice: 65, quantity: 1 },
        { description: 'Póster Spiderman Mediano', size: 'MEDIANO', unitPrice: 65, quantity: 1 },
        { description: 'Póster Goku Mediano', size: 'MEDIANO', unitPrice: 65, quantity: 1 },
      ];

      const res = calculateCounterTotals(items);
      assert.equal(res.subtotal, 195);
      assert.equal(res.discount, 0);
      assert.equal(res.grandTotal, 195);
    });

    it('1.2: 6 pósters medianos (Q65 c/u = Q390) mantienen precio fijo exacto sin cargar combos (Total Q390, descuento Q0)', () => {
      const items = [
        { description: 'Póster Star Wars Mediano', size: 'MEDIANO', unitPrice: 65, quantity: 4 },
        { description: 'Póster Anime Retro Mediano', size: 'MEDIANO', unitPrice: 65, quantity: 2 },
      ];

      const res = calculateCounterTotals(items);
      assert.equal(res.subtotal, 390);
      assert.equal(res.discount, 0);
      assert.equal(res.grandTotal, 390);
    });

    it('1.3: 2 pósters medianos y 1 pequeño mantienen precio fijo exacto (2xQ65 + Q35 = Total Q165, descuento Q0)', () => {
      const items = [
        { description: 'Póster Batman Mediano', size: 'MEDIANO', unitPrice: 65, quantity: 2 },
        { description: 'Póster Sticker Pequeño', size: 'PEQUENO', unitPrice: 35, quantity: 1 },
      ];

      const res = calculateCounterTotals(items);
      assert.equal(res.subtotal, 165);
      assert.equal(res.discount, 0);
      assert.equal(res.grandTotal, 165);
    });

    it('1.4: Solo se descuenta si se ingresa un descuento manual explícito y no existe rastro de la promoción de 3 medianos en UI ni hook', () => {
      const items = [
        { description: 'Póster 1 Mediano', size: 'MEDIANO', unitPrice: 65, quantity: 3 },
      ];

      const res = calculateCounterTotals(items, 40);
      assert.equal(res.subtotal, 195);
      assert.equal(res.discount, 40);
      assert.equal(res.grandTotal, 155);

      const filesToAudit = [
        'src/components/manual-sale/hooks/useManualSaleCart.js',
        'src/components/manual-sale/PaymentSummaryBar.jsx',
        'src/components/FastManualSaleForm.jsx',
      ];
      const forbiddenTokens = ['3xQ165', 'Promo 3x', 'comboSavings', 'hasActiveCombo', 'comboTrios'];

      for (const relPath of filesToAudit) {
        const content = fs.readFileSync(path.join(rootDir, relPath), 'utf-8');
        for (const token of forbiddenTokens) {
          assert.ok(
            !content.includes(token),
            `El archivo ${relPath} no debe contener rastro de la promoción retirada (${token})`
          );
        }
      }
    });
  });

  // =========================================================================
  // 2. COLA OFFLINE INDEXEDDB / LOCALSTORAGE (SALES OUTBOX)
  // =========================================================================
  describe('2. Cola Offline (Sales Outbox) para caídas de internet ferial', () => {
    it('2.1: Encola ventas con estado PENDING, timestamp e idempotencyKey único', async () => {
      const payload = {
        eventId: 'event-comic-con-2026',
        items: [{ description: 'Póster Deadpool Mediano', quantity: 1, unitPrice: 65 }],
        payments: [{ method: 'EFECTIVO', amount: 65 }],
        idempotencyKey: 'offline-sale-001',
      };

      const saved = await savePendingSaleOffline(payload);
      assert.equal(saved.idempotencyKey, 'offline-sale-001');
      assert.equal(saved.offline, true);
      assert.equal(saved.syncStatus, 'PENDING');
      assert.ok(saved.queuedAt);

      const pending = await getPendingOfflineSales();
      assert.equal(pending.length, 1);
      assert.equal(pending[0].idempotencyKey, 'offline-sale-001');
    });

    it('2.2: Remueve o marca ventas como sincronizadas al confirmarse', async () => {
      await savePendingSaleOffline({ idempotencyKey: 'offline-sale-002', items: [] });
      await savePendingSaleOffline({ idempotencyKey: 'offline-sale-003', items: [] });

      let list = await getPendingOfflineSales();
      assert.equal(list.length, 2);

      await removePendingOfflineSale('offline-sale-002');
      list = await getPendingOfflineSales();
      assert.equal(list.length, 1);
      assert.equal(list[0].idempotencyKey, 'offline-sale-003');
    });

    it('2.3: syncOfflineSalesQueue envía ventas pendientes con su Idempotency-Key y limpia la cola', async () => {
      await savePendingSaleOffline({
        eventId: 'event-interfer-2026',
        idempotencyKey: 'offline-sync-100',
        items: [{ description: 'Póster Nirvana', quantity: 1, unitPrice: 65 }],
        payments: [{ method: 'EFECTIVO', amount: 65 }],
      });

      const calledHeaders = [];
      const mockAuthFetch = async (url, options) => {
        calledHeaders.push(options.headers);
        return {
          ok: true,
          json: async () => ({ success: true, data: { saleNumber: 'VENTA-100', idempotentReplay: false } }),
        };
      };

      const syncResult = await syncOfflineSalesQueue(mockAuthFetch);
      assert.equal(syncResult.syncedCount, 1);
      assert.equal(syncResult.failedCount, 0);
      assert.equal(syncResult.pending, 0);
      assert.equal(calledHeaders[0]['Idempotency-Key'], 'offline-sync-100');

      const remaining = await getPendingOfflineSales();
      assert.equal(remaining.length, 0);
    });
  });

  // =========================================================================
  // 3. OCUPACIÓN GEOMÉTRICA EN CM² PARA PLIEGOS DE TALLER (70x100 cm = 7,000 cm²)
  // =========================================================================
  describe('3. Acelerador de Taller: Ocupación Geométrica en cm² de Pliegos', () => {
    const STANDARD_SHEET_AREA = 70 * 100; // 7,000 cm²

    it('3.1: Resuelve las áreas oficiales de cada formato de póster', () => {
      assert.equal(getItemAreaCm2({ size: 'MINI' }), 294);
      assert.equal(getItemAreaCm2({ size: 'PEQUENO' }), 500);
      assert.equal(getItemAreaCm2({ size: 'PORTADA_ALBUM' }), 900);
      assert.equal(getItemAreaCm2({ size: 'MEDIANO' }), 1200);
      assert.equal(getItemAreaCm2({ size: 'GRANDE' }), 2000);
      assert.equal(getItemAreaCm2({ size: 'GIGANTE' }), 6000);
    });

    it('3.2: Calcula la ocupación total y porcentaje en un pliego de 7,000 cm²', () => {
      const sheetItems = [
        { id: '1', size: 'MEDIANO' }, // 1200 cm²
        { id: '2', size: 'MEDIANO' }, // 1200 cm²
        { id: '3', size: 'PORTADA_ALBUM' }, // 900 cm²
        { id: '4', size: 'PEQUENO' }, // 500 cm²
      ];

      const totalOccupied = sheetItems.reduce((acc, it) => acc + getItemAreaCm2(it), 0);
      // 1200 + 1200 + 900 + 500 = 3800 cm²
      assert.equal(totalOccupied, 3800);

      const percent = Math.round((totalOccupied / STANDARD_SHEET_AREA) * 100);
      // 3800 / 7000 = 54.28% -> 54%
      assert.equal(percent, 54);
    });

    it('3.3: Detecta cuando un lote excede la capacidad de un pliego individual', () => {
      const bigBatch = [
        { id: '1', size: 'GIGANTE' }, // 6000 cm²
        { id: '2', size: 'GRANDE' },  // 2000 cm²
        { id: '3', size: 'MEDIANO' }, // 1200 cm²
      ];

      const totalOccupied = bigBatch.reduce((acc, it) => acc + getItemAreaCm2(it), 0);
      // 6000 + 2000 + 1200 = 9200 cm²
      assert.equal(totalOccupied, 9200);
      assert.ok(totalOccupied > STANDARD_SHEET_AREA);
    });
  });

  // =========================================================================
  // 4. RADAR DE PUNTO DE EQUILIBRIO (BREAK-EVEN) Y RENTABILIDAD
  // =========================================================================
  describe('4. Acelerador Financiero: Radar de Punto de Equilibrio y Rentabilidad', () => {
    function computeBreakEven({ totalSold, standFixedCost = 2500 }) {
      const estimatedProductionCost = totalSold * 0.30;
      const totalCosts = standFixedCost + estimatedProductionCost;
      const netProfit = totalSold - totalCosts;
      const breakEvenTarget = standFixedCost / 0.70;
      const breakEvenProgress = totalSold > 0 ? Math.min(100, Math.round((totalSold / breakEvenTarget) * 100)) : 0;
      const isProfitable = netProfit >= 0;

      return {
        totalSold,
        standFixedCost,
        estimatedProductionCost,
        totalCosts,
        netProfit,
        breakEvenTarget,
        breakEvenProgress,
        isProfitable,
      };
    }

    it('4.1: Venta por debajo del punto de equilibrio refleja costos fijos y progreso porcentual', () => {
      // Con standCost de Q2500, breakEvenTarget = 2500 / 0.7 = Q3571.43
      const stats = computeBreakEven({ totalSold: 2000, standFixedCost: 2500 });
      assert.equal(stats.estimatedProductionCost, 600); // 2000 * 0.30
      assert.equal(stats.totalCosts, 3100); // 2500 + 600
      assert.equal(stats.netProfit, -1100); // 2000 - 3100
      assert.equal(stats.isProfitable, false);
      assert.equal(stats.breakEvenProgress, 56); // 2000 / 3571.43 = 56%
    });

    it('4.2: Venta por encima del punto de equilibrio genera utilidad neta positiva', () => {
      const stats = computeBreakEven({ totalSold: 5000, standFixedCost: 2500 });
      assert.equal(stats.estimatedProductionCost, 1500); // 5000 * 0.30
      assert.equal(stats.totalCosts, 4000); // 2500 + 1500
      assert.equal(stats.netProfit, 1000); // 5000 - 4000 = Q1000 de ganancia neta
      assert.equal(stats.isProfitable, true);
      assert.equal(stats.breakEvenProgress, 100);
    });
  });

  // =========================================================================
  // 5. STOCK FÍSICO REAL EN executeCheckInventoryStock (POSTGRESQL RESILIENTE)
  // =========================================================================
  describe('5. Stock Físico Real en aiToolsService', () => {
    it('5.1: executeCheckInventoryStock devuelve stockAvailable y estructura de stock físico', async () => {
      const result = await executeCheckInventoryStock('tenant-test', 'Batman', 'MEDIANO');
      assert.ok(result);
      if (result.found) {
        assert.ok(result.stockAvailability);
        assert.equal(typeof result.stockAvailability.stockAvailable, 'boolean');
        assert.equal(typeof result.stockAvailability.unitsInStock, 'number');
        assert.ok(result.stockAvailability.deliveryMode);
      }
    });
  });

});
