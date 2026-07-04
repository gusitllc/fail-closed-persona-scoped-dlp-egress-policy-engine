// example.js — Runnable demonstration of the fail-closed, persona-scoped DLP
// egress policy engine. No dependencies, no network, no credentials.
//
//   node src/example.js
//
// Shows: seed-on-empty enforcement, tri-axis (route+persona+role) scoping,
// classification-conditional provider steering, block vs redact, descending-
// offset redaction, and enforce-from-memory during a simulated store outage.

'use strict';

import { EgressPolicyEngine } from './engine.js';
import { MemoryStore, FailingStore } from './memstore.js';

function show(label, decision) {
  const line = {
    action: decision.action,
    provider: decision.provider,
    policyId: decision.policyId,
    reasons: decision.reasons.map(r => r.code),
  };
  if (decision.redactedText) line.redactedText = decision.redactedText;
  console.log(`\n== ${label} ==`);
  console.log(JSON.stringify(line, null, 2));
}

async function main() {
  const config = { enabled: true, seedDefault: true, defaultProvider: 'default-provider', verbose: true };

  // --- Custom policy set: finance persona blocks secrets; support redacts PII;
  //     a catch-all redacts contact PII for everyone. Priority ascending.
  const store = new MemoryStore();
  const engine = new EgressPolicyEngine({ store, config });
  await engine.load(); // store empty => seeds fail-closed defaults first

  await engine.upsert({
    id: 'finance-block-secrets', name: 'Finance blocks secrets', priority: 5,
    scope: { routes: ['text-chat', 'rag'], personas: { mode: 'allow', list: ['finance-recon'] }, roles: { mode: 'allow', list: [] } },
    conditions: { classifications: ['ssn', 'credit-card', 'api-key'] },
    actions: { default: 'block', provider: 'none', redactPattern: '***REDACTED***' },
  });
  await engine.upsert({
    id: 'support-redact-pii', name: 'Support redacts PII', priority: 15,
    scope: { routes: [], personas: { mode: 'allow', list: ['support-anna'] }, roles: { mode: 'allow', list: [] } },
    conditions: { classifications: ['email', 'phone', 'ssn', 'credit-card'] },
    actions: { default: 'redact', provider: 'approved-eu', redactPattern: '***REDACTED***' },
  });
  await engine.upsert({
    id: 'default-redact', name: 'Catch-all redact contact PII', priority: 25,
    scope: { routes: [], personas: { mode: 'allow', list: [] }, roles: { mode: 'allow', list: [] } },
    conditions: { classifications: ['email', 'phone'] },
    actions: { default: 'redact', provider: 'approved-us', redactPattern: '***REDACTED***' },
  });
  await engine.activate('finance-block-secrets');

  // Request A: finance persona + card => BLOCK, provider 'none'.
  show('A finance-recon / rag / Luhn-valid card', await engine.evaluate({
    user: { username: 'svc', role: 'service' }, personaId: 'finance-recon', route: 'rag',
    inputText: 'reconcile card 4111 1111 1111 1111 for acct',
  }));

  // Request B: support persona + email+phone => REDACT to approved-eu.
  show('B support-anna / text-chat / email+phone', await engine.evaluate({
    user: { username: 'svc', role: 'service' }, personaId: 'support-anna', route: 'text-chat',
    inputText: 'email me at a@b.com or 555-123-4567',
  }));

  // Request C: marketing persona + trade-secret keyword, but no policy reacts
  // to 'trade-secret' => detection without reaction => ALLOW (no-match).
  show('C marketing-copy / text-chat / trade-secret keyword (no reacting policy)', await engine.evaluate({
    user: { username: 'svc', role: 'service' }, personaId: 'marketing-copy', route: 'text-chat',
    inputText: 'our proprietary launch date is soon',
  }));

  // Request D: same as A but a DIFFERENT persona => finance policy skipped;
  // catch-all does not react to card => the seeded default-block-secrets (if
  // active) would; here custom active policy is finance-only, so this shows
  // tri-axis scoping in action (card not redacted by contact-PII policies).
  show('D other-persona / rag / card (finance policy does not apply)', await engine.evaluate({
    user: { username: 'svc', role: 'service' }, personaId: 'other-persona', route: 'rag',
    inputText: 'card 4111 1111 1111 1111',
  }));

  // --- Fail-closed: simulate a store outage at boot. Engine enforces from the
  //     in-memory default set (block secrets, redact contact PII).
  const outageEngine = new EgressPolicyEngine({ store: new FailingStore(), config });
  await outageEngine.load();
  console.log(`\n[outage] persistent=${outageEngine.persistent}, policies=${outageEngine.listPolicies().length}`);
  show('E during store outage / email+phone => enforced from memory', await outageEngine.evaluate({
    user: { username: 'svc', role: 'service' }, personaId: 'anyone', route: 'text-chat',
    inputText: 'reach me at a@b.com or 555-123-4567',
  }));
  show('F during store outage / Luhn-valid card => blocked from memory', await outageEngine.evaluate({
    user: { username: 'svc', role: 'service' }, personaId: 'anyone', route: 'text-chat',
    inputText: 'card 4111 1111 1111 1111',
  }));

  console.log('\nDone. All provider integrations are stubs; constants are illustrative.');
}

main().catch(err => { console.error(err); process.exit(1); });
