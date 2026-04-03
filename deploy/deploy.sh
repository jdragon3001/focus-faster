#!/usr/bin/env bash
set -euo pipefail

# Focus Server Deployment Script
# Run from the project root on the server

DEPLOY_DIR="/opt/focus"
DATA_DIR="/var/lib/focus"

echo "==> Building web frontend..."
cd web
npm ci --production=false
npx vite build
cd ..

echo "==> Building server..."
cd server
npm ci --production=false
npx tsc
cd ..

echo "==> Deploying to ${DEPLOY_DIR}..."
sudo mkdir -p "${DEPLOY_DIR}/server" "${DEPLOY_DIR}/web/dist" "${DATA_DIR}"

# Copy server build
sudo rsync -a --delete server/dist/ "${DEPLOY_DIR}/server/dist/"
sudo rsync -a --delete server/node_modules/ "${DEPLOY_DIR}/server/node_modules/"
sudo cp server/package.json "${DEPLOY_DIR}/server/"

# Copy web build
sudo rsync -a --delete web/dist/ "${DEPLOY_DIR}/web/dist/"

# Fix ownership
sudo chown -R focus:focus "${DEPLOY_DIR}" "${DATA_DIR}"

echo "==> Restarting service..."
sudo systemctl restart focus-server

echo "==> Checking health..."
sleep 2
if curl -sf http://localhost:3000/health > /dev/null; then
    echo "==> Deploy successful! Server is healthy."
else
    echo "==> WARNING: Health check failed. Check: journalctl -u focus-server -f"
    exit 1
fi
