# Reference Implementation — Clean-Room Notice

**This directory contains illustrative, clean-room reference code.** It exists to make the accompanying defensive publication *enabling* — i.e. to show a person of ordinary skill how to build the disclosed mechanism. It is **not** production code.

- **No proprietary code.** Re-expressed from scratch to demonstrate the mechanism described in `../DEFENSIVE-PUBLICATION.md`. Contains no source copied from any production system.
- **No credentials, no real providers.** Every provider is an injectable stub. There are no API keys, tokens, passwords, endpoints, or secrets anywhere in this directory. Detector patterns match the *shape* of secrets to redact them; they contain no real secret values.
- **No dependencies, offline-runnable.** Pure Node.js (ESM), standard library only. `node src/example.js` runs fully offline.
- **Empirically-tuned constants are placeholders.** Per-detector confidence weights and thresholds are illustrative values; the production-tuned values are withheld as trade secrets and are marked as such in the disclosure.

## Files

| File | Purpose |
|---|---|
| `core.js` | Pure functions: content detectors (SSN validity, Luhn card, key/token signatures, email, phone, trade-secret), `policyApplies` tri-axis predicate, first-match `evaluate`, and `redactSpans` descending-offset splicing. No I/O, no state. |
| `engine.js` | The `EgressPolicyEngine`: fail-closed lifecycle (seed-on-empty, enforce-from-memory on store outage), single-active-policy activation in a transaction, write-store-first cache coherence, and audit append. Takes an injected store. |
| `memstore.js` | A reference in-memory store implementing the store contract (`loadAll`, `upsert`, `setActive`, `append`), including a partial-unique-index emulation; plus a `FailingStore` that throws to simulate a database outage. |
| `example.js` | Runnable demonstration wiring the above into the worked example from the disclosure (persona/route/role scoping, provider steering, block vs. redact, redaction, and outage fallback). Prints each decision. |
| `schema.sql` | Clean-room relational schema for the durable store: `egress_policies` (with the `UNIQUE (is_active) WHERE is_active` partial index) and the append-only `egress_audit_log`. |

## Run

```bash
node src/example.js
```

Expected output walks through several evaluation contexts and prints the resulting decision objects (action + provider + reasons), then repeats one context under a simulated storage outage to show fail-closed enforcement from the in-memory default set.

Licensed AGPL-3.0-or-later + commercial (Gus IT LLC, gus@gusit.de).