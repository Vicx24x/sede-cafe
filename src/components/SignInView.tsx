import { useState } from 'react';
import { Coffee } from 'lucide-react';

interface SignInViewProps {
  onSignInGoogle: () => Promise<void>;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onRegisterEmail: (name: string, area: string, email: string, password: string) => Promise<void>;
  loading: boolean;
  error: string | null;
}

export function SignInView({
  onSignInGoogle,
  onSignInEmail,
  onRegisterEmail,
  loading,
  error,
}: SignInViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!email.trim() || !password) {
      setLocalError('Ingresa tu correo electrónico y contraseña.');
      return;
    }

    if (mode === 'register') {
      if (name.trim().length < 2) {
        setLocalError('Ingresa tu nombre completo (mínimo 2 caracteres).');
        return;
      }
      if (area.trim().length < 2) {
        setLocalError('Ingresa tu sucursal o área (mínimo 2 caracteres).');
        return;
      }
      if (password.length < 8) {
        setLocalError('La contraseña debe tener mínimo 8 caracteres.');
        return;
      }
      await onRegisterEmail(name.trim(), area.trim(), email.trim(), password);
    } else {
      await onSignInEmail(email.trim(), password);
    }
  };

  const displayError = localError || error;

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2">
      {/* Left 50% Matte Black Panel */}
      <div className="bg-[#0A0A0A] text-white p-8 md:p-12 flex flex-col justify-between min-h-[260px] lg:min-h-screen">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-white text-[#0A0A0A] flex items-center justify-center shrink-0">
            <Coffee className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-white">
            Sede Café
          </span>
        </div>

        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.15] text-white max-w-md text-balance mt-12 lg:mt-0">
          Solicita insumos, prepara pedidos y mantén el inventario al día.
        </h1>
      </div>

      {/* Right 50% Clean Alabaster Form Panel */}
      <div className="bg-[#FAFAFA] flex items-center justify-center p-8 md:p-12">
        <div className="w-full max-w-[360px] space-y-6">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#0A0A0A]">
              {mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta de empleado'}
            </h2>
            <p className="text-sm text-neutral-500">
              {mode === 'login'
                ? 'Pedidos internos e inventario de Sede Café.'
                : 'Con ella podrás solicitar insumos y ver el estado de tus pedidos.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="auth-name" className="block text-xs font-medium text-neutral-800">
                    Nombre completo
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white border border-neutral-200 rounded-md text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 focus:border-neutral-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auth-area" className="block text-xs font-medium text-neutral-800">
                    Sucursal o área
                  </label>
                  <input
                    id="auth-area"
                    type="text"
                    required
                    minLength={2}
                    maxLength={40}
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="Ej. Sucursal 1"
                    className="w-full h-10 px-3 text-sm bg-white border border-neutral-200 rounded-md text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 focus:border-neutral-400"
                  />
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-neutral-800">
                Correo electrónico
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-neutral-200 rounded-md text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 focus:border-neutral-400"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-medium text-neutral-800">
                Contraseña
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'register' ? 8 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-neutral-200 rounded-md text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 focus:border-neutral-400"
              />
              {mode === 'register' && (
                <p className="text-xs text-neutral-500">Mínimo 8 caracteres.</p>
              )}
            </div>

            {displayError && (
              <div
                role="alert"
                className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700 leading-relaxed"
              >
                {displayError}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 px-4 text-sm font-medium text-white bg-[#141416] hover:bg-[#27272A] rounded-md transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading
                ? 'Procesando...'
                : mode === 'login'
                ? 'Iniciar sesión'
                : 'Crear cuenta'}
            </button>
          </form>

          <p className="text-xs text-neutral-500 text-center">
            {mode === 'login' ? (
              <>
                ¿Eres empleado y aún no tienes cuenta?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setLocalError(null);
                  }}
                  className="text-[#0A0A0A] font-medium underline underline-offset-4 hover:text-neutral-700 cursor-pointer"
                >
                  Crea tu cuenta
                </button>
              </>
            ) : (
              <>
                ¿Ya tienes cuenta?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setLocalError(null);
                  }}
                  className="text-[#0A0A0A] font-medium underline underline-offset-4 hover:text-neutral-700 cursor-pointer"
                >
                  Inicia sesión
                </button>
              </>
            )}
          </p>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-neutral-200" />
            <span className="shrink-0 mx-3 text-xs text-neutral-400">o</span>
            <div className="flex-grow border-t border-neutral-200" />
          </div>

          <button
            type="button"
            onClick={onSignInGoogle}
            disabled={loading}
            className="w-full h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-[#0A0A0A] bg-white border border-neutral-200 hover:bg-neutral-100 rounded-md transition-colors disabled:opacity-60 cursor-pointer"
          >
            <span>Continuar con Google</span>
          </button>
        </div>
      </div>
    </div>
  );
}
