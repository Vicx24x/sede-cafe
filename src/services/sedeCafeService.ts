import { User } from 'firebase/auth';
import { auth } from '../lib/firebase.ts';
import {
  Category,
  DraftCartItem,
  OperationalArea,
  Order,
  OrderAuditLog,
  OrderItem,
  OrderStatus,
  Product,
  ProductCategory,
  ProductUnit,
  UserPublicProfile,
  UserRole,
} from '../types/sedeCafe.ts';

export class InsufficientStockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InsufficientStockError';
  }
}

type DataListener = () => void;
const listeners = new Set<DataListener>();

export function subscribeDataUpdated(listener: DataListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyDataUpdated(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Debes iniciar sesión para continuar.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...init,
    headers,
  });

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  } & T;

  if (!response.ok) {
    if (data.code === 'INSUFFICIENT_STOCK') {
      throw new InsufficientStockError(data.error || 'Existencia insuficiente en almacén.');
    }
    throw new Error(data.error || `Error de servidor (${response.status}).`);
  }

  return data;
}

export async function ensureUserProfiles(
  user: User,
  overrides?: { displayName?: string; area?: string }
): Promise<{ user: UserPublicProfile; teamUsers: UserPublicProfile[] }> {
  const token = await user.getIdToken();
  const response = await fetch('/api/me/sync', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      displayName: overrides?.displayName || user.displayName || undefined,
      area: overrides?.area || undefined,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    user?: UserPublicProfile;
    teamUsers?: UserPublicProfile[];
    error?: string;
  };

  if (!response.ok || !data.user) {
    throw new Error(data.error || 'No fue posible sincronizar el perfil de usuario.');
  }

  return {
    user: data.user,
    teamUsers: data.teamUsers || [data.user],
  };
}

export async function fetchWorkspaceSnapshot(): Promise<{
  user: UserPublicProfile;
  teamUsers: UserPublicProfile[];
  categories: Category[];
  products: Product[];
  orders: Order[];
}> {
  const [meRes, catRes, prodRes, ordRes] = await Promise.all([
    apiFetch<{ user: UserPublicProfile; teamUsers: UserPublicProfile[] }>('/api/me'),
    apiFetch<{ categories: Category[] }>('/api/categories'),
    apiFetch<{ products: Product[] }>('/api/products'),
    apiFetch<{ orders: Order[] }>('/api/orders'),
  ]);

  return {
    user: meRes.user,
    teamUsers: meRes.teamUsers,
    categories: catRes.categories,
    products: prodRes.products,
    orders: ordRes.orders,
  };
}

export async function updateOwnProfile(
  _uid: string,
  displayName: string,
  area: OperationalArea
): Promise<void> {
  await apiFetch('/api/me', {
    method: 'PATCH',
    body: JSON.stringify({ displayName, area }),
  });
  notifyDataUpdated();
}

export async function assignUserRole(
  targetUid: string,
  role: UserRole,
  area: OperationalArea,
  _adminUid: string
): Promise<void> {
  await apiFetch(`/api/team/${encodeURIComponent(targetUid)}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role, area }),
  });
  notifyDataUpdated();
}

export async function setUserActiveStatus(targetUid: string, active: boolean): Promise<void> {
  await apiFetch(`/api/team/${encodeURIComponent(targetUid)}/active`, {
    method: 'PATCH',
    body: JSON.stringify({ active }),
  });
  notifyDataUpdated();
}

export async function createCategory(name: string, _actorUid: string): Promise<string> {
  const res = await apiFetch<{ category: Category }>('/api/categories', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  notifyDataUpdated();
  return res.category.id;
}

export async function updateCategory(
  categoryId: string,
  name: string,
  _actorUid: string
): Promise<void> {
  await apiFetch(`/api/categories/${encodeURIComponent(categoryId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
  notifyDataUpdated();
}

export async function deleteCategory(categoryId: string): Promise<void> {
  await apiFetch(`/api/categories/${encodeURIComponent(categoryId)}`, {
    method: 'DELETE',
  });
  notifyDataUpdated();
}

export interface ProductInput {
  sku: string;
  name: string;
  description?: string;
  categoryId?: string;
  category: ProductCategory;
  unit: ProductUnit;
  stock: number;
  minStock: number;
  active: boolean;
}

export async function createProduct(
  input: ProductInput,
  _actorUid: string,
  _actorName: string
): Promise<string> {
  const res = await apiFetch<{ product: Product }>('/api/products', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifyDataUpdated();
  return res.product.id;
}

export async function updateProduct(
  productId: string,
  input: ProductInput,
  _actorUid: string,
  _actorName: string
): Promise<void> {
  await apiFetch(`/api/products/${encodeURIComponent(productId)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
  notifyDataUpdated();
}

export async function seedInitialCatalog(_actorUid: string, _actorName: string): Promise<number> {
  const res = await apiFetch<{ count: number }>('/api/products/seed', {
    method: 'POST',
  });
  notifyDataUpdated();
  return res.count;
}

export async function createInternalOrder(params: {
  requesterUid: string;
  requesterName: string;
  requesterArea: OperationalArea;
  notes: string;
  items: DraftCartItem[];
  activeProfileRole: UserRole;
}): Promise<{ orderId: string; folio: string }> {
  const res = await apiFetch<{ orderId: string; folio: string }>('/api/orders', {
    method: 'POST',
    body: JSON.stringify({
      requesterArea: params.requesterArea,
      notes: params.notes,
      activeProfileRole: params.activeProfileRole,
      items: params.items.map(({ product, quantity }) => ({
        productId: product.id,
        sku: product.sku || 'SOLICITUD',
        productName: product.name,
        unit: product.unit,
        quantity,
      })),
    }),
  });
  notifyDataUpdated();
  return res;
}

export async function fetchOrderItemsAndLogs(
  orderId: string,
  _requesterUid: string,
  _isAdminView: boolean
): Promise<{ items: OrderItem[]; logs: OrderAuditLog[] }> {
  return await apiFetch<{ items: OrderItem[]; logs: OrderAuditLog[] }>(
    `/api/orders/${encodeURIComponent(orderId)}/details`
  );
}

export async function transitionOrderStatus(params: {
  order: Order;
  toStatus: Exclude<OrderStatus, 'Pendiente'>;
  reason: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  await apiFetch(`/api/orders/${encodeURIComponent(params.order.id)}/transition`, {
    method: 'POST',
    body: JSON.stringify({
      toStatus: params.toStatus,
      reason: params.reason,
    }),
  });
  notifyDataUpdated();
}
