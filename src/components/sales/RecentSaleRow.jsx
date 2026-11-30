import React from 'react';
import { Clock, Edit, CreditCard, Smartphone, Banknote, Image as ImageIcon, AlertTriangle } from 'lucide-react';
import { resolveStandSaleDisplay, canUserEditStandSale } from '../../utils/counterSalesFilter.js';

function isSaleFromToday(dateStr) {
  if (!dateStr) return false;
  const fmt = (dt) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date(dt));
  return fmt(dateStr) === fmt(new Date());
}

function isSaleEditableInOpenShift(sale, standEventId = null) {
  if (typeof sale?.isEditableInOpenShift === 'boolean') {
    return sale.isEditableInOpenShift;
  }
  if (standEventId && sale?.eventId === standEventId) {
    return true;
  }
  return isSaleFromToday(sale?.createdAt);
}

function formatSaleTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const fmt = (dt) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(dt);
  const isToday = fmt(d) === fmt(new Date());
  const timeStr = d.toLocaleTimeString('es-GT', { timeZone: 'America/Guatemala', hour: '2-digit', minute: '2-digit' });
  if (isToday) return timeStr;
  const dayStr = d.toLocaleDateString('es-GT', { timeZone: 'America/Guatemala', day: 'numeric', month: 'short' });
  return `${dayStr}, ${timeStr}`;
}

