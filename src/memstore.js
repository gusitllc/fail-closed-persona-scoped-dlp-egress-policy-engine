// memstore.js — Reference in-memory store implementing the store contract.
// Emulates the durable relational store from schema.sql, including the
// single-active partial-unique-index invariant. Also exports FailingStore to
// simulate a database outage (drives the enforce-from-memory fail-closed path).
// Clean-room, no dependencies, no credentials.

'use strict';

export class MemoryStore {
  constructor(seed = []) {
    this.rows = new Map();
    this.activeId = null;
    this.audit = [];
    for (const p of seed) this.rows.set(p.id, clone(p));
  }

  async loadAll() {
    const policies = [...this.rows.values()].map(clone).sort((a, b) => a.priority - b.priority);
    return { policies, activeId: this.activeId };
  }

  async upsert(policy) {
    this.rows.set(policy.id, clone(policy));
    return true;
  }

  async setActive(id) {
    // Emulates: clear the active flag, then set the new one, atomically.
    // The `UNIQUE (is_active) WHERE is_active` partial index guarantees that at
    // most one row is active; a single scalar here models exactly that.
    if (id !== null && !this.rows.has(id)) throw new Error(`Policy ${id} not found`);
    this.activeId = id; // single active id == the partial-unique invariant
    return true;
  }

  async remove(id) {
    const existed = this.rows.delete(id);
    if (this.activeId === id) this.activeId = null;
    return existed;
  }

  async append(entry) { this.audit.push(clone(entry)); return true; }
}

// Store that throws on load to simulate a database outage at boot.
export class FailingStore {
  async loadAll() { throw new Error('simulated store outage'); }
  async upsert() { throw new Error('simulated store outage'); }
  async setActive() { throw new Error('simulated store outage'); }
  async remove() { throw new Error('simulated store outage'); }
  async append() { return true; /* audit best-effort */ }
}

function clone(o) { return JSON.parse(JSON.stringify(o)); }
