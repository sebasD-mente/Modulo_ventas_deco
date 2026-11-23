import { prisma } from '../../config/prisma.js';

export { getMonitorDashboardMetrics } from './monitorKpiService.js';

/**
 * Retorna el rango civil exacto de inicio y fin de un día en la zona horaria oficial America/Guatemala (UTC-6).
 */
export function getGuatemalaDayRange(dateInput = null) {
  let targetDate;
  if (!dateInput) {
    targetDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date());
  } else if (dateInput instanceof Date) {
    targetDate = !Number.isNaN(dateInput.getTime())
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(dateInput)
      : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date());
  } else {
    const raw = String(dateInput).trim();
    targetDate = raw.includes('T') ? raw.split('T')[0] : raw.slice(0, 10);
  }
  const startOfDay = new Date(`${targetDate}T00:00:00.000-06:00`);
  const endOfDay = new Date(`${targetDate}T23:59:59.999-06:00`);
  return { targetDate, startOfDay, endOfDay };
}

/**
 * Desplaza una fecha civil YYYY-MM-DD por deltaDays sin deriva de zona horaria del SO.
 */
export function shiftGuatemalaDateStr(dateStr, deltaDays = 1) {
  const parts = String(dateStr || '').trim().slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return String(dateStr || '');
  const [y, m, d] = parts;
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  utcNoon.setUTCDate(utcNoon.getUTCDate() + deltaDays);
  return utcNoon.toISOString().slice(0, 10);
}

export function canDayClosingRolloverToNextDay(dayClosing, rawDaySales = []) {
  if (!dayClosing?.closingDate || dayClosing.closingType === 'AUTOMATICO_MEDIANOCHE') return false;
  const closeMs = new Date(dayClosing.closingDate).getTime();
  if (Number.isNaN(closeMs) || !Array.isArray(rawDaySales) || rawDaySales.length === 0) return false;
  let preClosingCount = 0, postClosingCount = 0, rawDayTotal = 0;
  for (const s of rawDaySales) {
    const tsMs = new Date(s.standCollectedAt || s.createdAt).getTime();
    if (!Number.isNaN(tsMs) && tsMs > closeMs) postClosingCount += 1;
    else preClosingCount += 1;
    rawDayTotal += Number(s.standCollectedAmount ?? s.totalAmount ?? 0);
  }
  const closedCount = Number(dayClosing.totalSalesCount || 0);
  const closedGross = Number(dayClosing.grossTotal || 0);
  if ((closedCount > 0 && closedCount >= rawDaySales.length) || (closedGross > 0 && rawDayTotal > 0 && closedGross >= Number(rawDayTotal.toFixed(2)))) return false;
  return preClosingCount > 0 && postClosingCount > 0 && preClosingCount >= postClosingCount;
}

async function findStandDayClosing(client, { tenantId, eventId, startOfDay, endOfDay }) {
  if (!client?.cashClosing || !eventId) return null;
  const where = { ...(tenantId ? { tenantId } : {}), eventId, closingDate: { gte: startOfDay, lte: endOfDay } };
  try {
    if (typeof client.cashClosing.findFirst === 'function') return await client.cashClosing.findFirst({ where, orderBy: { closingDate: 'desc' } });
    if (typeof client.cashClosing.findMany === 'function') {
      const list = await client.cashClosing.findMany({ where, orderBy: { closingDate: 'desc' }, take: 1 });
      return list?.[0] || null;
    }
  } catch (_) { return null; }
  return null;
}

async function findStandRawDaySales(client, { tenantId, eventId, startOfDay, endOfDay }) {
  if (typeof client?.sale?.findMany !== 'function' || !eventId) return null;
  try {
    return await client.sale.findMany({
      where: { ...(tenantId ? { tenantId } : {}), eventId, status: { not: 'ANULADA' }, createdAt: { gte: startOfDay, lte: endOfDay } },
      select: { id: true, createdAt: true, totalAmount: true },
    });
  } catch (_) { return null; }
}

/**
 * Resuelve la ventana contable exacta de una jornada para un stand físico:
 * - Si hoy ya tiene CashClosing válido (y no se está generando ese cierre), limpia Nueva Venta dejando solo
 *   ventas post-cierre (createdAt > dayClosing.closingDate) que pasan a D+1.
 * - Si el día consultado está abierto y D-1 tuvo cierre temprano elegible, incorpora las ventas post-cierre de D-1.
 * - Si es un día pasado con rollover elegible hacia D+1, acota el techo en dayClosing.closingDate.
 */
