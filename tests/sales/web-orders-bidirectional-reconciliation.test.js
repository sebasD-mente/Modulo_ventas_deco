import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test_db';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'super_secure_web_orders_reconciliation_feat026_secret_2026';
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-client-id.apps.googleusercontent.com';
process.env.SUPER_ADMIN_EMAILS = process.env.SUPER_ADMIN_EMAILS || 'superadmin@dekolabs.org';

import {
  syncWebOrdersSchema,
  webOrderPayloadSchema,
} from '../../server/validators/webOrderValidators.js';
import {
  ingestWebOrderWebhook,
  listWebOrders,
  mapRemoteWebOrderStatus,
  syncWebOrdersFromWeb,
} from '../../server/services/sales/webOrderInboxService.js';
import {
  handleWebOrderWebhook,
  triggerWebOrdersSync,
} from '../../server/controllers/webOrderInboxController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

function createReconciliationMockPrisma() {
  const rows = new Map();
  const auditLogs = [];
  const deleteManyCalls = [];
  let seq = 0;

  return {
    rows,
    auditLogs,
    deleteManyCalls,
    product: {
      findMany: async () => [],
    },
    webOrderInbox: {
      findUnique: async ({ where }) => {
        if (where?.id) return rows.get(where.id) || null;
        const comp = where?.tenantId_orderNumber;
        if (comp) {
          for (const r of rows.values()) {
            if (r.tenantId === comp.tenantId && r.orderNumber === comp.orderNumber) return r;
          }
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const r of rows.values()) {
          if (where.id && r.id !== where.id) continue;
          if (where.tenantId && r.tenantId !== where.tenantId) continue;
          if (where.orderNumber && r.orderNumber !== where.orderNumber) continue;
          return r;
        }
        return null;
      },
      create: async ({ data }) => {
        const rec = {
          id: `woi-${++seq}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          importedSaleId: null,
          importedSaleNumber: null,
          importedById: null,
          importedAt: null,
          discardedById: null,
          discardedAt: null,
          discardReason: null,
          ...data,
        };
        rows.set(rec.id, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const prev = rows.get(where.id);
        if (!prev) throw new Error('Row not found');
        const next = { ...prev, ...data, updatedAt: new Date() };
        rows.set(next.id, next);
        return next;
      },
      delete: async ({ where }) => {
        const prev = rows.get(where.id);
        rows.delete(where.id);
        return prev;
      },
      deleteMany: async ({ where }) => {
        deleteManyCalls.push(where);
        let count = 0;
        for (const [id, r] of rows.entries()) {
          if (where.id && r.id !== where.id) continue;
          if (where.tenantId && r.tenantId !== where.tenantId) continue;
          if (where.status?.not && r.status === where.status.not) continue;
          if (Array.isArray(where.orderNumber?.notIn) && where.orderNumber.notIn.includes(r.orderNumber)) continue;
          if (where.webCreatedAt?.gte && r.webCreatedAt && new Date(r.webCreatedAt) < new Date(where.webCreatedAt.gte)) continue;
          rows.delete(id);
          count++;
        }
        return { count };
      },
      findMany: async ({ where, skip = 0, take = 50, orderBy }) => {
        const list = [...rows.values()].filter((r) => {
          if (where.tenantId && r.tenantId !== where.tenantId) return false;
          if (where.status && r.status !== where.status) return false;
          return true;
        });
        const rules = Array.isArray(orderBy) ? orderBy : (orderBy ? [orderBy] : []);
        list.sort((a, b) => {
          for (const rule of rules) {
            const [field, dir] = Object.entries(rule)[0];
            const av = a[field] ? new Date(a[field]).getTime() : 0;
            const bv = b[field] ? new Date(b[field]).getTime() : 0;
            if (av !== bv) return dir === 'desc' ? bv - av : av - bv;
          }
          return 0;
        });
        return list.slice(skip, skip + take);
      },
      count: async ({ where }) => {
        let c = 0;
        for (const r of rows.values()) {
          if (where.tenantId && r.tenantId !== where.tenantId) continue;
          if (where.status && r.status !== where.status) continue;
          c++;
        }
        return c;
      },
    },
    auditLog: {
      create: async ({ data }) => {
        auditLogs.push(data);
        return data;
      },
    },
  };
}

describe('feat-026: Reconciliación Autoritativa de Borrados y Estados con Web Deco Vintage', () => {
  describe('1. Validadores de Eventos S2S (web_order.deleted, web_order.status_updated y sync ALL)', () => {
    it('1.1 webOrderPayloadSchema acepta eventos web_order.deleted y web_order.status_updated y rechaza payloads incompletos', () => {
      const deletedDirect = webOrderPayloadSchema.safeParse({
        event: 'web_order.deleted',
        orderNumber: '#CP-872579',
      });
      assert.equal(deletedDirect.success, true);

      const deletedNested = webOrderPayloadSchema.safeParse({
        event: 'web_order.deleted',
        order: { orderNumber: 'CP-760375', id: 'ext-123' },
      });
      assert.equal(deletedNested.success, true);

      const deletedMissingOrder = webOrderPayloadSchema.safeParse({
        event: 'web_order.deleted',
      });
      assert.equal(deletedMissingOrder.success, false);

      const statusDirect = webOrderPayloadSchema.safeParse({
        event: 'web_order.status_updated',
        orderNumber: '#CP-872579',
        status: 'CANCELADO',
        reason: 'Cancelado desde admin web',
      });
      assert.equal(statusDirect.success, true);

      const statusMissingStatus = webOrderPayloadSchema.safeParse({
        event: 'web_order.status_updated',
        orderNumber: '#CP-872579',
      });
      assert.equal(statusMissingStatus.success, false);

      const syncDefaults = syncWebOrdersSchema.parse({});
      assert.equal(syncDefaults.status, 'ALL');
      assert.equal(syncDefaults.limit, 200);
      assert.equal(mapRemoteWebOrderStatus('CANCELADO'), 'DESCARTADO');
      assert.equal(mapRemoteWebOrderStatus('IMPORTADO'), 'IMPORTADO');
      assert.equal(mapRemoteWebOrderStatus('PENDIENTE'), 'PENDIENTE');
    });
  });

  describe('2. Eventos Webhook S2S en Tiempo Real (web_order.deleted y web_order.status_updated)', () => {
    it('2.1 web_order.deleted elimina físicamente pedidos PENDIENTE o DESCARTADO pero preserva intactos los IMPORTADO', async () => {
      const mockPrisma = createReconciliationMockPrisma();
      const pendingOrder = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: {
          orderNumber: '#CP-9001',
          customerName: 'Pedido Borrable',
          items: [{ title: 'Póster 1', sizeId: 'MEDIANO', unitPrice: 65, quantity: 1 }],
        },
      });
      const importedOrder = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: {
          orderNumber: '#CP-9002',
          status: 'IMPORTADO',
          customerName: 'Cliente con Venta Real',
          items: [{ title: 'Póster 2', sizeId: 'GRANDE', unitPrice: 125, quantity: 1 }],
        },
      });
      mockPrisma.rows.get(importedOrder.record.id).importedSaleId = 'sale-real-001';
      mockPrisma.rows.get(importedOrder.record.id).importedSaleNumber = 'V-105';

      // 1) Borrar pedido PENDIENTE vía webhook
      const delRes = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: { event: 'web_order.deleted', orderNumber: '#CP-9001' },
      });
      assert.equal(delRes.action, 'DELETED');
      assert.equal(delRes.deleted, true);
      assert.equal(mockPrisma.rows.has(pendingOrder.record.id), false);
      assert.equal(mockPrisma.auditLogs.at(-1)?.action, 'PEDIDO_WEB_ELIMINADO_REMOTO');

      // 2) Intentar borrar pedido IMPORTADO vía webhook: se protege la venta contable
      const skipRes = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: { event: 'web_order.deleted', orderNumber: 'CP-9002' },
      });
      assert.equal(skipRes.action, 'SKIPPED_IMPORTED');
      assert.equal(skipRes.deleted, false);
      assert.equal(mockPrisma.rows.has(importedOrder.record.id), true);
      assert.equal(mockPrisma.rows.get(importedOrder.record.id).importedSaleNumber, 'V-105');

      // 3) Borrar pedido ya inexistente: idempotente NOT_FOUND
      const notFoundRes = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: { event: 'web_order.deleted', orderNumber: 'CP-9001' },
      });
      assert.equal(notFoundRes.action, 'NOT_FOUND');
      assert.equal(notFoundRes.deleted, false);
    });

    it('2.2 web_order.status_updated sincroniza CANCELADO -> DESCARTADO y PENDIENTE -> PENDIENTE sin revertir jamás IMPORTADO', async () => {
      const mockPrisma = createReconciliationMockPrisma();
      const order = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: {
          orderNumber: 'CP-9010',
          customerName: 'Cliente Estado',
          items: [{ title: 'Obra', sizeId: 'MINI', unitPrice: 25, quantity: 1 }],
        },
      });

      const cancelRes = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: {
          event: 'web_order.status_updated',
          orderNumber: '#CP-9010',
          status: 'CANCELADO',
          reason: 'Cliente desistió en web',
        },
      });
      assert.equal(cancelRes.action, 'STATUS_UPDATED');
      assert.equal(cancelRes.record.status, 'DESCARTADO');
      assert.equal(cancelRes.record.discardReason, 'Cliente desistió en web');

      const reviveRes = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: {
          event: 'web_order.status_updated',
          orderNumber: 'CP-9010',
          status: 'PENDIENTE',
        },
      });
      assert.equal(reviveRes.action, 'STATUS_UPDATED');
      assert.equal(reviveRes.record.status, 'PENDIENTE');
      assert.equal(reviveRes.record.discardReason, null);

      const markImported = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: {
          event: 'web_order.status_updated',
          orderNumber: 'CP-9010',
          status: 'IMPORTADO',
          externalSaleNumber: 'V-300',
        },
      });
      assert.equal(markImported.record.status, 'IMPORTADO');
      assert.equal(markImported.record.importedSaleNumber, 'V-300');

      // Intentar revertir un pedido IMPORTADO a CANCELADO o PENDIENTE debe ser ignorado
      const blockedRevert = await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: {
          event: 'web_order.status_updated',
          orderNumber: 'CP-9010',
          status: 'CANCELADO',
        },
      });
      assert.equal(blockedRevert.action, 'SKIPPED_TERMINAL');
      assert.equal(mockPrisma.rows.get(order.record.id).status, 'IMPORTADO');
    });
  });

  describe('3. Reconciliación Autoritativa en syncWebOrdersFromWeb (status=ALL, Lista Vacía [], Purga deleteMany y Guardarraíl de Paginación)', () => {
    it('3.1 Cuando decovintage.online devuelve [] tras borrar los 9 pedidos, syncWebOrdersFromWeb purga los PENDIENTE/DESCARTADO locales y conserva los IMPORTADO', async () => {
      const mockPrisma = createReconciliationMockPrisma();
      const envOverride = { WEB_ORDERS_WEBHOOK_SECRET: 's2s_reconciliation_secret_2026', WEB_CATALOG_URL: 'https://decovintage.online' };

      // Sembrar 9 pedidos pendientes/descartados (simulando los 9 pedidos borrados en la web) + 1 pedido IMPORTADO con venta cerrada
      for (let i = 1; i <= 9; i++) {
        await ingestWebOrderWebhook({
          tenantId: 'tenant-1',
          prismaClient: mockPrisma,
          envOverride,
          payload: {
            orderNumber: `CP-80000${i}`,
            status: i === 9 ? 'DESCARTADO' : 'PENDIENTE',
            createdAt: `2026-11-${10 + i}T12:00:00.000Z`,
            customerName: `Cliente Prueba ${i}`,
            items: [{ title: `Cuadro ${i}`, sizeId: 'MEDIANO', unitPrice: 65, quantity: 1 }],
          },
        });
      }
      await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        envOverride,
        payload: {
          orderNumber: 'CP-999999',
          status: 'IMPORTADO',
          createdAt: '2026-11-15T15:00:00.000Z',
          customerName: 'Venta Certificada Real',
          items: [{ title: 'Cuadro Vendido', sizeId: 'GRANDE', unitPrice: 125, quantity: 1 }],
        },
      });
      assert.equal(mockPrisma.rows.size, 10);

      let requestedUrl = null;
      const mockEmptyWebFetch = async (url) => {
        requestedUrl = url;
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: [] }),
        };
      };

      const syncRes = await syncWebOrdersFromWeb({
        tenantId: 'tenant-1',
        fetchImpl: mockEmptyWebFetch,
        prismaClient: mockPrisma,
        envOverride,
      });

      assert.equal(syncRes.success, true);
      assert.equal(syncRes.synced, true);
      assert.match(requestedUrl, /\/api\/custom-orders\/integration\/inbox\?status=ALL&limit=200$/);
      assert.equal(syncRes.totalFetched, 0);
      assert.equal(syncRes.purgedCount, 9, 'Los 9 pedidos eliminados en decovintage.online deben purgarse de web_order_inbox');

      const remaining = await listWebOrders({ tenantId: 'tenant-1', status: 'ALL', prismaClient: mockPrisma });
      assert.equal(remaining.counts.pending, 0, 'El contador de pendientes debe quedar exactamente en 0');
      assert.equal(remaining.counts.discarded, 0);
      assert.equal(remaining.counts.imported, 1, 'El pedido IMPORTADO con venta asociada jamás debe borrarse');
      assert.equal(remaining.orders[0].orderNumber, 'CP-999999');
    });

    it('3.2 Sincroniza transiciones CANCELADO -> DESCARTADO, purga solo los ausentes y protege históricos paginados cuando remoteOrders.length === safeLimit', async () => {
      const mockPrisma = createReconciliationMockPrisma();
      const envOverride = { WEB_ORDERS_WEBHOOK_SECRET: 's2s_reconciliation_secret_2026', WEB_CATALOG_URL: 'https://decovintage.online' };

      // Sembrar 3 pedidos locales:
      // 1) CP-100 (antiguo de octubre, fuera de la ventana de página llena)
      // 2) CP-200 (de noviembre, fue borrado en la web dentro de la ventana de página)
      // 3) CP-300 (de noviembre, sigue en la web pero ahora CANCELADO)
      await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        envOverride,
        payload: {
          orderNumber: 'CP-100',
          createdAt: '2026-10-01T10:00:00.000Z',
          customerName: 'Histórico Octubre',
          items: [{ title: 'Antiguo', sizeId: 'MINI', unitPrice: 25, quantity: 1 }],
        },
      });
      await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        envOverride,
        payload: {
          orderNumber: 'CP-200',
          createdAt: '2026-11-15T10:00:00.000Z',
          customerName: 'Borrado en Noviembre',
          items: [{ title: 'Borrado', sizeId: 'MINI', unitPrice: 25, quantity: 1 }],
        },
      });
      await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        envOverride,
        payload: {
          orderNumber: 'CP-300',
          createdAt: '2026-11-10T10:00:00.000Z',
          customerName: 'Cancelado en Web',
          items: [{ title: 'Cancelado', sizeId: 'MEDIANO', unitPrice: 65, quantity: 1 }],
        },
      });

      // Simulamos página llena con limit=2 (safeLimit=2, remoteOrders.length=2):
      // Devuelve CP-400 (2026-11-18) y CP-300 (2026-11-10, status CANCELADO).
      // oldestRemoteDate = 2026-11-10.
      // Por tanto: CP-200 (2026-11-15 >= 2026-11-10) se purga, CP-100 (2026-10-01 < 2026-11-10) se protege, y CP-300 pasa a DESCARTADO.
      const mockPagedFetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: [
            {
              orderNumber: 'CP-400',
              status: 'PENDIENTE',
              createdAt: '2026-11-18T10:00:00.000Z',
              customerName: 'Nuevo Noviembre',
              items: [{ title: 'Nuevo', sizeId: 'MEDIANO', unitPrice: 65, quantity: 1 }],
            },
            {
              orderNumber: 'CP-300',
              status: 'CANCELADO',
              createdAt: '2026-11-10T10:00:00.000Z',
              customerName: 'Cancelado en Web',
              items: [{ title: 'Cancelado', sizeId: 'MEDIANO', unitPrice: 65, quantity: 1 }],
            },
          ],
        }),
      });

      const syncRes = await syncWebOrdersFromWeb({
        tenantId: 'tenant-1',
        limit: 2,
        fetchImpl: mockPagedFetch,
        prismaClient: mockPrisma,
        envOverride,
      });

      assert.equal(syncRes.createdCount, 1); // CP-400
      assert.equal(syncRes.updatedCount, 1); // CP-300 (PENDIENTE -> DESCARTADO)
      assert.equal(syncRes.purgedCount, 1);  // CP-200 purgado; CP-100 protegido por oldestRemoteDate

      const allLocal = await listWebOrders({ tenantId: 'tenant-1', status: 'ALL', prismaClient: mockPrisma });
      const byNum = new Map(allLocal.orders.map((o) => [o.orderNumber, o]));
      assert.equal(byNum.has('CP-200'), false, 'CP-200 dentro de la ventana temporal y ausente en la web debe purgarse');
      assert.equal(byNum.has('CP-100'), true, 'CP-100 anterior a oldestRemoteDate en página llena debe conservarse');
      assert.equal(byNum.get('CP-300')?.status, 'DESCARTADO', 'CP-300 cancelado en la web debe pasar a DESCARTADO');
      assert.equal(byNum.get('CP-400')?.status, 'PENDIENTE');
    });

    it('3.3 Controladores handleWebOrderWebhook y triggerWebOrdersSync exponen deleted y purgedCount con 0 CRLF', async () => {
      const prevSecret = process.env.WEB_ORDERS_WEBHOOK_SECRET;
      process.env.WEB_ORDERS_WEBHOOK_SECRET = 'controller_test_secret_feat026';
      try {
        let statusCode = 200;
        let payloadOut = null;
        const mockRes = {
          status(code) { statusCode = code; return this; },
          json(obj) { payloadOut = obj; return this; },
        };

        await handleWebOrderWebhook(
          {
            headers: { 'x-webhook-secret': 'controller_test_secret_feat026' },
            body: { event: 'web_order.deleted' }, // falta orderNumber -> 400
          },
          mockRes
        );
        assert.equal(statusCode, 400);
        assert.equal(payloadOut?.success, false);
      } finally {
        if (prevSecret === undefined) delete process.env.WEB_ORDERS_WEBHOOK_SECRET;
        else process.env.WEB_ORDERS_WEBHOOK_SECRET = prevSecret;
      }

      const controllerSrc = fs.readFileSync(path.join(ROOT, 'server/controllers/webOrderInboxController.js'), 'utf8');
      assert.ok(controllerSrc.includes('depurados.'), 'triggerWebOrdersSync debe incluir purgedCount ("depurados") en el mensaje');
      assert.ok(controllerSrc.includes('deleted: Boolean(result.deleted)'), 'handleWebOrderWebhook debe exponer deleted en la respuesta JSON');

      for (const rel of [
        'server/validators/webOrderValidators.js',
        'server/services/sales/webOrderInboxService.js',
        'server/controllers/webOrderInboxController.js',
        'tests/sales/web-orders-bidirectional-reconciliation.test.js',
      ]) {
        const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        assert.equal(raw.includes('\r\n'), false, `${rel} debe tener 0 CRLF`);
      }
    });
  });
});
