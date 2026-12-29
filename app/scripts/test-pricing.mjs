#!/usr/bin/env node
// Run with: node scripts/test-pricing.mjs (Node 22.18+ strips the types)

import assert from "node:assert/strict";
import { EARLY_BIRD_ENDS_AT, quoteFee } from "../src/lib/payments/pricing.ts";

const early = EARLY_BIRD_ENDS_AT - 1;
const late = EARLY_BIRD_ENDS_AT;
assert.equal(new Date(late).toISOString(), "2027-01-10T18:30:00.000Z");

const cases = [
  // allGirls, rasStatus, now, category, amount, needsRasReview
  [true, "verified", early, "early_bird", 600, false],
  [true, "pending", late, "girls", 700, false],
  [false, "pending", early, "early_bird", 600, false],
  [false, "none", early, "early_bird", 600, false],
  [false, "pending", late, "ras", 800, true],
  [false, "verified", late, "ras", 800, false],
  [false, "rejected", late, "base", 900, false],
  [false, "none", late, "base", 900, false],
];
for (const [
  allGirls,
  rasStatus,
  now,
  category,
  amount,
  needsRasReview,
] of cases) {
  assert.deepEqual(quoteFee({ allGirls, rasStatus }, now), {
    category,
    amount,
    needsRasReview,
  });
}
console.log(`PASS: ${cases.length} pricing cases`);