export async function resolveStandShiftWindow({
  tenantId, eventId, date, forClosing = false, now = null, client = prisma,
}) {
  const { targetDate, startOfDay, endOfDay } = getGuatemalaDayRange(date);
  if (Number.isNaN(startOfDay.getTime()) || Number.isNaN(endOfDay.getTime())) return null;

  const todayStr = getGuatemalaDayRange(now).targetDate;
  const isStand = Boolean(eventId && eventId !== 'evt-ventas-redes-online');
  if (!isStand) {
    return {
      targetDate, startOfDay, endOfDay, fromMs: startOfDay.getTime(), toMs: endOfDay.getTime(),
      createdAtFilter: { gte: startOfDay, lte: endOfDay }, dayClosing: null, prevClosing: null,
      isPostClosingRolloverWindow: false, effectiveShiftDate: targetDate, isOpenShift: targetDate >= todayStr,
    };
  }

  const prevDateStr = shiftGuatemalaDateStr(targetDate, -1);
  const { startOfDay: prevStart, endOfDay: prevEnd } = getGuatemalaDayRange(prevDateStr);
  const [prevClosing, dayClosing] = await Promise.all([
    findStandDayClosing(client, { tenantId, eventId, startOfDay: prevStart, endOfDay: prevEnd }),
    findStandDayClosing(client, { tenantId, eventId, startOfDay, endOfDay }),
  ]);

  const [prevRawSales, todayRawSales] = await Promise.all([
    prevClosing?.closingDate ? findStandRawDaySales(client, { tenantId, eventId, startOfDay: prevStart, endOfDay: prevEnd }) : Promise.resolve(null),
    dayClosing?.closingDate ? findStandRawDaySales(client, { tenantId, eventId, startOfDay, endOfDay }) : Promise.resolve(null),
  ]);

  if (!forClosing && targetDate === todayStr && dayClosing?.closingDate) {
    const closeDt = new Date(dayClosing.closingDate);
    if (!Number.isNaN(closeDt.getTime())) {
      const postCount = Array.isArray(todayRawSales)
        ? todayRawSales.filter((s) => new Date(s.createdAt).getTime() > closeDt.getTime()).length
        : 0;
      const isLiveShiftClosed = postCount === 0 || canDayClosingRolloverToNextDay(dayClosing, todayRawSales);
      if (isLiveShiftClosed) {
        return {
          targetDate, startOfDay, endOfDay, fromMs: closeDt.getTime() + 1, toMs: endOfDay.getTime(),
          createdAtFilter: { gt: closeDt, lte: endOfDay }, dayClosing, prevClosing,
          isPostClosingRolloverWindow: true, effectiveShiftDate: shiftGuatemalaDateStr(targetDate, 1), isOpenShift: true,
        };
      }
    }
  }

  const prevCloseDt = prevClosing?.closingDate ? new Date(prevClosing.closingDate) : null;
  const hasPrevRollover = Boolean(
    prevCloseDt && !Number.isNaN(prevCloseDt.getTime()) && prevCloseDt.getTime() < prevEnd.getTime() &&
    (prevRawSales === null ? prevClosing.closingType !== 'AUTOMATICO_MEDIANOCHE' : canDayClosingRolloverToNextDay(prevClosing, prevRawSales))
  );
  const dayCloseDt = !forClosing && dayClosing?.closingDate ? new Date(dayClosing.closingDate) : null;
  const hasDayRollover = Boolean(
    dayCloseDt && !Number.isNaN(dayCloseDt.getTime()) &&
    (todayRawSales === null ? dayClosing.closingType !== 'AUTOMATICO_MEDIANOCHE' : canDayClosingRolloverToNextDay(dayClosing, todayRawSales))
  );
  const effectiveUpper = hasDayRollover ? dayCloseDt : endOfDay;

  return {
    targetDate, startOfDay, endOfDay,
    fromMs: hasPrevRollover ? prevCloseDt.getTime() + 1 : startOfDay.getTime(),
    toMs: effectiveUpper.getTime(),
    createdAtFilter: hasPrevRollover ? { gt: prevCloseDt, lte: effectiveUpper } : { gte: startOfDay, lte: effectiveUpper },
    dayClosing, prevClosing, isPostClosingRolloverWindow: false,
    effectiveShiftDate: targetDate, isOpenShift: !dayClosing && targetDate >= todayStr,
  };
}

