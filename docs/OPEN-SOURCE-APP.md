# From Reference Mechanism to an Open-Source App

This note sketches how the disclosed engine becomes a small, self-hostable open-source service, and how it deploys on Kubernetes (AKS or any conformant cluster). It maps the reference `src/` files to real components without pulling in the proprietary platform.

## Shape of the app

The reference implementation is deliberately a **library core** plus an **injectable store**. An open-source app wraps it in three thin layers:

1. **HTTP evaluation service.** A stateless service exposing `POST /evaluate` (body: `{ user, personaId, route, inputText }` → decision object) and a policy-admin surface: `GET/POST/PUT/DELETE /policies`, `POST /policies/:id/activate`, `GET /audit`. The evaluation handler simply calls `engine.evaluate(context)`; the admin handlers call `engine.upsert/activate/delete`. Every mutation writes the durable store first, then refreshes the in-memory cache — the coherence rule from the disclosure.
2. **Durable store adapter.** Replace `memstore.js` with a Postgres adapter implementing the same contract (`loadAll`, `upsert`, `setActive`, `append`). `schema.sql` ships as the migration; the partial unique index `UNIQUE (is_active) WHERE is_active` gives the single-active invariant for free. The adapter is the only file that knows SQL; the engine stays storage-agnostic.
3. **Sidecar / SDK integration.** Two integration modes: (a) a **sidecar** the persona pipeline calls over localhost before every provider egress; (b) an **in-process SDK** where the pipeline imports `engine.evaluate` directly for zero network hops. Either way the caller obeys the decision: forward original/redacted text to `decision.provider`, or drop on `block`.

## Config surface (all env/ConfigMap-driven)

- `EGRESS_GUARD_ENABLED` — master switch (disabled → explicit allow with a `guard-disabled` reason, for staged rollout).
- `EGRESS_GUARD_SEED_DEFAULT` — whether to seed the fail-closed default set on empty store.
- `TRADE_SECRET_KEYWORDS` — comma list feeding the trade-secret detector.
- `DEFAULT_PROVIDER` / `REDACTION_TOKEN` — provider sentinel and redaction string.
- Per-detector confidence/thresholds — supplied as config; production values withheld.

No provider credentials live in the egress service — it decides *whether* and *to which provider* text may go; the calling pipeline holds provider keys. This keeps the DLP service low-blast-radius.

## Kubernetes / AKS deployment sketch

```mermaid
flowchart TD
  subgraph cluster[Kubernetes namespace]
    D[egress-dlp Deployment<br/>2+ replicas, stateless]
    S[(Postgres<br/>egress_policies + egress_audit_log)]
    CM[ConfigMap<br/>flags, keywords, thresholds]
    D --> S
    CM --> D
  end
  P[Persona pipelines / gateways] -->|POST /evaluate| D
  D -->|decision.provider| P
  P --> EXT[(External LLM providers)]
```

Deployment notes:

- **Stateless replicas.** The engine's in-memory cache is a read cache over Postgres; every replica loads the same durable policy set at boot and refreshes on mutation (or on a short TTL / pub-sub invalidation). Two or more replicas behind a Service give HA; a replica that boots during a DB outage still enforces from its in-memory default set (fail-closed), then converges once the DB returns.
- **Migration job.** `schema.sql` runs as an init/migration Job; it is idempotent (`IF NOT EXISTS` throughout), safe to re-run.
- **Probes.** Liveness = process up; readiness = policies loaded (either from DB or from the fail-closed memory set — readiness is true in both because the guard is enforcing in both).
- **Least privilege.** The service's DB role needs only the two `security`-schema tables. No secret store access.
- **Rollout.** Ship with `EGRESS_GUARD_ENABLED=false` to shadow-evaluate (log decisions without blocking), then flip to `true`. Seeding defaults to on so the first enable is already fail-closed.

## Mapping table

| Reference file | Open-source role |
|---|---|
| `src/core.js` | detectors + first-match evaluation + redaction (pure, unchanged) |
| `src/engine.js` | lifecycle: seed-on-empty, enforce-from-memory, activate-in-transaction |
| `src/memstore.js` | replaced by a Postgres store adapter (same contract) |
| `src/schema.sql` | database migration |
| `src/example.js` | becomes integration tests / a smoke script |

The result is a ~single-container service that any team can self-host to get persona-scoped, provider-steering, fail-closed egress DLP in front of their LLM providers — the exact mechanism this publication places in the public domain.