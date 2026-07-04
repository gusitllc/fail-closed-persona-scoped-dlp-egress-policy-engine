// engine.js — EgressPolicyEngine: fail-closed lifecycle over an injected store.
// Clean-room reference. No proprietary code, no credentials.
//
// Fail-closed mechanisms demonstrated here:
//   (a) seed-on-empty            — empty store => seed enforcing defaults
//   (b) enforce-from-memory      — unreachable store => in-memory defaults
//   (c) single-active invariant  — activation clears+sets in one transaction,
//                                  backed by the store's partial-unique index
// Cache coherence: every mutation writes the store FIRST, then the cache.

'use strict';

import { evaluate as coreEvaluate } from './core.js';

// Default (fail-closed) enforcing policy set. Two policies: block the high-severity
// secret classes, redact contact PII. Lower priority number => evaluated first.
const DEFAULT_SCOPE = () => ({
  routes: ['text-chat', 'voice', 'rag', 'broker', 'persona-brain'],
  personas: { mode: 'allow', list: [] },
  roles: { mode: 'allow', list: [] },
});

export const DEFAULT_POLICIES = [
  {
    id: 'default-block-secrets',
    name: 'Default — block secrets (SSN, card, API key)',
    enabled: true, priority: 10, tags: ['default', 'dlp', 'block'],
    scope: DEFAULT_SCOPE(),
    conditions: { classifications: ['ssn', 'credit-card', 'api-key'] },
    actions: { default: 'block', provider: 'default-provider', redactPattern: '***REDACTED***' },
    audit: { logDecisions: true, includeText: false },
  },
  {
    id: 'default-redact-pii',
    name: 'Default — redact PII (email, phone)',
    enabled: true, priority: 20, tags: ['default', 'dlp', 'redact'],
    scope: DEFAULT_SCOPE(),
    conditions: { classifications: ['email', 'phone'] },
    actions: { default: 'redact', provider: 'default-provider', redactPattern: '***REDACTED***' },
    audit: { logDecisions: true, includeText: false },
  },
];
export const DEFAULT_ACTIVE_POLICY_ID = 'default-block-secrets';

export class EgressPolicyEngine {
  // store contract: async loadAll() -> {policies, activeId}; async upsert(p);
  //                 async setActive(id); async append(entry)
  constructor({ store, config = {} } = {}) {
    this.store = store;
    this.config = config;
    this.policies = [];      // in-memory read cache (source of truth = store)
    this.activeId = null;
    this.persistent = true;  // false while enforcing from memory during outage
  }

  seedDefault() { return this.config.seedDefault !== false; }

  async load() {
    try {
      const { policies, activeId } = await this.store.loadAll();
      this.policies = policies.slice().sort((a, b) => a.priority - b.priority);
      this.activeId = activeId || null;
      this.persistent = true;
      if (this.policies.length === 0) {
        // (a) seed-on-empty: an empty store must enforce, not allow-all.
        if (this.seedDefault()) {
          for (const p of DEFAULT_POLICIES) await this.store.upsert(clone(p));
          await this.store.setActive(DEFAULT_ACTIVE_POLICY_ID);
          const reloaded = await this.store.loadAll();
          this.policies = reloaded.policies.slice().sort((a, b) => a.priority - b.priority);
          this.activeId = reloaded.activeId || null;
        }
      }
    } catch (err) {
      // (b) enforce-from-memory: unreachable store must not yield allow-all.
      if (this.seedDefault()) {
        this.policies = DEFAULT_POLICIES.map(clone).sort((a, b) => a.priority - b.priority);
        this.activeId = DEFAULT_ACTIVE_POLICY_ID;
        this.persistent = false;
        this._log(`store unreachable (${err.message}); enforcing from in-memory defaults`);
      } else {
        this.policies = []; this.activeId = null; this.persistent = false;
      }
    }
    return this;
  }

  listPolicies() { return this.policies.map(clone); }
  getActivePolicy() { return this.activeId ? (this.policies.find(p => p.id === this.activeId) || null) : null; }

