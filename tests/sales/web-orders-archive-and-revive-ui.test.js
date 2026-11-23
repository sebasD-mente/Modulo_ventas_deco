import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test_db';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'super_secure_web_orders_archive_feat027_jwt_secret_2026';
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-client-id.apps.googleusercontent.com';
process.env.SUPER_ADMIN_EMAILS = process.env.SUPER_ADMIN_EMAILS || 'superadmin@dekolabs.org';

import {
  discardWebOrder,
  ingestWebOrderWebhook,
  listWebOrders,
  restoreWebOrder,
} from '../../server/services/sales/webOrderInboxService.js';
import { prisma } from '../../server/config/prisma.js';
import { createRemoteSaleTransaction } from '../../server/services/sales/remoteSaleService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

function extractOpeningTags(content) {
  const tags = [];
  const regex = /<(button|input|select)\b/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    const startPos = match.index;
    const tagName = match[1];
    let i = startPos + match[0].length;
    let inBraces = 0;
    let inQuote = null;
    let tagContent = '';
    while (i < content.length) {
      const ch = content[i];
      if (inQuote) {
        if (ch === '\\') { i += 2; continue; }
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'" || ch === '`') {
        inQuote = ch;
      } else if (ch === '{') {
        inBraces++;
      } else if (ch === '}') {
        inBraces--;
      } else if (ch === '>' && inBraces === 0) {
        tagContent = content.slice(startPos, i + 1);
        break;
      }
      i++;
    }
    tags.push({ tagName, tagContent, startPos });
  }
  return tags;
}

function createInMemoryArchiveStore() {
  const rows = new Map();
  const auditLogs = [];
  let seq = 0;

  return {
    rows,
    auditLogs,
    product: { findMany: async () => [] },
    webOrderInbox: {
      findUnique: async ({ where }) => {
        const comp = where?.tenantId_orderNumber;
        if (comp) {
          for (const r of rows.values()) {
            if (r.tenantId === comp.tenantId && r.orderNumber === comp.orderNumber) return r;
          }
        }
        return where?.id ? (rows.get(where.id) || null) : null;
      },
      findFirst: async ({ where }) => {
        for (const r of rows.values()) {
          if (where.id && r.id !== where.id) continue;
          if (where.tenantId && r.tenantId !== where.tenantId) continue;
          return r;
        }
        return null;
      },
      create: async ({ data }) => {
        const rec = { id: `woi-arch-${++seq}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        rows.set(rec.id, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const prev = rows.get(where.id);
        const next = { ...prev, ...data, updatedAt: new Date() };
        rows.set(next.id, next);
        return next;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, r] of rows.entries()) {
          if (where.id && r.id !== where.id) continue;
          if (where.tenantId && r.tenantId !== where.tenantId) continue;
          if (where.status?.not && r.status === where.status.not) continue;
          rows.set(id, { ...r, ...data, updatedAt: new Date() });
          count++;
        }
        return { count };
      },
      findMany: async ({ where, skip = 0, take = 150 }) => {
        const list = [...rows.values()].filter((r) => {
          if (where.tenantId && r.tenantId !== where.tenantId) return false;
          if (where.status && r.status !== where.status) return false;
          return true;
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
    customer: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: 'cust-arch-1', ...data }),
    },
    event: {
      findUnique: async () => ({ id: 'evt-ventas-redes-online', name: 'Ventas en Línea' }),
      update: async () => ({ name: 'REDES', currentSaleSequence: 101 }),
    },
    sale: {
      findFirst: async () => null,
      create: async ({ data }) => ({
        id: 'sale-closed-101',
        ...data,
        items: data.items.create,
        payments: data.payments.create,
        customer: { id: 'cust-arch-1', fullName: data.customerName || 'Cliente', phone: '55443322' },
        seller: { id: 'seller-1', fullName: 'Vendedor Redes', email: 'redes@deko.gt' },
      }),
    },
    auditLog: {
      create: async ({ data }) => {
        auditLogs.push(data);
        return data;
      },
    },
  };
}

