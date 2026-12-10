# Sede Café — Inventario y Pedidos Internos

Sistema para el registro de productos e insumos, pedidos internos de empleados hacia almacén,
seguimiento de estados (Pendiente → En proceso → Atendido / Rechazado) y descuento automático de existencias.

**Stack:** React 19 + Vite + Tailwind (interfaz instalable en el celular como PWA) · Node.js + Express (API) ·
PostgreSQL + Drizzle ORM · Firebase Authentication (correo/contraseña y Google).

## Correr en tu computadora

Requisitos: Node.js 24 LTS y PostgreSQL.

1. `npm install`
2. Copia `.env.example` como `.env` y pon los datos de tu PostgreSQL local y tu correo en `ADMIN_EMAILS`.
3. Crea las tablas: `npm run db:push`
4. Modo desarrollo: `npm run dev` y abre http://localhost:3000

Modo producción en local: `npm run build` y luego `npm start`.

## Desplegar en Azure (máquina virtual Ubuntu)

La guía completa está en [`deploy/GUIA_DESPLIEGUE_AZURE.md`](deploy/GUIA_DESPLIEGUE_AZURE.md).
Resumen: VM Ubuntu 24.04 → Node 24 + PostgreSQL + Nginx → `git clone` → `.env` → `npm ci` →
`npm run db:push` → `npm run build` → servicio systemd (`deploy/sede-cafe.service`) →
Nginx (`deploy/nginx-sede-cafe.conf`) → HTTPS con Certbot → dominio autorizado en Firebase.

Para actualizar la VM después de subir cambios a GitHub: `bash deploy/actualizar.sh`

## Scripts

| Script | Qué hace |
| --- | --- |
| `npm run dev` | Servidor + Vite en modo desarrollo |
| `npm run build` | Compila la interfaz en `dist/` |
| `npm start` | Servidor en producción (sirve `dist/` y la API) |
| `npm run db:push` | Crea/actualiza las tablas en PostgreSQL a partir de `src/db/schema.ts` |
| `npm run demo:semana` | Carga datos de demostración: 9 colaboradores de prueba y 56 pedidos de los últimos 7 días con bitácora y existencias coherentes. Si se vuelve a correr, reemplaza la demo anterior con fechas al día |
| `npm run demo:semana -- --borrar` | Borra solo los datos de demostración (pedidos y colaboradores `demo-…`) |
| `GET /api/health` | Comprueba que el servidor y la base de datos responden |
