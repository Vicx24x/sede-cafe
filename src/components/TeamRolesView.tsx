import { useState } from 'react';
import { Shield, UserCheck } from 'lucide-react';
import { assignUserRole, setUserActiveStatus, updateOwnProfile } from '../services/sedeCafeService';
import {
  formatShortDate,
  OPERATIONAL_AREAS,
  OperationalArea,
  UserPublicProfile,
  UserRole,
} from '../types/sedeCafe';

interface TeamRolesViewProps {
  currentUser: UserPublicProfile;
  users: UserPublicProfile[];
  canManageRoles: boolean;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function TeamRolesView({
  currentUser,
  users,
  canManageRoles,
  onNotify,
}: TeamRolesViewProps) {
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [area, setArea] = useState<OperationalArea>(currentUser.area);
  const [savingSelf, setSavingSelf] = useState(false);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);

  const handleSaveSelf = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSelf(true);
    try {
      await updateOwnProfile(currentUser.uid, displayName, area);
      onNotify('Perfil operativo actualizado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar tu perfil.', 'error');
    } finally {
      setSavingSelf(false);
    }
  };

  const handleRoleChange = async (
    target: UserPublicProfile,
    nextRole: UserRole,
    nextArea: OperationalArea
  ) => {
    setUpdatingUid(target.uid);
    try {
      await assignUserRole(target.uid, nextRole, nextArea, currentUser.uid);
      onNotify(
        `Perfil de ${target.displayName} actualizado a ${
          nextRole === 'almacen' ? 'Almacén' : 'Empleado'
        }.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo cambiar el perfil.', 'error');
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleToggleActive = async (target: UserPublicProfile) => {
    const nextActive = target.active === false;
    setUpdatingUid(target.uid);
    try {
      await setUserActiveStatus(target.uid, nextActive);
      onNotify(
        nextActive
          ? `Cuenta de ${target.displayName} reactivada.`
          : `Cuenta de ${target.displayName} dada de baja.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo cambiar el estado.', 'error');
    } finally {
      setUpdatingUid(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Own Profile Settings */}
      <form
        onSubmit={handleSaveSelf}
        className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl space-y-5"
      >
        <div className="border-b border-slate-200 pb-4">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Mi perfil operativo en Sede Café
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Define cómo aparece tu nombre y área predeterminada en cada solicitud y bitácora.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="self-name" className="block text-xs font-medium text-slate-700">
              Nombre visible
            </label>
            <input
              id="self-name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="self-area" className="block text-xs font-medium text-slate-700">
              Sucursal o área habitual
            </label>
            <input
              id="self-area"
              type="text"
              required
              minLength={2}
              maxLength={40}
              list="self-area-options"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="Ej. Sucursal 1"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
            <datalist id="self-area-options">
              {OPERATIONAL_AREAS.map((opt) => (
                <option key={opt} value={opt} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-slate-500">
            Rol asignado:{' '}
            <strong className="font-medium text-slate-800">
              {currentUser.role === 'almacen' ? 'Almacén' : 'Empleado'}
            </strong>
          </span>
          <button
            type="submit"
            disabled={savingSelf}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {savingSelf ? 'Guardando...' : 'Guardar perfil'}
          </button>
        </div>
      </form>

      {/* Team Directory (Warehouse Staff Management) */}
      {canManageRoles && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Directorio de colaboradores y permisos
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Administra qué colaboradores operan con perfil Empleado o con permisos de Almacén.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Colaborador</th>
                  <th className="py-2.5 px-4">Área</th>
                  <th className="py-2.5 px-4">Perfil actual</th>
                  <th className="py-2.5 px-4">Estado</th>
                  <th className="py-2.5 px-4">Registro</th>
                  <th className="py-2.5 px-4 text-right">Cambiar perfil / acceso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {users.map((u) => {
                  const isSelf = u.uid === currentUser.uid;
                  const isActive = u.active !== false;
                  return (
                    <tr key={u.uid} className={`hover:bg-slate-50/70 transition-colors ${!isActive ? 'opacity-65' : ''}`}>
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {u.displayName}
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-slate-500">· Tú</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{u.area}</td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800">
                          {u.role === 'almacen' ? (
                            <Shield className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          )}
                          <span>{u.role === 'almacen' ? 'Almacén' : 'Empleado'}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span className={isActive ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                          {isActive ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-500">
                        {formatShortDate(u.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isSelf ? (
                          <span className="text-xs text-slate-400">Sesión activa</span>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-2">
                            <select
                              aria-label={`Rol para ${u.displayName}`}
                              value={u.role}
                              disabled={updatingUid === u.uid}
                              onChange={(e) =>
                                handleRoleChange(u, e.target.value as UserRole, u.area)
                              }
                              className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                            >
                              <option value="empleado">Empleado</option>
                              <option value="almacen">Almacén</option>
                            </select>
                            <button
                              type="button"
                              disabled={updatingUid === u.uid}
                              onClick={() => handleToggleActive(u)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              {isActive ? 'Desactivar' : 'Reactivar'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
