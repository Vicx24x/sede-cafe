#!/usr/bin/env bash
# Actualiza Sede Café en la VM con lo último que subiste a GitHub.
# Uso (dentro de la carpeta del proyecto en la VM):  bash deploy/actualizar.sh
set -euo pipefail

cd "$(dirname "$0")/.."

echo "==> Descargando cambios de GitHub"
git pull --ff-only

echo "==> Instalando dependencias"
npm ci --no-audit --no-fund

echo "==> Compilando la interfaz (Vite)"
npm run build

echo "==> Reiniciando el servicio"
sudo systemctl restart sede-cafe
sleep 4

echo "==> Comprobando que responde"
curl -fsS http://127.0.0.1:3000/api/health && echo
echo "Listo. Si cambiaste src/db/schema.ts, corre también: npm run db:push"
