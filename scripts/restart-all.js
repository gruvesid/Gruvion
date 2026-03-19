#!/usr/bin/env node
/**
 * Restart all dev services: stop then start.
 * Runs from repo root so PowerShell scripts find ./scripts/*.ps1.
 * Usage: pnpm restart:all  (or node scripts/restart-all.js)
 */
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..');
const scriptDir = path.join(repoRoot, 'scripts');
const restartPs1 = path.join(scriptDir, 'restart-all-services.ps1');

console.log('Restarting all services (stop then start)...');
console.log('Repo root:', repoRoot);
console.log('');

// Use shell: false so the path with spaces (e.g. "OneDrive - Gruve AI") is passed as one argument.
// With shell: true, PowerShell was receiving -File "C:\...\OneDrive" and failing.
const result = spawnSync(
  'powershell',
  ['-ExecutionPolicy', 'Bypass', '-NoProfile', '-File', restartPs1],
  {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: false,
  }
);

process.exit(result.status ?? 1);
