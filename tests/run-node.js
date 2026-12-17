import { tests } from './physics.test.js';

let ok = 0, ko = 0;
for (const t of tests) {
  const t0 = Date.now();
  try { await t.fn(); ok++; console.log(`✔ ${t.name} (${Date.now() - t0} ms)`); }
  catch (e) { ko++; console.log(`✘ ${t.name}\n   ${e.message}`); }
}
console.log(`\n${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
