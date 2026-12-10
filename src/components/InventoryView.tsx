import { useMemo, useState } from 'react';
import {
  Database,
  Edit3,
  FolderOpen,
  Package,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  createCategory,
  createProduct,
  deleteCategory,
  ProductInput,
  seedInitialCatalog,
  updateProduct,
} from '../services/sedeCafeService';
import {
  Category,
  formatNumber,
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
  Product,
  ProductCategory,
  ProductUnit,
  SCHEMA_LIMITS,
} from '../types/sedeCafe';

interface InventoryViewProps {
  products: Product[];
  categories: Category[];
  loading: boolean;
  canManage: boolean;
  actorUid: string;
  actorName: string;
  onNotify: (message: string, type?: 'success' | 'error') => void;
  externalOpenNewModal?: boolean;
  onCloseExternalNewModal?: () => void;
  externalStockFilter?: StockFilter;
  onStockFilterChange?: (filter: StockFilter) => void;
}

export type StockFilter = 'todos' | 'bajo' | 'agotado';

const EMPTY_FORM: ProductInput = {
  sku: '',
  name: '',
  description: '',
  categoryId: '',
  category: 'Grano',
  unit: 'kg',
  stock: 0,
  minStock: 5,
  active: true,
};

export function InventoryView({
  products,
  categories,
  loading,
  canManage,
  actorUid,
  actorName,
  onNotify,
  externalOpenNewModal,
  onCloseExternalNewModal,
  externalStockFilter,
  onStockFilterChange,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Todas' | ProductCategory>('Todas');
  const [internalStockFilter, setInternalStockFilter] = useState<StockFilter>('todos');
  const [showInactive, setShowInactive] = useState(false);

  const stockFilter = externalStockFilter ?? internalStockFilter;
  const onlyLowStock = stockFilter === 'bajo' || stockFilter === 'agotado';

  const setOnlyLowStock = (checked: boolean) => {
    const next: StockFilter = checked ? 'bajo' : 'todos';
    setInternalStockFilter(next);
    onStockFilterChange?.(next);
  };

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isCategoryDrawerOpen, setIsCategoryDrawerOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);
  const [form, setForm] = useState<ProductInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const effectiveDrawerOpen = isDrawerOpen || Boolean(externalOpenNewModal && canManage);

  const categoryOptions = useMemo(() => {
    const names = new Set<string>([
      ...categories.map((c) => c.name),
      ...PRODUCT_CATEGORIES,
      ...products.map((p) => p.category).filter(Boolean),
    ]);
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'es'));
  }, [categories, products]);

  const lowStockCount = useMemo(() => {
    return products.filter((p) => p.active && p.stock <= p.minStock).length;
  }, [products]);

  const openCreateDrawer = () => {
    setEditingProduct(null);
    setForm({
      ...EMPTY_FORM,
      category: categoryOptions[0] || 'Grano',
    });
    setFormError(null);
    setIsDrawerOpen(true);
  };

  const openEditDrawer = (product: Product) => {
    setEditingProduct(product);
    setForm({
      sku: product.sku,
      name: product.name,
      description: product.description || '',
      categoryId: product.categoryId || '',
      category: product.category,
      unit: product.unit,
      stock: product.stock,
      minStock: product.minStock,
      active: product.active,
    });
    setFormError(null);
    setIsDrawerOpen(true);
  };

  const closeDrawer = () => {
    setIsDrawerOpen(false);
    setEditingProduct(null);
    setFormError(null);
    onCloseExternalNewModal?.();
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!canManage && !p.active) return false;
        if (canManage && !showInactive && !p.active) return false;
        if (categoryFilter !== 'Todas' && p.category !== categoryFilter) return false;
        if (stockFilter === 'bajo' && p.stock > p.minStock) return false;
        if (stockFilter === 'agotado' && p.stock > 0) return false;
        if (q) {
          return (
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const catCmp = a.category.localeCompare(b.category, 'es');
        if (catCmp !== 0) return catCmp;
        return a.name.localeCompare(b.name, 'es');
      });
  }, [products, search, categoryFilter, stockFilter, showInactive, canManage]);

  const handleToggleProductActive = async (product: Product) => {
    const nextActive = !product.active;
    setTogglingId(product.id);
    try {
      await updateProduct(
        product.id,
        {
          sku: product.sku,
          name: product.name,
          description: product.description || '',
          categoryId: product.categoryId || '',
          category: product.category,
          unit: product.unit,
          stock: product.stock,
          minStock: product.minStock,
          active: nextActive,
        },
        actorUid,
        actorName
      );
      onNotify(
        nextActive
          ? `${product.name} reactivado en el catálogo.`
          : `${product.name} dado de baja (baja lógica).`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'No se pudo cambiar el estado del producto.',
        'error'
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalizedSku = form.sku.trim().toUpperCase();
    const normalizedName = form.name.trim();

    if (!SCHEMA_LIMITS.SKU_PATTERN.test(normalizedSku) || normalizedSku.length < 2) {
      setFormError('El SKU solo puede contener letras, números y guiones (mínimo 2 caracteres).');
      return;
    }
    if (normalizedName.length < 2) {
      setFormError('El nombre debe tener al menos 2 caracteres.');
      return;
    }

    const duplicateSku = products.find(
      (p) => p.sku.toUpperCase() === normalizedSku && p.id !== editingProduct?.id
    );
    if (duplicateSku) {
      setFormError(`Ya existe el producto "${duplicateSku.name}" con el SKU ${normalizedSku}.`);
      return;
    }

    const matchedCat = categories.find(
      (c) => c.name.toLowerCase() === form.category.trim().toLowerCase()
    );

    setSaving(true);
    try {
      if (editingProduct) {
        await updateProduct(
          editingProduct.id,
          {
            ...form,
            sku: normalizedSku,
            name: normalizedName,
            categoryId: matchedCat?.id || form.categoryId || '',
          },
          actorUid,
          actorName
        );
        onNotify(`Registro actualizado: ${normalizedName}`);
      } else {
        await createProduct(
          {
            ...form,
            sku: normalizedSku,
            name: normalizedName,
            categoryId: matchedCat?.id || '',
          },
          actorUid,
          actorName
        );
        onNotify(`Producto registrado: ${normalizedName}`);
      }
      closeDrawer();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar el registro.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCategoryName.trim();
    if (clean.length < 2) return;
    if (categories.some((c) => c.name.toLowerCase() === clean.toLowerCase())) {
      onNotify(`La categoría "${clean}" ya existe.`, 'error');
      return;
    }
    setSavingCategory(true);
    try {
      await createCategory(clean, actorUid);
      setNewCategoryName('');
      onNotify(`Categoría "${clean}" agregada.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo crear la categoría.', 'error');
    } finally {
      setSavingCategory(false);
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    const inUse = products.some((p) => p.category.toLowerCase() === cat.name.toLowerCase());
    if (inUse) {
      onNotify(`No se puede eliminar "${cat.name}" porque tiene productos asignados.`, 'error');
      return;
    }
    try {
      await deleteCategory(cat.id);
      onNotify(`Categoría "${cat.name}" eliminada.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo eliminar la categoría.', 'error');
    }
  };

  const handleSeedCatalog = async () => {
    setSeeding(true);
    try {
      const count = await seedInitialCatalog(actorUid, actorName);
      onNotify(`Se cargaron ${count} insumos base en el inventario de Sede Café.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'No se pudo cargar el catálogo inicial.',
        'error'
      );
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Title & Primary Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#0A0A0A]">
            Inventario
          </h1>
          <p className="text-sm text-neutral-500">
            Productos, materiales e insumos de Sede Café.
          </p>
        </div>

        {canManage && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsCategoryDrawerOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-700 bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Categorías</span>
            </button>
            <button
              type="button"
              onClick={openCreateDrawer}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#141416] rounded-lg hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Nuevo producto</span>
            </button>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o código"
            aria-label="Buscar por nombre o código"
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'Todas' | ProductCategory)}
            aria-label="Filtrar por categoría"
            className="h-10 px-3 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
          >
            <option value="Todas">Todas las categorías</option>
            {categoryOptions.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer whitespace-nowrap select-none">
            <input
              type="checkbox"
              checked={onlyLowStock}
              onChange={(e) => setOnlyLowStock(e.target.checked)}
              className="w-4 h-4 rounded border-neutral-300 text-[#0A0A0A] focus:ring-[#0A0A0A]"
            />
            <span className="tabular-nums">Solo stock bajo ({lowStockCount})</span>
          </label>

          {canManage && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer whitespace-nowrap select-none">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
                className="w-4 h-4 rounded border-neutral-300 text-[#0A0A0A] focus:ring-[#0A0A0A]"
              />
              <span>Ver dados de baja</span>
            </label>
          )}
        </div>
      </div>

      {/* Table Surface */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-neutral-100">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <div className="h-4 w-48 bg-neutral-100 rounded animate-pulse" />
                <div className="h-4 w-24 bg-neutral-100 rounded animate-pulse" />
                <div className="h-4 w-16 bg-neutral-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="p-12 text-center space-y-4">
            <div className="mx-auto w-10 h-10 rounded-lg bg-neutral-100 flex items-center justify-center text-neutral-500">
              <Package className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="font-display text-sm font-semibold text-[#0A0A0A]">
                {products.length === 0
                  ? 'Aún no hay productos registrados en el inventario'
                  : 'Sin coincidencias con los filtros actuales'}
              </h3>
              <p className="text-xs text-neutral-500">
                {products.length === 0
                  ? 'Registra los insumos, materiales y productos de Sede Café para habilitar solicitudes internas.'
                  : 'Prueba limpiando la búsqueda, quitando "Solo stock bajo" o activando "Ver dados de baja".'}
              </p>
            </div>
            {products.length === 0 && canManage && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={openCreateDrawer}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#141416] rounded-lg hover:bg-[#27272A] transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Registrar primer producto</span>
                </button>
                <button
                  type="button"
                  onClick={handleSeedCatalog}
                  disabled={seeding}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-neutral-700 bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Database className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{seeding ? 'Cargando insumos...' : 'Cargar catálogo base de Sede Café'}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-100 text-xs font-medium text-neutral-400">
                  <th className="py-3 px-5">Producto</th>
                  <th className="py-3 px-4 whitespace-nowrap">Categoría</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Stock</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Mínimo</th>
                  {canManage && (
                    <th className="py-3 px-5 text-right whitespace-nowrap">Acciones</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-sm">
                {filteredProducts.map((product) => {
                  const isLow = product.stock <= product.minStock;
                  const isOut = product.stock <= 0;

                  return (
                    <tr
                      key={product.id}
                      className={`hover:bg-neutral-50/70 transition-colors ${
                        !product.active ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-3 px-5">
                        <div className="font-semibold text-[#0A0A0A]">
                          {product.name}
                          {!product.active && (
                            <span className="ml-2 text-xs font-normal text-neutral-400">
                              · Dado de baja
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-neutral-400 font-mono tabular-nums mt-0.5">
                          {product.sku}
                          {product.description ? (
                            <span className="font-sans text-neutral-500">
                              {' '}
                              · {product.description}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-sm text-neutral-600 whitespace-nowrap">
                        {product.category}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                        <div
                          className={`font-semibold ${
                            isLow ? 'text-rose-600' : 'text-[#0A0A0A]'
                          }`}
                        >
                          {formatNumber(product.stock)} {product.unit}
                        </div>
                        {isLow && (
                          <div className="text-xs font-medium text-rose-600">
                            {isOut ? 'Sin stock' : 'Stock bajo'}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right text-sm text-neutral-500 tabular-nums whitespace-nowrap">
                        {formatNumber(product.minStock)}
                      </td>

                      {canManage && (
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditDrawer(product)}
                              aria-label={`Editar ${product.name}`}
                              title="Editar producto"
                              className="p-1.5 text-neutral-400 hover:text-[#0A0A0A] hover:bg-neutral-100 rounded-md transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={togglingId === product.id}
                              onClick={() => handleToggleProductActive(product)}
                              aria-label={
                                product.active
                                  ? `Dar de baja ${product.name}`
                                  : `Reactivar ${product.name}`
                              }
                              title={product.active ? 'Dar de baja (baja lógica)' : 'Reactivar'}
                              className="p-1.5 text-neutral-400 hover:text-rose-600 hover:bg-neutral-100 rounded-md transition-colors cursor-pointer disabled:opacity-40"
                            >
                              {product.active ? (
                                <Trash2 className="w-4 h-4" />
                              ) : (
                                <RotateCcw className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Slide-over Create / Edit Product Drawer */}
      {effectiveDrawerOpen && canManage && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/35"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-drawer-title"
        >
          <div className="w-full max-w-md bg-white h-full border-l border-neutral-200 flex flex-col">
            <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
              <div>
                <h2
                  id="product-drawer-title"
                  className="font-display text-lg font-semibold text-[#0A0A0A]"
                >
                  {editingProduct ? 'Editar producto' : 'Nuevo producto'}
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Registro único maestro en almacén de Sede Café
                </p>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Cerrar panel"
                className="p-2 text-neutral-500 hover:text-[#0A0A0A] hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
                  {formError}
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="prod-sku" className="block text-xs font-medium text-neutral-700">
                  Código SKU interno
                </label>
                <input
                  id="prod-sku"
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.SKU_MAX}
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                  placeholder="Ej. GRA-001"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prod-name" className="block text-xs font-medium text-neutral-700">
                  Nombre del producto, material o insumo
                </label>
                <input
                  id="prod-name"
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.NAME_MAX}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ej. Café en grano espresso"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="prod-description"
                  className="block text-xs font-medium text-neutral-700"
                >
                  Descripción <span className="font-normal text-neutral-400">(opcional)</span>
                </label>
                <textarea
                  id="prod-description"
                  rows={2}
                  maxLength={SCHEMA_LIMITS.DESCRIPTION_MAX}
                  value={form.description || ''}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Ej. Presentación en bolsa de 1 kg, tueste medio"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15 resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="prod-category"
                    className="block text-xs font-medium text-neutral-700"
                  >
                    Categoría
                  </label>
                  <select
                    id="prod-category"
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value as ProductCategory })
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
                  >
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="prod-unit" className="block text-xs font-medium text-neutral-700">
                    Unidad de medida
                  </label>
                  <select
                    id="prod-unit"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value as ProductUnit })}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
                  >
                    {PRODUCT_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="prod-stock" className="block text-xs font-medium text-neutral-700">
                    Existencia actual ({form.unit})
                  </label>
                  <input
                    id="prod-stock"
                    type="number"
                    min={0}
                    max={1000000}
                    step="any"
                    required
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="prod-min-stock"
                    className="block text-xs font-medium text-neutral-700"
                  >
                    Stock mínimo ({form.unit})
                  </label>
                  <input
                    id="prod-min-stock"
                    type="number"
                    min={0}
                    max={1000000}
                    step="any"
                    required
                    value={form.minStock}
                    onChange={(e) => setForm({ ...form, minStock: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
                  />
                </div>
              </div>

              <div className="pt-2">
                <label className="inline-flex items-center gap-2.5 text-sm text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm({ ...form, active: e.target.checked })}
                    className="w-4 h-4 rounded border-neutral-300 text-[#0A0A0A] focus:ring-[#0A0A0A]"
                  />
                  <span>Artículo activo y visible para solicitudes de empleados</span>
                </label>
              </div>

              <div className="pt-4 border-t border-neutral-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={closeDrawer}
                  className="px-4 py-2 text-xs font-medium text-[#0A0A0A] bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#141416] rounded-lg hover:bg-[#27272A] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {saving ? 'Guardando...' : editingProduct ? 'Guardar cambios' : 'Registrar producto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Manager Slide-over Drawer */}
      {isCategoryDrawerOpen && canManage && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/35"
          role="dialog"
          aria-modal="true"
          aria-labelledby="category-drawer-title"
        >
          <div className="w-full max-w-md bg-white h-full border-l border-neutral-200 flex flex-col">
            <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
              <div>
                <h2
                  id="category-drawer-title"
                  className="font-display text-lg font-semibold text-[#0A0A0A]"
                >
                  Categorías de productos
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Cada producto pertenece a una categoría única de Sede Café
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCategoryDrawerOpen(false)}
                aria-label="Cerrar panel de categorías"
                className="p-2 text-neutral-500 hover:text-[#0A0A0A] hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <form onSubmit={handleCreateCategory} className="space-y-2">
                <label
                  htmlFor="new-category-name"
                  className="block text-xs font-medium text-neutral-700"
                >
                  Nueva categoría
                </label>
                <div className="flex gap-2">
                  <input
                    id="new-category-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={SCHEMA_LIMITS.CATEGORY_MAX}
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Ej. Repostería, Grano, Jarabes..."
                    className="flex-1 px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-[#0A0A0A] focus:outline-none focus:ring-2 focus:ring-[#0A0A0A]/15"
                  />
                  <button
                    type="submit"
                    disabled={savingCategory}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#141416] rounded-lg hover:bg-[#27272A] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{savingCategory ? 'Guardando...' : 'Agregar'}</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <h3 className="text-xs font-medium text-neutral-500">
                  Categorías registradas en almacén ({categories.length})
                </h3>
                {categories.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-4">
                    Aún no registras categorías personalizadas; mientras tanto puedes usar las
                    categorías base o crear una nueva arriba.
                  </p>
                ) : (
                  <ul className="border border-neutral-200 rounded-lg divide-y divide-neutral-100">
                    {categories.map((cat) => {
                      const count = products.filter(
                        (p) => p.category.toLowerCase() === cat.name.toLowerCase()
                      ).length;
                      return (
                        <li
                          key={cat.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[#0A0A0A] truncate">{cat.name}</p>
                            <p className="text-xs text-neutral-500 tabular-nums">
                              {count} {count === 1 ? 'producto' : 'productos'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(cat)}
                            aria-label={`Eliminar ${cat.name}`}
                            className="p-1.5 text-neutral-400 hover:text-rose-600 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
