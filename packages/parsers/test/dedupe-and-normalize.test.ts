/**
 * Tests for SmartCredit account deduplication (issue 4) and name/SSN normalization (issues 2, 6).
 *
 * Run: npx tsx packages/parsers/test/dedupe-and-normalize.test.ts
 */

import { parseSmartCredit } from "../src/smartcredit.ts";

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): void {
  if (cond) {
    passed++;
    console.log(`  ✅ ${msg}`);
  } else {
    failed++;
    console.error(`  ❌ FAIL: ${msg}`);
  }
}

console.log("Dedupe & normalization tests\n");

// ── Issue 4: Account dedupe ──

console.log("── SmartCredit account deduplication ──");

{
  const fixture = `TransUnion®
Experian®
Equifax®
650
640
630
Credit Report Date 01/15/2027
Account History
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
Inquiries
Creditor Contacts`;

  const report = parseSmartCredit(fixture);
  assert(report.accounts.length === 1, `deduped to 1 account (got ${report.accounts.length})`);
  assert(report.accounts[0]?.creditor === "CAPITAL ONE BANK", "creditor preserved");
}

// ── Issue 4b: Different accounts not deduped ──

console.log("\n── Different accounts NOT deduped ──");

{
  const fixture = `TransUnion®
Experian®
Equifax®
650
640
630
Credit Report Date 01/15/2027
Account History
CAPITAL ONE BANK
Account Number
****1234
****1234
****1234
Account Status
Open
Open
Open
Date Opened
03/15/2020
03/15/2020
03/15/2020
Balance
$500
$500
$500
CHASE BANK
Account Number
****5678
****5678
****5678
Account Status
Open
Open
Open
Date Opened
06/01/2021
06/01/2021
06/01/2021
Balance
$1000
$1000
$1000
Inquiries
Creditor Contacts`;

  const report = parseSmartCredit(fixture);
  assert(report.accounts.length === 2, `2 different accounts kept (got ${report.accounts.length})`);
}

// ── Summary ──

console.log(`\n${"═".repeat(50)}`);
console.log(`  ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
