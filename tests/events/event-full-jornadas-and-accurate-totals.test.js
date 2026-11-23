import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test_db';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'super_secure_forensic_auditor_secret_key_2026';
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-client-id.apps.googleusercontent.com';
process.env.SUPER_ADMIN_EMAILS = process.env.SUPER_ADMIN_EMAILS || 'superadmin@dekolabs.org';

import { prisma } from '../../server/config/prisma.js';
import {
  getEventSalesList,
  getGuatemalaDayRange,
  shiftGuatemalaDateStr,
  canDayClosingRolloverToNextDay,
} from '../../server/services/sales/saleKpiService.js';
import { getEventSalesList as getEventSalesListController } from '../../server/controllers/saleController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

function createMultiDayEventFixtures() {
  const eventId = 'evt-feria-cayala';
  const tenantId = 'tenant-1';
  const dayConfigs = [
    { date: '2026-11-19', count: 35, unitAmount: 65, method: 'EFECTIVO' },
    { date: '2026-11-20', count: 40, unitAmount: 100, method: 'TARJETA' },
    { date: '2026-11-21', count: 39, unitAmount: 125, method: 'TRANSFERENCIA' },
    { date: '2026-11-22', count: 46, unitAmount: 35, method: 'EFECTIVO' },
  ];

  const allSales = [];
  let seq = 1;
  for (const cfg of dayConfigs) {
    for (let i = 0; i < cfg.count; i++) {
      const hour = String(10 + Math.floor(i / 6)).padStart(2, '0');
      const min = String((i * 7) % 60).padStart(2, '0');
      const ts = `${cfg.date}T${hour}:${min}:00.000-06:00`;
      allSales.push({
        id: `sale-${seq}`,
        saleNumber: `CAYA-${String(seq).padStart(4, '0')}`,
        tenantId,
        eventId,
        pickupEventId: null,
        sellerId: 'seller-1',
        status: 'COMPLETADA',
        totalAmount: cfg.unitAmount,
        balanceDue: 0,
        createdAt: ts,
        updatedAt: ts,
        items: [{ id: `it-${seq}`, description: 'Póster', quantity: 1, unitPrice: cfg.unitAmount, subtotal: cfg.unitAmount }],
        payments: [{ id: `pay-${seq}`, method: cfg.method, amount: cfg.unitAmount, reference: null, createdAt: ts }],
      });
      seq++;
    }
  }

  // Retiro de redes liquidado en stand el 2026-11-21: anticipo Q70 TARJETA en redes + saldo Q70 EFECTIVO [SALDO] en stand
  allSales.push({
    id: 'sale-pickup-settled',
    saleNumber: 'REDE-0500',
    tenantId,
    eventId: 'evt-ventas-redes-online',
    pickupEventId: eventId,
    sellerId: 'seller-redes',
    status: 'COMPLETADA',
    totalAmount: 140,
    depositAmount: 140,
    balanceDue: 0,
    createdAt: '2026-11-18T11:00:00.000-06:00',
    updatedAt: '2026-11-21T17:30:00.000-06:00',
    items: [{ id: 'it-500', description: 'Póster Personalizado', quantity: 1, unitPrice: 140, subtotal: 140 }],
    payments: [
      { id: 'pay-500-dep', method: 'TARJETA', amount: 70, reference: 'Anticipo Redes', createdAt: '2026-11-18T11:00:00.000-06:00' },
      { id: 'pay-500-sal', method: 'EFECTIVO', amount: 70, reference: '[SALDO]', createdAt: '2026-11-21T17:30:00.000-06:00' },
    ],
  });

  // Retiro de redes AÚN CON SALDO PENDIENTE (no debe entrar al histórico de ventas cerradas del evento ni a su recaudación)
  allSales.push({
    id: 'sale-pickup-pending',
    saleNumber: 'REDE-0501',
    tenantId,
    eventId: 'evt-ventas-redes-online',
    pickupEventId: eventId,
    sellerId: 'seller-redes',
    status: 'EN_PROCESO',
    totalAmount: 200,
    depositAmount: 100,
    balanceDue: 100,
    createdAt: '2026-11-21T12:00:00.000-06:00',
    updatedAt: '2026-11-21T12:00:00.000-06:00',
    items: [{ id: 'it-501', description: 'Póster Pendiente', quantity: 1, unitPrice: 200, subtotal: 200 }],
    payments: [
      { id: 'pay-501-dep', method: 'TRANSFERENCIA', amount: 100, reference: 'Anticipo Redes', createdAt: '2026-11-21T12:00:00.000-06:00' },
    ],
  });

  // Venta ANULADA (no debe entrar jamás)
  allSales.push({
    id: 'sale-voided',
    saleNumber: 'CAYA-9999',
    tenantId,
    eventId,
    pickupEventId: null,
    sellerId: 'seller-1',
    status: 'ANULADA',
    totalAmount: 500,
    balanceDue: 0,
    createdAt: '2026-11-22T15:00:00.000-06:00',
    items: [],
    payments: [{ id: 'pay-9999', method: 'EFECTIVO', amount: 500, reference: null }],
  });

  return { eventId, tenantId, allSales };
}

