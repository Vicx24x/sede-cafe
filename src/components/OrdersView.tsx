import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import {
  fetchOrderItemsAndLogs,
  transitionOrderStatus,
} from '../services/sedeCafeService';
import {
  formatNumber,
  formatTimestamp,
  Order,
  OrderAuditLog,
  OrderItem,
  OrderStatus,
  Product,
  SCHEMA_LIMITS,
} from '../types/sedeCafe';

interface OrdersViewProps {
  orders: Order[];
  products: Product[];
  lowStockCount: number;
  loading: boolean;
  canManage: boolean;
  actorUid: string;
  actorName: string;
  onSelectOrder: (order: Order) => void;
  onNewOrderClick?: () => void;
  onGoToLowStock?: () => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
  externalStatusFilter?: 'Todos' | OrderStatus;
  onStatusFilterChange?: (filter: 'Todos' | OrderStatus) => void;
}

interface OrderDetailsCache {
  items: OrderItem[];
  logs: OrderAuditLog[];
  loading: boolean;
}

const STATUS_DOT_COLOR: Record<OrderStatus, string> = {
  Pendiente: 'bg-amber-500',
  'En proceso': 'bg-sky-500',
  Atendido: 'bg-emerald-500',
  Rechazado: 'bg-rose-500',
};

const SECTION_TITLE: Record<'Todos' | OrderStatus, string> = {
  Pendiente: 'Pedidos pendientes',
  'En proceso': 'Pedidos en proceso',
  Atendido: 'Pedidos atendidos',
  Rechazado: 'Pedidos rechazados',
  Todos: 'Todos los pedidos',
};

const REJECT_PRESETS = [
  'Existencia insuficiente en almacén para atender la solicitud',
  'Solicitud duplicada o reemplazada por otro folio',
];

