#!/usr/bin/env bash
set -euo pipefail
npm ci
npm run validate
npm test
npm run check
npm run build
npm run verify:dist
node scripts/guards.mjs
