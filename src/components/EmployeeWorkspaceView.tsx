import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Coffee,
  LogOut,
  Minus,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { createInternalOrder, notifyDataUpdated } from '../services/sedeCafeService';
import {
  DraftCartItem,
  formatNumber,
  formatTimestamp,
  Order,
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
  Product,
  ProductCategory,
  ProductUnit,
  SCHEMA_LIMITS,
  UserPublicProfile,
  WORKSPACE_ID,
} from '../types/sedeCafe';
import { OrderStatusLabel } from './StatusLabel';

interface EmployeeWorkspaceViewProps {
  userProfile: UserPublicProfile;
  products: Product[];
  loadingProducts: boolean;
  orders: Order[];
  loadingOrders: boolean;
  canSwitchToWarehouse: boolean;
  onSwitchToWarehouse: () => void;
  onOpenOrderDetail: (order: Order) => void;
  onSignOut: () => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function getFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function EmployeeWorkspaceView({
  userProfile,
  products,
  loadingProducts,
  orders,
  loadingOrders,
  canSwitchToWarehouse,
  onSwitchToWarehouse,
  onOpenOrderDetail,
  onSignOut,
  onNotify,
}: EmployeeWorkspaceViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Todas' | 'StockBajo' | ProductCategory>('Todas');
  const [cart, setCart] = useState<DraftCartItem[]>([]);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [customName, setCustomName] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customUnit, setCustomUnit] = useState<ProductUnit>('pz');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [refreshPulse, setRefreshPulse] = useState(false);

