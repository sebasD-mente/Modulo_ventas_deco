import { prisma } from '../../config/prisma.js';

const GENERIC_STAND_STOPWORDS = new Set([
  'evt', 'feria', 'stand', 'evento', 'eventos', 'centro', 'comercial',
  'guatemala', 'zona', 'ventas', 'venta', 'redes', 'sociales', 'linea',
  'online', 'puesto', 'kiosco', 'local', 'plaza', 'ciudad', 'parque',
  'industria', 'deko', 'deco', 'vintage', '2024', '2025', '2026', '2027', '2028',
]);

export function normalizeStandText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Extrae palabras clave distintivas (>= 4 caracteres, sin stopwords genéricas)
 * a partir del nombre y ubicación del evento ferial (ej. "Feria Interfer" -> ["interfer"]).
 */
export function extractStandSearchKeywords(event) {
  if (!event) return [];
  const rawObj = typeof event === 'string' ? { name: event } : event;
  const primaryText = `${rawObj.name || ''} ${rawObj.location || ''}`.trim();
  const slugText = String(rawObj.id || '').startsWith('evt-') ? String(rawObj.id || '') : '';
  const sourceText = `${primaryText} ${slugText}`.trim().toLowerCase();
  if (!sourceText) return [];

  const tokens = sourceText.match(/[a-z0-9áéíóúñü]+/gi) || [];
  const keywords = new Set();

  for (const rawToken of tokens) {
    const lower = rawToken.toLowerCase();
    const clean = normalizeStandText(lower);
    if (clean.length < 4 || /^\d+$/.test(clean)) continue;
    if (GENERIC_STAND_STOPWORDS.has(clean)) continue;
    keywords.add(clean);
    if (lower !== clean) {
      keywords.add(lower);
    }
  }

  return Array.from(keywords);
}

/**
 * Construye las ramas adicionales de Prisma where.OR para recuperar pedidos
 * de redes sociales con saldo pendiente (balanceDue > 0) y pickupEventId: null
 * cuya dirección, notas, courier o modalidad apunten al stand activo.
 */
export function buildUnassignedStandPickupBranches(standKeywords = []) {
  const baseUnassigned = {
    pickupEventId: null,
    orderType: 'REDES_PERSONALIZADO',
    balanceDue: { gt: 0 },
  };

  const branches = [
    {
      ...baseUnassigned,
      deliveryMethod: { in: ['RETIRO_EVENTO', 'PUNTO_VENTA'] },
    },
    {
      ...baseUnassigned,
      shippingCourier: { contains: 'Stand', mode: 'insensitive' },
    },
  ];

  for (const rawKw of standKeywords) {
    const kw = String(rawKw || '').trim();
    if (kw.length < 4) continue;
    branches.push(
      {
        ...baseUnassigned,
        customer: { deliveryAddress: { contains: kw, mode: 'insensitive' } },
      },
      {
        ...baseUnassigned,
        notes: { contains: kw, mode: 'insensitive' },
      },
      {
        ...baseUnassigned,
        shippingCourier: { contains: kw, mode: 'insensitive' },
      }
    );
  }

  return branches;
}

/**
 * Verifica en memoria si un pedido con saldo pendiente y pickupEventId === null
 * corresponde para retiro en el stand consultado.
 */
export function matchesUnassignedStandPickup(sale, standKeywords = []) {
  if (!sale || sale.pickupEventId) return false;
  if (Number(sale.balanceDue || 0) <= 0) return false;
  if (sale.orderType !== 'REDES_PERSONALIZADO') return false;

  const haystack = normalizeStandText(
    `${sale.customer?.deliveryAddress || ''} ${sale.notes || ''} ${sale.shippingCourier || ''}`
  );
  const normalizedKeywords = (standKeywords || []).map(normalizeStandText).filter((k) => k.length >= 4);

  if (normalizedKeywords.some((kw) => haystack.includes(kw))) {
    return true;
  }

  const isStandMethod =
    sale.deliveryMethod === 'RETIRO_EVENTO' ||
    sale.deliveryMethod === 'PUNTO_VENTA' ||
    /\bstand\b/i.test(String(sale.shippingCourier || ''));

  return isStandMethod;
}

export async function resolveStandPickupContext({ tenantId, eventId, client = prisma }) {
  let standEvent = null;
  if (eventId && eventId !== 'evt-ventas-redes-online' && client?.event) {
    try {
      if (typeof client.event.findUnique === 'function') {
        standEvent = await client.event.findUnique({
          where: { id: eventId },
          select: { id: true, name: true, location: true },
        });
      } else if (typeof client.event.findFirst === 'function') {
        standEvent = await client.event.findFirst({
          where: { id: eventId, ...(tenantId ? { tenantId } : {}) },
          select: { id: true, name: true, location: true },
        });
      }
    } catch (_) {
      standEvent = null;
    }
  }

  const standKeywords = extractStandSearchKeywords(
    standEvent ? { ...standEvent, id: eventId } : { id: eventId }
  );
  const unassignedBranches = buildUnassignedStandPickupBranches(standKeywords);

  return { standEvent, standKeywords, unassignedBranches };
}

export function enrichStandSale(s, { isStand, eventId, dayWindow, collectorBySaleId, getGuatemalaDayRange }) {
  if (!isStand) {
    if (dayWindow && Number(s.balanceDue || 0) > 0 && s.createdAt) {
      const ms = new Date(s.createdAt).getTime();
      if (!Number.isNaN(ms) && (ms < dayWindow.fromMs || ms > dayWindow.toMs)) {
        return { ...s, isHistoricalPendingOnly: true };
      }
    }
    return s;
  }

  if (Number(s.balanceDue || 0) > 0) {
    if (!s.pickupEventId && s.orderType === 'REDES_PERSONALIZADO') {
      return { ...s, pickupEventId: eventId };
    }
    return s;
  }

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
    ? allSaldo.filter((p) => {
        const ms = p.createdAt ? new Date(p.createdAt).getTime() : NaN;
        return !Number.isNaN(ms) && ms >= dayWindow.fromMs && ms <= dayWindow.toMs;
      })
    : allSaldo;
  const effectivePayments = daySaldo.length > 0 ? daySaldo : allSaldo;
  const standCollectedAmount = Number(effectivePayments.reduce((acc, p) => acc + Number(p.amount || 0), 0).toFixed(2));
  const latestMs = effectivePayments.reduce((mx, p) => {
    const ms = p.createdAt ? new Date(p.createdAt).getTime() : 0;
    return ms > mx ? ms : mx;
  }, 0);
  return {
    ...s,
    ...shiftMeta,
    standCollectedAmount,
    standCollectedAt: latestMs > 0 ? new Date(latestMs).toISOString() : (s.updatedAt || s.createdAt),
    standCollectedPayments: effectivePayments,
    balanceCollectedById: collectorBySaleId?.get(s.id) || s.balanceCollectedById || null,
  };
}

export function buildEventSalesSummary(salesList, { isStand, eventId }) {
  const paymentTotals = { EFECTIVO: 0, TARJETA: 0, TRANSFERENCIA: 0, OTRO: 0 };
  let totalTransactions = 0, totalSold = 0;
  for (const s of salesList || []) {
    if (s.status === 'ANULADA' || s.isHistoricalPendingOnly) continue;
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