export function OrdersView({
  orders,
  products,
  lowStockCount,
  loading,
  canManage,
  actorUid,
  actorName,
  onSelectOrder,
  onNewOrderClick,
  onGoToLowStock,
  onNotify,
  externalStatusFilter,
  onStatusFilterChange,
}: OrdersViewProps) {
  const [internalStatusFilter, setInternalStatusFilter] = useState<'Todos' | OrderStatus>(
    canManage ? 'Pendiente' : 'Todos'
  );
  const statusFilter = externalStatusFilter ?? internalStatusFilter;
  const setStatusFilter = (next: 'Todos' | OrderStatus) => {
    setInternalStatusFilter(next);
    onStatusFilterChange?.(next);
  };

  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [detailsCache, setDetailsCache] = useState<Record<string, OrderDetailsCache>>({});
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  // Modals for Attend & Reject
  const [attendTarget, setAttendTarget] = useState<Order | null>(null);
  const [attendItems, setAttendItems] = useState<OrderItem[]>([]);
  const [loadingAttendItems, setLoadingAttendItems] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [submittingModal, setSubmittingModal] = useState(false);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const counts = useMemo(() => {
    const map: Record<'Todos' | OrderStatus, number> = {
      Todos: orders.length,
      Pendiente: 0,
      'En proceso': 0,
      Atendido: 0,
      Rechazado: 0,
    };
    orders.forEach((o) => {
      map[o.status] = (map[o.status] || 0) + 1;
    });
    return map;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => (statusFilter === 'Todos' ? true : o.status === statusFilter));
  }, [orders, statusFilter]);

  const loadOrderDetails = useCallback(
    async (order: Order) => {
      setDetailsCache((prev) => ({
        ...prev,
        [order.id]: {
          items: prev[order.id]?.items || [],
          logs: prev[order.id]?.logs || [],
          loading: true,
        },
      }));
      try {
        const res = await fetchOrderItemsAndLogs(order.id, order.requesterUid, canManage);
        setDetailsCache((prev) => ({
          ...prev,
          [order.id]: { items: res.items, logs: res.logs, loading: false },
        }));
      } catch {
        setDetailsCache((prev) => ({
          ...prev,
          [order.id]: {
            items: prev[order.id]?.items || [],
            logs: prev[order.id]?.logs || [],
            loading: false,
          },
        }));
      }
    },
    [canManage]
  );

  // Refresh expanded order details whenever the order's status/updatedAt changes
  useEffect(() => {
    if (!expandedOrderId) return;
    const ord = orders.find((o) => o.id === expandedOrderId);
    if (ord) {
      loadOrderDetails(ord);
    }
  }, [expandedOrderId, orders, loadOrderDetails]);

  const toggleExpand = (order: Order) => {
    if (expandedOrderId === order.id) {
      setExpandedOrderId(null);
      return;
    }
    setExpandedOrderId(order.id);
    loadOrderDetails(order);
  };

  const handleRecepcionar = async (order: Order) => {
    setBusyOrderId(order.id);
    try {
      await transitionOrderStatus({
        order,
        toStatus: 'En proceso',
        reason: 'Pedido recepcionado en almacén, preparando surtido',
        actorUid,
        actorName,
      });
      onNotify(`${order.folio} pasado a En proceso.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'No se pudo recepcionar el pedido.',
        'error'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const openAttendModal = async (order: Order) => {
    setAttendTarget(order);
    const cached = detailsCache[order.id]?.items;
    if (cached && cached.length > 0) {
      setAttendItems(cached);
      setLoadingAttendItems(false);
      return;
    }
    setAttendItems(
      order.itemsPreview.map((p, idx) => ({
        id: `${order.id}_prev_${idx}`,
        orderId: order.id,
        requesterUid: order.requesterUid,
        productId: p.productId,
        sku: p.sku,
        productName: p.productName,
        unit: p.unit,
        quantity: p.quantity,
      }))
    );
    setLoadingAttendItems(true);
    try {
      const res = await fetchOrderItemsAndLogs(order.id, order.requesterUid, canManage);
      if (res.items.length > 0) {
        setAttendItems(res.items);
      }
    } catch {
      // fallback to itemsPreview already set
    } finally {
      setLoadingAttendItems(false);
    }
  };

  const attendShortages = useMemo(() => {
    return attendItems.filter((item) => {
      if (item.productId.startsWith('custom_')) return false;
      const prod = productById.get(item.productId);
      return !prod || prod.stock < item.quantity;
    });
  }, [attendItems, productById]);

  const handleConfirmAttend = async () => {
    if (!attendTarget) return;
    setSubmittingModal(true);
    try {
      await transitionOrderStatus({
        order: attendTarget,
        toStatus: 'Atendido',
        reason: 'Surtido completo entregado al área solicitante',
        actorUid,
        actorName,
      });
      onNotify(`Pedido ${attendTarget.folio} atendido y stock descontado.`);
      setAttendTarget(null);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'No se pudo marcar como atendido.',
        'error'
      );
    } finally {
      setSubmittingModal(false);
    }
  };

  const openRejectModal = (order: Order) => {
    setRejectTarget(order);
    setRejectReason('');
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const clean = rejectReason.trim();
    if (clean.length < SCHEMA_LIMITS.REASON_MIN) {
      onNotify('Escribe el motivo del rechazo (mínimo 3 caracteres).', 'error');
      return;
    }
    setSubmittingModal(true);
    try {
      await transitionOrderStatus({
        order: rejectTarget,
        toStatus: 'Rechazado',
        reason: clean,
        actorUid,
        actorName,
      });
      onNotify(`Pedido ${rejectTarget.folio} rechazado.`);
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'No se pudo rechazar el pedido.',
        'error'
      );
    } finally {
      setSubmittingModal(false);
    }
  };

  const statusTabs: { status: OrderStatus; label: string; count: number }[] = [
    { status: 'Pendiente', label: 'Pendiente', count: counts.Pendiente },
    { status: 'En proceso', label: 'En proceso', count: counts['En proceso'] },
    { status: 'Atendido', label: 'Atendido', count: counts.Atendido },
    { status: 'Rechazado', label: 'Rechazado', count: counts.Rechazado },
  ];

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#0A0A0A]">
          Pedidos internos
        </h1>
        <p className="text-sm text-neutral-500">
          Recibe las solicitudes de las sucursales, prepáralas y márcalas como atendidas.
        </p>
      </div>

      {/* 5-Segment Unified Status & Low Stock KPI Strip */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200">
        {statusTabs.map((tab) => {
          const isActive = statusFilter === tab.status;
          return (
            <button
              key={tab.status}
              type="button"
              onClick={() => setStatusFilter(isActive ? 'Todos' : tab.status)}
              className={`px-5 py-4 text-left transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#0A0A0A] text-white'
                  : 'bg-white text-[#0A0A0A] hover:bg-neutral-50'
              }`}
            >
              <p className="font-display text-2xl font-bold tabular-nums leading-tight">
                {formatNumber(tab.count)}
              </p>
              <div className="mt-1.5 flex items-center gap-2 text-xs">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT_COLOR[tab.status]}`}
                  aria-hidden="true"
                />
                <span className={isActive ? 'text-neutral-200 font-medium' : 'text-neutral-500'}>
                  {tab.label}
                </span>
              </div>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onGoToLowStock?.()}
          className="col-span-2 sm:col-span-1 px-5 py-4 text-left bg-white hover:bg-neutral-50 transition-colors cursor-pointer"
        >
          <p
            className={`font-display text-2xl font-bold tabular-nums leading-tight ${
              lowStockCount > 0 ? 'text-rose-600' : 'text-[#0A0A0A]'
            }`}
          >
            {formatNumber(lowStockCount)}
          </p>
          <p className="mt-1.5 text-xs text-neutral-500 whitespace-nowrap">
            Productos con stock bajo
          </p>
        </button>
      </div>

      {/* Orders Table Card */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between gap-4">
          <h2 className="font-display text-sm font-semibold text-[#0A0A0A]">
            {SECTION_TITLE[statusFilter]}
          </h2>
          {statusFilter !== 'Todos' ? (
            <button
              type="button"
              onClick={() => setStatusFilter('Todos')}
              className="text-xs font-medium text-neutral-600 hover:text-[#0A0A0A] transition-colors cursor-pointer whitespace-nowrap"
            >
              Ver todos
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStatusFilter('Pendiente')}
              className="text-xs font-medium text-neutral-600 hover:text-[#0A0A0A] transition-colors cursor-pointer whitespace-nowrap"
            >
              Ver pendientes
            </button>
          )}
        </div>

        {loading ? (
          <div className="divide-y divide-neutral-100">
            {[1, 2, 3].map((i) => (
              <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="h-4 w-32 bg-neutral-100 rounded animate-pulse" />
                <div className="h-4 w-48 bg-neutral-100 rounded animate-pulse" />
                <div className="h-4 w-24 bg-neutral-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="mx-auto w-10 h-10 rounded-lg bg-neutral-100 flex items-center justify-center text-neutral-500">
              <ClipboardList className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="font-display text-sm font-semibold text-[#0A0A0A]">
                {orders.length === 0
                  ? 'No hay solicitudes internas registradas todavía'
                  : `No hay pedidos en estado "${statusFilter}"`}
              </h3>
              <p className="text-xs text-neutral-500">
                {orders.length === 0
                  ? 'Cuando una sucursal envíe una solicitud, aparecerá aquí para su recepción y surtido.'
                  : 'Selecciona otra tarjeta arriba o haz clic en "Ver todos" para ver el historial completo.'}
              </p>
            </div>
            {!canManage && orders.length === 0 && onNewOrderClick && (
              <button
                type="button"
                onClick={onNewOrderClick}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#141416] rounded-lg hover:bg-[#27272A] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Crear primera solicitud</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-100 text-xs font-medium text-neutral-400">
                  <th className="py-3 pl-5 pr-2 w-9" aria-label="Expandir" />
                  <th className="py-3 px-3 whitespace-nowrap">Pedido</th>
                  <th className="py-3 px-3 whitespace-nowrap">Solicitante</th>
                  <th className="py-3 px-3 whitespace-nowrap">Fecha</th>
                  <th className="py-3 px-3 whitespace-nowrap">Estado</th>
                  <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-sm">
                {filteredOrders.map((order) => {
                  const isExpanded = expandedOrderId === order.id;
                  const cached = detailsCache[order.id];
                  const detailItems: OrderItem[] =
                    cached && cached.items.length > 0
                      ? cached.items
                      : order.itemsPreview.map((p, idx) => ({
                          id: `${order.id}_prev_${idx}`,
                          orderId: order.id,
                          requesterUid: order.requesterUid,
                          productId: p.productId,
                          sku: p.sku,
                          productName: p.productName,
                          unit: p.unit,
                          quantity: p.quantity,
                        }));
                  const detailLogs = cached?.logs || [];

                  return (
                    <Fragment key={order.id}>
                      <tr
                        onClick={() => toggleExpand(order)}
                        className="hover:bg-neutral-50/70 transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 pl-5 pr-2 text-neutral-400">
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="w-4 h-4" aria-hidden="true" />
                          )}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-semibold text-[#0A0A0A] tabular-nums">
                            {order.folio}
                          </div>
                          <div className="text-xs text-neutral-500 tabular-nums">
                            {order.itemCount} {order.itemCount === 1 ? 'producto' : 'productos'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-medium text-[#0A0A0A]">{order.requesterName}</div>
                          <div className="text-xs text-neutral-500">{order.requesterArea}</div>
                        </td>
                        <td className="py-3.5 px-3 text-xs text-neutral-500 tabular-nums whitespace-nowrap">
                          {formatTimestamp(order.createdAt)}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-neutral-200 bg-white text-xs font-medium text-neutral-700">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT_COLOR[order.status]}`}
                              aria-hidden="true"
                            />
                            <span>{order.status}</span>
                          </span>
                        </td>
                        <td
                          className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canManage && order.status === 'Pendiente' && (
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() => handleRecepcionar(order)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0A0A0A] bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                <Settings className="w-3.5 h-3.5 text-neutral-500" aria-hidden="true" />
                                <span>
                                  {busyOrderId === order.id ? 'Procesando...' : 'Recepcionar'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openRejectModal(order)}
                                className="text-xs font-medium text-rose-600 hover:text-rose-700 px-1.5 py-1.5 cursor-pointer whitespace-nowrap"
                              >
                                Rechazar
                              </button>
                            </div>
                          )}

                          {canManage && order.status === 'En proceso' && (
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => openAttendModal(order)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#141416] hover:bg-[#27272A] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Marcar atendido</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openRejectModal(order)}
                                className="text-xs font-medium text-rose-600 hover:text-rose-700 px-1.5 py-1.5 cursor-pointer whitespace-nowrap"
                              >
                                Rechazar
                              </button>
                            </div>
                          )}

                          {(order.status === 'Atendido' || order.status === 'Rechazado' || !canManage) && (
                            <button
                              type="button"
                              onClick={() => onSelectOrder(order)}
                              className="text-xs font-medium text-neutral-600 hover:text-[#0A0A0A] cursor-pointer whitespace-nowrap"
                            >
                              Ver bitácora
                            </button>
                          )}
                        </td>
                      </tr>

                      {/* Expanded Inline Accordion Detail */}
                      {isExpanded && (
                        <tr key={`${order.id}_expanded`} className="bg-neutral-50/50">
                          <td colSpan={6} className="px-5 py-5 border-t border-neutral-100">
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                              {/* Left: Productos solicitados */}
                              <div className="lg:col-span-7 space-y-3">
                                <h3 className="text-xs font-semibold text-[#0A0A0A]">
                                  Productos solicitados
                                </h3>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-left border-collapse">
                                    <thead>
                                      <tr className="border-b border-neutral-200 text-xs text-neutral-400">
                                        <th className="py-1.5 pr-4 font-medium">Producto</th>
                                        <th className="py-1.5 px-3 text-right font-medium">
                                          Solicitado
                                        </th>
                                        <th className="py-1.5 pl-3 text-right font-medium">
                                          En almacén
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-neutral-100 text-xs">
                                      {detailItems.map((item) => {
                                        const isCustom = item.productId.startsWith('custom_');
                                        const prod = isCustom
                                          ? undefined
                                          : productById.get(item.productId);
                                        const low =
                                          !isCustom &&
                                          order.status !== 'Atendido' &&
                                          order.status !== 'Rechazado' &&
                                          (!prod || prod.stock < item.quantity);

                                        return (
                                          <tr key={item.id}>
                                            <td className="py-2 pr-4 font-medium text-[#0A0A0A]">
                                              {item.productName}
                                            </td>
                                            <td className="py-2 px-3 text-right font-semibold text-[#0A0A0A] tabular-nums whitespace-nowrap">
                                              {formatNumber(item.quantity)} {item.unit}
                                            </td>
                                            <td
                                              className={`py-2 pl-3 text-right tabular-nums whitespace-nowrap ${
                                                low ? 'text-rose-600 font-medium' : 'text-neutral-500'
                                              }`}
                                            >
                                              {isCustom
                                                ? 'Solicitud libre'
                                                : prod
                                                ? `${formatNumber(prod.stock)} ${prod.unit}`
                                                : 'No disponible'}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>

                                {order.notes && (
                                  <div className="bg-white border border-neutral-200 rounded-lg px-3.5 py-2.5 text-xs text-neutral-600">
                                    <span className="font-medium text-neutral-700">
                                      Nota del solicitante:{' '}
                                    </span>
                                    {order.notes}
                                  </div>
                                )}
                              </div>

                              {/* Right: Seguimiento */}
                              <div className="lg:col-span-5 space-y-3">
                                <h3 className="text-xs font-semibold text-[#0A0A0A]">
                                  Seguimiento
                                </h3>
                                {cached?.loading ? (
                                  <div className="space-y-2">
                                    <div className="h-4 w-40 bg-neutral-200/60 rounded animate-pulse" />
                                    <div className="h-3 w-56 bg-neutral-200/60 rounded animate-pulse" />
                                  </div>
                                ) : detailLogs.length === 0 ? (
                                  <div className="flex items-start gap-2.5 text-xs">
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${STATUS_DOT_COLOR[order.status]}`}
                                      aria-hidden="true"
                                    />
                                    <div className="space-y-0.5">
                                      <p className="font-semibold text-[#0A0A0A]">{order.status}</p>
                                      <p className="text-neutral-400 tabular-nums">
                                        {formatTimestamp(order.updatedAt || order.createdAt)}
                                      </p>
                                      <p className="text-neutral-600">{order.statusReason}</p>
                                      <p className="text-neutral-400">Por {order.requesterName}</p>
                                    </div>
                                  </div>
                                ) : (
                                  <ol className="space-y-3">
                                    {detailLogs.map((entry) => (
                                      <li
                                        key={entry.id}
                                        className="flex items-start gap-2.5 text-xs"
                                      >
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${STATUS_DOT_COLOR[entry.toStatus]}`}
                                          aria-hidden="true"
                                        />
                                        <div className="space-y-0.5 min-w-0">
                                          <p className="font-semibold text-[#0A0A0A]">
                                            {entry.toStatus}
                                          </p>
                                          <p className="text-neutral-400 tabular-nums">
                                            {formatTimestamp(entry.createdAt)}
                                          </p>
                                          <p className="text-neutral-600">{entry.reason}</p>
                                          <p className="text-neutral-400">
                                            Por {entry.changedByName}
                                          </p>
                                        </div>
                                      </li>
                                    ))}
                                  </ol>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Centered Confirmation Modal: Marcar como atendido */}
      {attendTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="attend-modal-title"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-neutral-200 shadow-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <h2
                id="attend-modal-title"
                className="font-display text-base font-bold text-[#0A0A0A]"
              >
                Marcar {attendTarget.folio} como atendido
              </h2>
              <button
                type="button"
                onClick={() => setAttendTarget(null)}
                aria-label="Cerrar ventana"
                className="p-1 text-neutral-400 hover:text-[#0A0A0A] rounded-md transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-neutral-500">
                Al confirmar, se descuenta del inventario lo siguiente:
              </p>

              {loadingAttendItems ? (
                <div className="h-16 bg-neutral-100 rounded-xl animate-pulse" />
              ) : (
                <ul className="border border-neutral-200 rounded-xl divide-y divide-neutral-100">
                  {attendItems.map((item) => {
                    const isCustom = item.productId.startsWith('custom_');
                    const prod = isCustom ? undefined : productById.get(item.productId);
                    const insufficient = !isCustom && (!prod || prod.stock < item.quantity);

                    return (
                      <li
                        key={item.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="font-medium text-[#0A0A0A] truncate">
                          {item.productName}
                        </span>
                        <span className="shrink-0 tabular-nums whitespace-nowrap">
                          {isCustom ? (
                            <span className="text-neutral-500">
                              {formatNumber(item.quantity)} {item.unit} (solicitud libre)
                            </span>
                          ) : (
                            <>
                              <strong className="font-semibold text-[#0A0A0A]">
                                -{formatNumber(item.quantity)} {item.unit}
                              </strong>{' '}
                              <span className={insufficient ? 'text-rose-600' : 'text-neutral-400'}>
                                (hay {formatNumber(prod?.stock ?? 0)})
                              </span>
                            </>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {attendShortages.length > 0 && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Stock insuficiente en:{' '}
                    {attendShortages.map((i) => i.productName).join(', ')}. El inventario no puede
                    quedar en negativo.
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setAttendTarget(null)}
                className="px-4 py-2 text-xs font-medium text-[#0A0A0A] bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={submittingModal || loadingAttendItems || attendShortages.length > 0}
                onClick={handleConfirmAttend}
                className="px-4 py-2 text-xs font-medium text-white bg-[#141416] hover:bg-[#27272A] rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submittingModal ? 'Procesando...' : 'Confirmar y descontar stock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Modal: Rechazar pedido */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-modal-title"
        >
          <form
            onSubmit={handleConfirmReject}
            className="w-full max-w-md bg-white rounded-2xl border border-neutral-200 shadow-xl p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <h2
                id="reject-modal-title"
                className="font-display text-base font-bold text-[#0A0A0A]"
              >
                Rechazar {rejectTarget.folio}
              </h2>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                aria-label="Cerrar ventana"
                className="p-1 text-neutral-400 hover:text-[#0A0A0A] rounded-md transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-neutral-500">
                Indica el motivo del rechazo para el solicitante ({rejectTarget.requesterName}) y la
                bitácora de cambios:
              </p>

              <div className="flex flex-wrap gap-1.5">
                {REJECT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectReason(preset)}
                    className="px-2.5 py-1 text-xs rounded-md border border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-neutral-300 transition-colors cursor-pointer text-left"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                required
                minLength={SCHEMA_LIMITS.REASON_MIN}
                maxLength={SCHEMA_LIMITS.REASON_MAX}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ej. Stock insuficiente hasta nuevo ingreso de proveedor"
                className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15 resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 text-xs font-medium text-[#0A0A0A] bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submittingModal || rejectReason.trim().length < SCHEMA_LIMITS.REASON_MIN}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {submittingModal ? 'Guardando...' : 'Confirmar rechazo'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
