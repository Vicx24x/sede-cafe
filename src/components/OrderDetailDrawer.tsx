import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  History,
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
import { OrderStatusLabel } from './StatusLabel';

interface OrderDetailDrawerProps {
  order: Order | null;
  products: Product[];
  canManage: boolean;
  actorUid: string;
  actorName: string;
  onClose: () => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

const QUICK_REASONS: Record<Exclude<OrderStatus, 'Pendiente'>, string[]> = {
  'En proceso': [
    'Pedido recibido en almacén, preparando surtido',
    'En revisión y empaque de insumos',
  ],
  Atendido: [
    'Surtido completo entregado al área solicitante',
    'Entrega verificada y despachada desde almacén',
  ],
  Rechazado: [
    'Existencia insuficiente en almacén para atender la solicitud',
    'Solicitud duplicada o reemplazada por nuevo folio',
  ],
};

export function OrderDetailDrawer({
  order,
  products,
  canManage,
  actorUid,
  actorName,
  onClose,
  onNotify,
}: OrderDetailDrawerProps) {
  const [items, setItems] = useState<OrderItem[]>([]);
  const [logs, setLogs] = useState<OrderAuditLog[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [targetStatus, setTargetStatus] = useState<Exclude<OrderStatus, 'Pendiente'> | ''>('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!order) return;
    let active = true;
    setLoadingDetails(true);
    setTargetStatus('');
    setReason('');
    setActionError(null);

    fetchOrderItemsAndLogs(order.id, order.requesterUid, canManage)
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setLogs(res.logs);
      })
      .catch((err) => {
        if (!active) return;
        setActionError(err instanceof Error ? err.message : 'No se pudo cargar la bitácora.');
      })
      .finally(() => {
        if (active) setLoadingDetails(false);
      });

    return () => {
      active = false;
    };
  }, [order, canManage]);

  if (!order) return null;

  const productById = new Map(products.map((p) => [p.id, p]));
  const displayItems =
    items.length > 0
      ? items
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

  const isTerminal = order.status === 'Atendido' || order.status === 'Rechazado';
  const availableTransitions: Exclude<OrderStatus, 'Pendiente'>[] =
    order.status === 'Pendiente'
      ? ['En proceso', 'Atendido', 'Rechazado']
      : order.status === 'En proceso'
      ? ['Atendido', 'Rechazado']
      : [];

  const shortageItems = displayItems.filter((item) => {
    if (item.productId.startsWith('custom_')) return false;
    const prod = productById.get(item.productId);
    return !prod || prod.stock < item.quantity;
  });

  const handleTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetStatus) {
      setActionError('Selecciona el nuevo estado para el pedido.');
      return;
    }
    if (reason.trim().length < SCHEMA_LIMITS.REASON_MIN) {
      setActionError('Escribe un motivo de al menos 3 caracteres para registrarlo en la bitácora.');
      return;
    }

    setActionError(null);
    setSubmitting(true);
    try {
      await transitionOrderStatus({
        order,
        toStatus: targetStatus,
        reason,
        actorUid,
        actorName,
      });

      const refreshed = await fetchOrderItemsAndLogs(order.id, order.requesterUid, canManage);
      setItems(refreshed.items);
      setLogs(refreshed.logs);
      setTargetStatus('');
      setReason('');

      if (targetStatus === 'Atendido') {
        onNotify(`Pedido ${order.folio} atendido. Existencias descontadas automáticamente.`);
      } else {
        onNotify(`Pedido ${order.folio} actualizado a ${targetStatus}.`);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo actualizar el estado del pedido.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-detail-title"
    >
      <div className="w-full max-w-2xl bg-white h-full border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <h2
                id="order-detail-title"
                className="font-display text-lg font-semibold text-slate-900 font-mono tabular-nums"
              >
                {order.folio}
              </h2>
              <OrderStatusLabel status={order.status} />
            </div>
            <p className="text-xs text-slate-500">
              Solicitado por <span className="text-slate-800 font-medium">{order.requesterName}</span>{' '}
              · Área {order.requesterArea} · {formatTimestamp(order.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle del pedido"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          {order.status === 'Rechazado' && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg space-y-1">
              <p className="text-xs font-semibold text-red-800">
                Motivo del rechazo{order.attendedByName ? ` · Por ${order.attendedByName}` : ''}
              </p>
              <p className="text-sm text-red-900">{order.statusReason}</p>
            </div>
          )}

          {order.status === 'Atendido' && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg space-y-1">
              <p className="text-xs font-semibold text-emerald-800">
                Pedido atendido · Inventario descontado automáticamente
                {order.attendedByName ? ` · Por ${order.attendedByName}` : ''}
              </p>
              <p className="text-sm text-emerald-900">{order.statusReason}</p>
            </div>
          )}

          {order.notes && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
              <p className="text-xs font-medium text-slate-500">Observaciones del solicitante</p>
              <p className="text-sm text-slate-800">{order.notes}</p>
            </div>
          )}

          {/* Requested Products Table */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Productos y cantidades solicitadas
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {displayItems.length} {displayItems.length === 1 ? 'producto' : 'productos'}
              </span>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2 px-3">SKU</th>
                    <th className="py-2 px-3">Insumo</th>
                    <th className="py-2 px-3 text-right">Solicitado</th>
                    <th className="py-2 px-3 text-right">Stock actual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {displayItems.map((item) => {
                    const isCustom = item.productId.startsWith('custom_');
                    const liveProd = isCustom ? undefined : productById.get(item.productId);
                    const hasEnough = isCustom ? true : liveProd ? liveProd.stock >= item.quantity : false;
                    return (
                      <tr key={item.id}>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {item.sku}
                        </td>
                        <td className="py-2.5 px-3 text-slate-900 font-medium">
                          {item.productName}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {formatNumber(item.quantity)} {item.unit}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            !isCustom && !isTerminal && !hasEnough
                              ? 'text-red-700 font-medium'
                              : 'text-slate-600'
                          }`}
                        >
                          {isCustom
                            ? 'Solicitud libre'
                            : liveProd
                            ? `${formatNumber(liveProd.stock)} ${liveProd.unit}`
                            : 'No disponible'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Warehouse Action Section */}
          {canManage && !isTerminal && (
            <section className="space-y-4 pt-6 border-t border-slate-200">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Gestión de estado en almacén
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Todo cambio exige un motivo visible y queda registrado en la bitácora. Al marcar{' '}
                  <span className="font-medium text-slate-800">Atendido</span>, las existencias se
                  descuentan de forma automática.
                </p>
              </div>

              <form onSubmit={handleTransition} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {availableTransitions.map((st) => {
                    const selected = targetStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setTargetStatus(st);
                          setActionError(null);
                        }}
                        className={`px-3 py-2.5 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="whitespace-nowrap">
                          {st === 'Atendido'
                            ? 'Atender y descontar'
                            : st === 'En proceso'
                            ? 'Marcar En proceso'
                            : 'Rechazar pedido'}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {targetStatus === 'Atendido' && (
                  <div
                    className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                      shortageItems.length > 0
                        ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    {shortageItems.length > 0 ? (
                      <>
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <p className="font-medium">No hay existencia suficiente para atender</p>
                          <p className="mt-0.5">
                            Reabastece primero:{' '}
                            {shortageItems.map((i) => i.productName).join(', ')}.
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          {(() => {
                            const catalogLines = displayItems.filter(
                              (i) => !i.productId.startsWith('custom_')
                            ).length;
                            return catalogLines > 0 ? (
                              <>
                                <p className="font-medium">Descuento automático listo</p>
                                <p className="mt-0.5">
                                  Se descontarán automáticamente {catalogLines}{' '}
                                  {catalogLines === 1 ? 'línea' : 'líneas'} del inventario maestro
                                  dentro de una transacción atómica.
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="font-medium">Listo para marcar como atendido</p>
                                <p className="mt-0.5">
                                  Esta solicitud contiene insumos anotados libremente; se
                                  registrará su atención en la bitácora sin modificar stock.
                                </p>
                              </>
                            );
                          })()}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {targetStatus && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="transition-reason"
                        className="text-xs font-medium text-slate-700"
                      >
                        Motivo del cambio para bitácora (obligatorio)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_REASONS[targetStatus].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setReason(preset)}
                            className="text-xs text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                          >
                            Usar sugerencia
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      id="transition-reason"
                      rows={2}
                      required
                      maxLength={SCHEMA_LIMITS.REASON_MAX}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Describe el motivo de este cambio de estado..."
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 resize-none"
                    />
                  </div>
                )}

                {actionError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                    {actionError}
                  </div>
                )}

                {targetStatus && (
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={
                        submitting || (targetStatus === 'Atendido' && shortageItems.length > 0)
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <span>
                        {submitting
                          ? 'Procesando transacción...'
                          : targetStatus === 'Atendido'
                          ? 'Confirmar atención y descontar stock'
                          : `Confirmar estado: ${targetStatus}`}
                      </span>
                      <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </form>
            </section>
          )}

          {/* Audit Log Timeline (Bitácora) */}
          <section className="space-y-4 pt-6 border-t border-slate-200">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Bitácora de movimientos del pedido
              </h3>
            </div>

            {loadingDetails ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : logs.length === 0 ? (
              <p className="text-xs text-slate-500">
                Sin eventos registrados en bitácora todavía.
              </p>
            ) : (
              <ol className="space-y-3">
                {logs.map((entry) => (
                  <li
                    key={entry.id}
                    className="p-3.5 bg-slate-50/70 border border-slate-200 rounded-lg space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-medium text-slate-900">
                        <span>{entry.fromStatus}</span>
                        <ArrowRight className="w-3 h-3 text-slate-400" aria-hidden="true" />
                        <OrderStatusLabel status={entry.toStatus} />
                      </div>
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatTimestamp(entry.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700">{entry.reason}</p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>
                        Responsable: <strong className="font-medium text-slate-700">{entry.changedByName}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Perfil {entry.changedByRole === 'almacen' ? 'Almacén' : 'Empleado'}</span>
                      {entry.stockDeducted && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 font-medium">
                            Descuento automático de inventario aplicado
                          </span>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