  async upsert(policy) {
    if (!policy.id) throw new Error('Policy id is required');
    const validated = validate(policy);
    await this.store.upsert(validated);      // store FIRST
    const i = this.policies.findIndex(p => p.id === validated.id);
    if (i >= 0) this.policies[i] = validated; else this.policies.push(validated);
    this.policies.sort((a, b) => a.priority - b.priority);
    return clone(validated);
  }

  async activate(policyId) {
    if (policyId && !this.policies.find(p => p.id === policyId)) throw new Error(`Policy ${policyId} not found`);
    // (c) single-active invariant: clear + set atomically in the store.
    await this.store.setActive(policyId || null);
    this.activeId = policyId || null;
    return this.getActivePolicy();
  }

  async deletePolicy(policyId) {
    const ok = await this.store.remove(policyId);
    if (!ok) return false;
    const i = this.policies.findIndex(p => p.id === policyId);
    if (i >= 0) this.policies.splice(i, 1);
    if (this.activeId === policyId) this.activeId = null;
    return true;
  }

  async evaluate(context) {
    if (this.config.enabled === false) {
      return { allowed: true, action: 'allow', provider: this.config.defaultProvider || 'default-provider', reasons: [{ code: 'guard-disabled', label: 'EgressGuard disabled' }], classifications: [], policyId: null, matchedPolicies: [] };
    }
    const decision = coreEvaluate(this.policies, context, {
      defaultProvider: this.config.defaultProvider || 'default-provider',
      tradeSecretKeywords: this.config.tradeSecretKeywords,
    });
    if (decision.action !== 'allow') await this._audit(context, decision);
    return decision;
  }

  async _audit(context, decision) {
    try {
      await this.store.append({
        at: new Date().toISOString(), level: 'warn', category: 'egress',
        actor: (context.user && context.user.username) || 'anonymous',
        actor_role: (context.user && context.user.role) || 'unknown',
        ip: context.ip || null, route: context.route || 'unknown',
        action: 'egress-guard.evaluation', target: `${decision.action} decision`,
        message: `${decision.action}: ${decision.policyName || ''}`,
        // NO raw text in the audit log — the DLP log must not itself leak.
        details: { decision: decision.action, classificationsDetected: decision.classifications.map(c => c.type), policyId: decision.policyId, route: context.route || 'unknown' },
      });
    } catch (err) { this._log(`audit append failed: ${err.message}`); }
  }

  _log(msg) { if (this.config.verbose) console.error(`[EgressGuard] ${msg}`); }
}

function clone(o) { return JSON.parse(JSON.stringify(o)); }

function validate(policy) {
  const s = policy.scope || {};
  return {
    id: String(policy.id),
    name: String(policy.name || policy.id),
    enabled: policy.enabled !== false,
    priority: Number(policy.priority) || 100,
    tags: Array.isArray(policy.tags) ? policy.tags.map(t => String(t).trim()).filter(Boolean) : [],
    scope: {
      routes: Array.isArray(s.routes) ? s.routes : ['text-chat', 'voice', 'rag', 'broker', 'persona-brain'],
      personas: { mode: (s.personas && s.personas.mode) || 'allow', list: Array.isArray(s.personas && s.personas.list) ? s.personas.list : [] },
      roles: { mode: (s.roles && s.roles.mode) || 'allow', list: Array.isArray(s.roles && s.roles.list) ? s.roles.list : [] },
    },
    conditions: { classifications: Array.isArray(policy.conditions && policy.conditions.classifications) ? policy.conditions.classifications : ['ssn', 'credit-card', 'api-key'] },
    actions: {
      default: (policy.actions && policy.actions.default) || 'redact',
      provider: (policy.actions && policy.actions.provider) || 'default-provider',
      redactPattern: (policy.actions && policy.actions.redactPattern) || '***REDACTED***',
    },
    audit: { logDecisions: !(policy.audit && policy.audit.logDecisions === false), includeText: false },
    createdAt: policy.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