describe('feat-027: Botón "Archivar" junto a "Cargar al Formulario", Decremento de Contador y Panel Inferior "Pedidos Archivados" con "Revivir pedido"', () => {
  const archivedSectionPath = path.join(ROOT, 'src/components/manual-sale/ArchivedWebOrdersSection.jsx');
  const modalPath = path.join(ROOT, 'src/components/manual-sale/WebOrdersImportModal.jsx');
  const inboxPath = path.join(ROOT, 'src/components/WebOrdersInboxView.jsx');
  const hookPath = path.join(ROOT, 'src/components/manual-sale/hooks/useWebOrderImport.js');
  const formPath = path.join(ROOT, 'src/components/FastManualSaleForm.jsx');
  const appPath = path.join(ROOT, 'src/App.jsx');

  const archivedSectionSrc = fs.readFileSync(archivedSectionPath, 'utf8');
  const modalSrc = fs.readFileSync(modalPath, 'utf8');
  const inboxSrc = fs.readFileSync(inboxPath, 'utf8');
  const hookSrc = fs.readFileSync(hookPath, 'utf8');
  const formSrc = fs.readFileSync(formPath, 'utf8');
  const appSrc = fs.readFileSync(appPath, 'utf8');

  describe('1. Botón "Archivar" a la par de "Cargar al Formulario" y Panel Inferior "Pedidos Archivados" con "Revivir pedido"', () => {
    it('1.1 WebOrdersImportModal ubica el botón "Archivar" inmediatamente junto a "Cargar al Formulario" y monta ArchivedWebOrdersSection hasta abajo', () => {
      const archiveBtnIdx = modalSrc.indexOf('data-testid={`archive-web-order-btn-${order.orderNumber}`}');
      const importBtnIdx = modalSrc.indexOf('data-testid={`import-web-order-btn-${order.orderNumber}`}');
      const archivedPanelIdx = modalSrc.indexOf('<ArchivedWebOrdersSection');

      assert.ok(archiveBtnIdx > 0, 'WebOrdersImportModal debe incluir botón Archivar por pedido');
      assert.ok(importBtnIdx > archiveBtnIdx, 'El botón Archivar debe estar a la par antes de Cargar al Formulario');
      assert.ok(modalSrc.includes('<span>Archivar</span>'));
      assert.ok(modalSrc.includes('<span>Cargar al Formulario</span>'));
      assert.ok(archivedPanelIdx > importBtnIdx, 'ArchivedWebOrdersSection debe montarse justo hasta abajo del listado');
    });

    it('1.2 ArchivedWebOrdersSection expone el panel plegable "Pedidos Archivados (N)" y el botón "Revivir pedido"', () => {
      assert.ok(archivedSectionSrc.includes('data-testid="archived-web-orders-section"'));
      assert.ok(archivedSectionSrc.includes('data-testid="toggle-archived-web-orders-btn"'));
      assert.ok(archivedSectionSrc.includes('Pedidos Archivados ({totalArchived})'));
      assert.ok(archivedSectionSrc.includes('data-testid={`revive-web-order-btn-${order.orderNumber}`}'));
      assert.ok(archivedSectionSrc.includes('<span>Revivir pedido</span>'));
      assert.ok(inboxSrc.includes('<ArchivedWebOrdersSection'));
      assert.ok(inboxSrc.includes('<span>Revivir pedido</span>'));
    });
  });

  describe('2. Decremento Exacto del Contador al Cerrar Venta (IMPORTADO) o al Archivar (DESCARTADO), y Reactivación al Revivir', () => {
    it('2.1 El contador de pendientes disminuye de inmediato al archivar un pedido o al cerrar su venta, y vuelve a subir si se revive desde Pedidos Archivados', async () => {
      const mockPrisma = createInMemoryArchiveStore();
      const noopFetch = async () => ({ ok: true, status: 200 });

      const order1 = (await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: { orderNumber: 'CP-7001', customerName: 'Cliente Venta Cerrada', customerPhone: '55112233', items: [{ title: 'Póster A', sizeId: 'MEDIANO', unitPrice: 65, quantity: 1 }] },
      })).record;
      const order2 = (await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: { orderNumber: 'CP-7002', customerName: 'Cliente No Efectuado', customerPhone: '55445566', items: [{ title: 'Póster B', sizeId: 'GRANDE', unitPrice: 125, quantity: 1 }] },
      })).record;
      await ingestWebOrderWebhook({
        tenantId: 'tenant-1',
        prismaClient: mockPrisma,
        payload: { orderNumber: 'CP-7003', customerName: 'Cliente Pendiente Activo', customerPhone: '55778899', items: [{ title: 'Póster C', sizeId: 'MINI', unitPrice: 25, quantity: 1 }] },
      });

      // Inicialmente hay 3 pedidos PENDIENTE
      const initial = await listWebOrders({ tenantId: 'tenant-1', status: 'ALL', prismaClient: mockPrisma });
      assert.equal(initial.counts.pending, 3);
      assert.equal(initial.counts.discarded, 0);
      assert.equal(initial.counts.imported, 0);

      // Caso A: Se carga #CP-7001 al formulario y se certifica la venta cerrada -> pasa a IMPORTADO y pending baja de 3 a 2
      const origTx = prisma.$transaction;
      prisma.$transaction = async (fn) => fn(mockPrisma);
      try {
        await createRemoteSaleTransaction({
          tenantId: 'tenant-1',
          sellerId: 'seller-1',
          data: {
            eventId: 'evt-ventas-redes-online',
            customer: { fullName: 'Cliente Venta Cerrada', phone: '55112233', deliveryAddress: 'Zona 10 Guatemala', department: 'Guatemala', municipality: 'Guatemala' },
            deliveryMethod: 'ENVIO_COURIER',
            shippingCost: 25,
            shippingCourier: 'CAEX',
            items: [{ productId: null, description: 'Póster A (Mediano)', quantity: 1, unitPrice: 65, isCustom: false }],
            payments: [{ method: 'TRANSFERENCIA', amount: 90, reference: 'REF-7001' }],
            webOrderInboxId: order1.id,
            webOrderNumber: order1.orderNumber,
          },
        });
      } finally {
        prisma.$transaction = origTx;
      }

      const afterSaleClosed = await listWebOrders({ tenantId: 'tenant-1', status: 'ALL', prismaClient: mockPrisma });
      assert.equal(afterSaleClosed.counts.pending, 2, 'Al cerrar la venta de un pedido cargado, el contador pendiente disminuye de 3 a 2');
      assert.equal(afterSaleClosed.counts.imported, 1);

      // Caso B: El cliente de #CP-7002 no concretó la compra y el vendedor pulsa "Archivar" -> pasa a DESCARTADO y pending baja de 2 a 1
      await discardWebOrder({
        tenantId: 'tenant-1',
        id: order2.id,
        userId: 'seller-1',
        reason: 'Archivado por vendedor desde Módulo de Ventas',
        prismaClient: mockPrisma,
        fetchImpl: noopFetch,
      });

      const afterArchived = await listWebOrders({ tenantId: 'tenant-1', status: 'ALL', prismaClient: mockPrisma });
      assert.equal(afterArchived.counts.pending, 1, 'Al archivar un pedido no efectuado, el contador pendiente disminuye de 2 a 1');
      assert.equal(afterArchived.counts.discarded, 1, 'El pedido archivado aparece en Pedidos Archivados (1)');

      // Caso C: El cliente de #CP-7002 reaparece semanas después y el vendedor pulsa "Revivir pedido" -> vuelve a PENDIENTE (1 -> 2)
      await restoreWebOrder({
        tenantId: 'tenant-1',
        id: order2.id,
        userId: 'seller-1',
        prismaClient: mockPrisma,
        fetchImpl: noopFetch,
      });

      const afterRevived = await listWebOrders({ tenantId: 'tenant-1', status: 'ALL', prismaClient: mockPrisma });
      assert.equal(afterRevived.counts.pending, 2, 'Al revivir un pedido archivado, vuelve a Pendientes (1 -> 2)');
      assert.equal(afterRevived.counts.discarded, 0);
    });

    it('2.2 useWebOrderImport, FastManualSaleForm y App.jsx cablean archiveWebOrder, reviveWebOrder, reconciliación silenciosa y refresco post-venta', () => {
      assert.ok(hookSrc.includes('/api/sales/web-orders?status=ALL&limit=150'));
      assert.ok(hookSrc.includes('const archiveWebOrder = useCallback'));
      assert.ok(hookSrc.includes('const reviveWebOrder = useCallback'));
      assert.ok(hookSrc.includes('/api/sales/web-orders/${order.id}/discard'));
      assert.ok(hookSrc.includes('/api/sales/web-orders/${order.id}/restore'));
      assert.ok(hookSrc.includes('if (remoteForm.linkedWebOrder?.id === order.id) remoteForm.setLinkedWebOrder(null);'));
      assert.ok(hookSrc.includes('onPendingCountChangeRef.current?.(nextPendingCount);'));

      assert.ok(formSrc.includes('onArchiveOrder={webImport.archiveWebOrder}'));
      assert.ok(formSrc.includes('onReviveOrder={webImport.reviveWebOrder}'));
      assert.ok(formSrc.includes('archivedOrders={webImport.archivedOrders}'));
      assert.ok(appSrc.includes('setWebOrdersRefreshKey((prev) => prev + 1);'));
    });
  });

  describe('3. Ergonomía Táctil (>= 44px), Cero Naranja, Techos de Líneas y 0 CRLF', () => {
    it('3.1 Todos los controles interactivos cumplen min-h-[44px] y cero tonos amber-*/orange-*', () => {
      for (const [name, content] of [
        ['ArchivedWebOrdersSection.jsx', archivedSectionSrc],
        ['WebOrdersImportModal.jsx', modalSrc],
        ['WebOrdersInboxView.jsx', inboxSrc],
      ]) {
        const controls = extractOpeningTags(content);
        assert.ok(controls.length > 0, `${name} debe tener controles interactivos`);
        for (const [idx, ctrl] of controls.entries()) {
          assert.ok(
            ctrl.tagContent.includes('min-h-[44px]') || ctrl.tagContent.includes('min-h-[48px]'),
            `Control <${ctrl.tagName}> #${idx + 1} en ${name} debe tener min-h-[44px]`
          );
        }
        assert.ok(!/amber-|orange-/.test(content), `${name} no debe usar clases amber-* u orange-*`);
      }
    });

    it('3.2 Todos los archivos de feat-027 cumplen sus techos de líneas y tienen 0 CRLF', () => {
      const ceilings = [
        ['src/components/manual-sale/ArchivedWebOrdersSection.jsx', 150],
        ['src/components/manual-sale/WebOrdersImportModal.jsx', 280],
        ['src/components/WebOrdersInboxView.jsx', 280],
        ['src/components/manual-sale/hooks/useWebOrderImport.js', 280],
        ['src/components/FastManualSaleForm.jsx', 350],
        ['src/App.jsx', 420],
      ];

      for (const [rel, maxLines] of ceilings) {
        const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        const lines = raw.split('\n').length;
        assert.ok(lines <= maxLines, `${rel} tiene ${lines} líneas (máximo permitido <= ${maxLines})`);
        assert.equal(raw.includes('\r\n'), false, `${rel} debe tener 0 CRLF`);
      }
    });
  });
});