  const availableCategories = useMemo(() => {
    const present = new Set(
      products
        .filter((p) => p.active && p.category)
        .map((p) => p.category)
    );
    return Array.from(present).sort((a, b) => a.localeCompare(b, 'es'));
  }, [products]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.active && p.stock <= p.minStock).length,
    [products]
  );

  const activeProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!p.active) return false;
        if (categoryFilter === 'StockBajo' && p.stock > p.minStock) return false;
        if (
          categoryFilter !== 'Todas' &&
          categoryFilter !== 'StockBajo' &&
          p.category !== categoryFilter
        ) {
          return false;
        }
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

  const openOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'Pendiente' || o.status === 'En proceso').length,
    [orders]
  );

  const totalRequestedUnits = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const addProduct = (product: Product) => {
    setSubmitError(null);
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        const nextQty = Number((existing.quantity + 1).toFixed(2));
        setQtyDrafts((d) => ({ ...d, [product.id]: String(nextQty) }));
        return prev.map((item) =>
          item.product.id === product.id ? { ...item, quantity: nextQty } : item
        );
      }
      if (prev.length >= SCHEMA_LIMITS.MAX_ORDER_ITEMS) {
        onNotify(`Máximo ${SCHEMA_LIMITS.MAX_ORDER_ITEMS} productos por solicitud.`, 'error');
        return prev;
      }
      setQtyDrafts((d) => ({ ...d, [product.id]: '1' }));
      return [...prev, { product, quantity: 1 }];
    });
  };

  const addCustomSupply = (rawName: string, rawQty = 1, unit: ProductUnit = customUnit) => {
    const cleanName = rawName.trim().slice(0, SCHEMA_LIMITS.NAME_MAX);
    if (cleanName.length < 2) {
      setSubmitError('Escribe el nombre del insumo faltante (mínimo 2 caracteres).');
      return;
    }
    if (cart.length >= SCHEMA_LIMITS.MAX_ORDER_ITEMS) {
      onNotify(`Máximo ${SCHEMA_LIMITS.MAX_ORDER_ITEMS} productos por solicitud.`, 'error');
      return;
    }
    const qty = !Number.isNaN(rawQty) && rawQty > 0 ? Math.min(100000, Number(rawQty.toFixed(2))) : 1;
    const customId = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const virtualProduct: Product = {
      id: customId,
      sku: 'SOLICITUD',
      name: cleanName,
      category: 'Material Operativo',
      unit,
      stock: 0,
      minStock: 0,
      active: true,
      workspaceId: WORKSPACE_ID,
      updatedByUid: userProfile.uid,
      updatedByName: userProfile.displayName,
    };
    setSubmitError(null);
    setCart((prev) => [...prev, { product: virtualProduct, quantity: qty }]);
    setQtyDrafts((d) => ({ ...d, [customId]: String(qty) }));
    setCustomName('');
    setCustomQty('1');
  };

  const stepQty = (productId: string, delta: number) => {
    setCart((prev) => {
      const target = prev.find((item) => item.product.id === productId);
      if (!target) return prev;
      const next = Number((target.quantity + delta).toFixed(2));
      if (next <= 0) {
        setQtyDrafts((d) => {
          const copy = { ...d };
          delete copy[productId];
          return copy;
        });
        return prev.filter((item) => item.product.id !== productId);
      }
      const clamped = Math.min(100000, next);
      setQtyDrafts((d) => ({ ...d, [productId]: String(clamped) }));
      return prev.map((item) =>
        item.product.id === productId ? { ...item, quantity: clamped } : item
      );
    });
  };

  const handleQtyInputChange = (productId: string, raw: string) => {
    setQtyDrafts((d) => ({ ...d, [productId]: raw }));
    if (raw.trim() === '') return;
    const parsed = Number(raw);
    if (!Number.isNaN(parsed) && parsed > 0) {
      const clamped = Math.min(100000, Number(parsed.toFixed(2)));
      setCart((prev) =>
        prev.map((item) =>
          item.product.id === productId ? { ...item, quantity: clamped } : item
        )
      );
    }
  };

  const handleQtyInputBlur = (productId: string) => {
    const raw = qtyDrafts[productId];
    const parsed = raw !== undefined ? Number(raw) : NaN;
    if (raw === undefined || raw.trim() === '' || Number.isNaN(parsed) || parsed <= 0) {
      const fallback = cartMap.get(productId) || 1;
      setQtyDrafts((d) => ({ ...d, [productId]: String(fallback) }));
    }
  };

  const removeItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
    setQtyDrafts((d) => {
      const copy = { ...d };
      delete copy[productId];
      return copy;
    });
  };

  const clearCart = () => {
    setCart([]);
    setQtyDrafts({});
    setSubmitError(null);
  };

  const applyQuickNote = (template: string) => {
    setNotes((prev) => {
      const trimmed = prev.trim();
      if (trimmed === template) return '';
      if (!trimmed) return template;
      if (trimmed.includes(template)) return prev;
      return `${trimmed}. ${template}`.slice(0, SCHEMA_LIMITS.NOTES_MAX);
    });
  };

  const repeatOrder = (order: Order) => {
    const productById = new Map(products.filter((p) => p.active).map((p) => [p.id, p]));
    const nextCart: DraftCartItem[] = [];
    const nextDrafts: Record<string, string> = {};
    let skipped = 0;

    for (const item of order.itemsPreview) {
      const liveProd = productById.get(item.productId);
      if (liveProd) {
        if (nextCart.length < SCHEMA_LIMITS.MAX_ORDER_ITEMS) {
          nextCart.push({ product: liveProd, quantity: item.quantity });
          nextDrafts[liveProd.id] = String(item.quantity);
        }
      } else {
        skipped += 1;
      }
    }

    if (nextCart.length === 0) {
      onNotify('Los productos de ese pedido ya no están activos en el catálogo.', 'error');
      return;
    }

    setCart(nextCart);
    setQtyDrafts(nextDrafts);
    if (order.notes && !notes.trim()) {
      setNotes(order.notes);
    }
    setSubmitError(null);

    const reviewEl = document.getElementById('revisar-solicitud-panel');
    reviewEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    if (skipped > 0) {
      onNotify(
        `Se cargaron ${nextCart.length} insumos de ${order.folio} (${skipped} ya no disponibles).`
      );
    } else {
      onNotify(`Insumos de ${order.folio} cargados. Ajusta cantidades y envía.`);
    }
  };

  const stockWarnings = useMemo(
    () => cart.filter((item) => !item.product.id.startsWith('custom_') && item.quantity > item.product.stock),
    [cart]
  );

  const canSubmitRequest =
    cart.length > 0 || notes.trim().length >= 3 || customName.trim().length >= 2;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitRequest) return;

    const pendingCustom = customName.trim().slice(0, SCHEMA_LIMITS.NAME_MAX);
    const itemsToSubmit: DraftCartItem[] = [...cart];
    if (pendingCustom.length >= 2 && itemsToSubmit.length < SCHEMA_LIMITS.MAX_ORDER_ITEMS) {
      const parsedQty = Number(customQty);
      const qty =
        !Number.isNaN(parsedQty) && parsedQty > 0
          ? Math.min(100000, Number(parsedQty.toFixed(2)))
          : 1;
      itemsToSubmit.push({
        product: {
          id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sku: 'SOLICITUD',
          name: pendingCustom,
          category: 'Material Operativo',
          unit: customUnit,
          stock: 0,
          minStock: 0,
          active: true,
          workspaceId: WORKSPACE_ID,
          updatedByUid: userProfile.uid,
          updatedByName: userProfile.displayName,
        },
        quantity: qty,
      });
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const result = await createInternalOrder({
        requesterUid: userProfile.uid,
        requesterName: userProfile.displayName,
        requesterArea: userProfile.area,
        notes,
        items: itemsToSubmit,
        activeProfileRole: 'empleado',
      });
      setCart([]);
      setQtyDrafts({});
      setCustomName('');
      setCustomQty('1');
      setNotes('');
      onNotify(`Solicitud ${result.folio} enviada al almacén.`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshFeedback = () => {
    setRefreshPulse(true);
    notifyDataUpdated();
    window.setTimeout(() => setRefreshPulse(false), 500);
    onNotify('Solicitudes actualizadas.');
  };

  const scrollToOrders = () => {
    const el = document.getElementById('mis-solicitudes-panel');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const quickNoteTemplates = [
    'Falta insumo en sucursal (urgente)',
    'Para el turno de la tarde',
    'Para apertura de mañana',
  ];

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-neutral-200 px-4 md:px-10 h-16 flex items-center justify-between gap-4 sm:gap-8">
        <div className="flex items-center gap-3 sm:gap-5 min-w-0 overflow-hidden">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-[#0A0A0A] text-white flex items-center justify-center shrink-0">
              <Coffee className="w-4 h-4" aria-hidden="true" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-[#0A0A0A] whitespace-nowrap">
              Sede Café
            </span>
          </div>

          <button
            type="button"
            onClick={scrollToOrders}
            className="hidden sm:inline-flex px-3.5 py-1.5 text-xs font-medium text-white bg-[#141416] rounded-md hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Mis solicitudes
          </button>

          {canSwitchToWarehouse && (
            <button
              type="button"
              onClick={onSwitchToWarehouse}
              className="text-xs font-medium text-neutral-600 hover:text-[#0A0A0A] underline underline-offset-4 truncate cursor-pointer"
            >
              Cambiar a Vista Almacén
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right hidden sm:block leading-tight">
            <p className="text-xs font-semibold text-[#0A0A0A]">{userProfile.displayName}</p>
            <p className="text-[11px] text-neutral-500">{userProfile.area}</p>
          </div>
          <div
            className="w-8 h-8 rounded-full bg-neutral-100 border border-neutral-200 text-xs font-semibold text-[#0A0A0A] flex items-center justify-center shrink-0"
            title={`${userProfile.displayName} · ${userProfile.area}`}
          >
            {getInitials(userProfile.displayName)}
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className="p-2 text-neutral-500 hover:text-[#0A0A0A] hover:bg-neutral-100 rounded-md transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1240px] mx-auto px-4 md:px-10 py-8 space-y-6">
        {/* Greeting */}
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0A0A0A]">
            Hola, {getFirstName(userProfile.displayName)}
          </h1>
          <p className="text-sm text-neutral-500">
            {openOrdersCount === 0
              ? 'Selecciona los insumos que te hagan falta y envíalos al almacén en segundos.'
              : openOrdersCount === 1
              ? 'Tienes 1 solicitud abierta en almacén.'
              : `Tienes ${openOrdersCount} solicitudes abiertas en almacén.`}
          </p>
        </div>

        {/* 2-Column Split: Catalog & Request Builder (Left) + Previous Orders Summary (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: 1. Elige lo que necesitas + 2. Revisa tu solicitud */}
          <section className="lg:col-span-7 bg-white border border-neutral-200 rounded-xl overflow-hidden">
            {/* Section 1: Catalog */}
            <div className="p-5 sm:p-6 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-semibold text-[#0A0A0A]">
                  1. Elige lo que necesitas
                </h2>
                <span className="text-xs text-neutral-500 tabular-nums">
                  {activeProducts.length} {activeProducts.length === 1 ? 'insumo' : 'insumos'}
                </span>
              </div>

              <div className="relative">
                <Search
                  className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar producto o código (ej. espresso, vaso, leche)"
                  aria-label="Buscar producto o código"
                  className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 focus:border-neutral-400"
                />
              </div>

              {/* 1-Tap Filter Buttons */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('Todas')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    categoryFilter === 'Todas'
                      ? 'bg-[#141416] text-white'
                      : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200/70'
                  }`}
                >
                  Todos
                </button>
                {lowStockCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('StockBajo')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      categoryFilter === 'StockBajo'
                        ? 'bg-amber-900 text-white'
                        : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                    }`}
                  >
                    Por agotarse ({lowStockCount})
                  </button>
                )}
                {availableCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      categoryFilter === cat
                        ? 'bg-[#141416] text-white'
                        : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200/70'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="border border-neutral-200 rounded-lg overflow-hidden divide-y divide-neutral-200 max-h-[360px] overflow-y-auto">
                {loadingProducts ? (
                  <div className="p-4 space-y-3">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className="h-12 bg-neutral-100 rounded animate-pulse" />
                    ))}
                  </div>
                ) : activeProducts.length === 0 ? (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-sm text-neutral-600">
                      {products.length === 0
                        ? 'El almacén aún no carga el catálogo, pero puedes escribir abajo lo que te hace falta y enviarlo igual.'
                        : 'No encontramos ese insumo en el catálogo.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      {search.trim().length >= 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            addCustomSupply(search.trim(), 1, 'pz');
                            setSearch('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#141416] rounded-md hover:bg-[#27272A] transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Agregar &ldquo;{search.trim()}&rdquo; a mi solicitud</span>
                        </button>
                      )}
                      {(search || categoryFilter !== 'Todas') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearch('');
                            setCategoryFilter('Todas');
                          }}
                          className="text-xs font-medium text-[#0A0A0A] underline underline-offset-4 cursor-pointer"
                        >
                          Mostrar todo el catálogo
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  activeProducts.map((product) => {
                    const inCartQty = cartMap.get(product.id) || 0;
                    const isOut = product.stock <= 0;
                    const isLow = product.stock > 0 && product.stock <= product.minStock;
                    return (
                      <div
                        key={product.id}
                        className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-neutral-50/70 transition-colors"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-medium text-[#0A0A0A] truncate">
                            {product.name}
                          </p>
                          {product.description && (
                            <p className="text-xs text-neutral-500 truncate">
                              {product.description}
                            </p>
                          )}
                          <p className="text-xs text-neutral-500 font-sans">
                            <span>{product.category}</span>
                            <span aria-hidden="true"> · </span>
                            <span
                              className={`tabular-nums ${
                                isOut
                                  ? 'text-red-700 font-medium'
                                  : isLow
                                  ? 'text-amber-700 font-medium'
                                  : ''
                              }`}
                            >
                              {isOut
                                ? `Sin existencia en almacén (${product.unit})`
                                : `Disponible: ${formatNumber(product.stock)} ${product.unit}`}
                            </span>
                          </p>
                        </div>

                        <div className="shrink-0">
                          {inCartQty > 0 ? (
                            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-neutral-400 whitespace-nowrap select-none">
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Agregado</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => addProduct(product)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#0A0A0A] bg-white border border-neutral-200 rounded-md hover:bg-neutral-50 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Agregar</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Section 2: Review & Submit Request */}
            <form
              id="revisar-solicitud-panel"
              onSubmit={handleSubmit}
              className="p-5 sm:p-6 border-t border-neutral-200 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-semibold text-[#0A0A0A]">
                  2. Revisa tu solicitud
                </h2>
                {cart.length > 0 && (
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-neutral-500 tabular-nums">
                      {cart.length} {cart.length === 1 ? 'producto' : 'productos'} ·{' '}
                      {formatNumber(totalRequestedUnits)} uds
                    </span>
                    <button
                      type="button"
                      onClick={clearCart}
                      className="text-neutral-500 hover:text-red-600 underline underline-offset-4 cursor-pointer"
                    >
                      Vaciar
                    </button>
                  </div>
                )}
              </div>

              {cart.length === 0 ? (
                <div className="px-4 py-3 bg-neutral-100/80 rounded-lg text-xs text-neutral-600">
                  Agrega insumos de arriba, escribe abajo el insumo que te falta, o redacta una
                  nota directa para enviarla al almacén.
                </div>
              ) : (
                <div className="border border-neutral-200 rounded-lg divide-y divide-neutral-200">
                  {cart.map(({ product, quantity }) => {
                    const isCustom = product.id.startsWith('custom_');
                    const exceeds = !isCustom && quantity > product.stock;
                    const draftValue =
                      qtyDrafts[product.id] !== undefined
                        ? qtyDrafts[product.id]
                        : String(quantity);
                    return (
                      <div
                        key={product.id}
                        className="px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#0A0A0A] truncate">
                            {product.name}
                          </p>
                          {isCustom && (
                            <p className="text-xs text-neutral-500 mt-0.5">
                              Insumo anotado manualmente
                            </p>
                          )}
                          {exceeds && (
                            <p className="text-xs text-amber-700 flex items-center gap-1 mt-0.5">
                              <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>
                                {product.stock <= 0
                                  ? 'Sin existencia actual en almacén (se notificará el faltante)'
                                  : `Supera la existencia actual (${formatNumber(product.stock)} ${product.unit})`}
                              </span>
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                          <div className="inline-flex items-center border border-neutral-200 rounded-md bg-white overflow-hidden">
                            <button
                              type="button"
                              onClick={() => stepQty(product.id, -1)}
                              aria-label={`Disminuir ${product.name}`}
                              className="h-8 px-2 text-neutral-600 hover:bg-neutral-50 hover:text-[#0A0A0A] transition-colors cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0.1}
                              max={100000}
                              step="any"
                              aria-label={`Cantidad para ${product.name}`}
                              value={draftValue}
                              onChange={(e) => handleQtyInputChange(product.id, e.target.value)}
                              onBlur={() => handleQtyInputBlur(product.id)}
                              className="w-12 sm:w-14 h-8 px-1 text-sm text-center font-mono tabular-nums bg-white text-[#0A0A0A] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => stepQty(product.id, 1)}
                              aria-label={`Aumentar ${product.name}`}
                              className="h-8 px-2 text-neutral-600 hover:bg-neutral-50 hover:text-[#0A0A0A] transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => stepQty(product.id, 5)}
                            title="Sumar 5 unidades"
                            className="hidden sm:inline-flex items-center justify-center h-8 px-2 text-xs font-mono font-medium text-neutral-600 bg-neutral-50 border border-neutral-200 rounded-md hover:bg-neutral-100 hover:text-[#0A0A0A] transition-colors cursor-pointer"
                          >
                            +5
                          </button>
                          <span className="text-xs text-neutral-500 w-12 sm:w-14 truncate">
                            {product.unit}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeItem(product.id)}
                            aria-label={`Quitar ${product.name}`}
                            className="p-1 text-neutral-400 hover:text-red-600 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quick manual add for any missing supply */}
              <div className="space-y-1.5">
                <label
                  htmlFor="custom-supply-name"
                  className="block text-xs font-medium text-neutral-700"
                >
                  ¿Te falta algún insumo que no está en la lista? Agrégalo aquí
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="custom-supply-name"
                    type="text"
                    maxLength={SCHEMA_LIMITS.NAME_MAX}
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomSupply(customName, Number(customQty), customUnit);
                      }
                    }}
                    placeholder="Ej. Leche deslactosada, servilletas, popotes..."
                    className="flex-1 h-9 px-3 text-sm bg-white border border-neutral-200 rounded-md text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0.1}
                      max={100000}
                      step="any"
                      aria-label="Cantidad del insumo faltante"
                      value={customQty}
                      onChange={(e) => setCustomQty(e.target.value)}
                      className="w-16 h-9 px-2 text-sm text-center font-mono tabular-nums bg-white border border-neutral-200 rounded-md text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
                    />
                    <select
                      aria-label="Unidad del insumo faltante"
                      value={customUnit}
                      onChange={(e) => setCustomUnit(e.target.value as ProductUnit)}
                      className="h-9 px-2 text-xs bg-white border border-neutral-200 rounded-md text-neutral-800 focus:outline-none focus:ring-2 focus:ring-neutral-900/15"
                    >
                      {PRODUCT_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => addCustomSupply(customName, Number(customQty), customUnit)}
                      className="inline-flex items-center gap-1 h-9 px-3 text-xs font-medium text-[#0A0A0A] bg-white border border-neutral-200 rounded-md hover:bg-neutral-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Agregar</span>
                    </button>
                  </div>
                </div>
              </div>

              {stockWarnings.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                  Uno o más insumos superan la existencia actual en almacén; el encargado podrá
                  revisarlo o surtirlo al reabastecer.
                </div>
              )}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="emp-notes" className="block text-xs font-medium text-neutral-800">
                    Nota para el almacén{' '}
                    <span className="font-normal text-neutral-400">
                      {cart.length === 0 ? '(o describe qué insumo te falta)' : '(opcional)'}
                    </span>
                  </label>
                  <span className="text-[11px] text-neutral-400">Toque rápido:</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quickNoteTemplates.map((tpl) => {
                    const isSelected = notes.includes(tpl);
                    return (
                      <button
                        key={tpl}
                        type="button"
                        onClick={() => applyQuickNote(tpl)}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-[#141416] text-white border-[#141416]'
                            : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300 hover:text-[#0A0A0A]'
                        }`}
                      >
                        {tpl}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  id="emp-notes"
                  rows={2}
                  maxLength={SCHEMA_LIMITS.NOTES_MAX}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej. Nos quedamos sin insumo en barra, lo necesitamos antes del turno de la tarde"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 resize-none"
                />
              </div>

              {submitError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !canSubmitRequest}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-[#141416] hover:bg-[#27272A] disabled:bg-neutral-400 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{submitting ? 'Enviando solicitud...' : 'Enviar solicitud al almacén'}</span>
              </button>
            </form>
          </section>

          {/* Right Column: Mis solicitudes */}
          <section id="mis-solicitudes-panel" className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-base font-semibold text-[#0A0A0A]">
                Mis solicitudes
              </h2>
              <button
                type="button"
                onClick={handleRefreshFeedback}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-[#0A0A0A] transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshPulse ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Actualizar</span>
              </button>
            </div>

            {loadingOrders ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-40 bg-white border border-neutral-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white border border-neutral-200 rounded-xl p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-[#0A0A0A]">
                  Aún no has enviado solicitudes
                </p>
                <p className="text-xs text-neutral-500">
                  Cuando envíes tu primer pedido desde el catálogo de la izquierda, podrás ver aquí
                  su estado y repetirlo con un clic.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((order) => (
                  <article
                    key={order.id}
                    className="bg-white border border-neutral-200 rounded-xl p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-mono text-sm font-semibold text-[#0A0A0A] tabular-nums">
                          {order.folio}
                        </h3>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {formatTimestamp(order.createdAt)}
                        </p>
                      </div>
                      <OrderStatusLabel status={order.status} />
                    </div>

                    <p className="text-xs text-neutral-600">{order.statusReason}</p>

                    <div className="space-y-1.5 pt-1">
                      {order.itemsPreview.map((item, idx) => (
                        <div
                          key={`${order.id}_item_${idx}`}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <span className="text-[#0A0A0A] truncate">{item.productName}</span>
                          <span className="font-mono tabular-nums text-neutral-500 shrink-0">
                            {formatNumber(item.quantity)} {item.unit}
                          </span>
                        </div>
                      ))}
                    </div>

                    {order.notes && (
                      <div className="px-3 py-2 bg-neutral-100/80 rounded-md text-xs text-neutral-600">
                        Tu nota: {order.notes}
                      </div>
                    )}

                    <div className="pt-1 flex items-center justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => onOpenOrderDetail(order)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 hover:text-[#0A0A0A] cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                        <span>Ver seguimiento</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => repeatOrder(order)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#0A0A0A] bg-neutral-100 hover:bg-neutral-200/80 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Volver a pedir</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
