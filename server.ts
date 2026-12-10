// Carga las variables de .env ANTES que cualquier otro módulo.
// (Los imports de ES se evalúan en orden: si dotenv se cargara después,
// el pool de PostgreSQL de src/db/index.ts ya se habría creado sin credenciales.)
import 'dotenv/config';
import express, { Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { AuthRequest, requireAuth } from './src/middleware/auth.ts';
import {
  assignDbUserRole,
  getOrCreateUser,
  listAllUsers,
  setDbUserActiveStatus,
  updateOwnDbProfile,
} from './src/db/users.ts';
import {
  createDbCategory,
  createDbOrder,
  createDbProduct,
  deleteDbCategory,
  DomainError,
  getDbOrderDetails,
  InsufficientStockError,
  listCategories,
  listOrdersForUser,
  listProducts,
  seedDbCatalog,
  transitionDbOrderStatus,
  updateDbCategory,
  updateDbProduct,
} from './src/db/repository.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// "npm run dev" pasa --dev: siempre modo desarrollo (Vite en vivo), aunque el .env diga production.
const isProduction = process.env.NODE_ENV === 'production' && !process.argv.includes('--dev');
const modeLabel = isProduction ? 'production' : 'development';

const app = express();
// En la VM la app corre detrás de Nginx (proxy inverso con HTTPS).
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Prueba rápida de que el servidor y PostgreSQL responden (no requiere sesión).
app.get('/api/health', async (_req, res) => {
  try {
    await db.execute(sql`select 1`);
    res.json({ ok: true, db: 'ok', env: modeLabel });
  } catch (error) {
    console.error('Health check: PostgreSQL no responde:', error);
    res.status(503).json({ ok: false, db: 'error' });
  }
});

function handleRouteError(res: Response, error: unknown, fallback: string) {
  if (error instanceof InsufficientStockError) {
    return res.status(409).json({ error: error.message, code: 'INSUFFICIENT_STOCK' });
  }
  if (error instanceof DomainError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  const msg = error instanceof Error ? error.message : fallback;
  return res.status(500).json({ error: msg || fallback });
}

async function resolveActor(req: AuthRequest, res: Response) {
  const decoded = req.user;
  if (!decoded || !decoded.uid) {
    res.status(401).json({ error: 'Sesión no válida.' });
    return null;
  }
  const email = decoded.email || `${decoded.uid}@sedecafe.local`;
  const user = await getOrCreateUser(decoded.uid, email, {
    displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
  });
  return user;
}

// ============================================================================
// AUTHENTICATED PROFILE & TEAM ROUTES
// ============================================================================

app.post('/api/me/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const decoded = req.user!;
    const email = decoded.email || `${decoded.uid}@sedecafe.local`;
    const body = req.body as { displayName?: string; area?: string } | undefined;
    const user = await getOrCreateUser(decoded.uid, email, {
      displayName: body?.displayName || (typeof decoded.name === 'string' ? decoded.name : undefined),
      area: body?.area,
    });
    const teamUsers = user.role === 'almacen' ? await listAllUsers() : [user];
    res.json({ user, teamUsers });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible sincronizar el usuario.');
  }
});

app.get('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveActor(req, res);
    if (!user) return;
    const teamUsers = user.role === 'almacen' ? await listAllUsers() : [user];
    res.json({ user, teamUsers });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible cargar el perfil.');
  }
});

app.patch('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveActor(req, res);
    if (!user) return;
    if (!user.active) return res.status(403).json({ error: 'Cuenta inactiva.' });

    const { displayName, area } = req.body as { displayName: string; area: string };
    const updated = await updateOwnDbProfile(user.uid, displayName, area);
    res.json({ user: updated });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible actualizar tu perfil.');
  }
});

app.patch('/api/team/:uid/role', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo el personal de Almacén puede cambiar roles.' });
    }
    const { role, area } = req.body as { role: 'empleado' | 'almacen'; area: string };
    const updated = await assignDbUserRole(String(req.params.uid), role, area);
    res.json({ user: updated });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible cambiar el perfil.');
  }
});

app.patch('/api/team/:uid/active', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo el personal de Almacén puede modificar cuentas.' });
    }
    const { active } = req.body as { active: boolean };
    const updated = await setDbUserActiveStatus(String(req.params.uid), Boolean(active));
    res.json({ user: updated });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible actualizar el estado de la cuenta.');
  }
});

// ============================================================================
// CATEGORIES ROUTES
// ============================================================================

app.get('/api/categories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active) return res.status(403).json({ error: 'Cuenta inactiva.' });
    const rows = await listCategories();
    res.json({ categories: rows });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible cargar categorías.');
  }
});

