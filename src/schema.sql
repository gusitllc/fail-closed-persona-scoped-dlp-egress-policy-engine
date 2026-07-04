-- schema.sql — Clean-room relational schema for the durable policy/audit store.
-- Mirrors the data model in ../DEFENSIVE-PUBLICATION.md. Idempotent; safe to
-- re-run. No credentials, no proprietary identifiers.

CREATE SCHEMA IF NOT EXISTS security;

-- == DLP policies =========================================================
-- One row per egress content policy. Nested policy shape (scope / conditions /
-- actions / audit) is stored as JSON — read/written as a whole document by the
-- engine, never queried field-by-field.
CREATE TABLE IF NOT EXISTS security.egress_policies (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  priority    INTEGER NOT NULL DEFAULT 100,   -- ascending = evaluated first
  tags        JSONB NOT NULL DEFAULT '[]'::jsonb,
  scope       JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {routes, personas{mode,list}, roles{mode,list}}
  conditions  JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {classifications:[...]}
  actions     JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {default, provider, redactPattern}
  audit       JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {logDecisions, includeText:false}
  is_active   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_egress_policies_priority ON security.egress_policies(priority);
CREATE INDEX IF NOT EXISTS idx_egress_policies_enabled  ON security.egress_policies(enabled);

-- Single-active-policy invariant: at most one row may be active at a time.
-- The partial unique index is the structural fail-closed guard — a second
-- concurrent activation either serializes or fails, never yields two actives.
CREATE UNIQUE INDEX IF NOT EXISTS uq_egress_policies_active
  ON security.egress_policies(is_active) WHERE is_active;

-- == DLP decision audit log ==============================================
-- Append-only. Records actor/role/route/action/matched-policy but NEVER the
-- raw text — the DLP log must not itself become an exfiltration vector.
CREATE TABLE IF NOT EXISTS security.egress_audit_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  level       TEXT NOT NULL DEFAULT 'warn',
  category    TEXT NOT NULL DEFAULT 'egress',
  actor       TEXT,
  actor_role  TEXT,
  ip          TEXT,
  route       TEXT,
  action      TEXT,
  target      TEXT,
  message     TEXT,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_egress_audit_at     ON security.egress_audit_log(at DESC);
CREATE INDEX IF NOT EXISTS idx_egress_audit_actor  ON security.egress_audit_log(actor);
CREATE INDEX IF NOT EXISTS idx_egress_audit_action ON security.egress_audit_log(action);
