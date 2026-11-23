import React, { useState, useMemo } from 'react';
import { Eye, X, Loader2, MapPin, AlertCircle, Sparkles, Clock, Banknote, CreditCard, Smartphone, CheckCircle2, Receipt } from 'lucide-react';
import EventDayCard from '../daily/EventDayCard.jsx';
import { useModalBackHandler } from '../../../hooks/useSpaBackNavigation';

const getGuatemalaDateStr = (dateInput) => {
  if (!dateInput) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date(dateInput));
};

const shiftGuatemalaDateStr = (dateStr, deltaDays = 1) => {
  const parts = String(dateStr || '').trim().slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return String(dateStr || '');
  const [y, m, d] = parts;
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  utcNoon.setUTCDate(utcNoon.getUTCDate() + deltaDays);
  return utcNoon.toISOString().slice(0, 10);
};

const formatSpanishDate = (dateStr) => {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const formatted = new Date(y, m - 1, d).toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
};

const canDayClosingRolloverToNextDay = (dayClosing, rawDaySales = []) => {
  if (!dayClosing?.closingDate || dayClosing.closingType === 'AUTOMATICO_MEDIANOCHE' || !rawDaySales.length) return false;
  const closeMs = new Date(dayClosing.closingDate).getTime();
  let preClosingCount = 0, postClosingCount = 0, rawDayTotal = 0;
  rawDaySales.forEach((s) => {
    const tsMs = new Date(s.standCollectedAt || s.createdAt).getTime();
    if (tsMs > closeMs) postClosingCount += 1; else preClosingCount += 1;
    rawDayTotal += Number(s.standCollectedAmount ?? s.totalAmount ?? 0);
  });
  const closedCount = Number(dayClosing.totalSalesCount || 0);
  const closedGross = Number(dayClosing.grossTotal || 0);
  if ((closedCount > 0 && closedCount >= rawDaySales.length) || (closedGross > 0 && rawDayTotal > 0 && closedGross >= Number(rawDayTotal.toFixed(2)))) return false;
  return preClosingCount > 0 && postClosingCount > 0 && preClosingCount >= postClosingCount;
};

