# Running services in separate consoles

Run each of these in its **own terminal** (from the repo root unless noted).

---

## 1. Infrastructure (Docker) — run first

From **repo root**:

```bash
pnpm docker:dev
```

Or:

```bash
docker compose -f docker/docker-compose.dev.yml up -d
```

This starts **Redis** (6379) and **Qdrant** (6333). The app uses **SQLite** for the database (no Postgres).  
Leave this running; no need to keep a console open.

---

## 2. API (Node)

**Console 1** — from repo root:

```bash
pnpm dev:api
```

Or:

```bash
cd apps/api && pnpm dev
```

- Runs on **port 4001** (or `PORT` in `.env`).
- Uses `tsx watch src/index.ts`.

---

## 3. Web (Next.js)

**Console 2** — from repo root:

```bash
pnpm dev:web
```

Or:

```bash
cd apps/web && pnpm dev
```

- Runs on **port 3001**.
- App URL: http://localhost:3001

---

## 4. AI service (Python)

**Console 3** — from repo root:

```bash
pnpm dev:ai
```

Or manually (from repo root):

```bash
cd apps/ai-service
# Windows (with venv):
.\venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8001

# Mac/Linux (with venv):
source venv/bin/activate
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8001
```

- Default port: **8001** (Windows) or **8000** (Mac/Linux). Set `AI_SERVICE_URL` in `.env` to match (e.g. `http://localhost:8001`).
- **After changing ai-service code** (e.g. `vectorstore.py`), restart so Index to Qdrant uses the latest code:
  - **Quick (AI only):** from repo root run `pnpm restart:ai` — restarts only the AI service.
  - **Full restart:** from repo root run `pnpm restart:all` (or `pnpm stop:all` then `pnpm start:all`).
  - **If you run AI in its own terminal:** Ctrl+C then `pnpm dev:ai` again.
  - If `pnpm restart:all` does nothing, run it from the **repo root** (folder that contains `package.json` and `scripts/`).
- **Index to Qdrant (Qdrant Cloud):** When your Connect Vector is **Qdrant**, indexing is done from the **API** (Node) via raw HTTP only—no Python qdrant client—so the "sparse_vectors - Extra inputs are not permitted" error is avoided. You only need the AI service running for **embeddings** (POST /embed).

---

## Summary

| Console | Command           | Port(s) | Purpose              |
|---------|-------------------|---------|----------------------|
| —       | `pnpm docker:dev` | 6379, 6333 | Redis, Qdrant (DB is SQLite) |
| 1       | `pnpm dev:api`   | 4001    | API Gateway          |
| 2       | `pnpm dev:web`   | 3001    | Next.js app          |
| 3       | `pnpm dev:ai`    | 8001*   | AI / vector service  |

\* 8000 on non-Windows if not overridden.

Start **Docker** first, then **API**, **Web**, and **AI** in any order (API and Web can run before AI; some features need AI).

---

## Stop separately

### In the same console where the service is running

Press **Ctrl+C** in that terminal. That stops only that service (API, Web, or AI).

### If you closed the terminal and need to kill by port (Windows PowerShell)

From repo root, stop **one port** at a time:

```powershell
# Stop API (port 4001)
$p = (Get-NetTCPConnection -LocalPort 4001 -State Listen -ErrorAction SilentlyContinue).OwningProcess | Select-Object -First 1; if ($p) { Stop-Process -Id $p -Force }

# Stop Web (port 3001)
$p = (Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue).OwningProcess | Select-Object -First 1; if ($p) { Stop-Process -Id $p -Force }

# Stop AI service (port 8001 or 8000)
$p = (Get-NetTCPConnection -LocalPort 8001 -State Listen -ErrorAction SilentlyContinue).OwningProcess | Select-Object -First 1; if ($p) { Stop-Process -Id $p -Force }
# or for port 8000:
$p = (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue).OwningProcess | Select-Object -First 1; if ($p) { Stop-Process -Id $p -Force }
```

### Stop Docker only

```bash
docker compose -f docker/docker-compose.dev.yml down
```

Or from repo root: `pnpm docker:stop`

---

## Stop everything

From repo root:

```bash
pnpm stop:all
```

This stops processes on 3001, 4001, 8001, 8000. To also stop Docker:

```bash
pnpm stop:all -- --docker
```
