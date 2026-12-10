import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// 1. CATEGORIA
export const categories = pgTable('categorias', {
  id: serial('id').primaryKey(),
  name: text('nombre').notNull().unique(),
  updatedByUid: text('actualizado_por_uid').notNull().default(''),
  createdAt: timestamp('creado_en', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('actualizado_en', { withTimezone: true }).defaultNow().notNull(),
});

// 2. PRODUCTO
export const products = pgTable('productos', {
  id: serial('id').primaryKey(),
  sku: text('codigo').notNull().unique(),
  name: text('nombre').notNull(),
  description: text('descripcion').notNull().default(''),
  unit: text('unidad').notNull(),
  stock: doublePrecision('stock_actual').notNull().default(0),
  minStock: doublePrecision('stock_minimo').notNull().default(0),
  active: boolean('activo').notNull().default(true),
  categoryId: integer('categoria_id')
    .references(() => categories.id)
    .notNull(),
  updatedByUid: text('actualizado_por_uid').notNull().default(''),
  updatedByName: text('actualizado_por_nombre').notNull().default(''),
  createdAt: timestamp('creado_en', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('actualizado_en', { withTimezone: true }).defaultNow().notNull(),
});

// 3. USUARIO
export const users = pgTable('usuarios', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  displayName: text('nombre').notNull(),
  role: text('rol').notNull().default('empleado'),
  area: text('sucursal').notNull().default('Sucursal 1'),
  active: boolean('activo').notNull().default(true),
  createdAt: timestamp('creado_en', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('actualizado_en', { withTimezone: true }).defaultNow().notNull(),
});

// 4. PEDIDO
export const orders = pgTable('pedidos', {
  id: serial('id').primaryKey(),
  folio: text('folio').notNull().unique(),
  requesterId: integer('solicitante_id')
    .references(() => users.id)
    .notNull(),
  requesterUid: text('solicitante_uid').notNull(),
  requesterName: text('solicitante_nombre').notNull(),
  requesterArea: text('solicitante_area').notNull(),
  status: text('estado').notNull().default('Pendiente'),
  notes: text('observaciones').notNull().default(''),
  statusReason: text('motivo_estado')
    .notNull()
    .default('Solicitud interna registrada y enviada al almacén'),
  attendedByUid: text('atendido_por_uid').notNull().default(''),
  attendedByName: text('atendido_por_nombre').notNull().default(''),
  createdAt: timestamp('creado_en', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('actualizado_en', { withTimezone: true }).defaultNow().notNull(),
});

// 5. DETALLE_PEDIDO
export const orderItems = pgTable('detalle_pedido', {
  id: serial('id').primaryKey(),
  orderId: integer('pedido_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('producto_id').references(() => products.id),
  sku: text('sku').notNull(),
  productName: text('producto_nombre').notNull(),
  unit: text('unidad').notNull(),
  quantity: doublePrecision('cantidad').notNull(),
  createdAt: timestamp('creado_en', { withTimezone: true }).defaultNow().notNull(),
});

// 6. HISTORIAL_ESTADO
export const orderAuditLogs = pgTable('historial_estado', {
  id: serial('id').primaryKey(),
  orderId: integer('pedido_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  fromStatus: text('estado_anterior').notNull(),
  toStatus: text('estado').notNull(),
  changedById: integer('usuario_id')
    .references(() => users.id)
    .notNull(),
  changedByUid: text('usuario_uid').notNull(),
  changedByName: text('usuario_nombre').notNull(),
  changedByRole: text('usuario_rol').notNull(),
  reason: text('nota').notNull(),
  stockDeducted: boolean('descuento_aplicado').notNull().default(false),
  createdAt: timestamp('creado_en', { withTimezone: true }).defaultNow().notNull(),
});

// Relations
export const categoriesRelations = relations(categories, ({ many }) => ({
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, {
    fields: [products.categoryId],
    references: [categories.id],
  }),
  orderItems: many(orderItems),
}));

export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
  auditLogs: many(orderAuditLogs),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  requester: one(users, {
    fields: [orders.requesterId],
    references: [users.id],
  }),
  items: many(orderItems),
  auditLogs: many(orderAuditLogs),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));

export const orderAuditLogsRelations = relations(orderAuditLogs, ({ one }) => ({
  order: one(orders, {
    fields: [orderAuditLogs.orderId],
    references: [orders.id],
  }),
  changedBy: one(users, {
    fields: [orderAuditLogs.changedById],
    references: [users.id],
  }),
}));
