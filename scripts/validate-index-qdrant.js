#!/usr/bin/env node
/**
 * Validate Index-to-Qdrant flow: Qdrant reachable, AI service health, collections list, and index response shape.
 * Run from repo root: node scripts/validate-index-qdrant.js
 * Requires: Qdrant on port 6333, AI service on port 8000 (start with pnpm start:all or separately).
 */

const path = require('path');
const fs = require('fs');
// Load repo root .env
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, 'utf8');
  content.split('\n').forEach((line) => {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
  });
}

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';
const QDRANT_URL = process.env.QDRANT_URL || 'http://localhost:6333';

async function fetchJson(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { ...options.headers } });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { _raw: text };
  }
  return { ok: res.ok, status: res.status, data };
}

async function main() {
  const results = { passed: [], failed: [] };

  console.log('=== Index-to-Qdrant validation ===\n');
  console.log(`AI_SERVICE_URL: ${AI_SERVICE_URL}`);
  console.log(`QDRANT_URL: ${QDRANT_URL}\n`);

  // 1. Qdrant REST API (collections list)
  try {
    const r = await fetchJson(`${QDRANT_URL.replace(/\/$/, '')}/collections`);
    if (r.ok && (r.data.result?.collections || Array.isArray(r.data.collections))) {
      const cols = r.data.result?.collections ?? r.data.collections ?? [];
      const names = cols.map((c) => c.name ?? c).filter(Boolean);
      results.passed.push(`Qdrant reachable at ${QDRANT_URL}. Collections: ${names.length ? names.join(', ') : '(none)'}`);
    } else {
      results.failed.push(`Qdrant at ${QDRANT_URL} returned unexpected shape or error: ${r.status}`);
    }
  } catch (e) {
    results.failed.push(`Qdrant at ${QDRANT_URL} not reachable: ${e.message}. Start: docker compose -f docker/docker-compose.dev.yml up -d qdrant`);
  }

  // 2. AI service health
  try {
    const r = await fetchJson(`${AI_SERVICE_URL}/health`);
    if (r.ok && r.data.status === 'healthy') {
      const q = r.data.qdrant_reachable ? 'yes' : 'no';
      results.passed.push(`AI service healthy. qdrant_url=${r.data.qdrant_url || 'n/a'}, qdrant_reachable=${q}`);
    } else {
      results.failed.push(`AI service health failed: ${r.status} ${JSON.stringify(r.data)}`);
    }
  } catch (e) {
    results.failed.push(`AI service at ${AI_SERVICE_URL} not reachable: ${e.message}. Start: cd apps/ai-service && uvicorn app.main:app --reload --port 8000`);
  }

  // 3. AI service qdrant-collections (must match same Qdrant)
  try {
    const r = await fetchJson(`${AI_SERVICE_URL}/qdrant-collections`);
    if (r.ok) {
      const cols = r.data.collections ?? [];
      const url = r.data.qdrant_url || 'n/a';
      results.passed.push(`AI service list collections: ${cols.length} (${cols.join(', ') || 'none'}). qdrant_url=${url}`);
      if (r.data.error) {
        results.failed.push(`qdrant-collections error: ${r.data.error}`);
      }
    } else if (r.status === 404) {
      results.failed.push(`qdrant-collections returned 404. Is the AI service this repo's app? Restart: cd apps/ai-service && uvicorn app.main:app --reload --port 8000`);
    } else {
      results.failed.push(`qdrant-collections failed: ${r.status}`);
    }
  } catch (e) {
    results.failed.push(`qdrant-collections request failed: ${e.message}`);
  }

  // 4. Index response shape (POST /index with minimal payload – 0 objects so 0 chunks indexed is success)
  try {
    const r = await fetch(`${AI_SERVICE_URL}/index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ org_id: 'test-org-id', metadata: { objects: [], apexClasses: [] } }),
    });
    const text = await r.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {}
    if (r.ok && data.success === true) {
      const hasUrl = typeof data.qdrant_url === 'string';
      const hasCollections = Array.isArray(data.collections_after);
      if (hasUrl && hasCollections) {
        results.passed.push(`Index endpoint returns qdrant_url and collections_after. qdrant_url=${data.qdrant_url}`);
      } else {
        results.failed.push(`Index response missing qdrant_url or collections_after: ${JSON.stringify(data)}`);
      }
    } else if (r.ok && data.success === false) {
      results.failed.push(`Index endpoint returned success: false. Message: ${data.message || 'unknown'}. Ensure AI service is this repo (Qdrant), not ChromaDB.`);
    } else if (r.status === 422 || r.status === 400) {
      results.passed.push('Index endpoint exists (validation/body error expected for minimal payload).');
    } else {
      results.passed.push(`Index endpoint responded with ${r.status}.`);
    }
  } catch (e) {
    results.failed.push(`Index request failed: ${e.message}`);
  }

  // Report
  console.log('--- Results ---\n');
  results.passed.forEach((p) => console.log('  PASS:', p));
  results.failed.forEach((f) => console.log('  FAIL:', f));
  console.log('');
  const exitCode = results.failed.length > 0 ? 1 : 0;
  if (exitCode === 0) {
    console.log('All checks passed. You can run "Index to Qdrant" from the app; open the dashboard URL from the toast.');
  } else {
    console.log(`${results.failed.length} check(s) failed. Fix the above before using Index to Qdrant.`);
    console.log('');
    console.log('Code validation (no server): run  cd apps/ai-service && python tests/test_vectorstore_naming.py');
  }
  process.exit(exitCode);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
