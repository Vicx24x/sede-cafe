import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  categories,
  orderAuditLogs,
  orderItems,
  orders,
  products,
  users,
} from './schema.ts';
import {
  Category,
  generateFolio,
  Order,
  OrderAuditLog,
  OrderItem,
  OrderItemPreview,
  OrderStatus,
  Product,
  ProductUnit,
  SCHEMA_LIMITS,
  UserRole,
  WORKSPACE_ID,
} from '../types/sedeCafe.ts';
import { ApiUserProfile } from './users.ts';

export class InsufficientStockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InsufficientStockError';
  }
}

export class DomainError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function clampString(value: string, max: number): string {
  return value.trim().slice(0, max);
}

// ============================================================================
// CATEGORIES
// ============================================================================

function mapCategoryRow(row: typeof categories.$inferSelect): Category {
  return {
    id: String(row.id),
    name: row.name,
    workspaceId: WORKSPACE_ID,
    updatedByUid: row.updatedByUid,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCategories(): Promise<Category[]> {
  try {
    const rows = await db.select().from(categories).orderBy(asc(categories.name));
    return rows.map(mapCategoryRow);
  } catch (error) {
    console.error('Database error in listCategories:', error);
    throw new Error('No fue posible cargar las categorías.', { cause: error });
  }
}

export async function createDbCategory(name: string, actorUid: string): Promise<Category> {
  const safeName = clampString(name, SCHEMA_LIMITS.CATEGORY_MAX);
  if (safeName.length < SCHEMA_LIMITS.CATEGORY_MIN) {
    throw new DomainError('El nombre de la categoría debe tener al menos 2 caracteres.');
  }
  try {
    const inserted = await db
      .insert(categories)
      .values({
        name: safeName,
        updatedByUid: actorUid,
      })
      .returning();
    return mapCategoryRow(inserted[0]);
  } catch (error: unknown) {
    const pgErr = error as { code?: string };
    if (pgErr?.code === '23505') {
      throw new DomainError(`La categoría "${safeName}" ya existe.`, 409);
    }
    console.error('Database error in createDbCategory:', error);
    throw new Error('No fue posible crear la categoría.', { cause: error });
  }
}

export async function updateDbCategory(
  categoryId: number,
  name: string,
  actorUid: string
): Promise<Category> {
  const safeName = clampString(name, SCHEMA_LIMITS.CATEGORY_MAX);
  if (safeName.length < SCHEMA_LIMITS.CATEGORY_MIN) {
    throw new DomainError('El nombre de la categoría debe tener al menos 2 caracteres.');
  }
  try {
    const updated = await db
      .update(categories)
      .set({
        name: safeName,
        updatedByUid: actorUid,
        updatedAt: new Date(),
      })
      .where(eq(categories.id, categoryId))
      .returning();
    if (!updated[0]) {
      throw new DomainError('Categoría no encontrada.', 404);
    }
    return mapCategoryRow(updated[0]);
  } catch (error: unknown) {
    if (error instanceof DomainError) throw error;
    const pgErr = error as { code?: string };
    if (pgErr?.code === '23505') {
      throw new DomainError(`La categoría "${safeName}" ya existe.`, 409);
    }
    console.error('Database error in updateDbCategory:', error);
    throw new Error('No fue posible actualizar la categoría.', { cause: error });
  }
}

export async function deleteDbCategory(categoryId: number): Promise<void> {
  try {
    const linked = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.categoryId, categoryId))
      .limit(1);

    if (linked.length > 0) {
      throw new DomainError(
        'No se puede eliminar esta categoría porque tiene productos asignados.'
      );
    }

    await db.delete(categories).where(eq(categories.id, categoryId));
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database error in deleteDbCategory:', error);
    throw new Error('No fue posible eliminar la categoría.', { cause: error });
  }
}

