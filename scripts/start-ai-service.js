#!/usr/bin/env node
/**
 * Start the AI service (uvicorn). Uses venv Python if present, else system Python.
 * Run from repo root: node scripts/start-ai-service.js
 * Or via: pnpm dev:ai
 */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const repoRoot = path.resolve(__dirname, '..');
const aiServiceDir = path.join(repoRoot, 'apps', 'ai-service');

const isWindows = process.platform === 'win32';
// On Windows, port 8000 is often reserved (Hyper-V/WSL). Use PORT=8001 if you get WinError 10013.
const port = process.env.PORT || (isWindows ? '8001' : '8000');
const venvPython = path.join(aiServiceDir, isWindows ? 'venv\\Scripts\\python.exe' : 'venv/bin/python');
const uvicornArgs = ['-m', 'uvicorn', 'app.main:app', '--reload', '--host', '0.0.0.0', '--port', port];

const useVenv = fs.existsSync(path.join(aiServiceDir, isWindows ? 'venv\\Scripts\\python.exe' : 'venv/bin/python'));

const pythonPath = useVenv ? venvPython : 'python';
const args = useVenv ? uvicornArgs : uvicornArgs;

console.log('[dev:ai] Starting AI service at http://localhost:' + port + ' (set AI_SERVICE_URL in .env to match)');
if (!useVenv) {
  console.warn('[dev:ai] No venv at apps/ai-service/venv. Using system Python. If you get "No module named uvicorn", run:');
  console.warn('  cd apps/ai-service && python -m venv venv');
  console.warn('  Then on Windows: .\\venv\\Scripts\\Activate.ps1 ; pip install -r requirements.txt');
  console.warn('  Or on Mac/Linux: source venv/bin/activate ; pip install -r requirements.txt');
  console.warn('');
} else {
  // Quick check: qdrant-client must be installed for Connect Vector (Qdrant) to work
  const { execFileSync } = require('child_process');
  try {
    execFileSync(pythonPath, ['-c', 'import qdrant_client'], { cwd: aiServiceDir, stdio: 'pipe' });
  } catch (_) {
    console.warn('[dev:ai] qdrant-client not installed in venv. Install deps with:');
    console.warn('  ' + (isWindows ? 'apps\\ai-service\\venv\\Scripts\\pip install -r apps\\ai-service\\requirements.txt' : 'apps/ai-service/venv/bin/pip install -r apps/ai-service/requirements.txt'));
    console.warn('  Or: cd apps/ai-service && ' + (isWindows ? '.\\venv\\Scripts\\Activate.ps1 ; pip install -r requirements.txt' : 'source venv/bin/activate && pip install -r requirements.txt'));
    console.warn('');
  }
}

// Use shell: false so paths with spaces (e.g. "OneDrive - Gruve AI") are not split by cmd.exe
const child = spawn(pythonPath, args, {
  cwd: aiServiceDir,
  stdio: 'inherit',
  shell: false,
});

child.on('error', (err) => {
  console.error('[dev:ai] Failed to start:', err.message);
  if (!useVenv) {
    console.error('Create a venv and install deps: cd apps/ai-service && python -m venv venv && (venv\\Scripts\\pip install -r requirements.txt  # Windows, or venv/bin/pip on Mac/Linux)');
  }
  process.exit(1);
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
