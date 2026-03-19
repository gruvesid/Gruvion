#!/usr/bin/env node
/**
 * Restart only the AI service (port 8001/8000). Use after changing ai-service code (e.g. vectorstore).
 * Run from repo root: pnpm restart:ai  or  node scripts/restart-ai-only.js
 */
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const fs = require('fs');

const repoRoot = path.resolve(__dirname, '..');
const aiServiceDir = path.join(repoRoot, 'apps', 'ai-service');
const isWindows = process.platform === 'win32';
const port = process.env.PORT || (isWindows ? '8001' : '8000');

// 1) Stop process listening on port (PowerShell on Windows, lsof on Unix)
function killPort(port) {
  if (isWindows) {
    spawnSync('powershell', [
      '-NoProfile', '-Command',
      `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`
    ], { cwd: repoRoot, stdio: 'pipe', windowsHide: true });
  } else {
    try {
      require('child_process').execSync(`lsof -ti:${port} | xargs kill -9 2>/dev/null || true`, { stdio: 'ignore' });
    } catch (_) {}
  }
}

// 2) Stop .dev-ai-pid if present (from start:all)
const pidFile = path.join(repoRoot, '.dev-ai-pid');
if (fs.existsSync(pidFile)) {
  try {
    const pid = parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10);
    if (pid && !isNaN(pid)) {
      try { process.kill(pid, 'SIGTERM'); } catch (_) {}
      try { process.kill(pid, 'SIGKILL'); } catch (_) {}
    }
  } catch (_) {}
  try { fs.unlinkSync(pidFile); } catch (_) {}
}

console.log('[restart:ai] Stopping AI service on port', port, '...');
killPort(port);
// brief wait so port is released
const start = Date.now();
while (Date.now() - start < 1500) { /* wait ~1.5s */ }

console.log('[restart:ai] Starting AI service...');
const startScript = path.join(repoRoot, 'scripts', 'start-ai-service.js');
const child = spawn(process.execPath, [startScript], {
  cwd: repoRoot,
  stdio: 'ignore',
  shell: false,
  detached: true,
  env: { ...process.env, PORT: port },
  ...(isWindows && { windowsHide: true }),
});
child.unref();
console.log('[restart:ai] AI service starting at http://localhost:' + port + ' (PID', child.pid + '). Give it a few seconds.');
process.exit(0);