async function resolveOrCreateCategoryId(
  txOrDb: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
  categoryName: string,
  categoryIdStr: string | undefined,
  actorUid: string
): Promise<{ id: number; name: string }> {
  const parsedId = categoryIdStr ? Number(categoryIdStr) : NaN;
  if (!Number.isNaN(parsedId) && parsedId > 0) {
    const byId = await txOrDb
      .select()
      .from(categories)
      .where(eq(categories.id, parsedId))
      .limit(1);
    if (byId[0] && byId[0].name.toLowerCase() === categoryName.trim().toLowerCase()) {
      return { id: byId[0].id, name: byId[0].name };
    }
  }

  const safeName = clampString(categoryName, SCHEMA_LIMITS.CATEGORY_MAX);
  const existing = await txOrDb
    .select()
    .from(categories)
    .where(sql`LOWER(${categories.name}) = LOWER(${safeName})`)
    .limit(1);

  if (existing[0]) {
    return { id: existing[0].id, name: existing[0].name };
  }

  const created = await txOrDb
    .insert(categories)
    .values({
      name: safeName,
      updatedByUid: actorUid,
    })
    .returning();
  return { id: created[0].id, name: created[0].name };
}

// ============================================================================
// PRODUCTS
// ============================================================================

export async function listProducts(): Promise<Product[]> {
  try {
    const rows = await db
      .select({
        product: products,
        categoryName: categories.name,
      })
      .from(products)
      .innerJoin(categories, eq(products.categoryId, categories.id))
      .orderBy(asc(products.name));

    return rows.map(({ product, categoryName }) => ({
      id: String(product.id),
      sku: product.sku,
      name: product.name,
      description: product.description || '',
      categoryId: String(product.categoryId),
      category: categoryName,
      unit: product.unit as ProductUnit,
      stock: product.stock,
      minStock: product.minStock,
      active: product.active,
      workspaceId: WORKSPACE_ID,
      updatedByUid: product.updatedByUid,
      updatedByName: product.updatedByName,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database error in listProducts:', error);
    throw new Error('No fue posible cargar el catálogo de productos.', { cause: error });
  }
}

export interface ProductPayload {
  sku: string;
  name: string;
  description?: string;
  categoryId?: string;
  category: string;
  unit: ProductUnit;
  stock: number;
  minStock: number;
  active: boolean;
}

export async function createDbProduct(
  input: ProductPayload,
  actorUid: string,
  actorName: string
): Promise<Product> {
  const sku = clampString(input.sku.toUpperCase(), SCHEMA_LIMITS.SKU_MAX);
  const name = clampString(input.name, SCHEMA_LIMITS.NAME_MAX);
  const description = clampString(input.description || '', SCHEMA_LIMITS.DESCRIPTION_MAX);
  const categoryName = clampString(input.category, SCHEMA_LIMITS.CATEGORY_MAX);

  if (!SCHEMA_LIMITS.SKU_PATTERN.test(sku) || sku.length < SCHEMA_LIMITS.SKU_MIN) {
    throw new DomainError('El SKU debe tener entre 2 y 32 caracteres alfanuméricos o guiones.');
  }
  if (name.length < SCHEMA_LIMITS.NAME_MIN) {
    throw new DomainError('El nombre del producto debe tener al menos 2 caracteres.');
  }
  if (categoryName.length < SCHEMA_LIMITS.CATEGORY_MIN) {
    throw new DomainError('Selecciona o indica una categoría válida.');
  }

  try {
    return await db.transaction(async (tx) => {
      const cat = await resolveOrCreateCategoryId(tx, categoryName, input.categoryId, actorUid);
      const inserted = await tx
        .insert(products)
        .values({
          sku,
          name,
          description,
          categoryId: cat.id,
          unit: input.unit,
          stock: Math.max(0, Number(input.stock) || 0),
          minStock: Math.max(0, Number(input.minStock) || 0),
          active: input.active,
          updatedByUid: actorUid,
          updatedByName: clampString(actorName, SCHEMA_LIMITS.DISPLAY_NAME_MAX),
        })
        .returning();

      const p = inserted[0];
      return {
        id: String(p.id),
        sku: p.sku,
        name: p.name,
        description: p.description,
        categoryId: String(cat.id),
        category: cat.name,
        unit: p.unit as ProductUnit,
        stock: p.stock,
        minStock: p.minStock,
        active: p.active,
        workspaceId: WORKSPACE_ID,
        updatedByUid: p.updatedByUid,
        updatedByName: p.updatedByName,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      };
    });
  } catch (error: unknown) {
    if (error instanceof DomainError) throw error;
    const pgErr = error as { code?: string };
    if (pgErr?.code === '23505') {
      throw new DomainError(`Ya existe un producto registrado con el SKU ${sku}.`, 409);
    }
    console.error('Database error in createDbProduct:', error);
    throw new Error('No fue posible registrar el producto.', { cause: error });
  }
}

export async function updateDbProduct(
  productId: number,
  input: ProductPayload,
  actorUid: string,
  actorName: string
): Promise<Product> {
  const sku = clampString(input.sku.toUpperCase(), SCHEMA_LIMITS.SKU_MAX);
  const name = clampString(input.name, SCHEMA_LIMITS.NAME_MAX);
  const description = clampString(input.description || '', SCHEMA_LIMITS.DESCRIPTION_MAX);
  const categoryName = clampString(input.category, SCHEMA_LIMITS.CATEGORY_MAX);

  if (!SCHEMA_LIMITS.SKU_PATTERN.test(sku) || sku.length < SCHEMA_LIMITS.SKU_MIN) {
    throw new DomainError('El SKU debe tener entre 2 y 32 caracteres alfanuméricos o guiones.');
  }
  if (name.length < SCHEMA_LIMITS.NAME_MIN) {
    throw new DomainError('El nombre del producto debe tener al menos 2 caracteres.');
  }
  if (categoryName.length < SCHEMA_LIMITS.CATEGORY_MIN) {
    throw new DomainError('Selecciona o indica una categoría válida.');
  }

  try {
    return await db.transaction(async (tx) => {
      const cat = await resolveOrCreateCategoryId(tx, categoryName, input.categoryId, actorUid);
      const updated = await tx
        .update(products)
        .set({
          sku,
          name,
          description,
          categoryId: cat.id,
          unit: input.unit,
          stock: Math.max(0, Number(input.stock) || 0),
          minStock: Math.max(0, Number(input.minStock) || 0),
          active: input.active,
          updatedByUid: actorUid,
          updatedByName: clampString(actorName, SCHEMA_LIMITS.DISPLAY_NAME_MAX),
          updatedAt: new Date(),
        })
        .where(eq(products.id, productId))
        .returning();

      if (!updated[0]) {
        throw new DomainError('Producto no encontrado.', 404);
      }

      const p = updated[0];
      return {
        id: String(p.id),
        sku: p.sku,
        name: p.name,
        description: p.description,
        categoryId: String(cat.id),
        category: cat.name,
        unit: p.unit as ProductUnit,
        stock: p.stock,
        minStock: p.minStock,
        active: p.active,
        workspaceId: WORKSPACE_ID,
        updatedByUid: p.updatedByUid,
        updatedByName: p.updatedByName,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      };
    });
  } catch (error: unknown) {
    if (error instanceof DomainError) throw error;
    const pgErr = error as { code?: string };
    if (pgErr?.code === '23505') {
      throw new DomainError(`Ya existe otro producto con el SKU ${sku}.`, 409);
    }
    console.error('Database error in updateDbProduct:', error);
    throw new Error('No fue posible actualizar el producto.', { cause: error });
  }
}

export async function seedDbCatalog(actorUid: string, actorName: string): Promise<number> {
  const initialItems: ProductPayload[] = [
    {
      sku: 'GRA-001',
      name: 'Café en grano espresso',
      description: 'Bolsa 1 kg tueste medio para barra espresso',
      category: 'Grano',
      unit: 'bolsa',
      stock: 24,
      minStock: 10,
      active: true,
    },
    {
      sku: 'GRA-002',
      name: 'Café en grano para filtrado',
      description: 'Bolsa 1 kg origen altura para métodos',
      category: 'Grano',
      unit: 'bolsa',
      stock: 18,
      minStock: 8,
      active: true,
    },
    {
      sku: 'GRA-003',
      name: 'Café descafeinado',
      description: 'Bolsa 1 kg proceso lavado sin cafeína',
      category: 'Grano',
      unit: 'bolsa',
      stock: 6,
      minStock: 6,
      active: true,
    },
    {
      sku: 'LAC-001',
      name: 'Leche entera',
      description: 'Caja tetrapak barista 1 L',
      category: 'Lácteos',
      unit: 'L',
      stock: 120,
      minStock: 60,
      active: true,
    },
    {
      sku: 'LAC-002',
      name: 'Leche deslactosada',
      description: 'Caja tetrapak barista 1 L',
      category: 'Lácteos',
      unit: 'L',
      stock: 80,
      minStock: 40,
      active: true,
    },
    {
      sku: 'LAC-003',
      name: 'Leche de avena',
      description: 'Bebida vegetal barista 1 L',
      category: 'Lácteos',
      unit: 'L',
      stock: 3,
      minStock: 12,
      active: true,
    },
    {
      sku: 'LAC-004',
      name: 'Crema para batir',
      description: 'Envase UHT 1 L',
      category: 'Lácteos',
      unit: 'L',
      stock: 14,
      minStock: 8,
      active: true,
    },
    {
      sku: 'JAR-001',
      name: 'Jarabe de vainilla',
      description: 'Botella 750 ml sabor vainilla',
      category: 'Jarabes',
      unit: 'pz',
      stock: 12,
      minStock: 6,
      active: true,
    },
    {
      sku: 'JAR-002',
      name: 'Jarabe de caramelo',
      description: 'Botella 750 ml sabor caramelo',
      category: 'Jarabes',
      unit: 'pz',
      stock: 9,
      minStock: 6,
      active: true,
    },
    {
      sku: 'JAR-003',
      name: 'Jarabe de avellana',
      description: 'Botella 750 ml sabor avellana',
      category: 'Jarabes',
      unit: 'pz',
      stock: 2,
      minStock: 5,
      active: true,
    },
    {
      sku: 'DES-001',
      name: 'Vaso 8 oz',
      description: 'Paquete con 50 vasos térmicos',
      category: 'Desechables',
      unit: 'paquete',
      stock: 40,
      minStock: 20,
      active: true,
    },
    {
      sku: 'DES-002',
      name: 'Vaso 12 oz',
      description: 'Paquete con 50 vasos térmicos',
      category: 'Desechables',
      unit: 'paquete',
      stock: 35,
      minStock: 20,
      active: true,
    },
    {
      sku: 'DES-003',
      name: 'Tapa para vaso 12 oz',
      description: 'Paquete con 50 tapas biodegradables',
      category: 'Desechables',
      unit: 'paquete',
      stock: 30,
      minStock: 20,
      active: true,
    },
    {
      sku: 'DES-004',
      name: 'Popotes',
      description: 'Caja dispensadora biodegradable',
      category: 'Desechables',
      unit: 'caja',
      stock: 8,
      minStock: 4,
      active: true,
    },
    {
      sku: 'DES-005',
      name: 'Servilletas',
      description: 'Paquete interdoble',
      category: 'Desechables',
      unit: 'paquete',
      stock: 60,
      minStock: 30,
      active: true,
    },
    {
      sku: 'LIM-001',
      name: 'Detergente multiusos',
      description: 'Bidón concentrado grado alimenticio',
      category: 'Limpieza',
      unit: 'L',
      stock: 10,
      minStock: 5,
      active: true,
    },
    {
      sku: 'LIM-003',
      name: 'Bolsas para basura',
      description: 'Paquete rollo uso rudo',
      category: 'Limpieza',
      unit: 'paquete',
      stock: 25,
      minStock: 10,
      active: true,
    },
  ];

  const safeActor = clampString(actorName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  try {
    return await db.transaction(async (tx) => {
      let createdCount = 0;
      for (const item of initialItems) {
        const cat = await resolveOrCreateCategoryId(tx, item.category, undefined, actorUid);
        const inserted = await tx
          .insert(products)
          .values({
            sku: item.sku,
            name: item.name,
            description: item.description || '',
            categoryId: cat.id,
            unit: item.unit,
            stock: item.stock,
            minStock: item.minStock,
            active: item.active,
            updatedByUid: actorUid,
            updatedByName: safeActor,
          })
          .onConflictDoNothing({ target: products.sku })
          .returning({ id: products.id });
        if (inserted.length > 0) createdCount += 1;
      }
      return createdCount;
    });
  } catch (error) {
    console.error('Database error in seedDbCatalog:', error);
    throw new Error('No fue posible cargar el catálogo inicial.', { cause: error });
  }
}

// ============================================================================
// ORDERS, ITEMS & AUDIT LOGS
// ============================================================================

export async function listOrdersForUser(user: ApiUserProfile): Promise<Order[]> {
  try {
    const orderRows =
      user.role === 'almacen'
        ? await db.select().from(orders).orderBy(desc(orders.createdAt))
        : await db
            .select()
            .from(orders)
            .where(eq(orders.requesterUid, user.uid))
            .orderBy(desc(orders.createdAt));

    if (orderRows.length === 0) return [];

    const orderIds = orderRows.map((o) => o.id);
    const itemRows = await db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds))
      .orderBy(asc(orderItems.id));

    const itemsByOrder = new Map<number, OrderItemPreview[]>();
    for (const row of itemRows) {
      const list = itemsByOrder.get(row.orderId) || [];
      list.push({
        productId: row.productId !== null ? String(row.productId) : `custom_${row.id}`,
        sku: row.sku,
        productName: row.productName,
        unit: row.unit as ProductUnit,
        quantity: row.quantity,
      });
      itemsByOrder.set(row.orderId, list);
    }

    return orderRows.map((o) => {
      const preview = itemsByOrder.get(o.id) || [];
      const totalUnits = preview.reduce((sum, item) => sum + item.quantity, 0);
      return {
        id: String(o.id),
        folio: o.folio,
        workspaceId: WORKSPACE_ID,
        requesterUid: o.requesterUid,
        requesterName: o.requesterName,
        requesterArea: o.requesterArea,
        status: o.status as OrderStatus,
        notes: o.notes,
        statusReason: o.statusReason,
        itemCount: preview.length,
        totalUnits,
        itemsPreview: preview,
        attendedByUid: o.attendedByUid || undefined,
        attendedByName: o.attendedByName || undefined,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database error in listOrdersForUser:', error);
    throw new Error('No fue posible cargar las solicitudes.', { cause: error });
  }
}

export interface CreateOrderItemInput {
  productId: string;
  sku: string;
  productName: string;
  unit: ProductUnit;
  quantity: number;
}

export async function createDbOrder(params: {
  requester: ApiUserProfile;
  requesterArea: string;
  notes: string;
  items: CreateOrderItemInput[];
  activeProfileRole: UserRole;
}): Promise<{ orderId: string; folio: string }> {
  const safeNotes = clampString(params.notes || '', SCHEMA_LIMITS.NOTES_MAX);
  if (params.items.length === 0 && safeNotes.length < 3) {
    throw new DomainError(
      'Agrega al menos un insumo o describe lo que te hace falta antes de enviar.'
    );
  }
  if (params.items.length > SCHEMA_LIMITS.MAX_ORDER_ITEMS) {
    throw new DomainError(`Máximo ${SCHEMA_LIMITS.MAX_ORDER_ITEMS} líneas por solicitud.`);
  }

  const cleanItems: CreateOrderItemInput[] =
    params.items.length > 0
      ? params.items.map((item) => ({
          productId: item.productId,
          sku: clampString(item.sku || 'SOLICITUD', SCHEMA_LIMITS.SKU_MAX),
          productName: clampString(item.productName, SCHEMA_LIMITS.NAME_MAX),
          unit: item.unit,
          quantity: Math.max(0.01, Number(item.quantity) || 1),
        }))
      : [
          {
            productId: `custom_nota_${Date.now()}`,
            sku: 'SOLICITUD',
            productName: clampString(safeNotes, SCHEMA_LIMITS.NAME_MAX),
            unit: 'pz',
            quantity: 1,
          },
        ];

  const folio = generateFolio();
  const safeName = clampString(params.requester.displayName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  const safeArea = clampString(params.requesterArea || params.requester.area, 40);

  try {
    return await db.transaction(async (tx) => {
      const insertedOrder = await tx
        .insert(orders)
        .values({
          folio,
          requesterId: params.requester.id,
          requesterUid: params.requester.uid,
          requesterName: safeName,
          requesterArea: safeArea.length >= 2 ? safeArea : 'Sucursal 1',
          status: 'Pendiente',
          notes: safeNotes,
          statusReason: 'Solicitud interna registrada y enviada al almacén',
        })
        .returning();

      const createdOrder = insertedOrder[0];

      for (const item of cleanItems) {
        const numericProdId =
          !item.productId.startsWith('custom_') && /^\d+$/.test(item.productId)
            ? Number(item.productId)
            : null;

        await tx.insert(orderItems).values({
          orderId: createdOrder.id,
          productId: numericProdId,
          sku: item.sku,
          productName: item.productName,
          unit: item.unit,
          quantity: item.quantity,
        });
      }

      await tx.insert(orderAuditLogs).values({
        orderId: createdOrder.id,
        fromStatus: 'Nuevo',
        toStatus: 'Pendiente',
        changedById: params.requester.id,
        changedByUid: params.requester.uid,
        changedByName: safeName,
        changedByRole: params.activeProfileRole,
        reason: 'Solicitud registrada y enviada al almacén',
        stockDeducted: false,
      });

      return { orderId: String(createdOrder.id), folio };
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database error in createDbOrder:', error);
    throw new Error('No fue posible registrar la solicitud en la base de datos.', {
      cause: error,
    });
  }
}

export async function getDbOrderDetails(
  orderId: number,
  user: ApiUserProfile
): Promise<{ items: OrderItem[]; logs: OrderAuditLog[] }> {
  try {
    const orderRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    const order = orderRows[0];
    if (!order) {
      throw new DomainError('Pedido no encontrado.', 404);
    }
    if (user.role !== 'almacen' && order.requesterUid !== user.uid) {
      throw new DomainError('No tienes permisos para ver este pedido.', 403);
    }

    const [itemRows, logRows] = await Promise.all([
      db
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId))
        .orderBy(asc(orderItems.id)),
      db
        .select()
        .from(orderAuditLogs)
        .where(eq(orderAuditLogs.orderId, orderId))
        .orderBy(asc(orderAuditLogs.createdAt), asc(orderAuditLogs.id)),
    ]);

    return {
      items: itemRows.map((row) => ({
        id: String(row.id),
        orderId: String(row.orderId),
        requesterUid: order.requesterUid,
        productId: row.productId !== null ? String(row.productId) : `custom_${row.id}`,
        sku: row.sku,
        productName: row.productName,
        unit: row.unit as ProductUnit,
        quantity: row.quantity,
        createdAt: row.createdAt.toISOString(),
      })),
      logs: logRows.map((row) => ({
        id: String(row.id),
        orderId: String(row.orderId),
        requesterUid: order.requesterUid,
        fromStatus: row.fromStatus as OrderAuditLog['fromStatus'],
        toStatus: row.toStatus as OrderStatus,
        changedByUid: row.changedByUid,
        changedByName: row.changedByName,
        changedByRole: row.changedByRole as UserRole,
        reason: row.reason,
        stockDeducted: row.stockDeducted,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database error in getDbOrderDetails:', error);
    throw new Error('No fue posible cargar la bitácora del pedido.', { cause: error });
  }
}

export async function transitionDbOrderStatus(params: {
  orderId: number;
  toStatus: Exclude<OrderStatus, 'Pendiente'>;
  reason: string;
  actor: ApiUserProfile;
}): Promise<void> {
  const safeReason = clampString(params.reason, SCHEMA_LIMITS.REASON_MAX);
  if (safeReason.length < SCHEMA_LIMITS.REASON_MIN) {
    throw new DomainError(
      'Debes indicar un motivo de al menos 3 caracteres para la bitácora.'
    );
  }

  const safeActor = clampString(params.actor.displayName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);

  try {
    await db.transaction(async (tx) => {
      const orderRows = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, params.orderId))
        .limit(1);

      const currentOrder = orderRows[0];
      if (!currentOrder) {
        throw new DomainError('El pedido ya no existe.', 404);
      }
      if (currentOrder.status === 'Atendido' || currentOrder.status === 'Rechazado') {
        throw new DomainError(
          `El pedido ya se encuentra en estado terminal (${currentOrder.status}).`,
          409
        );
      }
      if (params.toStatus === 'En proceso' && currentOrder.status !== 'Pendiente') {
        throw new DomainError('Solo los pedidos Pendientes pueden pasar a En proceso.', 409);
      }

      if (params.toStatus === 'Atendido') {
        const items = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, params.orderId));

        if (items.length === 0) {
          throw new DomainError('No se encontraron líneas de producto asociadas a este pedido.');
        }

        const qtyByProduct = new Map<number, { name: string; unit: string; qty: number }>();
        for (const item of items) {
          if (item.productId === null) continue;
          const prev = qtyByProduct.get(item.productId);
          qtyByProduct.set(item.productId, {
            name: item.productName,
            unit: item.unit,
            qty: (prev?.qty ?? 0) + item.quantity,
          });
        }

        for (const [productId, reqInfo] of qtyByProduct.entries()) {
          // Atomic conditional update: stock_actual can never drop below zero
          const updatedProd = await tx
            .update(products)
            .set({
              stock: sql`ROUND((${products.stock} - ${reqInfo.qty})::numeric, 3)::double precision`,
              updatedByUid: params.actor.uid,
              updatedByName: safeActor,
              updatedAt: new Date(),
            })
            .where(and(eq(products.id, productId), gte(products.stock, reqInfo.qty)))
            .returning({ id: products.id });

          if (updatedProd.length === 0) {
            const currentProdRows = await tx
              .select({ name: products.name, stock: products.stock, unit: products.unit })
              .from(products)
              .where(eq(products.id, productId))
              .limit(1);

            if (!currentProdRows[0]) {
              throw new InsufficientStockError(
                `El producto "${reqInfo.name}" no existe en el catálogo maestro.`
              );
            }
            const p = currentProdRows[0];
            throw new InsufficientStockError(
              `Existencia insuficiente de "${p.name}": disponible ${p.stock} ${p.unit}, solicitado ${reqInfo.qty} ${reqInfo.unit}.`
            );
          }
        }
      }

      await tx
        .update(orders)
        .set({
          status: params.toStatus,
          statusReason: safeReason,
          attendedByUid: params.actor.uid,
          attendedByName: safeActor,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, params.orderId));

      await tx.insert(orderAuditLogs).values({
        orderId: params.orderId,
        fromStatus: currentOrder.status,
        toStatus: params.toStatus,
        changedById: params.actor.id,
        changedByUid: params.actor.uid,
        changedByName: safeActor,
        changedByRole: 'almacen',
        reason: safeReason,
        stockDeducted: params.toStatus === 'Atendido',
      });
    });
  } catch (error) {
    if (error instanceof InsufficientStockError || error instanceof DomainError) {
      throw error;
    }
    console.error('Database error in transitionDbOrderStatus:', error);
    throw new Error('No fue posible actualizar el estado del pedido.', { cause: error });
  }
}

export async function ensureUserRowExistsForActor(uid: string): Promise<ApiUserProfile | null> {
  const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (!rows[0]) return null;
  const r = rows[0];
  return {
    id: r.id,
    uid: r.uid,
    email: r.email,
    displayName: r.displayName,
    role: r.role === 'almacen' ? 'almacen' : 'empleado',
    area: r.area,
    active: r.active,
    workspaceId: WORKSPACE_ID,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}
