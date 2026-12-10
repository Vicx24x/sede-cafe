export type UserRole = 'empleado' | 'almacen';

export type OperationalArea = string;

export type ProductCategory = string;

export type ProductUnit =
  | 'kg'
  | 'g'
  | 'L'
  | 'ml'
  | 'pz'
  | 'caja'
  | 'bolsa'
  | 'paquete';

export type OrderStatus = 'Pendiente' | 'En proceso' | 'Atendido' | 'Rechazado';

export type DateInput = string | Date | null | undefined;

export const WORKSPACE_ID = 'sede-cafe' as const;

export const PRODUCT_CATEGORIES: string[] = [
  'Grano',
  'Jarabes',
  'Desechables',
  'Lácteos',
  'Limpieza',
  'Café y Bebidas',
  'Lácteos y Syrups',
  'Descartables y Empaques',
  'Limpieza y Mantenimiento',
  'Material Operativo',
];

export const PRODUCT_UNITS: ProductUnit[] = [
  'kg',
  'g',
  'L',
  'ml',
  'pz',
  'caja',
  'bolsa',
  'paquete',
];

export const OPERATIONAL_AREAS: OperationalArea[] = [
  'Barra',
  'Cocina',
  'Caja',
  'Salón',
  'Almacén',
  'Administración',
];

export const EMPLOYEE_REQUEST_AREAS: OperationalArea[] = [
  'Barra',
  'Cocina',
  'Caja',
  'Salón',
];

export const ORDER_STATUSES: OrderStatus[] = [
  'Pendiente',
  'En proceso',
  'Atendido',
  'Rechazado',
];

export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  SKU_PATTERN: /^[a-zA-Z0-9_-]+$/,
  FOLIO_PATTERN: /^[A-Z0-9-]+$/,
  NAME_MIN: 2,
  NAME_MAX: 120,
  DESCRIPTION_MAX: 300,
  CATEGORY_MIN: 2,
  CATEGORY_MAX: 60,
  DISPLAY_NAME_MIN: 2,
  DISPLAY_NAME_MAX: 80,
  SKU_MIN: 2,
  SKU_MAX: 32,
  NOTES_MAX: 300,
  REASON_MIN: 3,
  REASON_MAX: 300,
  MAX_ORDER_ITEMS: 25,
};

export interface UserPublicProfile {
  id?: number;
  uid: string;
  email?: string;
  displayName: string;
  role: UserRole;
  area: OperationalArea;
  active?: boolean;
  workspaceId: typeof WORKSPACE_ID;
  createdAt?: DateInput;
  updatedAt?: DateInput;
}

export interface Category {
  id: string;
  name: string;
  workspaceId: typeof WORKSPACE_ID;
  updatedByUid: string;
  createdAt?: DateInput;
  updatedAt?: DateInput;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  description?: string;
  categoryId?: string;
  category: ProductCategory;
  unit: ProductUnit;
  stock: number;
  minStock: number;
  active: boolean;
  workspaceId: typeof WORKSPACE_ID;
  updatedByUid: string;
  updatedByName: string;
  createdAt?: DateInput;
  updatedAt?: DateInput;
}

export interface OrderItemPreview {
  productId: string;
  sku: string;
  productName: string;
  unit: ProductUnit;
  quantity: number;
}

export interface Order {
  id: string;
  folio: string;
  workspaceId: typeof WORKSPACE_ID;
  requesterUid: string;
  requesterName: string;
  requesterArea: OperationalArea;
  status: OrderStatus;
  notes: string;
  statusReason: string;
  itemCount: number;
  totalUnits: number;
  itemsPreview: OrderItemPreview[];
  attendedByUid?: string;
  attendedByName?: string;
  createdAt?: DateInput;
  updatedAt?: DateInput;
}

export interface OrderItem {
  id: string;
  orderId: string;
  requesterUid: string;
  productId: string;
  sku: string;
  productName: string;
  unit: ProductUnit;
  quantity: number;
  createdAt?: DateInput;
}

export interface OrderAuditLog {
  id: string;
  orderId: string;
  requesterUid: string;
  fromStatus: 'Nuevo' | 'Pendiente' | 'En proceso';
  toStatus: OrderStatus;
  changedByUid: string;
  changedByName: string;
  changedByRole: UserRole;
  reason: string;
  stockDeducted: boolean;
  createdAt?: DateInput;
}

export interface DraftCartItem {
  product: Product;
  quantity: number;
}

function toDate(value?: DateInput): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatTimestamp(ts?: DateInput): string {
  const date = toDate(ts);
  if (!date) return 'Pendiente de sincronización';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortDate(ts?: DateInput): string {
  const date = toDate(ts);
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('es-MX', {
    maximumFractionDigits: 2,
  }).format(value);
}

export function sanitizeId(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 64);
}

export function generateFolio(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `SC-${yy}${mm}${dd}-${rand}`;
}
