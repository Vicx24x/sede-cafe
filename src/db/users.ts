import { asc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';
import { SCHEMA_LIMITS, UserRole, WORKSPACE_ID } from '../types/sedeCafe.ts';

function clampString(value: string, max: number): string {
  return value.trim().slice(0, max);
}

/**
 * Correos que siempre entran con perfil de Almacén (administradores iniciales).
 * Se configuran en .env con ADMIN_EMAILS=correo1@x.com,correo2@y.com
 * (no se escriben en el código porque el repositorio es público).
 */
function getBootstrapAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export interface ApiUserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  area: string;
  active: boolean;
  workspaceId: typeof WORKSPACE_ID;
  createdAt: string;
  updatedAt: string;
}

function mapUserRow(row: typeof users.$inferSelect): ApiUserProfile {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    role: row.role === 'almacen' ? 'almacen' : 'empleado',
    area: row.area,
    active: row.active,
    workspaceId: WORKSPACE_ID,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  overrides?: { displayName?: string; area?: string }
): Promise<ApiUserProfile> {
  try {
    const isAdmin = getBootstrapAdminEmails().includes(email.toLowerCase());
    const rawName = clampString(
      overrides?.displayName || email.split('@')[0] || 'Colaborador',
      SCHEMA_LIMITS.DISPLAY_NAME_MAX
    );
    const safeName = rawName.length >= SCHEMA_LIMITS.DISPLAY_NAME_MIN ? rawName : 'Colaborador';
    const rawArea = clampString(
      overrides?.area || (isAdmin ? 'Almacén' : 'Sucursal 1'),
      40
    );
    const safeArea = rawArea.length >= 2 ? rawArea : 'Sucursal 1';

    const result = await db
      .insert(users)
      .values({
        uid,
        email: clampString(email, 160),
        displayName: safeName,
        role: isAdmin ? 'almacen' : 'empleado',
        area: safeArea,
        active: true,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: isAdmin
          ? {
              // Un correo de ADMIN_EMAILS conserva siempre el perfil de Almacén,
              // aunque su cuenta se haya creado antes de configurar la variable.
              email: clampString(email, 160),
              role: 'almacen',
              updatedAt: new Date(),
            }
          : {
              email: clampString(email, 160),
              updatedAt: new Date(),
            },
      })
      .returning();

    return mapUserRow(result[0]);
  } catch (error) {
    console.error('Database error in getOrCreateUser:', error);
    throw new Error('No fue posible sincronizar el perfil de usuario en la base de datos.', {
      cause: error,
    });
  }
}

export async function getUserByUid(uid: string): Promise<ApiUserProfile | null> {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] ? mapUserRow(rows[0]) : null;
  } catch (error) {
    console.error('Database error in getUserByUid:', error);
    throw new Error('No fue posible consultar el usuario.', { cause: error });
  }
}

export async function listAllUsers(): Promise<ApiUserProfile[]> {
  try {
    const rows = await db.select().from(users).orderBy(asc(users.displayName));
    return rows.map(mapUserRow);
  } catch (error) {
    console.error('Database error in listAllUsers:', error);
    throw new Error('No fue posible cargar el directorio del equipo.', { cause: error });
  }
}

export async function updateOwnDbProfile(
  uid: string,
  displayName: string,
  area: string
): Promise<ApiUserProfile> {
  const safeName = clampString(displayName, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  const safeArea = clampString(area, 40);
  if (safeName.length < SCHEMA_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('El nombre debe tener al menos 2 caracteres.');
  }
  if (safeArea.length < 2) {
    throw new Error('La sucursal o área debe tener al menos 2 caracteres.');
  }

  try {
    const updated = await db
      .update(users)
      .set({
        displayName: safeName,
        area: safeArea,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid))
      .returning();

    if (!updated[0]) {
      throw new Error('Usuario no encontrado.');
    }
    return mapUserRow(updated[0]);
  } catch (error) {
    if (error instanceof Error && error.message === 'Usuario no encontrado.') {
      throw error;
    }
    console.error('Database error in updateOwnDbProfile:', error);
    throw new Error('No fue posible actualizar tu perfil.', { cause: error });
  }
}

export async function assignDbUserRole(
  targetUid: string,
  role: UserRole,
  area: string
): Promise<ApiUserProfile> {
  const safeArea = clampString(area, 40);
  try {
    const updated = await db
      .update(users)
      .set({
        role: role === 'almacen' ? 'almacen' : 'empleado',
        area: safeArea.length >= 2 ? safeArea : 'Sucursal 1',
        updatedAt: new Date(),
      })
      .where(eq(users.uid, targetUid))
      .returning();

    if (!updated[0]) {
      throw new Error('Colaborador no encontrado.');
    }
    return mapUserRow(updated[0]);
  } catch (error) {
    if (error instanceof Error && error.message === 'Colaborador no encontrado.') {
      throw error;
    }
    console.error('Database error in assignDbUserRole:', error);
    throw new Error('No fue posible cambiar el perfil del colaborador.', { cause: error });
  }
}

export async function setDbUserActiveStatus(
  targetUid: string,
  active: boolean
): Promise<ApiUserProfile> {
  try {
    const updated = await db
      .update(users)
      .set({
        active,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, targetUid))
      .returning();

    if (!updated[0]) {
      throw new Error('Colaborador no encontrado.');
    }
    return mapUserRow(updated[0]);
  } catch (error) {
    if (error instanceof Error && error.message === 'Colaborador no encontrado.') {
      throw error;
    }
    console.error('Database error in setDbUserActiveStatus:', error);
    throw new Error('No fue posible actualizar el estado de la cuenta.', { cause: error });
  }
}
