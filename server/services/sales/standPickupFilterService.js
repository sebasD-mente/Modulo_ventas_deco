/**
 * Helpers puros de enriquecimiento y resumen de ventas para stands feriales y canal digital.
 * Política estricta (feat-033): un stand físico solo recibe pedidos asignados explícitamente
 * con pickupEventId === eventId (cero heurísticas por texto ni ramas comodín para pickupEventId: null).
 */

export function buildUnassignedStandPickupBranches() {
  return [];
}

export function matchesUnassignedStandPickup() {
  return false;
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