export default function EventSalesModal({ event, salesList, salesSummary = null, closingsList = [], sales, isLoading, onClose, onManageExpenses }) {
  useModalBackHandler(Boolean(event), onClose);
  const [expandedDate, setExpandedDate] = useState(null);
  const list = useMemo(() => salesList || sales || [], [salesList, sales]);

  const overallPaymentTotals = useMemo(() => {
    if (salesSummary?.paymentTotals) {
      return {
        EFECTIVO: Number(salesSummary.paymentTotals.EFECTIVO || 0),
        TARJETA: Number(salesSummary.paymentTotals.TARJETA || 0),
        TRANSFERENCIA: Number(salesSummary.paymentTotals.TRANSFERENCIA || 0),
        OTRO: Number(salesSummary.paymentTotals.OTRO || 0),
      };
    }
    const totals = { EFECTIVO: 0, TARJETA: 0, TRANSFERENCIA: 0, OTRO: 0 };
    list.forEach((sale) => {
      const effectivePayments = Array.isArray(sale.standCollectedPayments) ? sale.standCollectedPayments : (sale.payments || []);
      effectivePayments.forEach((p) => {
        const m = totals[p.method] !== undefined ? p.method : 'OTRO';
        totals[m] = Number((totals[m] + Number(p.amount || 0)).toFixed(2));
      });
    });
    return totals;
  }, [list, salesSummary]);

  const closingsSummary = useMemo(() => {
    let reconciled = 0, autoMidnight = 0;
    (closingsList || []).forEach((c) => {
      if (c.closingType === 'DIARIO') reconciled += 1;
      else if (c.closingType === 'AUTOMATICO_MEDIANOCHE') autoMidnight += 1;
    });
    return { total: (closingsList || []).length, reconciled, autoMidnight };
  }, [closingsList]);

  const groupedDays = useMemo(() => {
    const todayStr = getGuatemalaDateStr(new Date());
    const closingByDate = new Map();
    (closingsList || []).forEach((c) => {
      const cDate = getGuatemalaDateStr(c.closingDate);
      if (!cDate) return;
      const existing = closingByDate.get(cDate);
      if (!existing || new Date(c.closingDate).getTime() > new Date(existing.closingDate).getTime()) {
        closingByDate.set(cDate, c);
      }
    });

    const rawSalesByDate = new Map();
    list.forEach((sale) => {
      const rawDateStr = getGuatemalaDateStr(sale.standCollectedAt || sale.createdAt);
      if (!rawSalesByDate.has(rawDateStr)) rawSalesByDate.set(rawDateStr, []);
      rawSalesByDate.get(rawDateStr).push(sale);
    });
    const canRolloverByDate = new Map();
    rawSalesByDate.forEach((rawDaySales, dStr) => {
      canRolloverByDate.set(dStr, canDayClosingRolloverToNextDay(closingByDate.get(dStr), rawDaySales));
    });

    const groups = new Map();
    list.forEach((sale) => {
      const effectiveTimestamp = sale.standCollectedAt || sale.createdAt;
      const rawDateStr = getGuatemalaDateStr(effectiveTimestamp);
      const dayClosing = closingByDate.get(rawDateStr);
      const isPostClosingRollover = Boolean(
        canRolloverByDate.get(rawDateStr) &&
        dayClosing?.closingDate &&
        (sale.standCollectedAt
          ? new Date(sale.standCollectedAt).getTime() > new Date(dayClosing.closingDate).getTime()
          : (sale.createdAt && new Date(sale.createdAt).getTime() > new Date(dayClosing.closingDate).getTime()))
      );
      const dateStr = isPostClosingRollover ? shiftGuatemalaDateStr(rawDateStr, 1) : rawDateStr;
      if (!groups.has(dateStr)) groups.set(dateStr, []);
      groups.get(dateStr).push(sale);
    });

    const sortedDates = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
    return sortedDates.map((dateStr) => {
      const daySales = groups.get(dateStr) || [];
      const totalSold = Number(daySales.reduce((acc, s) => acc + Number(s.standCollectedAmount ?? s.totalAmount ?? 0), 0).toFixed(2));
      const paymentTotals = { EFECTIVO: 0, TARJETA: 0, TRANSFERENCIA: 0, OTRO: 0 };
      daySales.forEach((s) => {
        const effectivePayments = Array.isArray(s.standCollectedPayments) ? s.standCollectedPayments : (s.payments || []);
        effectivePayments.forEach((p) => {
          const m = paymentTotals[p.method] !== undefined ? p.method : 'OTRO';
          paymentTotals[m] = Number((paymentTotals[m] + Number(p.amount || 0)).toFixed(2));
        });
      });

      const matchedClosing = closingByDate.get(dateStr) || null;
      return {
        dateStr, formattedDate: formatSpanishDate(dateStr), totalSold, salesCount: daySales.length,
        paymentTotals, closing: matchedClosing, isToday: dateStr >= todayStr, sales: daySales,
      };
    });
  }, [list, closingsList]);

  if (!event) return null;

  const fin = event.financials || {};
  const totalTransactionsCount = Number(salesSummary?.totalTransactions ?? list.length);
  const totalExpenses = Number(fin.totalExpenses || 0);
  const standRentCost = Number(fin.standRentCost || 0);
  const otherOperationalCost = Number(fin.otherOperationalCost || 0);
  const cumulativeSold = Number(fin.cumulativeSold !== undefined ? fin.cumulativeSold : (salesSummary?.totalSold !== undefined ? salesSummary.totalSold : (event.totalSold || 0)));
  const dailySold = Number(fin.dailySold !== undefined ? fin.dailySold : (groupedDays.find((d) => d.isToday)?.totalSold || 0));
  const preProductionBalance = Number(fin.preProductionBalance !== undefined ? fin.preProductionBalance : (cumulativeSold - totalExpenses));
  const healthySalesTarget = Number(fin.healthySalesTarget20Pct || 0);
  const standRentRatioPct = Number(fin.standRentRatioPct !== undefined ? fin.standRentRatioPct : (standRentCost > 0 && cumulativeSold > 0 ? ((standRentCost / cumulativeSold) * 100).toFixed(1) : 0));
  const isHealthyRentTarget = standRentCost > 0 && standRentRatioPct <= 20;
  const totalEventDays = Number(fin.totalEventDays || 1);
  const requiredDailyRunRate = Number(fin.requiredDailyRunRate || 0);
  const requiredDailyMediumPosters = Number(fin.requiredDailyMediumPosters || 0);
  const healthyTargetProgress = Number(fin.healthyTargetProgress !== undefined ? fin.healthyTargetProgress : (healthySalesTarget > 0 ? Math.min(100, Math.round((cumulativeSold / healthySalesTarget) * 100)) : 0));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div className="bg-[#141414] border border-neutral-800 rounded-[32px] w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-white">
        <div className="px-6 py-4 bg-[#181818] border-b border-neutral-800 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Eye className="w-4 h-4 text-white" />
                Ventas registradas: {event.name}
              </h3>
              {event.status === 'ACTIVO' && (
                <span className="px-2 py-0.5 rounded-full border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 font-extrabold text-[9px] uppercase tracking-wider inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> EN CURSO
                </span>
              )}
              {event.status === 'ARCHIVADO' && (
                <span className="px-2 py-0.5 rounded-full bg-neutral-800 border border-neutral-700 text-neutral-300 font-bold text-[9px] uppercase tracking-wider">
                  📦 ARCHIVADO
                </span>
              )}
            </div>
            <span className="text-xs text-neutral-400 block mt-0.5">
              Total Acumulado: <strong className="text-emerald-400 font-mono">Q {Number(salesSummary?.totalSold ?? event.totalSold ?? cumulativeSold ?? 0).toFixed(2)}</strong> ({totalTransactionsCount} transacciones)
            </span>
          </div>
          <button type="button" onClick={onClose} className="text-neutral-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 no-scrollbar text-xs">
          {/* ENCABEZADO DEL EVENTO Y RESUMEN CONTABLE */}
          <div data-testid="event-modal-financial-radar" className="p-4 sm:p-5 rounded-2xl bg-black border border-neutral-800 space-y-3.5 shadow-lg">
            <div className="flex items-start sm:items-center justify-between gap-3 border-b border-neutral-800 pb-3">
              <div className="min-w-0 flex-1">
                <h4 className="font-black text-sm sm:text-base text-white truncate">
                  {event.name}
                </h4>
                <p className="text-xs text-neutral-400 flex items-center gap-1.5 mt-0.5 truncate">
                  <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  <span className="truncate">{event.location || 'Ubicación no especificada'}</span>
                </p>
              </div>
              {onManageExpenses && (
                <button
                  type="button"
                  data-testid="modal-manage-expenses-btn"
                  onClick={() => onManageExpenses(event)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-neutral-200 text-black font-black text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm shrink-0"
                >
                  <Receipt className="w-3.5 h-3.5 shrink-0" />
                  <span>Gastos</span>
                </button>
              )}
            </div>

            {totalExpenses === 0 ? (
              <div className="p-3.5 rounded-xl bg-neutral-900/60 border border-dashed border-neutral-800 text-center space-y-2">
                <div className="flex items-center justify-center gap-1.5 text-neutral-200">
                  <AlertCircle className="w-4 h-4 text-neutral-400" />
                  <span className="text-[11px] font-bold">Sin gastos operativos registrados</span>
                </div>
                <p className="text-[11px] text-neutral-400 max-w-sm mx-auto">
                  Este stand no tiene gastos registrados todavía (arriendo, viáticos o transporte).
                </p>
                {onManageExpenses && (
                  <button
                    type="button"
                    onClick={() => onManageExpenses(event)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black font-black text-xs inline-flex items-center gap-1.5 transition-transform active:scale-95 cursor-pointer shadow-sm"
                  >
                    <Receipt className="w-3.5 h-3.5 shrink-0" />
                    <span>Registrar gastos del stand</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                  <div className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 flex flex-col justify-between">
                    <span className="text-[9px] text-neutral-400 block font-semibold uppercase">Venta Acumulada</span>
                    <span className="text-xs sm:text-sm font-black font-mono text-white my-0.5">Q {cumulativeSold.toFixed(2)}</span>
                    <span className="text-[9px] text-neutral-500 block font-mono">
                      {event.status === 'ACTIVO' || dailySold > 0 ? `Hoy: Q ${dailySold.toFixed(2)}` : `${totalTransactionsCount} ventas`}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 flex flex-col justify-between">
                    <span className="text-[9px] text-neutral-400 block font-semibold uppercase">Gastos Operativos</span>
                    <span className="text-xs sm:text-sm font-black font-mono text-red-400 my-0.5">Q {totalExpenses.toFixed(2)}</span>
                    <span className="text-[9px] text-neutral-500 block truncate" title={`Stand: Q${standRentCost} • Otros: Q${otherOperationalCost}`}>
                      Stand: Q{standRentCost.toFixed(0)} • Otros: Q{otherOperationalCost.toFixed(0)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 flex flex-col justify-between">
                    <span className="text-[9px] text-neutral-400 block font-semibold uppercase">Balance Pre-Prod</span>
                    <span className={`text-xs sm:text-sm font-black font-mono my-0.5 ${preProductionBalance >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {preProductionBalance >= 0 ? `+Q ${preProductionBalance.toFixed(2)}` : `-Q ${Math.abs(preProductionBalance).toFixed(2)}`}
                    </span>
                    <span className="text-[9px] text-neutral-500 block">Post-stand</span>
                  </div>
                  <div className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 flex flex-col justify-between">
                    <span className="text-[9px] text-neutral-400 block font-semibold uppercase">Peso Arriendo</span>
                    <span className={`text-xs sm:text-sm font-black font-mono my-0.5 ${isHealthyRentTarget ? 'text-emerald-400' : 'text-white'}`}>
                      {standRentCost > 0 ? `${standRentRatioPct}%` : 'N/A'}
                    </span>
                    <span className="text-[9px] text-neutral-500 block font-mono">Meta: Q {healthySalesTarget.toFixed(0)}</span>
                  </div>
                </div>

                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-neutral-400 font-medium">
                      Progreso Meta de Arriendo: <strong className="text-white font-mono">{healthyTargetProgress}%</strong>
                    </span>
                    <span className="text-neutral-400 font-mono">
                      {cumulativeSold >= healthySalesTarget ? (
                        <span className="text-emerald-400 font-bold flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> Stand en zona de alta rentabilidad
                        </span>
                      ) : (
                        <span>Faltan Q {Math.max(0, healthySalesTarget - cumulativeSold).toFixed(2)}</span>
                      )}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-neutral-900 overflow-hidden border border-neutral-800">
                    <div
                      className={`h-full transition-all duration-500 ${
                        isHealthyRentTarget
                          ? 'bg-emerald-400'
                          : preProductionBalance >= 0
                            ? 'bg-white'
                            : 'bg-red-400'
                      }`}
                      style={{ width: `${Math.min(100, healthyTargetProgress)}%` }}
                    />
                  </div>
                </div>

                {requiredDailyRunRate > 0 && (
                  <div className="p-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-[10px] text-neutral-300 flex items-center justify-between flex-wrap gap-1.5">
                    <span className="flex items-center gap-1 text-neutral-400">
                      <Clock className="w-3 h-3 text-neutral-400 shrink-0" />
                      <span>Duración: <strong className="text-white">{totalEventDays} día(s)</strong></span>
                    </span>
                    <span className="font-medium text-right">
                      Ritmo diario requerido: <strong className="text-white font-mono">Q {requiredDailyRunRate.toFixed(2)}/día</strong>{' '}
                      <span className="text-neutral-500">(~{requiredDailyMediumPosters} cuadros M/día)</span>
                    </span>
                  </div>
                )}
              </>
            )}

            {/* Resumen Autoritativo de Formas de Pago y Cierres de Caja */}
            <div className="p-3 rounded-xl bg-neutral-950 border border-neutral-800/90 flex flex-wrap items-center justify-between gap-2.5 text-[10px]">
              <div className="flex items-center gap-2 flex-wrap text-neutral-300">
                <span className="font-semibold text-neutral-400 uppercase tracking-wider">Recaudación:</span>
                <span className="flex items-center gap-1 bg-black/60 px-2 py-0.5 rounded border border-neutral-800 font-mono">
                  <Banknote className="w-3 h-3 text-emerald-400" /> Q {overallPaymentTotals.EFECTIVO.toFixed(2)}
                </span>
                <span className="flex items-center gap-1 bg-black/60 px-2 py-0.5 rounded border border-neutral-800 font-mono">
                  <CreditCard className="w-3 h-3 text-blue-400" /> Q {overallPaymentTotals.TARJETA.toFixed(2)}
                </span>
                <span className="flex items-center gap-1 bg-black/60 px-2 py-0.5 rounded border border-neutral-800 font-mono">
                  <Smartphone className="w-3 h-3 text-purple-400" /> Q {overallPaymentTotals.TRANSFERENCIA.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-1 text-neutral-400">
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                <span>
                  Cortes de caja: <strong className="text-white font-mono">{closingsSummary.total}</strong> ({closingsSummary.reconciled} conciliados{closingsSummary.autoMidnight > 0 ? `, ${closingsSummary.autoMidnight} auto` : ''})
                </span>
              </div>
            </div>
          </div>

          <div className="pt-1 flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-300">
              Movimientos por Jornada ({groupedDays.length} {groupedDays.length === 1 ? 'día' : 'días'})
            </h4>
            <span className="text-[10px] text-neutral-500 font-mono">
              {totalTransactionsCount} {totalTransactionsCount === 1 ? 'transacción' : 'transacciones'} registradas
            </span>
          </div>

          {isLoading ? (
            <div className="py-12 text-center flex flex-col items-center justify-center">
              <Loader2 className="w-6 h-6 text-white animate-spin mb-2" />
              <span className="text-neutral-400">Cargando ventas y movimientos...</span>
            </div>
          ) : groupedDays.length === 0 ? (
            <div className="p-8 text-center text-neutral-500">
              No hay ventas registradas todavía para este evento.
            </div>
          ) : (
            groupedDays.map((day, idx) => {
              const isDayExpanded = expandedDate === day.dateStr || (expandedDate === null && idx === 0);
              return (
                <EventDayCard
                  key={day.dateStr}
                  dayData={day}
                  isExpanded={isDayExpanded}
                  onToggleExpand={() => setExpandedDate(isDayExpanded ? 'NONE' : day.dateStr)}
                />
              );
            })
          )}
        </div>

        <div className="px-6 py-3.5 bg-[#181818] border-t border-neutral-800 flex justify-end">
          <button
            type="button" onClick={onClose}
            className="px-5 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black font-black text-xs cursor-pointer shadow-md transition-transform active:scale-95"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