function installSalesMock(allSales) {
  const origCount = prisma.sale.count;
  const origFindMany = prisma.sale.findMany;
  const origAuditFindMany = prisma.auditLog.findMany;

  const matchWhere = (s, where = {}) => {
    if (where.status?.not && s.status === where.status.not) return false;
    if (where.tenantId && s.tenantId !== where.tenantId) return false;
    if (where.eventId && s.eventId !== where.eventId) return false;
    if (Array.isArray(where.OR)) {
      return where.OR.some((branch) => {
        if (branch.eventId && s.eventId !== branch.eventId) return false;
        if (branch.pickupEventId && s.pickupEventId !== branch.pickupEventId) return false;
        if (branch.balanceDue?.lte !== undefined && !(Number(s.balanceDue || 0) <= branch.balanceDue.lte)) return false;
        if (branch.balanceDue?.gt !== undefined && !(Number(s.balanceDue || 0) > branch.balanceDue.gt)) return false;
        if (branch.payments?.some?.reference?.contains) {
          const needle = branch.payments.some.reference.contains;
          if (!(s.payments || []).some((p) => String(p.reference || '').includes(needle))) return false;
        }
        return true;
      });
    }
    return true;
  };

  prisma.sale.count = async ({ where } = {}) => allSales.filter((s) => matchWhere(s, where)).length;
  prisma.sale.findMany = async ({ where, skip = 0, take } = {}) => {
    const filtered = allSales
      .filter((s) => matchWhere(s, where))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    if (typeof take === 'number') {
      return filtered.slice(skip, skip + take);
    }
    return filtered;
  };
  prisma.auditLog.findMany = async () => [{ entityId: 'sale-pickup-settled', userId: 'seller-1' }];

  return () => {
    prisma.sale.count = origCount;
    prisma.sale.findMany = origFindMany;
    prisma.auditLog.findMany = origAuditFindMany;
  };
}

