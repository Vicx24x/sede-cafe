import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  Coffee,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { EmployeeWorkspaceView } from './components/EmployeeWorkspaceView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InventoryView, StockFilter } from './components/InventoryView';
import { OrderDetailDrawer } from './components/OrderDetailDrawer';
import { OrdersView } from './components/OrdersView';
import { SignInView } from './components/SignInView';
import { OrderStatusLabel, StockStatusLabel } from './components/StatusLabel';
import { TeamRolesView } from './components/TeamRolesView';
import { auth, googleProvider } from './lib/firebase';
import {
  ensureUserProfiles,
  fetchWorkspaceSnapshot,
  subscribeDataUpdated,
} from './services/sedeCafeService';
import {
  Category,
  formatNumber,
  formatShortDate,
  Order,
  OrderStatus,
  Product,
  UserPublicProfile,
  UserRole,
} from './types/sedeCafe';

type ActiveTab = 'resumen' | 'pedidos' | 'inventario' | 'equipo';

interface ToastMessage {
  id: number;
  text: string;
  type: 'success' | 'error';
}

function SedeCafeApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserPublicProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Active workspace perspective (warehouse managers can also switch to employee view)
  const [activeViewRole, setActiveViewRole] = useState<UserRole>('empleado');
  const [activeTab, setActiveTab] = useState<ActiveTab>('resumen');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // PostgreSQL-backed workspace collections
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [teamUsers, setTeamUsers] = useState<UserPublicProfile[]>([]);

  // Detail drawers, filters & modals
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [openNewProductModal, setOpenNewProductModal] = useState(false);
  const [inventoryStockFilter, setInventoryStockFilter] = useState<StockFilter>('todos');
  const [ordersStatusFilter, setOrdersStatusFilter] = useState<'Todos' | OrderStatus>('Pendiente');
  const [overviewOrderFilter, setOverviewOrderFilter] = useState<'Todos' | 'Pendiente' | 'Atendido'>('Todos');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, text, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4500);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setUserProfile(null);
        setCategories([]);
        setProducts([]);
        setOrders([]);
        setTeamUsers([]);
        setAuthReady(true);
        return;
      }

      if (!user.emailVerified) {
        setUserProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        let overrides: { displayName?: string; area?: string } | undefined;
        try {
          const raw = sessionStorage.getItem(`sede_cafe_pending_${user.uid}`);
          if (raw) overrides = JSON.parse(raw);
        } catch {
          // ignore storage errors
        }
        const { user: profile, teamUsers: initialTeam } = await ensureUserProfiles(user, overrides);
        try {
          sessionStorage.removeItem(`sede_cafe_pending_${user.uid}`);
        } catch {
          // ignore storage errors
        }
        setUserProfile(profile);
        setTeamUsers(initialTeam);
        setActiveViewRole(profile.role);
        setAuthError(null);
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'No fue posible cargar el perfil de usuario.'
        );
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  const refreshWorkspace = useCallback(
    async (isInitial = false) => {
      if (!auth.currentUser || !auth.currentUser.emailVerified) return;
      if (isInitial) {
        setLoadingProducts(true);
        setLoadingOrders(true);
      }
      try {
        const snapshot = await fetchWorkspaceSnapshot();
        setUserProfile(snapshot.user);
        setTeamUsers(snapshot.teamUsers);
        setCategories(snapshot.categories);
        setProducts(snapshot.products);
        setOrders(snapshot.orders);
      } catch (err) {
        if (isInitial) {
          showToast(
            err instanceof Error
              ? err.message
              : 'No fue posible cargar los datos del servidor.',
            'error'
          );
        }
      } finally {
        if (isInitial) {
          setLoadingProducts(false);
          setLoadingOrders(false);
        }
      }
    },
    [showToast]
  );

  // PostgreSQL workspace sync (initial load + immediate post-mutation refresh + polling)
  useEffect(() => {
    if (!authReady || !firebaseUser || !userProfile?.uid) return;

    void refreshWorkspace(true);

    const unsubscribe = subscribeDataUpdated(() => {
      void refreshWorkspace(false);
    });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshWorkspace(false);
      }
    }, 15000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshWorkspace(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      unsubscribe();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [authReady, firebaseUser, userProfile?.uid, refreshWorkspace]);

  const formatAuthError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('auth/operation-not-allowed')) {
      return 'El inicio con correo y contraseña aún no está habilitado en Firebase Console. Actívalo en Authentication > Sign-in method o usa "Continuar con Google".';
    }
    if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
      return 'Correo electrónico o contraseña incorrectos.';
    }
    if (msg.includes('auth/email-already-in-use')) {
      return 'Ya existe una cuenta registrada con ese correo electrónico.';
    }
    if (msg.includes('auth/weak-password')) {
      return 'La contraseña debe tener al menos 6 caracteres.';
    }
    return msg || 'No fue posible iniciar sesión.';
  };

  const handleSignInGoogle = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignInEmail = async (email: string, password: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (cred.user && !cred.user.emailVerified) {
        await sendEmailVerification(cred.user);
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegisterEmail = async (
    name: string,
    area: string,
    email: string,
    password: string
  ) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: name });
      try {
        sessionStorage.setItem(
          `sede_cafe_pending_${cred.user.uid}`,
          JSON.stringify({ displayName: name, area })
        );
      } catch {
        // ignore storage errors
      }
      await sendEmailVerification(cred.user);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleReloadVerification = async () => {
    if (!firebaseUser) return;
    setAuthLoading(true);
    try {
      await firebaseUser.reload();
      if (auth.currentUser?.emailVerified) {
        let overrides: { displayName?: string; area?: string } | undefined;
        try {
          const raw = sessionStorage.getItem(`sede_cafe_pending_${auth.currentUser.uid}`);
          if (raw) overrides = JSON.parse(raw);
        } catch {
          // ignore storage errors
        }
        const { user: profile, teamUsers: initialTeam } = await ensureUserProfiles(
          auth.currentUser,
          overrides
        );
        try {
          sessionStorage.removeItem(`sede_cafe_pending_${auth.currentUser.uid}`);
        } catch {
          // ignore storage errors
        }
        setFirebaseUser(auth.currentUser);
        setUserProfile(profile);
        setTeamUsers(initialTeam);
        setActiveViewRole(profile.role);
      } else {
        showToast('Tu correo aún aparece como no verificado. Revisa tu bandeja de entrada.', 'error');
      }
    } catch (err) {
      showToast(formatAuthError(err), 'error');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveTab('resumen');
    setSelectedOrderId(null);
  };

  const hasWarehousePermissions = userProfile?.role === 'almacen';
  const isWarehouseMode = hasWarehousePermissions && activeViewRole === 'almacen';

  const visibleOrders = useMemo(() => {
    if (!firebaseUser) return [];
    if (isWarehouseMode) return orders;
    return orders.filter((o) => o.requesterUid === firebaseUser.uid);
  }, [orders, isWarehouseMode, firebaseUser]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  const metrics = useMemo(() => {
    const activeProducts = products.filter((p) => p.active);
    const lowStockProducts = activeProducts.filter((p) => p.stock <= p.minStock);
    const pendingOrders = visibleOrders.filter((o) => o.status === 'Pendiente');
    const inProgressOrders = visibleOrders.filter((o) => o.status === 'En proceso');
    const attendedOrders = visibleOrders.filter((o) => o.status === 'Atendido');
    return {
      activeCount: activeProducts.length,
      lowStockList: lowStockProducts,
      lowStockCount: lowStockProducts.length,
      pendingCount: pendingOrders.length,
      inProgressCount: inProgressOrders.length,
      attendedCount: attendedOrders.length,
    };
  }, [products, visibleOrders]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-neutral-600">
          <div className="w-7 h-7 rounded-lg bg-[#0A0A0A] text-white flex items-center justify-center">
            <Coffee className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
          <span>Cargando espacio de trabajo Sede Café...</span>
        </div>
      </div>
    );
  }

  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2">
        <div className="bg-[#0A0A0A] text-white p-8 md:p-12 flex flex-col justify-between min-h-[240px] lg:min-h-screen">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-white text-[#0A0A0A] flex items-center justify-center">
              <Coffee className="w-4 h-4" aria-hidden="true" />
            </div>
            <span className="font-display text-base font-semibold tracking-tight text-white">
              Sede Café
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.15] text-white max-w-md text-balance">
            Solicita insumos, prepara pedidos y mantén el inventario al día.
          </h1>
        </div>
        <div className="bg-[#FAFAFA] flex items-center justify-center p-8 md:p-12">
          <div className="w-full max-w-[380px] space-y-5">
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#0A0A0A]">
                Verifica tu correo
              </h2>
              <p className="text-sm text-neutral-600 leading-relaxed">
                Enviamos un enlace de verificación a{' '}
                <strong className="font-medium text-[#0A0A0A]">{firebaseUser.email}</strong>.
                Confírmalo para habilitar tu acceso al sistema de Sede Café.
              </p>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleReloadVerification}
                disabled={authLoading}
                className="w-full h-10 px-4 text-sm font-medium text-white bg-[#141416] hover:bg-[#27272A] rounded-md transition-colors cursor-pointer disabled:opacity-60"
              >
                {authLoading ? 'Verificando...' : 'Ya verifiqué mi correo'}
              </button>
              <button
                type="button"
                onClick={() => firebaseUser && sendEmailVerification(firebaseUser).then(() => showToast('Correo de verificación reenviado.'))}
                className="w-full h-10 px-4 text-sm font-medium text-[#0A0A0A] bg-white border border-neutral-200 hover:bg-neutral-100 rounded-md transition-colors cursor-pointer"
              >
                Reenviar enlace
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-2 text-xs text-neutral-500 hover:text-[#0A0A0A] underline underline-offset-4 cursor-pointer"
              >
                Volver a iniciar sesión con otra cuenta
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !userProfile) {
    return (
      <SignInView
        onSignInGoogle={handleSignInGoogle}
        onSignInEmail={handleSignInEmail}
        onRegisterEmail={handleRegisterEmail}
        loading={authLoading}
        error={authError}
      />
    );
  }

  if (userProfile.active === false) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-neutral-200 rounded-xl p-8 text-center space-y-4">
          <div className="w-10 h-10 rounded-lg bg-[#0A0A0A] text-white flex items-center justify-center mx-auto">
            <Coffee className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-semibold text-[#0A0A0A]">
              Cuenta inactiva
            </h1>
            <p className="text-sm text-neutral-600">
              Tu acceso en Sede Café fue dado de baja temporalmente por el área de Almacén.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 text-xs font-medium text-white bg-[#141416] hover:bg-[#27272A] rounded-md transition-colors cursor-pointer"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  const navItems: { id: ActiveTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'resumen', label: 'Resumen', icon: LayoutDashboard },
    { id: 'pedidos', label: 'Bandeja de Pedidos', icon: ClipboardList },
    { id: 'inventario', label: 'Inventario Maestro', icon: Package },
    { id: 'equipo', label: 'Equipo y Perfiles', icon: Users },
  ];

  const currentTabTitle =
    navItems.find((item) => item.id === activeTab)?.label || 'Resumen';

  const switchRoleMode = (role: UserRole) => {
    setActiveViewRole(role);
    setSelectedOrderId(null);
    if (role === 'almacen') {
      setActiveTab('resumen');
    }
    setMobileNavOpen(false);
  };

  if (!isWarehouseMode) {
    return (
      <>
        <EmployeeWorkspaceView
          userProfile={userProfile}
          products={products}
          loadingProducts={loadingProducts}
          orders={visibleOrders}
          loadingOrders={loadingOrders}
          canSwitchToWarehouse={hasWarehousePermissions}
          onSwitchToWarehouse={() => switchRoleMode('almacen')}
          onOpenOrderDetail={(order) => setSelectedOrderId(order.id)}
          onSignOut={handleSignOut}
          onNotify={showToast}
        />

        <OrderDetailDrawer
          order={selectedOrder}
          products={products}
          canManage={false}
          actorUid={firebaseUser.uid}
          actorName={userProfile.displayName}
          onClose={() => setSelectedOrderId(null)}
          onNotify={showToast}
        />

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-5 sm:right-5 z-50 sm:max-w-sm px-4 py-3 rounded-lg border text-sm font-medium shadow-md flex items-center justify-between gap-4 ${
              toast.type === 'error'
                ? 'bg-red-950 text-white border-red-800'
                : 'bg-[#141416] text-white border-neutral-800'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Cerrar notificación"
              className="text-neutral-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col lg:flex-row">
      {/* Mobile Drawer Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-dvh w-64 bg-white border-r border-neutral-200 flex flex-col justify-between transition-transform duration-200 lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5 space-y-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#0A0A0A] text-white flex items-center justify-center shrink-0">
                <Coffee className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="font-display text-base font-bold tracking-tight text-[#0A0A0A] whitespace-nowrap">
                Sede Café
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Cerrar menú"
              className="p-1.5 text-neutral-500 hover:text-[#0A0A0A] lg:hidden cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Role Switcher */}
          <div className="space-y-2 pt-2 border-t border-neutral-100">
            <p className="text-xs font-medium text-neutral-500">Perfil de operación activo</p>
            <div className="grid grid-cols-2 gap-1 p-1 bg-neutral-100 rounded-lg">
              <button
                type="button"
                onClick={() => switchRoleMode('almacen')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  isWarehouseMode
                    ? 'bg-white text-[#0A0A0A] shadow-xs'
                    : 'text-neutral-600 hover:text-[#0A0A0A]'
                }`}
              >
                Almacén
              </button>
              <button
                type="button"
                onClick={() => switchRoleMode('empleado')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  !isWarehouseMode
                    ? 'bg-white text-[#0A0A0A] shadow-xs'
                    : 'text-neutral-600 hover:text-[#0A0A0A]'
                }`}
              >
                Empleado
              </button>
            </div>
          </div>

          {/* Primary Sidebar Links */}
          <nav className="space-y-1" aria-label="Navegación de almacén">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'inventario') {
                      setInventoryStockFilter('todos');
                    }
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#141416] text-white font-medium'
                      : 'text-neutral-600 hover:text-[#0A0A0A] hover:bg-neutral-100/80'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'pedidos' && metrics.pendingCount > 0 && (
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        isActive ? 'text-neutral-200' : 'text-amber-700 font-semibold'
                      }`}
                    >
                      {metrics.pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* User Footer */}
        <div className="p-4 border-t border-neutral-200 space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#0A0A0A] truncate">
              {userProfile.displayName}
            </p>
            <p className="text-xs text-neutral-500 truncate">
              Responsable de Almacén · {userProfile.area}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-neutral-700 bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white border-b border-neutral-200 px-4 md:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir menú lateral"
              className="p-2 -ml-2 text-neutral-600 hover:text-[#0A0A0A] lg:hidden shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-[#0A0A0A] truncate">
              Almacén / {currentTabTitle}
            </span>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('inventario');
                setOpenNewProductModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#141416] rounded-md hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Registrar producto</span>
            </button>
          </div>
        </header>

        {/* Viewport Body */}
        <main className="flex-1 p-4 md:p-8 max-w-[1320px] w-full mx-auto space-y-6">
          {/* Overview Tab (Resumen) */}
          {activeTab === 'resumen' && (
            <div className="space-y-8">
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#0A0A0A]">
                  Resumen
                </h1>
                <p className="text-sm text-neutral-500">
                  Control centralizado de productos, atención a solicitudes internas y descuento automático de inventario.
                </p>
              </div>

              {/* 4-column Interactive KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setInventoryStockFilter('todos');
                    setActiveTab('inventario');
                  }}
                  className="bg-white border border-neutral-200 rounded-xl p-5 space-y-1 text-left hover:border-neutral-300 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-neutral-500">
                    Productos activos en catálogo
                  </p>
                  <p className="font-mono text-2xl font-semibold text-[#0A0A0A] tabular-nums">
                    {formatNumber(metrics.activeCount)}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInventoryStockFilter('bajo');
                    setActiveTab('inventario');
                  }}
                  className="bg-white border border-neutral-200 rounded-xl p-5 space-y-1 text-left hover:border-neutral-300 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-neutral-500">
                    Alertas bajo stock mínimo
                  </p>
                  <p
                    className={`font-mono text-2xl font-semibold tabular-nums ${
                      metrics.lowStockCount > 0 ? 'text-rose-600' : 'text-[#0A0A0A]'
                    }`}
                  >
                    {formatNumber(metrics.lowStockCount)}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOrdersStatusFilter('Pendiente');
                    setActiveTab('pedidos');
                  }}
                  className="bg-white border border-neutral-200 rounded-xl p-5 space-y-1 text-left hover:border-neutral-300 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-neutral-500">
                    Pedidos pendientes por atender
                  </p>
                  <p className="font-mono text-2xl font-semibold text-[#0A0A0A] tabular-nums">
                    {formatNumber(metrics.pendingCount + metrics.inProgressCount)}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOrdersStatusFilter('Atendido');
                    setActiveTab('pedidos');
                  }}
                  className="bg-white border border-neutral-200 rounded-xl p-5 space-y-1 text-left hover:border-neutral-300 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-neutral-500">Pedidos atendidos</p>
                  <p className="font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
                    {formatNumber(metrics.attendedCount)}
                  </p>
                </button>
              </div>

              {/* 2-Column Operational Split */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Recent Orders */}
                <section className="lg:col-span-7 bg-white border border-neutral-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <h2 className="font-display text-base font-semibold text-[#0A0A0A]">
                        Solicitudes en almacén
                      </h2>
                      <div className="inline-flex items-center p-0.5 bg-neutral-100 rounded-lg">
                        {(
                          [
                            { id: 'Todos', label: 'Recientes' },
                            { id: 'Pendiente', label: 'Pendientes' },
                            { id: 'Atendido', label: 'Atendidos' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setOverviewOrderFilter(opt.id)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                              overviewOrderFilter === opt.id
                                ? 'bg-white text-[#0A0A0A] shadow-xs'
                                : 'text-neutral-600 hover:text-[#0A0A0A]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOrdersStatusFilter(overviewOrderFilter);
                        setActiveTab('pedidos');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-neutral-700 hover:text-[#0A0A0A] cursor-pointer whitespace-nowrap"
                    >
                      <span>Ver todos</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {(() => {
                    const overviewOrders = visibleOrders.filter((o) =>
                      overviewOrderFilter === 'Todos' ? true : o.status === overviewOrderFilter
                    );
                    if (overviewOrders.length === 0) {
                      return (
                        <div className="p-8 text-center">
                          <p className="text-sm text-neutral-500">
                            {overviewOrderFilter === 'Pendiente'
                              ? 'No hay solicitudes pendientes en este momento.'
                              : overviewOrderFilter === 'Atendido'
                              ? 'No hay solicitudes atendidas registradas todavía.'
                              : 'Aún no hay solicitudes internas enviadas por el equipo.'}
                          </p>
                        </div>
                      );
                    }
                    return (
                      <div className="divide-y divide-neutral-100">
                        {overviewOrders.slice(0, 6).map((order) => (
                          <button
                            key={order.id}
                            type="button"
                            onClick={() => setSelectedOrderId(order.id)}
                            className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-neutral-50/70 transition-colors cursor-pointer"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 text-sm">
                                <span className="font-mono text-xs font-medium text-[#0A0A0A] tabular-nums">
                                  {order.folio}
                                </span>
                                <span aria-hidden="true" className="text-neutral-300">
                                  ·
                                </span>
                                <span className="font-medium text-neutral-800 truncate">
                                  {order.requesterName} ({order.requesterArea})
                                </span>
                              </div>
                              <p className="text-xs text-neutral-500 truncate">
                                {order.itemCount} {order.itemCount === 1 ? 'producto' : 'productos'} ·{' '}
                                {order.statusReason}
                              </p>
                            </div>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <OrderStatusLabel status={order.status} />
                              <span className="text-xs font-mono tabular-nums text-neutral-400">
                                {formatShortDate(order.updatedAt || order.createdAt)}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </section>

                {/* Low Stock Alerts */}
                <section className="lg:col-span-5 bg-white border border-neutral-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden="true" />
                      <h2 className="font-display text-base font-semibold text-[#0A0A0A]">
                        Insumos en stock mínimo
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInventoryStockFilter('bajo');
                        setActiveTab('inventario');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-neutral-700 hover:text-[#0A0A0A] cursor-pointer whitespace-nowrap"
                    >
                      <span>Ver inventario</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {metrics.lowStockList.length === 0 ? (
                    <div className="p-8 text-center space-y-2">
                      <p className="text-sm font-medium text-neutral-800">
                        {products.length === 0
                          ? 'Inventario sin productos registrados'
                          : 'Todos los insumos por encima del mínimo'}
                      </p>
                      <p className="text-xs text-neutral-500">
                        {products.length === 0
                          ? 'Entra a Inventario Maestro para registrar productos o cargar el catálogo base.'
                          : 'No hay artículos con alertas de reabastecimiento en este momento.'}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-neutral-100">
                      {metrics.lowStockList.slice(0, 6).map((prod) => (
                        <div
                          key={prod.id}
                          className="px-5 py-3 flex items-center justify-between gap-4"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#0A0A0A] truncate">
                              {prod.name}
                            </p>
                            <p className="text-xs text-neutral-500 font-mono tabular-nums">
                              {prod.sku} · Mínimo: {formatNumber(prod.minStock)} {prod.unit}
                            </p>
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <p className="text-sm font-mono tabular-nums font-semibold text-[#0A0A0A]">
                              {formatNumber(prod.stock)} {prod.unit}
                            </p>
                            <StockStatusLabel stock={prod.stock} minStock={prod.minStock} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* Orders Tab */}
          {activeTab === 'pedidos' && (
            <OrdersView
              orders={visibleOrders}
              products={products}
              lowStockCount={metrics.lowStockCount}
              loading={loadingOrders}
              canManage={isWarehouseMode}
              actorUid={firebaseUser.uid}
              actorName={userProfile.displayName}
              onSelectOrder={(order) => setSelectedOrderId(order.id)}
              onGoToLowStock={() => {
                setInventoryStockFilter('bajo');
                setActiveTab('inventario');
              }}
              onNotify={showToast}
              externalStatusFilter={ordersStatusFilter}
              onStatusFilterChange={setOrdersStatusFilter}
            />
          )}

          {/* Inventory Tab */}
          {activeTab === 'inventario' && (
            <InventoryView
              products={products}
              categories={categories}
              loading={loadingProducts}
              canManage={isWarehouseMode}
              actorUid={firebaseUser.uid}
              actorName={userProfile.displayName}
              onNotify={showToast}
              externalOpenNewModal={openNewProductModal}
              onCloseExternalNewModal={() => setOpenNewProductModal(false)}
              externalStockFilter={inventoryStockFilter}
              onStockFilterChange={setInventoryStockFilter}
            />
          )}

          {/* Team & Profile Tab */}
          {activeTab === 'equipo' && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#0A0A0A]">
                  Equipo y Perfiles
                </h1>
                <p className="text-sm text-neutral-500">
                  Administra roles, sucursales y cuentas activas de Sede Café.
                </p>
              </div>
              <TeamRolesView
                currentUser={userProfile}
                users={teamUsers}
                canManageRoles={isWarehouseMode}
                onNotify={showToast}
              />
            </div>
          )}
        </main>
      </div>

      {/* Order Detail & Audit Log Slide-Over */}
      <OrderDetailDrawer
        order={selectedOrder}
        products={products}
        canManage={isWarehouseMode}
        actorUid={firebaseUser.uid}
        actorName={userProfile.displayName}
        onClose={() => setSelectedOrderId(null)}
        onNotify={showToast}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-5 sm:right-5 z-50 sm:max-w-sm px-4 py-3 rounded-lg border text-sm font-medium shadow-md flex items-center justify-between gap-4 ${
            toast.type === 'error'
              ? 'bg-red-950 text-white border-red-800'
              : 'bg-slate-900 text-white border-slate-800'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Cerrar notificación"
            className="text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SedeCafeApp />
    </ErrorBoundary>
  );
}
