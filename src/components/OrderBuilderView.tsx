import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Minus,
  PackagePlus,
  Plus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { createInternalOrder } from '../services/sedeCafeService';
import {
  DraftCartItem,
  EMPLOYEE_REQUEST_AREAS,
  formatNumber,
  OperationalArea,
  PRODUCT_CATEGORIES,
  Product,
  ProductCategory,
  SCHEMA_LIMITS,
  UserRole,
} from '../types/sedeCafe';
import { StockStatusLabel } from './StatusLabel';

interface OrderBuilderViewProps {
  products: Product[];
  loading: boolean;
  requesterUid: string;
  requesterName: string;
  defaultArea: OperationalArea;
  activeProfileRole: UserRole;
  onOrderCreated: (folio: string) => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function OrderBuilderView({
  products,
  loading,
  requesterUid,
  requesterName,
  defaultArea,
  activeProfileRole,
  onOrderCreated,
  onNotify,
}: OrderBuilderViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Todas' | ProductCategory>('Todas');
  const [cart, setCart] = useState<DraftCartItem[]>([]);
  const [area, setArea] = useState<OperationalArea>(defaultArea || 'Sucursal 1');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const activeProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!p.active) return false;
        if (categoryFilter !== 'Todas' && p.category !== categoryFilter) return false;
        if (q) {
          return (
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [products, search, categoryFilter]);

  const cartMap = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach((item) => map.set(item.product.id, item.quantity));
    return map;
  }, [cart]);

  const addProduct = (product: Product) => {
    setSubmitError(null);
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: Number((item.quantity + 1).toFixed(2)) }
            : item
        );
      }
      if (prev.length >= SCHEMA_LIMITS.MAX_ORDER_ITEMS) {
        onNotify(`Máximo ${SCHEMA_LIMITS.MAX_ORDER_ITEMS} productos por solicitud.`, 'error');
        return prev;
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateQty = (productId: string, qty: number) => {
    if (Number.isNaN(qty) || qty <= 0) {
      setCart((prev) => prev.filter((item) => item.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId
          ? { ...item, quantity: Math.min(100000, Number(qty)) }
          : item
      )
    );
  };

  const removeItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const totalUnits = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const stockWarnings = useMemo(
    () => cart.filter((item) => item.quantity > item.product.stock),
    [cart]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (cart.length === 0) {
      setSubmitError('Agrega al menos un producto o insumo a tu solicitud.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await createInternalOrder({
        requesterUid,
        requesterName,
        requesterArea: area,
        notes,
        items: cart,
        activeProfileRole,
      });
      setCart([]);
      setNotes('');
      onNotify(`Solicitud ${result.folio} enviada al almacén.`);
      onOrderCreated(result.folio);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Catalog Browser */}
      <div className="xl:col-span-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar insumo o código SKU..."
              aria-label="Buscar insumo para solicitar"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'Todas' | ProductCategory)}
            aria-label="Filtrar catálogo por categoría"
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          >
            <option value="Todas">Todas las categorías</option>
            {PRODUCT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loading ? (
            <div className="divide-y divide-slate-100">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <div className="h-4 w-52 bg-slate-100 rounded animate-pulse" />
                  <div className="h-7 w-20 bg-slate-100 rounded animate-pulse" />
                </div>
              ))}
            </div>
          ) : activeProducts.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="font-display text-base font-semibold text-slate-900">
                No hay insumos disponibles con ese criterio
              </p>
              <p className="text-sm text-slate-500">
                {products.length === 0
                  ? 'El área de Almacén aún no ha dado de alta productos en el catálogo maestro.'
                  : 'Intenta limpiando el filtro de búsqueda o categoría.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {activeProducts.map((product) => {
                const inCartQty = cartMap.get(product.id) || 0;
                return (
                  <div
                    key={product.id}
                    className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-slate-900 truncate">{product.name}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono tabular-nums">{product.sku}</span>
                        <span aria-hidden="true">·</span>
                        <span>{product.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          Disponible: {formatNumber(product.stock)} {product.unit}
                        </span>
                        <span aria-hidden="true">·</span>
                        <StockStatusLabel stock={product.stock} minStock={product.minStock} />
                      </div>
                    </div>

                    <div className="shrink-0">
                      {inCartQty > 0 ? (
                        <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg bg-slate-50 p-0.5">
                          <button
                            type="button"
                            onClick={() => updateQty(product.id, inCartQty - 1)}
                            aria-label={`Disminuir ${product.name}`}
                            className="p-1.5 text-slate-700 hover:bg-white rounded-md transition-colors cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2 text-xs font-mono tabular-nums font-medium text-slate-900">
                            {formatNumber(inCartQty)} {product.unit}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQty(product.id, inCartQty + 1)}
                            aria-label={`Aumentar ${product.name}`}
                            className="p-1.5 text-slate-700 hover:bg-white rounded-md transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => addProduct(product)}
                          disabled={product.stock <= 0}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{product.stock <= 0 ? 'Agotado' : 'Agregar'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Request Summary Panel */}
      <form
        onSubmit={handleSubmit}
        className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5 xl:sticky xl:top-6"
      >
        <div className="border-b border-slate-200 pb-4 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Solicitud interna al almacén
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Solicitante: {requesterName}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
            {cart.length} {cart.length === 1 ? 'línea' : 'líneas'} · {formatNumber(totalUnits)} uds
          </span>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="req-area" className="block text-xs font-medium text-slate-700">
            Sucursal o área solicitante
          </label>
          <input
            id="req-area"
            type="text"
            required
            minLength={2}
            maxLength={40}
            list="req-area-options"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            placeholder="Ej. Sucursal 1"
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
          <datalist id="req-area-options">
            {EMPLOYEE_REQUEST_AREAS.map((opt) => (
              <option key={opt} value={opt} />
            ))}
          </datalist>
        </div>

        {cart.length === 0 ? (
          <div className="py-10 px-4 border border-dashed border-slate-200 rounded-lg text-center space-y-2">
            <PackagePlus className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700">Tu solicitud está vacía</p>
            <p className="text-xs text-slate-500">
              Selecciona productos o insumos del catálogo de la izquierda para armar tu pedido.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border-t border-b border-slate-100 max-h-72 overflow-y-auto">
            {cart.map(({ product, quantity }) => {
              const exceeds = quantity > product.stock;
              return (
                <div key={product.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{product.name}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {product.sku} · Stock: {formatNumber(product.stock)} {product.unit}
                    </p>
                    {exceeds && (
                      <p className="text-xs text-amber-700 mt-0.5 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Supera la existencia actual en almacén</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      min={0.1}
                      max={100000}
                      step="any"
                      aria-label={`Cantidad para ${product.name}`}
                      value={quantity}
                      onChange={(e) => updateQty(product.id, Number(e.target.value))}
                      className="w-20 px-2.5 py-1.5 text-sm text-right font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                    <span className="text-xs text-slate-500 w-10">{product.unit}</span>
                    <button
                      type="button"
                      onClick={() => removeItem(product.id)}
                      aria-label={`Quitar ${product.name}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {stockWarnings.length > 0 && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
            Nota: {stockWarnings.length}{' '}
            {stockWarnings.length === 1 ? 'producto supera' : 'productos superan'} el stock actual.
            El almacén no podrá marcar el pedido como Atendido hasta contar con existencia suficiente.
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="req-notes" className="block text-xs font-medium text-slate-700">
            Notas u observaciones para almacén (opcional)
          </label>
          <textarea
            id="req-notes"
            rows={2}
            maxLength={SCHEMA_LIMITS.NOTES_MAX}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej. Reposición para turno vespertino de barra..."
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 resize-none"
          />
        </div>

        {submitError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {submitError}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || cart.length === 0}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{submitting ? 'Enviando solicitud...' : 'Enviar solicitud al almacén'}</span>
        </button>
      </form>
    </div>
  );
}
