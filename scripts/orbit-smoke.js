/**
 * Orbit smoke test: verify API and (optionally) AI service are reachable.
 * Run after starting services: pnpm run orbit:smoke
 * Usage: node scripts/orbit-smoke.js [--ai]
 */
const API_URL = process.env.API_URL || 'http://localhost:4001';
const AI_URL = process.env.AI_SERVICE_URL || 'http://localhost:8001';
const checkAi = process.argv.includes('--ai');

async function main() {
  let ok = true;
  try {
    const res = await fetch(`${API_URL}/health`);
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.status === 'healthy') {
      console.log('OK  API', API_URL);
    } else {
      console.error('FAIL API', API_URL, res.status, data);
      ok = false;
    }
  } catch (e) {
    console.error('FAIL API', API_URL, e.message);
    ok = false;
  }

  if (checkAi) {
    try {
      const res = await fetch(`${AI_URL}/health`);
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        console.log('OK  AI service', AI_URL);
      } else {
        console.error('FAIL AI service', AI_URL, res.status, data);
        ok = false;
      }
    } catch (e) {
      console.error('FAIL AI service', AI_URL, e.message);
      ok = false;
    }
  }

  process.exit(ok ? 0 : 1);
}

main();
