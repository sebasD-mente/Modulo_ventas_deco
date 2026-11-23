import { useState, useEffect, useCallback, useMemo, useRef } from 'react';

export const WEB_ORDER_SOURCE_LABELS = {
  WEB_CART: 'Carrito Web',
  WEB_CUSTOM: 'Personalizado Web',
  WEB_QUICK_POSTER: 'Compra Rápida Web',
};

const WEB_STANDARD_SIZES = [
  { sizeId: 'MINI', nombre: 'Mini', precio: 25 },
  { sizeId: 'PEQUENO', nombre: 'Pequeño', precio: 35 },
  { sizeId: 'PORTADA_ALBUM', nombre: 'Portada de Álbum', precio: 55 },
  { sizeId: 'MEDIANO', nombre: 'Mediano', precio: 65 },
  { sizeId: 'GRANDE', nombre: 'Grande', precio: 125 },
  { sizeId: 'GIGANTE', nombre: 'Gigante', precio: 210 },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let webImportSeq = 0;

export function isValidUuid(val) {
  return typeof val === 'string' && UUID_RE.test(val.trim());
}

export function formatWebOrderSourceLabel(source) {
  return WEB_ORDER_SOURCE_LABELS[String(source || '').trim().toUpperCase()] || 'Pedido Web';
}

export function formatWebMaterialLabel(material) {
  const norm = String(material || 'MDF_5_5MM').trim().toUpperCase();
  if (norm === 'PVC_5MM' || norm === 'PVC') return 'PVC 5mm';
  if (norm === 'VINILO_SOLO' || norm === 'VINYL_ONLY' || norm === 'VINILO') return 'Vinilo Adhesivo';
  return 'Madera MDF 5.5mm';
}

export function mapWebOrderItemToCartItem(rawItem = {}, index = 0) {
  const widthCm = Number(rawItem.customWidth) || 0;
  const heightCm = Number(rawItem.customHeight) || 0;
  const hasCustomDims = widthCm > 0 && heightCm > 0;
  const material = String(rawItem.material || 'MDF_5_5MM').trim().toUpperCase();
  const isCustom = Boolean(
    rawItem.isCustom === true || String(rawItem.sizeMode || '').toLowerCase() === 'custom' ||
    hasCustomDims || material !== 'MDF_5_5MM'
  );
  const quantity = Math.max(1, Math.floor(Number(rawItem.quantity) || 1));
  const unitPrice = Math.max(0, Number((Number(rawItem.unitPrice) || 0).toFixed(2)));
  const subtotal = Number((unitPrice * quantity).toFixed(2));
  const productId = !isCustom && isValidUuid(rawItem.productId) ? rawItem.productId.trim() : null;
  const customDimensions = rawItem.customDimensions
    ? String(rawItem.customDimensions).trim()
    : (hasCustomDims ? `Especial: ${widthCm} x ${heightCm} cm (Corte Taller)` : null);
  const imageUrl = rawItem.imageUrl || rawItem.customImageUrl || rawItem.thumbUrl || null;
  const thumbUrl = rawItem.thumbUrl || rawItem.imageUrl || rawItem.customImageUrl || null;
  const selectedSizeId = isCustom ? 'CUSTOM' : String(rawItem.sizeId || 'MEDIANO').toUpperCase();
  const stdRef = WEB_STANDARD_SIZES.find((s) => s.sizeId === selectedSizeId);
  const needsFallbackArtUrl = isCustom || !productId || !stdRef || Math.abs(stdRef.precio - unitPrice) > 0.01;
  const customImageUrl = rawItem.customImageUrl || (needsFallbackArtUrl ? (imageUrl || thumbUrl) : null);
  const description = String(
    rawItem.description || rawItem.title ||
    (isCustom ? `Personalizado: Póster Web #${index + 1}` : `Póster Web #${index + 1}`)
  ).trim();
  const availableSizes = isCustom
    ? [{ sizeId: 'CUSTOM', nombre: customDimensions || rawItem.sizeLabel || 'Personalizado', precio: unitPrice }]
    : WEB_STANDARD_SIZES.map((s) => (s.sizeId === selectedSizeId ? { ...s, precio: unitPrice } : s));

  return {
    id: `web-item-${Date.now()}-${++webImportSeq}-${index}`,
    productId, posterId: rawItem.posterId || null, description, unitPrice, quantity, subtotal,
    isCustom, material: isCustom ? material : 'MDF_5_5MM', customDimensions,
    imageUrl, thumbUrl, customImageUrl, availableSizes, selectedSizeId,
  };
}

export function buildWebOrderCustomerDraft(order = {}, departments = []) {
  const rawPhone = String(order?.customerPhone || '').trim();
  const cleanDigits = rawPhone.replace(/[^0-9]/g, '');
  const lookupPhone = cleanDigits.length === 11 && cleanDigits.startsWith('502') ? cleanDigits.slice(3) : cleanDigits;
  const rawNotes = String(order?.customerNotes || '').trim();
  const noteMatch = rawNotes.match(/Cliente:\s*([^|]+?)(?:\s*\|\s*Entrega:\s*(.+))?$/i);
  const noteName = noteMatch?.[1]?.trim() && noteMatch[1].trim().toLowerCase() !== 'cliente web' ? noteMatch[1].trim() : '';
  const rawDeliv = noteMatch?.[2]?.trim() || '';
  const deptMatch = rawDeliv.match(/\(([^()]+)\)\s*$/);
  const noteAddr = (deptMatch ? rawDeliv.slice(0, deptMatch.index) : rawDeliv).trim();
  const rawName = String(order?.customerName || '').trim();
  const fullName = rawName && rawName.toLowerCase() !== 'cliente web' ? rawName : (noteName || rawName);
  const rawDept = String(order?.customerDepartment || deptMatch?.[1] || '').trim();
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const matchedDept = (Array.isArray(departments) && rawDept ? departments.find((d) => norm(d) === norm(rawDept)) : null) || (rawDept || 'Guatemala');
  const deliveryAddress = String(order?.customerAddress || '').trim() || (noteAddr.toLowerCase() !== 'por coordinar' ? noteAddr : '');
  return { fullName, phone: cleanDigits, lookupPhone, email: '', deliveryAddress, department: matchedDept, municipality: matchedDept, sourceChannel: 'OTRO', notes: rawNotes };
}

export function filterWebOrdersByQuery(orders = [], rawQuery = '') {
  if (!Array.isArray(orders)) return [];
  const q = String(rawQuery || '').trim().replace(/^#+/, '').toLowerCase();
  if (!q) return orders;
  return orders.filter((o) =>
    String(o?.orderNumber || '').toLowerCase().includes(q) ||
    String(o?.customerName || '').toLowerCase().includes(q) ||
    String(o?.customerPhone || '').toLowerCase().includes(q)
  );
}

export function useWebOrderImport({
  enabled, authFetch, cart, remoteForm, setSaleMode,
  incomingWebOrder = null, onIncomingWebOrderConsumed = null, onPendingCountChange = null, refreshKey = 0,
}) {
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [pendingOrders, setPendingOrders] = useState([]);
  const [archivedOrders, setArchivedOrders] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [archivedCount, setArchivedCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);
  const [isSyncingWeb, setIsSyncingWeb] = useState(false);
  const [actingOrderId, setActingOrderId] = useState(null);
  const [modalFeedback, setModalFeedback] = useState(null);
  const lastAutoSyncAtRef = useRef(0);
  const onPendingCountChangeRef = useRef(onPendingCountChange);
  onPendingCountChangeRef.current = onPendingCountChange;

  const fetchPendingOrders = useCallback(async () => {
    if (!enabled || typeof authFetch !== 'function') return;
    setIsLoadingOrders(true);
    try {
      const res = await authFetch('/api/sales/web-orders?status=ALL&limit=150');
      const json = await res.json();
      if (res.ok && json.success) {
        const all = Array.isArray(json.data) ? json.data : [];
        const pend = all.filter((o) => !o.status || o.status === 'PENDIENTE');
        const arch = all.filter((o) => o.status === 'DESCARTADO');
        const nextPendingCount = Number(json.counts?.pending ?? pend.length) || 0;
        const nextArchivedCount = Number(json.counts?.discarded ?? arch.length) || 0;
        setPendingOrders(pend); setArchivedOrders(arch);
        setPendingCount(nextPendingCount); setArchivedCount(nextArchivedCount);
        onPendingCountChangeRef.current?.(nextPendingCount);
      }
    } catch (err) {
      console.warn('[useWebOrderImport] Error consultando pedidos web:', err);
    } finally {
      setIsLoadingOrders(false);
    }
  }, [enabled, authFetch]);

  useEffect(() => { if (enabled) fetchPendingOrders(); }, [enabled, refreshKey, fetchPendingOrders]);

  useEffect(() => {
    if (!isImportModalOpen || !enabled || typeof authFetch !== 'function') return;
    setModalFeedback(null);
    fetchPendingOrders();
    if (Date.now() - lastAutoSyncAtRef.current > 20000) {
      lastAutoSyncAtRef.current = Date.now();
      authFetch('/api/sales/web-orders/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'ALL', limit: 200 }),
      }).then((r) => (r.ok ? fetchPendingOrders() : null)).catch(() => {});
    }
  }, [isImportModalOpen, enabled, authFetch, fetchPendingOrders]);

  const handleSyncFromWeb = useCallback(async () => {
    if (isSyncingWeb || typeof authFetch !== 'function') return;
    setIsSyncingWeb(true); setModalFeedback(null);
    try {
      lastAutoSyncAtRef.current = Date.now();
      const res = await authFetch('/api/sales/web-orders/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'ALL', limit: 200 }),
      });
      const json = await res.json().catch(() => ({}));
      setModalFeedback({
        text: json.message || (res.ok && json.synced ? 'Bandeja sincronizada con la Web.' : (json.error || 'No se pudo sincronizar con la Web.')),
        isError: !res.ok || json.synced === false,
      });
      await fetchPendingOrders();
    } catch {
      setModalFeedback({ text: 'Error de red al sincronizar con decovintage.online.', isError: true });
    } finally { setIsSyncingWeb(false); }
  }, [isSyncingWeb, authFetch, fetchPendingOrders]);

  const archiveWebOrder = useCallback(async (order) => {
    if (!order?.id || typeof authFetch !== 'function') return;
    setActingOrderId(order.id); setModalFeedback(null);
    try {
      const res = await authFetch(`/api/sales/web-orders/${order.id}/discard`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Archivado por vendedor desde Módulo de Ventas' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'No se pudo archivar el pedido web.');
      if (remoteForm.linkedWebOrder?.id === order.id) remoteForm.setLinkedWebOrder(null);
      setModalFeedback({ text: `Pedido #${order.orderNumber} archivado.`, isError: false });
      await fetchPendingOrders();
    } catch (err) {
      setModalFeedback({ text: err.message, isError: true });
    } finally { setActingOrderId(null); }
  }, [authFetch, remoteForm, fetchPendingOrders]);

  const reviveWebOrder = useCallback(async (order) => {
    if (!order?.id || typeof authFetch !== 'function') return;
    setActingOrderId(order.id); setModalFeedback(null);
    try {
      const res = await authFetch(`/api/sales/web-orders/${order.id}/restore`, { method: 'PATCH' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'No se pudo revivir el pedido web.');
      setModalFeedback({ text: `Pedido #${order.orderNumber} revivido y devuelto a pendientes.`, isError: false });
      await fetchPendingOrders();
    } catch (err) {
      setModalFeedback({ text: err.message, isError: true });
    } finally { setActingOrderId(null); }
  }, [authFetch, fetchPendingOrders]);

  const importOrderToForm = useCallback(async (order) => {
    if (!order) return;
    setSaleMode?.('REDES_PERSONALIZADO');
    const rawItems = Array.isArray(order.items) ? order.items : [];
    cart.setCartItems(rawItems.map((it, idx) => mapWebOrderItemToCartItem(it, idx)));
    cart.setDiscount(0); remoteForm.setEditionDescription(''); remoteForm.setEditionCost('');
    remoteForm.setSubmitError(null); remoteForm.setRemoteSaleNotes(order.customerNotes ? String(order.customerNotes).trim() : '');

    const draftCust = buildWebOrderCustomerDraft(order, remoteForm.departments);
    let matchedCrmCustomer = null;
    if (draftCust.lookupPhone && draftCust.lookupPhone.length >= 8 && typeof authFetch === 'function') {
      try {
        const res = await authFetch(`/api/customers?query=${encodeURIComponent(draftCust.lookupPhone)}`);
        const json = await res.json();
        if (res.ok && json.success) {
          const candidates = Array.isArray(json.data) ? json.data : (json.data?.customers || []);
          matchedCrmCustomer = candidates.find((c) => String(c.phone || '').replace(/[^0-9]/g, '').endsWith(draftCust.lookupPhone.slice(-8))) || null;
        }
      } catch { /* fallback to inline customer form */ }
    }

    const effectiveAddress = draftCust.deliveryAddress || matchedCrmCustomer?.deliveryAddress || '';
    if (matchedCrmCustomer && effectiveAddress.trim().length >= 5) {
      remoteForm.selectCustomer({
        ...matchedCrmCustomer, fullName: draftCust.fullName || matchedCrmCustomer.fullName,
        deliveryAddress: effectiveAddress, department: draftCust.department || matchedCrmCustomer.department || 'Guatemala',
        municipality: draftCust.municipality || matchedCrmCustomer.municipality || 'Guatemala',
      });
    } else {
      remoteForm.clearSelectedCustomer();
      remoteForm.setCustomerData({
        fullName: draftCust.fullName || matchedCrmCustomer?.fullName || '', phone: draftCust.phone || matchedCrmCustomer?.phone || '',
        email: matchedCrmCustomer?.email || '', deliveryAddress: effectiveAddress,
        department: draftCust.department || matchedCrmCustomer?.department || 'Guatemala',
        municipality: draftCust.municipality || matchedCrmCustomer?.municipality || 'Guatemala',
        sourceChannel: matchedCrmCustomer?.sourceChannel || 'OTRO', notes: draftCust.notes || matchedCrmCustomer?.notes || '',
      });
      remoteForm.setIsInlineCreation(true);
    }

    remoteForm.setLinkedWebOrder({
      id: order.id, orderNumber: order.orderNumber, orderSource: order.orderSource,
      customerName: order.customerName, quotedTotal: Number(order.quotedTotal || 0),
    });
    setIsImportModalOpen(false);
  }, [authFetch, cart, remoteForm, setSaleMode]);

  useEffect(() => {
    if (!incomingWebOrder) return;
    importOrderToForm(incomingWebOrder);
    onIncomingWebOrderConsumed?.();
  }, [incomingWebOrder, importOrderToForm, onIncomingWebOrderConsumed]);

  const unlinkWebOrder = useCallback(() => {
    remoteForm.setLinkedWebOrder(null); cart.clearCart(); remoteForm.clearSelectedCustomer();
    remoteForm.setIsInlineCreation(false); remoteForm.setRemoteSaleNotes(''); remoteForm.setSubmitError(null);
  }, [cart, remoteForm]);

  const filteredOrders = useMemo(() => filterWebOrdersByQuery(pendingOrders, searchQuery), [pendingOrders, searchQuery]);
  const filteredArchived = useMemo(() => filterWebOrdersByQuery(archivedOrders, searchQuery), [archivedOrders, searchQuery]);

  return {
    isImportModalOpen, setIsImportModalOpen, pendingOrders: filteredOrders, archivedOrders: filteredArchived,
    pendingCount, archivedCount, searchQuery, setSearchQuery, isLoadingOrders, isSyncingWeb, actingOrderId,
    modalFeedback, fetchPendingOrders, handleSyncFromWeb, importOrderToForm, archiveWebOrder, reviveWebOrder, unlinkWebOrder,
  };
}

export default useWebOrderImport;