/**
 * Retorna el rango civil exacto de inicio y fin de un mes (YYYY-MM) en America/Guatemala (UTC-6).
 */
export function getGuatemalaMonthRange(monthInput = null) {
  const targetMonth = monthInput
    ? String(monthInput).trim().slice(0, 7)
    : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date()).slice(0, 7);
  const match = /^(\d{4})-(\d{2})$/.exec(targetMonth);
  if (!match) return { targetMonth: null, startOfMonth: new Date(NaN), endOfMonth: new Date(NaN) };
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return { targetMonth: null, startOfMonth: new Date(NaN), endOfMonth: new Date(NaN) };
  const lastDay = String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0');
  const startOfMonth = new Date(`${targetMonth}-01T00:00:00.000-06:00`);
  const endOfMonth = new Date(`${targetMonth}-${lastDay}T23:59:59.999-06:00`);
  return { targetMonth, startOfMonth, endOfMonth };
}

/**
 * Obtiene métricas y KPIs en tiempo real de un evento utilizando agregaciones nativas de PostgreSQL en O(1)
 */
export async function getEventKPIs(params, fallbackTenantId = null) {
  let tenantId = null, eventId = null, date = null, forClosing = false, now = null;

  if (typeof params === 'string') {
    eventId = params;
    tenantId = fallbackTenantId;
  } else if (params && typeof params === 'object') {
    tenantId = params.tenantId || fallbackTenantId || null;
    eventId = params.eventId || null;
    date = params.date || null;
    forClosing = Boolean(params.forClosing);
    now = params.now || null;
  }

  const isAlias = !eventId || ['current', 'activo', 'active', 'hoy'].includes(String(eventId).trim().toLowerCase());
  if (isAlias && prisma.event?.findFirst) {
    try {
      const activeEvt = await prisma.event.findFirst({
        where: { status: 'ACTIVO', ...(tenantId ? { tenantId } : {}) },
        orderBy: { startDate: 'desc' },
        select: { id: true },
      });
      eventId = activeEvt?.id || null;
    } catch (_) {
      eventId = null;
    }
  }

  const saleWhere = { status: { not: 'ANULADA' } };
  if (eventId) saleWhere.eventId = eventId;
  if (tenantId) saleWhere.tenantId = tenantId;

  // Aislamiento contable estricto de caja (Pilar 5):
  // 1. Para ventas propias del stand (eventId), cuentan todos sus pagos de la fecha.
  // 2. Para pedidos asignados para retiro en stand (pickupEventId === eventId y eventId !== targetStandId),
  //    SOLO entran en la caja los pagos de saldo cobrados en el stand (con '[SALDO]' en reference).
  //    El anticipo inicial cobrado en redes jamás entra a la caja del stand ferial.
  const paymentWhere = {
    sale: {
      status: { not: 'ANULADA' },
      ...(tenantId ? { tenantId } : {}),
      ...(eventId
        ? {
            OR: [
              { eventId },
              { pickupEventId: eventId },
            ],
          }
        : {}),
    },
    ...(eventId
      ? {
          NOT: {
            AND: [
              { sale: { eventId: { not: eventId }, pickupEventId: eventId } },
              { NOT: { reference: { contains: '[SALDO]' } } },
            ],
          },
        }
      : {}),
  };

  let shiftWindow = null;
  if (date) {
    shiftWindow = await resolveStandShiftWindow({ tenantId, eventId, date, forClosing, now });
    if (shiftWindow) {
      saleWhere.createdAt = shiftWindow.createdAtFilter;
      paymentWhere.createdAt = shiftWindow.createdAtFilter;
    }
  }

  const [salesAggregate, unitsAggregate, paymentsGroup, topProductsGroup, daySales, eventRecord] = await Promise.all([
    prisma.sale.aggregate({ where: saleWhere, _sum: { totalAmount: true }, _count: { id: true } }),
    prisma.saleItem.aggregate({ where: { sale: saleWhere }, _sum: { quantity: true } }),
    prisma.salePayment.groupBy({ by: ['method'], where: paymentWhere, _count: { id: true }, _sum: { amount: true } }),
    prisma.saleItem.groupBy({ by: ['description'], where: { sale: saleWhere }, _sum: { quantity: true }, orderBy: { _sum: { quantity: 'desc' } }, take: 10 }),
    prisma.sale.findMany({ where: saleWhere, take: 250, orderBy: { createdAt: 'desc' }, include: { seller: true, payments: true, items: true } }),
    eventId
      ? prisma.event.findUnique({ where: { id: eventId }, select: { id: true, name: true, location: true, status: true, startDate: true, endDate: true } })
      : Promise.resolve(null),
  ]);

  const recentSales = (daySales || []).slice(0, 15);
  const sellerMap = new Map();
  (daySales || []).forEach((s) => {
    const sId = s.sellerId || s.seller?.id || 'sin-asignar';
    if (!sellerMap.has(sId)) {
      sellerMap.set(sId, {
        sellerId: sId,
        sellerName: s.seller?.fullName || 'Vendedor Stand',
        sellerEmail: s.seller?.email || '',
        transactions: 0,
        totalSold: 0,
        cashCollected: 0,
        cardCollected: 0,
        transferCollected: 0,
      });
    }
    const entry = sellerMap.get(sId);
    entry.transactions += 1;
    entry.totalSold = Number((entry.totalSold + Number(s.totalAmount || 0)).toFixed(2));
    (s.payments || []).forEach((p) => {
      const amt = Number(p.amount || 0);
      if (p.method === 'EFECTIVO') entry.cashCollected = Number((entry.cashCollected + amt).toFixed(2));
      else if (p.method === 'TARJETA') entry.cardCollected = Number((entry.cardCollected + amt).toFixed(2));
      else if (p.method === 'TRANSFERENCIA') entry.transferCollected = Number((entry.transferCollected + amt).toFixed(2));
    });
  });
  const sellerBreakdown = Array.from(sellerMap.values()).sort((a, b) => b.totalSold - a.totalSold);

  const totalTransactions = salesAggregate._count?.id || 0;
  const totalAmount = Number(Number(salesAggregate._sum?.totalAmount || 0).toFixed(2));
  const totalUnits = unitsAggregate._sum?.quantity || 0;
  const averageTicket = totalTransactions > 0 ? Number((totalAmount / totalTransactions).toFixed(2)) : 0;

  const paymentBreakdown = {
    EFECTIVO: { count: 0, amount: 0 },
    TARJETA: { count: 0, amount: 0 },
    TRANSFERENCIA: { count: 0, amount: 0 },
    OTRO: { count: 0, amount: 0 },
  };

  paymentsGroup.forEach((group) => {
    const method = group.method;
    const count = group._count?.id || 0;
    const amount = Number(Number(group._sum?.amount || 0).toFixed(2));
    const bucket = paymentBreakdown[method] || paymentBreakdown.OTRO;
    bucket.count += count;
    bucket.amount = Number((bucket.amount + amount).toFixed(2));
  });

  const topProducts = topProductsGroup.map((item) => ({
    name: item.description,
    productName: item.description,
    quantity: item._sum?.quantity || 0,
  }));

  const totalCollected = Number(Object.values(paymentBreakdown).reduce((acc, b) => acc + (b.amount || 0), 0).toFixed(2));
  const pendingBalanceTotal = Number(Math.max(0, totalAmount - totalCollected).toFixed(2));

  return {
    eventId,
    event: eventRecord || (eventId ? { id: eventId } : null),
    date,
    shiftClosedToday: Boolean(shiftWindow?.isPostClosingRolloverWindow),
    activeShiftDate: shiftWindow?.effectiveShiftDate || date || null,
    todayClosing: shiftWindow?.dayClosing
      ? {
          id: shiftWindow.dayClosing.id,
          closingType: shiftWindow.dayClosing.closingType,
          closingDate: shiftWindow.dayClosing.closingDate,
        }
      : null,
    totalTransactions,
    totalAmount,
    totalRevenue: totalAmount,
    totalCollected,
    pendingBalanceTotal,
    totalUnits,
    totalItemsSold: totalUnits,
    averageTicket,
    paymentBreakdown,
    topProducts,
    recentSales,
    sellerBreakdown,
  };
}

