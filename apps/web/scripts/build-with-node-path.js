const path = require('path');
const { spawnSync } = require('child_process');

const rootNodeModules = path.resolve(__dirname, '../../node_modules');
const env = { ...process.env, NODE_PATH: rootNodeModules };

const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['next', 'build'],
  { stdio: 'inherit', env, cwd: path.resolve(__dirname, '..') }
);
process.exit(result.status ?? 1);
