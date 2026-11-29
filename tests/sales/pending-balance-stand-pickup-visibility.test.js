import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test_db';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'super_secure_forensic_auditor_secret_key_2026';
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-client-id.apps.googleusercontent.com';
process.env.SUPER_ADMIN_EMAILS = process.env.SUPER_ADMIN_EMAILS || 'superadmin@dekolabs.org';

import { prisma } from '../../server/config/prisma.js';
import {
  extractStandSearchKeywords,
  buildUnassignedStandPickupBranches,
  matchesUnassignedStandPickup,
} from '../../server/services/sales/standPickupFilterService.js';
import { getEventSalesList } from '../../server/services/sales/saleKpiService.js';
import { requireEventAccess } from '../../server/middleware/authMiddleware.js';
import { registerBalancePayment } from '../../server/services/sales/remoteSaleService.js';
import { updateOrderDeliveryRecord } from '../../server/services/sales/orderTrackingService.js';
import {
  partitionEventSalesForPos,
  resolveRemoteStandPickup,
} from '../../src/utils/counterSalesFilter.js';

describe('⏳ Visibilidad Completa de Pedidos de Redes con Saldo en Stand ("Interfer") y Canal Digital (feat-032)', () => {
  describe('1. Extracción de Keywords de Stand y Ramas Prisma para Pedidos sin pickupEventId (standPickupFilterService)', () => {
    it('1.1. Extrae palabras clave distintivas como "interfer" ignorando stopwords genéricas', () => {
      const kw1 = extractStandSearchKeywords({
        id: 'cm-evt-interfer-2026',
        name: 'Feria Interfer 2026',
        location: 'Parque de la Industria, Zona 9',
      });
      assert.deepStrictEqual(kw1, ['interfer']);

      const kw2 = extractStandSearchKeywords({
        id: 'evt-feria-cayala',
        name: 'Stand Feria Cayalá',
        location: 'Ciudad Cayalá, Zona 16',
      });
      assert.ok(kw2.includes('cayala'), 'Debe incluir forma sin tilde "cayala"');
      assert.ok(kw2.includes('cayalá'), 'Debe incluir forma con tilde "cayalá"');
    });

    it('1.2. Construye ramas Prisma where.OR para pedidos REDES_PERSONALIZADO con balanceDue > 0 y pickupEventId: null', () => {
      const branches = buildUnassignedStandPickupBranches(['interfer']);
      assert.ok(branches.length >= 5, 'Debe generar ramas por método/stand y por keyword en dirección, notas y courier');
      assert.ok(
        branches.every((b) => b.pickupEventId === null && b.orderType === 'REDES_PERSONALIZADO' && b.balanceDue?.gt === 0),
        'Todas las ramas deben exigir pickupEventId: null, orderType: REDES_PERSONALIZADO y balanceDue > 0'
      );
      assert.ok(
        branches.some((b) => b.customer?.deliveryAddress?.contains === 'interfer'),
        'Debe buscar keyword en customer.deliveryAddress'
      );
      assert.ok(
        branches.some((b) => b.notes?.contains === 'interfer'),
        'Debe buscar keyword en notes'
      );
      assert.ok(
        branches.some((b) => b.shippingCourier?.contains === 'interfer'),
        'Debe buscar keyword en shippingCourier'
      );
      assert.ok(
        branches.some((b) => Array.isArray(b.deliveryMethod?.in) && b.deliveryMethod.in.includes('PUNTO_VENTA')),
        'Debe incluir pedidos con deliveryMethod PUNTO_VENTA o RETIRO_EVENTO'
      );
    });

    it('1.3. matchesUnassignedStandPickup identifica pedidos de Interfer con pickupEventId: null y rechaza otros stands o pagados', () => {
      assert.strictEqual(
        matchesUnassignedStandPickup(
          {
            pickupEventId: null,
            orderType: 'REDES_PERSONALIZADO',
            balanceDue: 85,
            deliveryMethod: 'ENVIO_COURIER',
            customer: { deliveryAddress: 'Recoge en Interfer Salon 6' },
          },
          ['interfer']
        ),
        true
      );

      assert.strictEqual(
        matchesUnassignedStandPickup(
          {
            pickupEventId: null,
            orderType: 'REDES_PERSONALIZADO',
            balanceDue: 65,
            deliveryMethod: 'PUNTO_VENTA',
            notes: 'Entrega en stand',
          },
          ['interfer']
        ),
        true
      );

      assert.strictEqual(
        matchesUnassignedStandPickup(
          {
            pickupEventId: 'evt-feria-miraflores',
            orderType: 'REDES_PERSONALIZADO',
            balanceDue: 65,
            customer: { deliveryAddress: 'Miraflores' },
          },
          ['interfer']
        ),
        false,
        'No debe coincidir si ya tiene pickupEventId asignado a otro stand'
      );
    });
  });

  describe('2. Backend getEventSalesList: Visibilidad en Stand "Interfer" y en Canal Digital sin truncar días previos', () => {
    it('2.1. En el stand "Interfer" con parámetro date, preserva where.OR[0..2], agrega ramas para pickupEventId: null e hidrata pickupEventId', async () => {
      const origEventFindUnique = prisma.event.findUnique;
      const origCashFindFirst = prisma.cashClosing.findFirst;
      const origSaleCount = prisma.sale.count;
      const origSaleFindMany = prisma.sale.findMany;

      let capturedWhere = null;
      prisma.event.findUnique = async () => ({
        id: 'evt-interfer',
        name: 'Feria Interfer',
        location: 'Parque de la Industria',
      });
      prisma.cashClosing.findFirst = async () => null;
      prisma.sale.count = async ({ where }) => {
        capturedWhere = where;
        return 3;
      };
      prisma.sale.findMany = async () => [
        {
          id: 'sale-assigned-interfer',
          saleNumber: 'REDE-0101',
          eventId: 'evt-ventas-redes-online',
          pickupEventId: 'evt-interfer',
          orderType: 'REDES_PERSONALIZADO',
          deliveryMethod: 'RETIRO_EVENTO',
          totalAmount: 130,
          depositAmount: 65,
          balanceDue: 65,
          createdAt: '2026-11-27T16:00:00.000Z',
          customer: { fullName: 'Cliente 1', deliveryAddress: 'Interfer' },
          payments: [{ id: 'p1', method: 'TRANSFERENCIA', amount: 65 }],
          items: [],
        },
        {
          id: 'sale-address-interfer-null-pickup',
          saleNumber: 'REDE-0102',
          eventId: 'evt-ventas-redes-online',
          pickupEventId: null,
          orderType: 'REDES_PERSONALIZADO',
          deliveryMethod: 'ENVIO_COURIER',
          totalAmount: 195,
          depositAmount: 95,
          balanceDue: 100,
          createdAt: '2026-11-28T14:00:00.000Z',
          customer: { fullName: 'Cliente 2', deliveryAddress: 'Interfer Zona 9' },
          payments: [{ id: 'p2', method: 'TRANSFERENCIA', amount: 95 }],
          items: [],
        },
        {
          id: 'sale-punto-venta-null-pickup',
          saleNumber: 'REDE-0103',
          eventId: 'evt-ventas-redes-online',
          pickupEventId: null,
          orderType: 'REDES_PERSONALIZADO',
          deliveryMethod: 'PUNTO_VENTA',
          totalAmount: 125,
          depositAmount: 50,
          balanceDue: 75,
          createdAt: '2026-11-29T11:00:00.000Z',
          customer: { fullName: 'Cliente 3', deliveryAddress: 'Entrega en Stand' },
          payments: [{ id: 'p3', method: 'TRANSFERENCIA', amount: 50 }],
          items: [],
        },
      ];

      try {
        const res = await getEventSalesList({
          tenantId: 'tenant-1',
          eventId: 'evt-interfer',
          date: '2026-11-29',
        });

        assert.ok(Array.isArray(capturedWhere?.OR), 'Debe construir where.OR para el stand Interfer');
        assert.deepStrictEqual(
          capturedWhere.OR[1],
          { pickupEventId: 'evt-interfer', balanceDue: { gt: 0 } },
          'where.OR[1] debe preservar el contrato { pickupEventId: eventId, balanceDue: { gt: 0 } }'
        );
        assert.strictEqual(capturedWhere.OR[2].balanceDue?.lte, 0, 'where.OR[2] debe preservar balanceDue <= 0');
        assert.ok(
          capturedWhere.OR.some((b) => b.pickupEventId === null && b.customer?.deliveryAddress?.contains === 'interfer'),
          'where.OR debe incluir búsqueda de "interfer" en customer.deliveryAddress para pedidos con pickupEventId: null'
        );

        assert.strictEqual(res.sales.length, 3);
        assert.ok(
          res.sales.every((s) => s.pickupEventId === 'evt-interfer'),
          'Todos los pedidos con saldo retornados para el stand deben quedar hidratados con pickupEventId = evt-interfer'
        );

        const partitioned = partitionEventSalesForPos({
          sales: res.sales,
          eventId: 'evt-interfer',
          user: { id: 'usr-stand-1', fullName: 'Vendedor Interfer', role: 'VENDEDOR' },
          isVendedor: true,
          isSuperAdmin: false,
        });
        assert.strictEqual(partitioned.defaultSales.length, 0, 'Ventas de Hoy no debe mezclar pedidos con saldo pendiente');
        assert.deepStrictEqual(
          partitioned.pendingSales.map((s) => s.saleNumber),
          ['REDE-0103', 'REDE-0102', 'REDE-0101'],
          'Los 3 pedidos con saldo para Interfer deben aparecer en la pestaña ⏳ Con Saldo'
        );
      } finally {
        prisma.event.findUnique = origEventFindUnique;
        prisma.cashClosing.findFirst = origCashFindFirst;
        prisma.sale.count = origSaleCount;
        prisma.sale.findMany = origSaleFindMany;
      }
    });

    it('2.2. En evt-ventas-redes-online con parámetro date, incluye pedidos con saldo de días anteriores en ⏳ Con Saldo sin inflar Ventas de Hoy', async () => {
      const origSaleCount = prisma.sale.count;
      const origSaleFindMany = prisma.sale.findMany;

      let capturedWhere = null;
      prisma.sale.count = async ({ where }) => {
        capturedWhere = where;
        return 2;
      };
      prisma.sale.findMany = async () => [
        {
          id: 'sale-redes-today',
          saleNumber: 'REDE-0202',
          eventId: 'evt-ventas-redes-online',
          pickupEventId: 'evt-interfer',
          orderType: 'REDES_PERSONALIZADO',
          totalAmount: 130,
          depositAmount: 65,
          balanceDue: 65,
          createdAt: '2026-11-29T15:00:00.000Z',
          payments: [{ id: 'p-today', method: 'TRANSFERENCIA', amount: 65 }],
          items: [],
        },
        {
          id: 'sale-redes-yesterday-pending',
          saleNumber: 'REDE-0201',
          eventId: 'evt-ventas-redes-online',
          pickupEventId: 'evt-interfer',
          orderType: 'REDES_PERSONALIZADO',
          totalAmount: 200,
          depositAmount: 100,
          balanceDue: 100,
          createdAt: '2026-11-27T15:00:00.000Z',
          payments: [{ id: 'p-yest', method: 'TRANSFERENCIA', amount: 100 }],
          items: [],
        },
      ];

      try {
        const res = await getEventSalesList({
          tenantId: 'tenant-1',
          eventId: 'evt-ventas-redes-online',
          date: '2026-11-29',
        });

        assert.ok(Array.isArray(capturedWhere?.OR), 'evt-ventas-redes-online con date debe usar where.OR');
        assert.deepStrictEqual(
          capturedWhere.OR[1],
          { eventId: 'evt-ventas-redes-online', balanceDue: { gt: 0 } },
          'Debe incluir todos los pedidos de redes con balanceDue > 0 sin importar la fecha'
        );

        const partitioned = partitionEventSalesForPos({
          sales: res.sales,
          eventId: 'evt-ventas-redes-online',
          user: { id: 'usr-redes-1', fullName: 'Sofía Redes', role: 'VENDEDOR_REDES' },
          isVendedor: false,
          isSuperAdmin: false,
        });

        assert.deepStrictEqual(
          partitioned.pendingSales.map((s) => s.saleNumber),
          ['REDE-0202', 'REDE-0201'],
          'La pestaña ⏳ Con Saldo de VENDEDOR_REDES debe mostrar los pedidos pendientes de hoy y de días anteriores'
        );
        assert.deepStrictEqual(
          partitioned.defaultSales.map((s) => s.saleNumber),
          ['REDE-0202'],
          'Ventas de Hoy solo debe mostrar las ventas registradas hoy'
        );
        assert.strictEqual(res.summary.totalTransactions, 1, 'El resumen diario solo debe contabilizar la venta de hoy');
      } finally {
        prisma.sale.count = origSaleCount;
        prisma.sale.findMany = origSaleFindMany;
      }
    });
  });

  describe('3. Auto-Resolución de Stand en Formulario de Redes, Cobro de Saldo en Stand y Selección en Seguimiento', () => {
    const activeStands = [
      { id: 'evt-interfer', name: 'Feria Interfer', location: 'Parque de la Industria', status: 'ACTIVO' },
      { id: 'evt-cayala', name: 'Feria Cayalá', location: 'Ciudad Cayalá', status: 'ACTIVO' },
    ];

    it('3.1. resolveRemoteStandPickup asigna pickupEventId en RETIRO_EVENTO, PUNTO_VENTA y cuando la dirección/notas dice "Interfer" con flete Q0', () => {
      // Caso A: Botón "Punto de Venta" seleccionado
      const puntoVentaRes = resolveRemoteStandPickup({
        deliveryMethod: 'PUNTO_VENTA',
        pickupEventId: 'evt-interfer',
        eventId: 'evt-ventas-redes-online',
        availablePickupEvents: activeStands,
        deliveryAddress: '',
        notes: '',
        shippingCost: 0,
      });
      assert.strictEqual(puntoVentaRes.effectiveDeliveryMethod, 'PUNTO_VENTA');
      assert.strictEqual(puntoVentaRes.effectivePickupEventId, 'evt-interfer');

      // Caso B: Vendedor dejó "Envío por Courier" (flete Q0) pero escribió "Interfer" en Dirección de Entrega
      const addressInterferRes = resolveRemoteStandPickup({
        deliveryMethod: 'ENVIO_COURIER',
        pickupEventId: '',
        eventId: 'evt-ventas-redes-online',
        availablePickupEvents: activeStands,
        deliveryAddress: 'Recoge en stand de Interfer',
        notes: '',
        shippingCost: 0,
      });
      assert.strictEqual(addressInterferRes.effectiveDeliveryMethod, 'RETIRO_EVENTO');
      assert.strictEqual(addressInterferRes.effectivePickupEventId, 'evt-interfer');

      // Caso C: Envío real por Guatex con costo de flete > 0 a domicilio
      const realCourierRes = resolveRemoteStandPickup({
        deliveryMethod: 'ENVIO_COURIER',
        pickupEventId: 'evt-interfer',
        eventId: 'evt-ventas-redes-online',
        availablePickupEvents: activeStands,
        deliveryAddress: '7a Avenida 12-34 Zona 10 Ciudad de Guatemala',
        notes: '',
        shippingCost: 35,
      });
      assert.strictEqual(realCourierRes.effectiveDeliveryMethod, 'ENVIO_COURIER');
      assert.strictEqual(realCourierRes.effectivePickupEventId, null);
    });

    it('3.2. requireEventAccess autoriza al VENDEDOR de Interfer a cobrar el saldo de un pedido REDES_PERSONALIZADO con pickupEventId: null y registerBalancePayment lo vincula a Interfer', async () => {
      const origFindFirst = prisma.sale.findFirst;
      prisma.sale.findFirst = async () => ({
        eventId: 'evt-ventas-redes-online',
        pickupEventId: null,
        sellerId: 'usr-redes-1',
        orderType: 'REDES_PERSONALIZADO',
      });

      try {
        let nextCalled = false;
        const req = {
          user: { id: 'usr-vendedor-interfer', role: 'VENDEDOR', roles: ['VENDEDOR'], assignedEventId: 'evt-interfer' },
          tenantId: 'tenant-1',
          params: { id: 'sale-unassigned-interfer' },
          body: {},
          query: {},
        };
        const res = {
          status: () => ({ json: () => {} }),
        };

        await requireEventAccess(req, res, () => {
          nextCalled = true;
        });
        assert.strictEqual(nextCalled, true, 'requireEventAccess debe autorizar el cobro de saldo en stand para pedidos REDES_PERSONALIZADO con pickupEventId: null');
      } finally {
        prisma.sale.findFirst = origFindFirst;
      }

      let updatedPickupEventId = null;
      const mockTx = {
        salePayment: {
          findUnique: async () => null,
          createMany: async () => ({ count: 1 }),
        },
        sale: {
          findFirst: async () => ({
            id: 'sale-unassigned-interfer',
            tenantId: 'tenant-1',
            saleNumber: 'REDE-0102',
            status: 'EN_PROCESO',
            paymentStatus: 'ANTICIPO_PAGADO',
            orderType: 'REDES_PERSONALIZADO',
            eventId: 'evt-ventas-redes-online',
            pickupEventId: null,
            totalAmount: 195,
            depositAmount: 95,
            balanceDue: 100,
            notes: null,
          }),
          updateMany: async ({ data }) => {
            updatedPickupEventId = data.pickupEventId;
            return { count: 1 };
          },
          update: async ({ data }) => ({
            id: 'sale-unassigned-interfer',
            saleNumber: 'REDE-0102',
            orderType: 'REDES_PERSONALIZADO',
            eventId: 'evt-ventas-redes-online',
            ...data,
            items: [],
            payments: [{ id: 'p-sal', method: 'EFECTIVO', amount: 100, reference: '[SALDO]' }],
          }),
        },
        user: {
          findUnique: async () => ({ id: 'usr-vendedor-interfer', fullName: 'Vendedor Interfer', role: 'VENDEDOR' }),
        },
        auditLog: {
          create: async () => ({ id: 'log-1' }),
        },
      };

      const settled = await registerBalancePayment({
        tenantId: 'tenant-1',
        saleId: 'sale-unassigned-interfer',
        sellerId: 'usr-vendedor-interfer',
        userRole: 'VENDEDOR',
        assignedEventId: 'evt-interfer',
        payments: [{ method: 'EFECTIVO', amount: 100 }],
        tx: mockTx,
      });

      assert.strictEqual(updatedPickupEventId, 'evt-interfer', 'Al cobrar el saldo en el stand, debe vincular pickupEventId = evt-interfer');
      assert.strictEqual(settled.pickupEventId, 'evt-interfer');
      assert.strictEqual(settled.balanceDue, 0);
      assert.strictEqual(settled.standCollectedAmount, 100);
    });

    it('3.3. updateOrderDeliveryRecord asigna pickupEventId y deliveryMethod RETIRO_EVENTO al elegir "Entrega en Stand"', async () => {
      const origSaleFindFirst = prisma.sale.findFirst;
      const origSaleUpdate = prisma.sale.update;
      const origEventFindFirst = prisma.event.findFirst;
      const origAuditCreate = prisma.auditLog.create;

      let capturedUpdateData = null;
      prisma.sale.findFirst = async () => ({
        id: 'sale-delivery-stand',
        tenantId: 'tenant-1',
        saleNumber: 'REDE-0300',
        orderType: 'REDES_PERSONALIZADO',
        status: 'EN_PROCESO',
        balanceDue: 80,
        pickupEventId: null,
        notes: null,
      });
      prisma.event.findFirst = async () => ({ id: 'evt-interfer' });
      prisma.sale.update = async ({ data }) => {
        capturedUpdateData = data;
        return { id: 'sale-delivery-stand', ...data };
      };
      prisma.auditLog.create = async () => ({ id: 'audit-1' });

      try {
        await updateOrderDeliveryRecord({
          id: 'sale-delivery-stand',
          tenantId: 'tenant-1',
          shippingCourier: 'Entrega en Stand',
          shippingTrackingNumber: '',
          pickupEventId: 'evt-interfer',
          deliveryMethod: 'RETIRO_EVENTO',
          isDelivered: false,
          user: { id: 'usr-1', fullName: 'Admin', role: 'SUPER_ADMIN' },
        });

        assert.strictEqual(capturedUpdateData.pickupEventId, 'evt-interfer');
        assert.strictEqual(capturedUpdateData.deliveryMethod, 'RETIRO_EVENTO');
        assert.strictEqual(capturedUpdateData.shippingCourier, 'Entrega en Stand');
      } finally {
        prisma.sale.findFirst = origSaleFindFirst;
        prisma.sale.update = origSaleUpdate;
        prisma.event.findFirst = origEventFindFirst;
        prisma.auditLog.create = origAuditCreate;
      }
    });

    it('3.4. Todos los archivos modificados respetan estrictamente sus techos de líneas y 0 CRLF', () => {
      const limits = [
        ['server/services/sales/standPickupFilterService.js', 240],
        ['server/services/sales/saleKpiService.js', 520],
        ['server/middleware/authMiddleware.js', 240],
        ['server/services/sales/orderTrackingService.js', 240],
        ['server/controllers/saleController.js', 160],
        ['src/utils/counterSalesFilter.js', 180],
        ['src/components/manual-sale/hooks/useRemoteSaleForm.js', 350],
        ['src/components/orders/OrderDeliveryModal.jsx', 280],
      ];

      for (const [relPath, maxLines] of limits) {
        const raw = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
        const lineCount = raw.split('\n').length;
        assert.ok(lineCount <= maxLines, `${relPath} (${lineCount}L) excede el techo de ${maxLines} líneas`);
        assert.strictEqual(raw.includes('\r\n'), false, `${relPath} debe tener 0 CRLF`);
      }
    });
  });
});
