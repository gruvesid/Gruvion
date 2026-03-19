# Phase 5: Database Connectors

> Structured storage and query nodes.

## Scope (Prioritized)

| Connector | Use Case | Priority |
|-----------|----------|----------|
| PostgreSQL | Primary relational DB | P0 |
| MongoDB | Document store | P0 |
| Redis | Cache, pub/sub | P1 |
| Supabase | PostgreSQL + Realtime | P1 |
| Snowflake | Analytics warehouse | P2 |
| MySQL / MariaDB | Legacy RDBMS | P2 |
| SQLite | Embedded, local | P2 |

## Implementation

- Reuse connector pattern: `apps/api/src/services/connectors/`.
- Each DB node: credentials (connection string or vault ref), operation (query/insert/update/delete), query/body.
- Use existing DB drivers (pg, mongodb, ioredis) in API service.
- **Security:** Parameterized queries only; no raw SQL from untrusted input.

## Implementation Status

- **PostgreSQL** ✓ — Step type `postgres`. Config: connection_string, operation (query/insert/update/delete), query (parameterized $1,$2), params (JSON array). Uses psycopg AsyncConnection.
- **Redis** ✓ — Step type `redis`. Config: connection_url, operation (get/set/delete/keys), key, value, pattern. Uses redis.asyncio.
- **MongoDB** — Deferred (would require pymongo dependency).

## Estimate

**8–12 hours** (PostgreSQL + MongoDB first)