app.post('/api/categories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo Almacén puede crear categorías.' });
    }
    const { name } = req.body as { name: string };
    const created = await createDbCategory(name, actor.uid);
    res.status(201).json({ category: created });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible crear la categoría.');
  }
});

app.patch('/api/categories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo Almacén puede editar categorías.' });
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de categoría inválido.' });
    }
    const { name } = req.body as { name: string };
    const updated = await updateDbCategory(id, name, actor.uid);
    res.json({ category: updated });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible actualizar la categoría.');
  }
});

app.delete('/api/categories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo Almacén puede eliminar categorías.' });
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de categoría inválido.' });
    }
    await deleteDbCategory(id);
    res.json({ ok: true });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible eliminar la categoría.');
  }
});

// ============================================================================
// PRODUCTS ROUTES
// ============================================================================

app.get('/api/products', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active) return res.status(403).json({ error: 'Cuenta inactiva.' });
    const rows = await listProducts();
    res.json({ products: rows });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible cargar productos.');
  }
});

app.post('/api/products', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo Almacén puede registrar productos.' });
    }
    const created = await createDbProduct(req.body, actor.uid, actor.displayName);
    res.status(201).json({ product: created });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible registrar el producto.');
  }
});

app.put('/api/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo Almacén puede editar productos.' });
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de producto inválido.' });
    }
    const updated = await updateDbProduct(id, req.body, actor.uid, actor.displayName);
    res.json({ product: updated });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible actualizar el producto.');
  }
});

app.post('/api/products/seed', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo Almacén puede cargar el catálogo base.' });
    }
    const count = await seedDbCatalog(actor.uid, actor.displayName);
    res.json({ count });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible cargar el catálogo inicial.');
  }
});

// ============================================================================
// ORDERS ROUTES
// ============================================================================

app.get('/api/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active) return res.status(403).json({ error: 'Cuenta inactiva.' });
    const rows = await listOrdersForUser(actor);
    res.json({ orders: rows });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible cargar las solicitudes.');
  }
});

app.post('/api/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active) return res.status(403).json({ error: 'Cuenta inactiva.' });

    const { requesterArea, notes, items, activeProfileRole } = req.body as {
      requesterArea: string;
      notes: string;
      items: Array<{
        productId: string;
        sku: string;
        productName: string;
        unit: 'kg' | 'g' | 'L' | 'ml' | 'pz' | 'caja' | 'bolsa' | 'paquete';
        quantity: number;
      }>;
      activeProfileRole: 'empleado' | 'almacen';
    };

    const result = await createDbOrder({
      requester: actor,
      requesterArea: requesterArea || actor.area,
      notes: notes || '',
      items: Array.isArray(items) ? items : [],
      activeProfileRole: activeProfileRole === 'almacen' ? 'almacen' : 'empleado',
    });

    res.status(201).json(result);
  } catch (error) {
    handleRouteError(res, error, 'No fue posible registrar el pedido.');
  }
});

app.get('/api/orders/:id/details', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active) return res.status(403).json({ error: 'Cuenta inactiva.' });

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de pedido inválido.' });
    }
    const details = await getDbOrderDetails(id, actor);
    res.json(details);
  } catch (error) {
    handleRouteError(res, error, 'No fue posible cargar el detalle del pedido.');
  }
});

app.post('/api/orders/:id/transition', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = await resolveActor(req, res);
    if (!actor) return;
    if (!actor.active || actor.role !== 'almacen') {
      return res.status(403).json({ error: 'Solo el personal de Almacén puede cambiar estados.' });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de pedido inválido.' });
    }

    const { toStatus, reason } = req.body as {
      toStatus: 'En proceso' | 'Atendido' | 'Rechazado';
      reason: string;
    };

    await transitionDbOrderStatus({
      orderId: id,
      toStatus,
      reason,
      actor,
    });
    res.json({ ok: true });
  } catch (error) {
    handleRouteError(res, error, 'No fue posible cambiar el estado del pedido.');
  }
});

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC HOSTING
// ============================================================================

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    const hashedAssetsDir = path.join(distDir, 'assets');

    // Rutas /api inexistentes: responder JSON en vez de devolver la página de la app.
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'Ruta no encontrada.' });
    });

    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          // Los JS/CSS de Vite llevan hash en el nombre: se pueden cachear un año.
          // Todo lo demás (index.html, sw.js, manifest) se revalida siempre.
          if (path.dirname(filePath) === hashedAssetsDir) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // En la VM conviene HOST=127.0.0.1 para que solo Nginx pueda llegar al puerto 3000.
  const host = process.env.HOST || '0.0.0.0';
  app.listen(port, host, () => {
    console.log(`Sede Café server running on http://${host}:${port} (${modeLabel})`);
  });
}

startServer();