describe('📊 Desbloqueo de Límite de 50 Ventas, Jornadas Completas y Recaudación Autoritativa (feat-028)', () => {
  it('1. getEventSalesList sin parámetro limit devuelve las 161 transacciones y las 4 jornadas completas sin truncar en 50', async () => {
    const { eventId, tenantId, allSales } = createMultiDayEventFixtures();
    const restore = installSalesMock(allSales);

    try {
      const result = await getEventSalesList({ tenantId, eventId });

      // Total esperado: 35 (día 19) + 40 (día 20) + 39 (día 21) + 46 (día 22) + 1 (retiro liquidado el día 21) = 161
      assert.equal(result.total, 161);
      assert.equal(result.sales.length, 161, 'No debe truncar la respuesta en 50 ventas');
      assert.equal(result.hasNext, false);

      // Agrupamos por jornada efectiva (standCollectedAt || createdAt) tal como lo hace EventSalesModal
      const byDay = new Map();
      for (const s of result.sales) {
        const dayStr = getGuatemalaDayRange(s.standCollectedAt || s.createdAt).targetDate;
        if (!byDay.has(dayStr)) byDay.set(dayStr, { count: 0, total: 0 });
        const bucket = byDay.get(dayStr);
        bucket.count += 1;
        bucket.total = Number((bucket.total + Number(s.standCollectedAmount ?? s.totalAmount ?? 0)).toFixed(2));
      }

      assert.equal(byDay.size, 4, 'Deben existir las 4 jornadas completas del evento');
      assert.deepEqual(byDay.get('2026-11-22'), { count: 46, total: 46 * 35 }); // Q 1,610.00
      assert.deepEqual(byDay.get('2026-11-21'), { count: 40, total: 39 * 125 + 70 }); // 39 ventas de Q125 + Q70 saldo = Q 4,945.00
      assert.deepEqual(byDay.get('2026-11-20'), { count: 40, total: 40 * 100 }); // Q 4,000.00
      assert.deepEqual(byDay.get('2026-11-19'), { count: 35, total: 35 * 65 }); // Q 2,275.00

      // Verificar que summary autoritativo cuadra al centavo con todas las jornadas y aísla el anticipo de redes
      const expectedEfectivo = 35 * 65 + 46 * 35 + 70; // 2275 + 1610 + 70 = 3955
      const expectedTarjeta = 40 * 100; // 4000 (excluye los Q70 de anticipo de redes de REDE-0500)
      const expectedTransferencia = 39 * 125; // 4875 (excluye los Q100 de anticipo de REDE-0501 pendiente)
      const expectedTotalSold = expectedEfectivo + expectedTarjeta + expectedTransferencia; // 12830

      assert.deepEqual(result.summary, {
        totalTransactions: 161,
        totalSold: expectedTotalSold,
        paymentTotals: {
          EFECTIVO: expectedEfectivo,
          TARJETA: expectedTarjeta,
          TRANSFERENCIA: expectedTransferencia,
          OTRO: 0,
        },
      });
    } finally {
      restore();
    }
  });

  it('2. Incluso si se solicita una página recortada (limit=50), summary conserva el 100% de la recaudación real del evento', async () => {
    const { eventId, tenantId, allSales } = createMultiDayEventFixtures();
    const restore = installSalesMock(allSales);

    try {
      const page1 = await getEventSalesList({ tenantId, eventId, page: 1, limit: 50 });
      assert.equal(page1.sales.length, 50);
      assert.equal(page1.total, 161);
      assert.equal(page1.hasNext, true);
      assert.equal(page1.summary.totalTransactions, 161);
      assert.equal(page1.summary.totalSold, 12830);
      assert.deepEqual(page1.summary.paymentTotals, {
        EFECTIVO: 3955,
        TARJETA: 4000,
        TRANSFERENCIA: 4875,
        OTRO: 0,
      });
    } finally {
      restore();
    }
  });

  it('3. saleController.getEventSalesList expone summary y useEventsManager solicita limit=5000 drenando paginación', async () => {
    const { eventId, tenantId, allSales } = createMultiDayEventFixtures();
    const restore = installSalesMock(allSales);

    try {
      let payload = null;
      const req = {
        tenantId,
        params: { eventId },
        query: {},
      };
      const res = {
        status: () => res,
        json: (body) => {
          payload = body;
          return res;
        },
      };

      await getEventSalesListController(req, res);
      assert.equal(payload.success, true);
      assert.equal(payload.count, 161);
      assert.equal(payload.summary.totalTransactions, 161);
      assert.equal(payload.summary.totalSold, 12830);
      assert.deepEqual(payload.summary.paymentTotals, {
        EFECTIVO: 3955,
        TARJETA: 4000,
        TRANSFERENCIA: 4875,
        OTRO: 0,
      });

      const hookSrc = fs.readFileSync(path.join(ROOT, 'src/components/events/hooks/useEventsManager.js'), 'utf-8');
      assert.ok(hookSrc.includes('/api/sales/events/${event.id}?limit=5000'), 'useEventsManager debe consultar limit=5000');
      assert.ok(hookSrc.includes('eventSalesSummary'), 'useEventsManager debe exponer eventSalesSummary');
      assert.ok(hookSrc.includes('salesJson.pagination?.hasNext'), 'useEventsManager debe drenar páginas adicionales si hasNext es true');
    } finally {
      restore();
    }
  });

  it('4. EventSalesModal y EventDayCard (feat-029) muestran encabezado con Nombre/Ubicación, recaudación autoritativa y listado completo de jornadas y ventas', () => {
    const modalSrc = fs.readFileSync(path.join(ROOT, 'src/components/events/modals/EventSalesModal.jsx'), 'utf-8');
    const dayCardSrc = fs.readFileSync(path.join(ROOT, 'src/components/events/daily/EventDayCard.jsx'), 'utf-8');
    const viewSrc = fs.readFileSync(path.join(ROOT, 'src/components/EventsManagementView.jsx'), 'utf-8');

    // 1. Encabezado centrado en Nombre y Ubicación del evento, sin Radar Financiero Ferial ni 20% ni FASE 2
    assert.ok(!modalSrc.includes('Radar Financiero Ferial'), 'No debe incluir el texto Radar Financiero Ferial');
    assert.ok(!modalSrc.includes('20%'), 'No debe incluir referencias a 20% o ≤20%');
    assert.ok(!modalSrc.includes('FASE 2'), 'No debe incluir el badge FASE 2');
    assert.ok(modalSrc.includes('{event.name}'), 'Debe mostrar el nombre del evento como título principal');
    assert.ok(modalSrc.includes("event.location || 'Ubicación no especificada'"), 'Debe mostrar la ubicación del evento');
    assert.ok(modalSrc.includes('data-testid="modal-manage-expenses-btn"'), 'Debe mantener el botón Gastos a la derecha');

    // 2. Recaudación inferior conectada a salesSummary.paymentTotals y standCollectedPayments
    assert.ok(viewSrc.includes('salesSummary={m.eventSalesSummary}'), 'EventsManagementView debe pasar salesSummary a EventSalesModal');
    assert.ok(modalSrc.includes('salesSummary?.paymentTotals'), 'EventSalesModal debe priorizar salesSummary.paymentTotals en Recaudación');
    assert.ok(modalSrc.includes('sale.standCollectedPayments'), 'EventSalesModal debe respetar standCollectedPayments en cobros [SALDO]');

    // 3. Agrupación completa de todas las jornadas y toggle de expansión funcional
    assert.ok(modalSrc.includes('sale.standCollectedAt || sale.createdAt'), 'Debe agrupar jornadas por standCollectedAt || createdAt');
    assert.ok(modalSrc.includes('s.standCollectedAmount ?? s.totalAmount'), 'Cada jornada debe totalizar standCollectedAmount ?? totalAmount');
    assert.ok(modalSrc.includes("setExpandedDate(isDayExpanded ? 'NONE' : day.dateStr)"), 'El toggle debe permitir abrir y cerrar cualquier jornada incluyendo la primera');

    // 4. EventDayCard muestra datos generales del día en su encabezado y todas las ventas al desplegar
    assert.ok(dayCardSrc.includes('paymentTotals?.EFECTIVO'), 'EventDayCard debe mostrar Efectivo del día');
    assert.ok(dayCardSrc.includes('paymentTotals?.TARJETA'), 'EventDayCard debe mostrar Tarjeta del día');
    assert.ok(dayCardSrc.includes('paymentTotals?.TRANSFERENCIA'), 'EventDayCard debe mostrar Transferencia del día');
    assert.ok(dayCardSrc.includes('sale.standCollectedAt || sale.createdAt'), 'EventDayCard debe usar la hora efectiva de cobro en stand');
    assert.ok(dayCardSrc.includes('sale.standCollectedAmount ?? sale.totalAmount'), 'EventDayCard debe mostrar el monto efectivo cobrado en stand');
    assert.ok(!dayCardSrc.includes('sales.slice('), 'EventDayCard jamás debe truncar las ventas del día con slice');

    const modalLines = modalSrc.trim().split('\n').length;
    const dayCardLines = dayCardSrc.trim().split('\n').length;
    assert.ok(modalLines <= 380, `EventSalesModal.jsx debe respetar <= 380 líneas (actual: ${modalLines})`);
    assert.ok(dayCardLines <= 180, `EventDayCard.jsx debe respetar <= 180 líneas (actual: ${dayCardLines})`);
  });

  it('5. Escenario Cayalá (feat-031): Sábado 14 (Q 6,409) y Domingo 15 (Q 6,500) jamás se fusionan en Q 12,909 aunque el Sábado 14 tenga un CashClosing matutino o sobrescrito', () => {
    const modalSrc = fs.readFileSync(path.join(ROOT, 'src/components/events/modals/EventSalesModal.jsx'), 'utf-8');
    assert.ok(modalSrc.includes('canDayClosingRolloverToNextDay'), 'EventSalesModal debe proteger el rollover con canDayClosingRolloverToNextDay');
    assert.ok(modalSrc.includes('canRolloverByDate.get(rawDateStr)'), 'EventSalesModal debe verificar canRolloverByDate antes de desplazar ventas a D+1');

    // Construir ventas reales del Sábado 14 de noviembre (Q 6,409.00) y Domingo 15 de noviembre (Q 6,500.00) -> Total combinado Q 12,909.00
    const saturdaySales = [
      { id: 'sat-1', createdAt: '2026-11-14T10:15:00.000-06:00', totalAmount: 1409, payments: [{ method: 'EFECTIVO', amount: 1409 }] },
      { id: 'sat-2', createdAt: '2026-11-14T14:30:00.000-06:00', totalAmount: 2500, payments: [{ method: 'TARJETA', amount: 2500 }] },
      { id: 'sat-3', createdAt: '2026-11-14T19:45:00.000-06:00', totalAmount: 2500, payments: [{ method: 'TRANSFERENCIA', amount: 2500 }] },
    ];
    const sundaySales = [
      { id: 'sun-1', createdAt: '2026-11-15T11:00:00.000-06:00', totalAmount: 3000, payments: [{ method: 'EFECTIVO', amount: 3000 }] },
      { id: 'sun-2', createdAt: '2026-11-15T17:20:00.000-06:00', totalAmount: 3500, payments: [{ method: 'TARJETA', amount: 3500 }] },
    ];
    const allCayalaSales = [...sundaySales, ...saturdaySales];

    // Caso A: Cierre del Sábado 14 con timestamp matutino (08:30 CST, anterior a todas las ventas del sábado)
    const morningClosingSat = {
      id: 'closing-sat-morning',
      closingType: 'DIARIO',
      closingDate: '2026-11-14T08:30:00.000-06:00',
      totalSalesCount: 1,
      grossTotal: 100,
    };
    assert.equal(
      canDayClosingRolloverToNextDay(morningClosingSat, saturdaySales),
      false,
      'Un cierre matutino (preClosingCount === 0) jamás debe empujar la jornada del Sábado 14 al Domingo 15'
    );

    // Caso B: Cierre del Sábado 14 sobrescrito por el antiguo cashClosing.update (closingDate 15:00 pero totalSalesCount=3 / grossTotal=6409 ya cubre todo el sábado)
    const overwrittenClosingSat = {
      id: 'closing-sat-overwritten',
      closingType: 'DIARIO',
      closingDate: '2026-11-14T15:00:00.000-06:00',
      totalSalesCount: 3,
      grossTotal: 6409,
    };
    assert.equal(
      canDayClosingRolloverToNextDay(overwrittenClosingSat, saturdaySales),
      false,
      'Un cierre cuyo totalSalesCount/grossTotal ya consolidó el 100% del día jamás debe desplazar ventas a D+1'
    );

    // Caso C: Cierre automático de medianoche
    const autoMidnightClosingSat = {
      id: 'closing-sat-auto',
      closingType: 'AUTOMATICO_MEDIANOCHE',
      closingDate: '2026-11-14T12:00:00.000-06:00',
      totalSalesCount: 1,
      grossTotal: 1409,
    };
    assert.equal(
      canDayClosingRolloverToNextDay(autoMidnightClosingSat, saturdaySales),
      false,
      'Un cierre AUTOMATICO_MEDIANOCHE jamás debe desplazar ventas a D+1'
    );

    // Simular exactamente el agrupador groupedDays de EventSalesModal con el cierre matutino del Sábado 14
    const closingByDate = new Map([['2026-11-14', morningClosingSat]]);
    const rawSalesByDate = new Map();
    allCayalaSales.forEach((sale) => {
      const rawDateStr = getGuatemalaDayRange(sale.standCollectedAt || sale.createdAt).targetDate;
      if (!rawSalesByDate.has(rawDateStr)) rawSalesByDate.set(rawDateStr, []);
      rawSalesByDate.get(rawDateStr).push(sale);
    });
    const canRolloverByDate = new Map();
    rawSalesByDate.forEach((rawDaySales, dStr) => {
      canRolloverByDate.set(dStr, canDayClosingRolloverToNextDay(closingByDate.get(dStr), rawDaySales));
    });

    const groups = new Map();
    allCayalaSales.forEach((sale) => {
      const rawDateStr = getGuatemalaDayRange(sale.standCollectedAt || sale.createdAt).targetDate;
      const dayClosing = closingByDate.get(rawDateStr);
      const isPostClosingRollover = Boolean(
        canRolloverByDate.get(rawDateStr) &&
        dayClosing?.closingDate &&
        new Date(sale.standCollectedAt || sale.createdAt).getTime() > new Date(dayClosing.closingDate).getTime()
      );
      const dateStr = isPostClosingRollover ? shiftGuatemalaDateStr(rawDateStr, 1) : rawDateStr;
      if (!groups.has(dateStr)) groups.set(dateStr, []);
      groups.get(dateStr).push(sale);
    });

    assert.equal(groups.size, 2, 'Deben existir 2 jornadas independientes: Sábado 14 (2026-11-14) y Domingo 15 (2026-11-15)');
    const satGroup = groups.get('2026-11-14') || [];
    const sunGroup = groups.get('2026-11-15') || [];
    assert.equal(satGroup.length, 3);
    assert.equal(sunGroup.length, 2);
    assert.equal(satGroup.reduce((a, s) => a + s.totalAmount, 0), 6409, 'Sábado 14 debe conservar sus Q 6,409.00');
    assert.equal(sunGroup.reduce((a, s) => a + s.totalAmount, 0), 6500, 'Domingo 15 debe mostrar solo sus Q 6,500.00 (no Q 12,909.00)');
  });
});
