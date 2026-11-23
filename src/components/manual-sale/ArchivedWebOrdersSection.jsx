import React, { useState } from 'react';
import {
  Archive, ChevronDown, ChevronUp, RotateCcw, Trash2, User, Phone,
} from 'lucide-react';
import { formatWebOrderSourceLabel } from './hooks/useWebOrderImport';

export default function ArchivedWebOrdersSection({
  archivedOrders = [],
  archivedCount = 0,
  actingOrderId = null,
  onReviveOrder,
  onDeleteOrder,
  defaultOpen = false,
}) {
  const [isOpen, setIsOpen] = useState(Boolean(defaultOpen));
  const safeOrders = Array.isArray(archivedOrders) ? archivedOrders : [];
  const totalArchived = typeof archivedCount === 'number' && archivedCount >= safeOrders.length
    ? archivedCount
    : safeOrders.length;

  return (
    <div
      data-testid="archived-web-orders-section"
      className="pt-2 border-t border-neutral-800/80 space-y-2.5 text-xs"
    >
      <button
        type="button"
        data-testid="toggle-archived-web-orders-btn"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-neutral-950 hover:bg-neutral-900 border border-neutral-800 text-neutral-300 hover:text-white font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Archive className="w-4 h-4 text-neutral-400 shrink-0" />
          <span>Pedidos Archivados ({totalArchived})</span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-neutral-400 shrink-0">
          <span>{isOpen ? 'Ocultar' : 'Ver archivados'}</span>
          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {isOpen && (
        <div data-testid="archived-web-orders-list" className="space-y-2">
          {safeOrders.length === 0 ? (
            <div className="p-4 rounded-2xl bg-neutral-950/70 border border-dashed border-neutral-800 text-center text-neutral-400">
              No hay pedidos archivados en este momento.
            </div>
          ) : (
            safeOrders.map((order) => {
              const items = Array.isArray(order.items) ? order.items : [];
              const summaryText = items
                .map((it) => it.title || it.description)
                .filter(Boolean)
                .slice(0, 2)
                .join(' • ');

              return (
                <div
                  key={order.id}
                  data-testid="archived-web-order-card"
                  className="p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800/90 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-neutral-200 font-mono text-xs">
                        #{order.orderNumber}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-black border border-neutral-800 text-neutral-400 font-bold text-[10px] uppercase">
                        {formatWebOrderSourceLabel(order.orderSource)}
                      </span>
                    </div>
                    <span className="font-black text-neutral-200 whitespace-nowrap">
                      Q {Number(order.quotedTotal || 0).toFixed(2)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-neutral-400">
                    <span className="font-semibold text-neutral-200 flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      <span>{order.customerName || 'Cliente Web'}</span>
                    </span>
                    {order.customerPhone && (
                      <span className="font-mono flex items-center gap-1">
                        <Phone className="w-3 h-3 text-neutral-500 shrink-0" />
                        <span>{order.customerPhone}</span>
                      </span>
                    )}
                    {items.length > 0 && (
                      <span className="text-[11px] text-neutral-400 truncate max-w-full">
                        {items.length} diseño{items.length === 1 ? '' : 's'}
                        {summaryText ? `: ${summaryText}` : ''}
                      </span>
                    )}
                  </div>

                  <div className="pt-1 flex items-center justify-end gap-2 flex-wrap">
                    {typeof onDeleteOrder === 'function' && (
                      <button
                        type="button"
                        data-testid={`delete-archived-web-order-btn-${order.orderNumber}`}
                        disabled={actingOrderId === order.id}
                        onClick={() => onDeleteOrder(order)}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-black hover:bg-red-950/40 border border-neutral-800 text-neutral-300 hover:text-red-300 font-bold text-xs flex items-center justify-center gap-1.5 text-center transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Eliminar</span>
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`revive-web-order-btn-${order.orderNumber}`}
                      disabled={actingOrderId === order.id}
                      onClick={() => onReviveOrder?.(order)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black font-bold text-xs flex items-center justify-center gap-1.5 text-center transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>Revivir pedido</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