function enrichStandSale(s, { isStand, eventId, dayWindow, collectorBySaleId }) {
  if (!isStand || Number(s.balanceDue || 0) > 0) return s;
  const shiftMeta = dayWindow ? {
    effectiveShiftDate: dayWindow.effectiveShiftDate,
    isEditableInOpenShift: Boolean(dayWindow.isOpenShift && s.eventId === eventId),
    isPostClosingRollover: Boolean(
      dayWindow.isPostClosingRolloverWindow ||
      (s.createdAt && getGuatemalaDayRange(s.createdAt).targetDate < dayWindow.effectiveShiftDate)
    ),
  } : {};
  if (s.eventId === eventId || s.pickupEventId !== eventId) return dayWindow ? { ...s, ...shiftMeta } : s;

  const allSaldo = (s.payments || []).filter((p) => String(p.reference || '').includes('[SALDO]'));
  const daySaldo = dayWindow
    ? allSaldo.filter((p) => { const ms = p.createdAt ? new Date(p.createdAt).getTime() : NaN; return !Number.isNaN(ms) && ms >= dayWindow.fromMs && ms <= dayWindow.toMs; })
    : allSaldo;
  const effectivePayments = daySaldo.length > 0 ? daySaldo : allSaldo;
  const standCollectedAmount = Number(effectivePayments.reduce((acc, p) => acc + Number(p.amount || 0), 0).toFixed(2));
  const latestMs = effectivePayments.reduce((mx, p) => { const ms = p.createdAt ? new Date(p.createdAt).getTime() : 0; return ms > mx ? ms : mx; }, 0);
  return {
    ...s, ...shiftMeta, standCollectedAmount,
    standCollectedAt: latestMs > 0 ? new Date(latestMs).toISOString() : (s.updatedAt || s.createdAt),
    standCollectedPayments: effectivePayments,
    balanceCollectedById: collectorBySaleId?.get(s.id) || s.balanceCollectedById || null,
  };
}