function getPaymentMethodInfo(method) {
  if (method === 'TARJETA') return { label: 'Tarjeta', icon: CreditCard, colorClass: 'bg-blue-500/10 border-blue-500/30 text-blue-400' };
  if (method === 'TRANSFERENCIA') return { label: 'Transferencia', icon: Smartphone, colorClass: 'bg-purple-500/10 border-purple-500/30 text-purple-400' };
  return { label: 'Efectivo', icon: Banknote, colorClass: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' };
}

function renderPaymentBadges(sale, hasBalance, overridePayments = null, isStandBalanceCollection = false) {
  if (sale.paymentStatus === 'PENDIENTE_PAGO' && !isStandBalanceCollection) {
    return (
      <span className="px-2 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-400 font-bold text-[10px] flex items-center gap-1">
        <AlertTriangle className="w-3 h-3 text-rose-400" />
        <span>⚠️ Pendiente de Pago (Q {Number(sale.totalAmount).toFixed(2)})</span>
      </span>
    );
  }

  const payments = Array.isArray(overridePayments) ? overridePayments : (sale.payments || []);
  if (payments.length > 1 || hasBalance || isStandBalanceCollection) {
    if (payments.length === 0) {
      const info = getPaymentMethodInfo('EFECTIVO');
      const Icon = info.icon;
      return (
        <span className={`px-2 py-0.5 rounded-full border font-bold text-[10px] flex items-center gap-1 ${info.colorClass}`}>
          <Icon className="w-3 h-3" />
          <span>{info.label}</span>
        </span>
      );
    }

    return payments.map((p, idx) => {
      const info = getPaymentMethodInfo(p.method);
      const Icon = info.icon;
      let tag = hasBalance ? ' (Abono)' : '';
      if (!hasBalance && isStandBalanceCollection) tag = ' (Saldo)';
      return (
        <span
          key={p.id || idx}
          className={`px-2 py-0.5 rounded-full border font-bold text-[10px] flex items-center gap-1 ${info.colorClass}`}
        >
          <Icon className="w-3 h-3" />
          <span>{info.label}{tag}: Q {Number(p.amount).toFixed(2)}</span>
        </span>
      );
    });
  }

  const info = getPaymentMethodInfo(payments[0]?.method);
  const Icon = info.icon;
  return (
    <span className={`px-2 py-0.5 rounded-full border font-bold text-[10px] flex items-center gap-1 ${info.colorClass}`}>
      <Icon className="w-3 h-3" />
      <span>{info.label}</span>
    </span>
  );
}

export default function RecentSaleRow({ sale, standEventId = null, currentUser = null, isSuperAdmin = false, onEdit, onBalancePayment, onShareWhatsApp }) {
  const { hasBalance, isStandBalanceCollection, displayedAmount, previousDepositAmount, displayedPayments, displayedTimestamp } = resolveStandSaleDisplay(sale, standEventId);
  const isOpenShift = isSaleEditableInOpenShift(sale, standEventId);
  const canEditSale = isOpenShift && canUserEditStandSale(sale, { user: currentUser, isSuperAdmin });

  return (
    <div className="p-3.5 rounded-2xl bg-black border border-neutral-800 hover:border-neutral-700 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
      <div className="space-y-1.5 flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono font-black text-amber-400 text-xs">{sale.saleNumber}</span>
          <span className="text-slate-500 flex items-center gap-1 text-[11px]">
            <Clock className="w-3 h-3 text-slate-500" />
            {formatSaleTime(displayedTimestamp)}
          </span>
          {renderPaymentBadges(sale, hasBalance, displayedPayments, isStandBalanceCollection)}
          {sale.seller?.fullName && (
            <span className="text-[10px] text-neutral-300 bg-neutral-900 border border-neutral-800 px-2 py-0.5 rounded font-semibold truncate max-w-[140px]" title={`Vendido por ${sale.seller.fullName}`}>
              Vendedor: {sale.seller.fullName}
            </span>
          )}
          {sale.orderType === 'REDES_PERSONALIZADO' && (
            <span className="px-2 py-0.5 rounded-full bg-purple-500/10 border border-purple-500/30 text-purple-400 font-bold text-[10px] flex items-center gap-1">
              📱 Redes
            </span>
          )}
          {isStandBalanceCollection && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-bold text-[10px] flex items-center gap-1">
              ✅ Saldo cobrado
            </span>
          )}
          {sale.isPostClosingRollover && (
            <span className="px-2 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300 font-bold text-[10px] flex items-center gap-1" title="Registrada después del cierre de caja; se contabiliza en la jornada siguiente">
              ↪ Jornada siguiente
            </span>
          )}
          {hasBalance && sale.paymentStatus !== 'PENDIENTE_PAGO' && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 font-bold text-[10px] flex items-center gap-1">
              ⏳ Saldo: Q {Number(sale.balanceDue).toFixed(2)}
            </span>
          )}
          {(sale.customer?.fullName || sale.customerName) && (
            <span className="text-[10px] text-neutral-300 bg-neutral-900 border border-neutral-800 px-2 py-0.5 rounded font-semibold truncate max-w-[150px]">
              👤 {sale.customer?.fullName || sale.customerName}
            </span>
          )}
          {sale.notes && (
            <span className="text-[10px] text-slate-400 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded italic truncate max-w-[200px]">
              Nota: {sale.notes}
            </span>
          )}
        </div>
        <div className="text-[11px] text-slate-300 space-y-1 pt-0.5">
          {(sale.items || []).map((it, idx) => {
            const img = it.customImageUrl || it.product?.imageUrl || it.imageUrl || it.thumbUrl;
            const rawDesc = it.description || it.product?.name || 'Póster';
            const cleanDesc = String(rawDesc).replace(/\bundefined\b/gi, '').replace(/\s{2,}/g, ' ').trim() || 'Póster';
            return (
              <div key={idx} className="flex items-center justify-between gap-2 text-slate-300">
                <div className="flex items-center gap-2 min-w-0">
                  {img ? (
                    <img src={img} alt={cleanDesc} className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg object-cover bg-neutral-900 border border-neutral-800 shrink-0" />
                  ) : (
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-neutral-900 border border-neutral-800 shrink-0 flex items-center justify-center text-neutral-600">
                      <ImageIcon className="w-4 h-4" />
                    </div>
                  )}
                  <span className="truncate">{it.quantity}x {cleanDesc}</span>
                </div>
                <span className="font-mono text-slate-400 shrink-0">Q {Number(it.subtotal).toFixed(2)}</span>
              </div>
            );
          })}
          {Number(sale.shippingCost || 0) > 0 && (
            <div className="flex items-center justify-between gap-2 text-slate-300 pt-1 border-t border-slate-800/40">
              <span className="text-slate-400">🚚 Envío ({sale.deliveryMethod || 'Mensajería'}):</span>
              <span className="font-mono text-slate-400 shrink-0">Q {Number(sale.shippingCost).toFixed(2)}</span>
            </div>
          )}
          {Number(sale.discount || 0) > 0 && (
            <div className="flex items-center justify-between gap-2 text-amber-400/90 pt-0.5">
              <span>🏷️ Descuento aplicado:</span>
              <span className="font-mono shrink-0">-Q {Number(sale.discount).toFixed(2)}</span>
            </div>
          )}
          {isStandBalanceCollection && previousDepositAmount > 0 && (
            <div className="flex items-center justify-between gap-2 text-cyan-400/90 pt-1 border-t border-slate-800/40">
              <span>💳 Anticipo previo (Redes):</span>
              <span className="font-mono shrink-0">-Q {previousDepositAmount.toFixed(2)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-800/60 shrink-0 flex-wrap">
        <div className="text-left sm:text-right mr-1">
          <span className="text-[10px] text-slate-500 block sm:inline mr-1">
            {isStandBalanceCollection ? 'Saldo cobrado:' : 'Total:'}
          </span>
          <span className="font-mono font-black text-emerald-400 text-sm whitespace-nowrap">
            Q {displayedAmount.toFixed(2)}
          </span>
        </div>

        {/* Botón Cobrar Saldo / Registrar Anticipo */}
        {hasBalance && onBalancePayment && (
          sale.paymentStatus === 'PENDIENTE_PAGO' ? (
            <button
              type="button"
              onClick={() => onBalancePayment(sale)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:border-amber-500/60 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95"
              title="Registrar anticipo de orden pendiente"
            >
              <Banknote className="w-4 h-4 text-amber-400" />
              <span>💵 Registrar Anticipo</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onBalancePayment(sale)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:border-emerald-500/50 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95"
              title="Cobrar saldo pendiente de entrega"
            >
              <Banknote className="w-4 h-4" />
              <span>Cobrar Saldo</span>
            </button>
          )
        )}

        {/* Botón Compartir WhatsApp */}
        {onShareWhatsApp && (
          <button
            type="button"
            onClick={() => onShareWhatsApp(sale)}
            className="min-h-[44px] min-w-[44px] p-2 rounded-xl bg-green-500/10 hover:bg-green-500/20 text-green-400 border border-green-500/30 font-bold text-xs flex items-center justify-center transition-all cursor-pointer shadow-sm"
            title="Compartir comprobante por WhatsApp"
          >
            <Smartphone className="w-4 h-4" />
          </button>
        )}

        {isStandBalanceCollection ? (
          <span className="min-h-[44px] px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[11px] font-semibold flex items-center select-none" title="Saldo liquidado en mostrador">
            Liquidada
          </span>
        ) : canEditSale ? (
          <button
            type="button"
            onClick={() => onEdit(sale)}
            className="min-h-[44px] px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 hover:border-amber-500/50 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
            title="Editar venta de la jornada actual"
          >
            <Edit className="w-3.5 h-3.5" />
            <span>Editar</span>
          </button>
        ) : isOpenShift ? (
          <span className="min-h-[44px] px-2.5 py-1 rounded-xl bg-neutral-900 text-neutral-400 border border-neutral-800 text-[11px] font-semibold flex items-center select-none" title="Venta registrada por otro vendedor del stand">
            Solo lectura
          </span>
        ) : (
          <span className="min-h-[44px] px-2.5 py-1 rounded-xl bg-neutral-900 text-neutral-500 border border-neutral-800 text-[11px] font-semibold flex items-center select-none" title="Las ventas de jornadas cerradas están archivadas y son inmutables">
            Cerrada
          </span>
        )}
      </div>
    </div>
  );
}
