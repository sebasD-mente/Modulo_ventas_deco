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
  buildUnassignedStandPickupBranches,
  matchesUnassignedStandPickup,
  enrichStandSale,
} from '../../server/services/sales/standPickupFilterService.js';
import { getEventSalesList, getGuatemalaDayRange } from '../../server/services/sales/saleKpiService.js';
import { requireEventAccess } from '../../server/middleware/authMiddleware.js';
import { registerBalancePayment } from '../../server/services/sales/remoteSaleService.js';
import { updateOrderDeliveryRecord } from '../../server/services/sales/orderTrackingService.js';
import {
  partitionEventSalesForPos,
  resolveRemoteStandPickup,
} from '../../src/utils/counterSalesFilter.js';

describe('🔒 Aislamiento Estricto de Pedidos con Saldo en Stands Feriales por pickupEventId === eventId (feat-033)', () => {
  describe('1. Cero Ramas Comodín, Cero Heurísticas por Texto y Cero Hidratación Artificial (standPickupFilterService)', () => {
    it('1.1. buildUnassignedStandPickupBranches retorna siempre [] sin ramas pickupEventId: null ni búsqueda por texto', () => {
      assert.deepStrictEqual(buildUnassignedStandPickupBranches(['interfer']), []);
      assert.deepStrictEqual(buildUnassignedStandPickupBranches(), []);
    });

    it('1.2. matchesUnassignedStandPickup retorna siempre false para pedidos con pickupEventId: null', () => {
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
        false
      );

      assert.strictEqual(
        matchesUnassignedStandPickup(
          {
            pickupEventId: null,
            orderType: 'REDES_PERSONALIZADO',
            balanceDue: 65,
            deliveryMethod: 'PUNTO_VENTA',
            notes: 'Entrega en stand Interfer',
          },
          ['interfer']
        ),
        false
      );
    });

    it('1.3. enrichStandSale jamás hidrata ni sobrescribe pickupEventId cuando viene en null en un pedido con saldo pendiente', () => {
      const unassignedSale = {
        id: 'sale-null-pickup',
        saleNumber: 'REDE-0199',
        eventId: 'evt-ventas-redes-online',
        pickupEventId: null,
        orderType: 'REDES_PERSONALIZADO',
        balanceDue: 100,
      };
      const enriched = enrichStandSale(unassignedSale, {
        isStand: true,
        eventId: 'evt-interfer',
        dayWindow: null,
        collectorBySaleId: new Map(),
        getGuatemalaDayRange,
      });
      assert.strictEqual(enriched.pickupEventId, null, 'No debe inyectar pickupEventId artificialmente');
    });
  });

  describe('2. Backend getEventSalesList y Frontend partitionEventSalesForPos: Aislamiento Estricto en Stand y Visibilidad en Canal Digital', () => {
    it('2.1. En el stand "Interfer" con parámetro date, where.OR tiene EXACTAMENTE 3 ramas y partitionEventSalesForPos excluye pickupEventId: null y otros stands', async () => {
      const origCashFindFirst = prisma.cashClosing.findFirst;
      const origSaleCount = prisma.sale.count;
      const origSaleFindMany = prisma.sale.findMany;

      let capturedWhere = null;
      prisma.cashClosing.findFirst = async () => null;
      prisma.sale.count = async ({ where }) => {
        capturedWhere = where;
        return 1;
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
          customer: { fullName: 'Cliente Interfer', deliveryAddress: 'Interfer' },
          payments: [{ id: 'p1', method: 'TRANSFERENCIA', amount: 65 }],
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
        assert.strictEqual(
          capturedWhere.OR.length,
          3,
          'where.OR para un stand físico debe tener EXACTAMENTE 3 ramas estrictas (sin comodines ni heurísticas)'
        );
        assert.strictEqual(capturedWhere.OR[0].eventId, 'evt-interfer');
        assert.deepStrictEqual(
          capturedWhere.OR[1],
          { pickupEventId: 'evt-interfer', balanceDue: { gt: 0 } },
          'where.OR[1] debe preservar el contrato { pickupEventId: eventId, balanceDue: { gt: 0 } }'
        );
        assert.strictEqual(capturedWhere.OR[2].pickupEventId, 'evt-interfer');
        assert.strictEqual(capturedWhere.OR[2].balanceDue?.lte, 0, 'where.OR[2] debe preservar balanceDue <= 0');
        assert.strictEqual(
          capturedWhere.OR.some((b) => b.pickupEventId === null || b.deliveryMethod || b.customer || b.notes || b.shippingCourier),
          false,
          'Jamás debe incluir ramas de pickupEventId: null, PUNTO_VENTA ni búsqueda de texto en dirección/notas/courier'
        );

        assert.strictEqual(res.sales.length, 1);
        assert.strictEqual(res.sales[0].pickupEventId, 'evt-interfer');

        // Doble defensa frontend: mezclar explícitamente pedidos de courier/PUNTO_VENTA con pickupEventId: null y de otro stand
        const mixedInput = [
          ...res.sales,
          {
            id: 'sale-courier-null-pickup',
            saleNumber: 'REDE-0102',
            eventId: 'evt-ventas-redes-online',
            pickupEventId: null,
            orderType: 'REDES_PERSONALIZADO',
            deliveryMethod: 'ENVIO_COURIER',
            totalAmount: 195,
            depositAmount: 95,
            balanceDue: 100,
            customer: { fullName: 'Cliente Courier', deliveryAddress: 'Interfer Zona 9' },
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
            customer: { fullName: 'Cliente Punto Venta', deliveryAddress: 'Entrega en Stand' },
          },
          {
            id: 'sale-other-stand',
            saleNumber: 'REDE-0104',
            eventId: 'evt-ventas-redes-online',
            pickupEventId: 'evt-feria-miraflores',
            orderType: 'REDES_PERSONALIZADO',
            deliveryMethod: 'RETIRO_EVENTO',
            totalAmount: 150,
            depositAmount: 50,
            balanceDue: 100,
          },
        ];

        const partitioned = partitionEventSalesForPos({
          sales: mixedInput,
          eventId: 'evt-interfer',
          user: { id: 'usr-stand-1', fullName: 'Vendedor Interfer', role: 'VENDEDOR' },
          isVendedor: true,
          isSuperAdmin: false,
        });
        assert.strictEqual(partitioned.defaultSales.length, 0, 'Ventas de Hoy no debe mezclar pedidos con saldo pendiente');
        assert.deepStrictEqual(
          partitioned.pendingSales.map((s) => s.saleNumber),
          ['REDE-0101'],
          'En Interfer solo debe aparecer el pedido con pickupEventId === evt-interfer (excluyendo pickupEventId: null y otros stands)'
        );
      } finally {
        prisma.cashClosing.findFirst = origCashFindFirst;
        prisma.sale.count = origSaleCount;
        prisma.sale.findMany = origSaleFindMany;
      }
    });

    it('2.2. En evt-ventas-redes-online con parámetro date, conserva pedidos con saldo de días anteriores en ⏳ Con Saldo sin inflar Ventas de Hoy', async () => {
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
          pickupEventId: null,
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

  describe('3. Asignación Explícita de Stand, Autorización Estricta en Middleware y Selector en Seguimiento', () => {
    const activeStands = [
      { id: 'evt-interfer', name: 'Feria Interfer', location: 'Parque de la Industria', status: 'ACTIVO' },
      { id: 'evt-cayala', name: 'Feria Cayalá', location: 'Ciudad Cayalá', status: 'ACTIVO' },
    ];

    it('3.1. resolveRemoteStandPickup solo asigna pickupEventId en RETIRO_EVENTO explícito y devuelve null en PUNTO_VENTA y ENVIO_COURIER', () => {
      // Caso A: Retiro en Stand con evento seleccionado explícitamente
      const explicitStandRes = resolveRemoteStandPickup({
        deliveryMethod: 'RETIRO_EVENTO',
        pickupEventId: 'evt-interfer',
        eventId: 'evt-ventas-redes-online',
        availablePickupEvents: activeStands,
      });
      assert.strictEqual(explicitStandRes.effectiveDeliveryMethod, 'RETIRO_EVENTO');
      assert.strictEqual(explicitStandRes.effectivePickupEventId, 'evt-interfer');

      // Caso B: Retiro en Stand sin seleccionar stand (jamás adivina availablePickupEvents[0])
      const missingStandRes = resolveRemoteStandPickup({
        deliveryMethod: 'RETIRO_EVENTO',
        pickupEventId: '',
        eventId: 'evt-ventas-redes-online',
        availablePickupEvents: activeStands,
      });
      assert.strictEqual(missingStandRes.effectiveDeliveryMethod, 'RETIRO_EVENTO');
      assert.strictEqual(missingStandRes.effectivePickupEventId, null);

      // Caso C: Botón "Punto de Venta" JAMÁS se auto-asigna a un evento ferial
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
      assert.strictEqual(puntoVentaRes.effectivePickupEventId, null);

      // Caso D: Envío por Courier con flete Q0 y dirección mencionando "Interfer" JAMÁS se reasigna silenciosamente
      const courierZeroRes = resolveRemoteStandPickup({
        deliveryMethod: 'ENVIO_COURIER',
        pickupEventId: 'evt-interfer',
        eventId: 'evt-ventas-redes-online',
        availablePickupEvents: activeStands,
        deliveryAddress: 'Recoge en stand de Interfer',
        notes: 'Interfer',
        shippingCost: 0,
      });
      assert.strictEqual(courierZeroRes.effectiveDeliveryMethod, 'ENVIO_COURIER');
      assert.strictEqual(courierZeroRes.effectivePickupEventId, null);
    });

    it('3.2. requireEventAccess rechaza con HTTP 403 pedidos REDES_PERSONALIZADO con pickupEventId: null y autoriza únicamente cuando pickupEventId === assignedEventId', async () => {
      const origFindFirst = prisma.sale.findFirst;

      try {
        // Caso 1: Pedido con pickupEventId: null -> RECHAZADO con 403
        prisma.sale.findFirst = async () => ({
          eventId: 'evt-ventas-redes-online',
          pickupEventId: null,
          sellerId: 'usr-redes-1',
        });

        let statusCode = null;
        let nextCalled = false;
        const reqNull = {
          user: { id: 'usr-vendedor-interfer', role: 'VENDEDOR', roles: ['VENDEDOR'], assignedEventId: 'evt-interfer' },
          tenantId: 'tenant-1',
          params: { id: 'sale-unassigned-null' },
          body: {},
          query: {},
        };
        const resNull = {
          status(code) {
            statusCode = code;
            return { json: () => {} };
          },
        };

        await requireEventAccess(reqNull, resNull, () => {
          nextCalled = true;
        });
        assert.strictEqual(statusCode, 403, 'Debe rechazar con HTTP 403 el acceso del vendedor de stand a pedidos con pickupEventId: null');
        assert.strictEqual(nextCalled, false, 'No debe llamar a next() para pedidos con pickupEventId: null');

        // Caso 2: Pedido asignado explícitamente a evt-interfer -> AUTORIZADO
        prisma.sale.findFirst = async () => ({
          eventId: 'evt-ventas-redes-online',
          pickupEventId: 'evt-interfer',
          sellerId: 'usr-redes-1',
        });

        let allowedStatus = null;
        let allowedNext = false;
        const reqAssigned = {
          user: { id: 'usr-vendedor-interfer', role: 'VENDEDOR', roles: ['VENDEDOR'], assignedEventId: 'evt-interfer' },
          tenantId: 'tenant-1',
          params: { id: 'sale-assigned-interfer' },
          body: {},
          query: {},
        };
        const resAssigned = {
          status(code) {
            allowedStatus = code;
            return { json: () => {} };
          },
        };

        await requireEventAccess(reqAssigned, resAssigned, () => {
          allowedNext = true;
        });
        assert.strictEqual(allowedStatus, null);
        assert.strictEqual(allowedNext, true, 'Debe autorizar cuando sale.pickupEventId === req.user.assignedEventId');
      } finally {
        prisma.sale.findFirst = origFindFirst;
      }

      // Cobro de saldo de un pedido asignado explícitamente a evt-interfer sigue funcionando al 100%
      const mockTx = {
        salePayment: {
          findUnique: async () => null,
          createMany: async () => ({ count: 1 }),
        },
        sale: {
          findFirst: async () => ({
            id: 'sale-assigned-interfer',
            tenantId: 'tenant-1',
            saleNumber: 'REDE-0101',
            status: 'EN_PROCESO',
            paymentStatus: 'ANTICIPO_PAGADO',
            orderType: 'REDES_PERSONALIZADO',
            eventId: 'evt-ventas-redes-online',
            pickupEventId: 'evt-interfer',
            totalAmount: 195,
            depositAmount: 95,
            balanceDue: 100,
            notes: null,
          }),
          updateMany: async () => ({ count: 1 }),
          update: async ({ data }) => ({
            id: 'sale-assigned-interfer',
            saleNumber: 'REDE-0101',
            orderType: 'REDES_PERSONALIZADO',
            eventId: 'evt-ventas-redes-online',
            pickupEventId: 'evt-interfer',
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
        saleId: 'sale-assigned-interfer',
        sellerId: 'usr-vendedor-interfer',
        userRole: 'VENDEDOR',
        assignedEventId: 'evt-interfer',
        payments: [{ method: 'EFECTIVO', amount: 100 }],
        tx: mockTx,
      });

      assert.strictEqual(settled.pickupEventId, 'evt-interfer');
      assert.strictEqual(settled.balanceDue, 0);
      assert.strictEqual(settled.standCollectedAmount, 100);
    });

    it('3.3. updateOrderDeliveryRecord conserva la asignación explícita de pickupEventId y RETIRO_EVENTO al elegir "Entrega en Stand"', async () => {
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