function buildEventSalesSummary(salesList, { isStand, eventId }) {
  const paymentTotals = { EFECTIVO: 0, TARJETA: 0, TRANSFERENCIA: 0, OTRO: 0 };
  let totalTransactions = 0, totalSold = 0;
  for (const s of salesList || []) {
    if (s.status === 'ANULADA') continue;
    if (isStand && s.eventId !== eventId && Number(s.balanceDue || 0) > 0) continue;
    totalTransactions += 1;
    totalSold = Number((totalSold + Number(s.standCollectedAmount ?? s.totalAmount ?? 0)).toFixed(2));
    for (const p of (s.standCollectedPayments || s.payments || [])) {
      const key = Object.prototype.hasOwnProperty.call(paymentTotals, p.method) ? p.method : 'OTRO';
      paymentTotals[key] = Number((paymentTotals[key] + Number(p.amount || 0)).toFixed(2));
    }
  }
  return { totalTransactions, totalSold, paymentTotals };
}

/**
 * Lista las ventas de un evento con paginación alta por defecto y resumen contable autoritativo
 */
export async function getEventSalesList({ tenantId, eventId, date = null, month = null, page = 1, limit = 5000, now = null }) {
  const parsedPage = Math.max(1, parseInt(page, 10) || 1);
  const isAllLimit = String(limit || '').trim().toLowerCase() === 'all';
  const parsedLimit = isAllLimit ? 10000 : Math.min(10000, Math.max(1, parseInt(limit, 10) || 5000));
  const skip = isAllLimit ? 0 : (parsedPage - 1) * parsedLimit;

  const isStand = Boolean(eventId && eventId !== 'evt-ventas-redes-online');
  const where = {
    status: { not: 'ANULADA' },
    ...(tenantId ? { tenantId } : {}),
  };

  let dayWindow = null;
  if (date) {
    dayWindow = await resolveStandShiftWindow({ tenantId, eventId, date, forClosing: false, now });
    if (dayWindow) {
      if (isStand) {
        where.OR = [
          // 1. Ventas propias del stand dentro de la jornada contable activa
          { eventId, createdAt: dayWindow.createdAtFilter },
          // 2. Pedidos remotos asignados a este stand con saldo pendiente (sin importar fecha de creación)
          { pickupEventId: eventId, balanceDue: { gt: 0 } },
          // 3. Pedidos remotos liquidados en este stand con pagos [SALDO] en la jornada contable activa
          {
            pickupEventId: eventId,
            balanceDue: { lte: 0 },
            payments: {
              some: {
                reference: { contains: '[SALDO]' },
                createdAt: dayWindow.createdAtFilter,
              },
            },
          },
        ];
      } else {
        where.eventId = eventId;
        where.createdAt = dayWindow.createdAtFilter;
      }
    }
  } else if (month) {
    const { startOfMonth, endOfMonth } = getGuatemalaMonthRange(month);
    if (!Number.isNaN(startOfMonth.getTime()) && !Number.isNaN(endOfMonth.getTime())) {
      if (isStand) {
        where.OR = [
          { eventId, createdAt: { gte: startOfMonth, lte: endOfMonth } },
          { pickupEventId: eventId, balanceDue: { lte: 0 }, payments: { some: { reference: { contains: '[SALDO]' }, createdAt: { gte: startOfMonth, lte: endOfMonth } } } },
        ];
      } else {
        where.eventId = eventId;
        where.createdAt = { gte: startOfMonth, lte: endOfMonth };
      }
    }
  } else {
    if (isStand) {
      where.OR = [
        { eventId },
        { pickupEventId: eventId, balanceDue: { lte: 0 }, payments: { some: { reference: { contains: '[SALDO]' } } } },
      ];
    } else {
      where.eventId = eventId;
    }
  }

  const [total, rawSales] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({
      where,
      include: {
        items: { include: { product: { select: { id: true, name: true, sku: true, imageUrl: true, category: true, sizes: true } } } },
        payments: true,
        seller: { select: { fullName: true, email: true } },
        customer: { select: { id: true, fullName: true, phone: true, deliveryAddress: true, department: true, municipality: true, sourceChannel: true } },
        pickupEvent: { select: { id: true, name: true, location: true } },
        commissionSettlement: { select: { id: true, settlementNumber: true, status: true, paidAt: true, totalCommission: true, commissionRate: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: parsedLimit,
    }),
  ]);

  let sales = rawSales || [];
  const collectorBySaleId = new Map();
  if (isStand && sales.length > 0) {
    const settledPickupIds = sales
      .filter((s) => Number(s.balanceDue || 0) <= 0 && s.eventId !== eventId && s.pickupEventId === eventId)
      .map((s) => s.id);

    if (settledPickupIds.length > 0 && typeof prisma.auditLog?.findMany === 'function') {
      try {
        const logs = await prisma.auditLog.findMany({
          where: { ...(tenantId ? { tenantId } : {}), entity: 'sale', action: { in: ['SALDO_VENTA_COBRADO', 'ANTICIPO_VENTA_REGISTRADO'] }, entityId: { in: settledPickupIds } },
          orderBy: { createdAt: 'desc' },
          select: { entityId: true, userId: true },
        });
        (logs || []).forEach((l) => {
          if (l.entityId && l.userId && !collectorBySaleId.has(l.entityId)) collectorBySaleId.set(l.entityId, l.userId);
        });
      } catch (_) {}
    }

    sales = sales.map((s) => enrichStandSale(s, { isStand, eventId, dayWindow, collectorBySaleId }));
    sales.sort((a, b) => new Date(b.standCollectedAt || b.createdAt).getTime() - new Date(a.standCollectedAt || a.createdAt).getTime());
  }

  let summarySource = sales;
  if (total > sales.length && sales.length === parsedLimit) {
    try {
      const allMatching = await prisma.sale.findMany({ where, include: { payments: true } });
      if (Array.isArray(allMatching) && allMatching.length > sales.length) {
        summarySource = isStand
          ? allMatching.map((s) => enrichStandSale(s, { isStand, eventId, dayWindow, collectorBySaleId }))
          : allMatching;
      }
    } catch (_) {}
  }
  const summary = buildEventSalesSummary(summarySource, { isStand, eventId });

  return {
    sales,
    summary,
    total,
    page: parsedPage,
    limit: parsedLimit,
    totalPages: Math.ceil(total / parsedLimit),
    hasNext: parsedPage * parsedLimit < total,
    hasPrev: parsedPage > 1,
  };
}
