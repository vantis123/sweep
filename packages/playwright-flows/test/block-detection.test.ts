/**
 * Regression tests for the block/empty distinction — the reliability gap the
 * audit flagged: a Cloudflare/403 page used to be indistinguishable from an
 * empty account. These exercise the pure detection helpers (no browser needed).
 *
 * Run: npm run test -w @sweep/playwright-flows
 */

import { detectBlockText, hasReportSignal } from "../src/util.ts";

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): void {
  if (cond) {
    passed++;
    console.log(`  ✅ ${msg}`);
  } else {
    failed++;
    console.error(`  ❌ ${msg}`);
  }
}

// ── Block pages must be detected ──
const CLOUDFLARE_CHALLENGE = `<!DOCTYPE html><html><head><title>Just a moment...</title></head>
<body><div id="cf-chl-widget"></div>Checking your browser before accessing member.identityiq.com.
Please enable JavaScript and cookies to continue.</body></html>`;

const CF_ACCESS_DENIED = `<html><body>Attention Required! | Cloudflare. You have been blocked.
Error 1020: Access denied. Ray ID: 8a1b2c3d4e5f</body></html>`;

const INCAPSULA = `<html><body>Request unsuccessful. Incapsula incident ID: 1234-5678</body></html>`;

assert(detectBlockText(CLOUDFLARE_CHALLENGE) !== null, "Cloudflare 'Just a moment' challenge is detected as blocked");
assert(detectBlockText(CF_ACCESS_DENIED) !== null, "Cloudflare 'Access denied / Error 1020' is detected as blocked");
assert(detectBlockText(INCAPSULA) !== null, "Incapsula block page is detected as blocked");

// ── Real reports and empty pages must NOT be flagged as blocked ──
const REAL_REPORT = `Three Bureau Credit Report. Reference #: M72546741.
Equifax Experian TransUnion. Credit Score Summary. Account History.`;
const EMPTY_ACCOUNT = `<html><body>You do not currently have an active credit report.
Purchase Report to view your 3-bureau report.</body></html>`;

assert(detectBlockText(REAL_REPORT) === null, "A real 3-bureau report is NOT flagged as blocked");
assert(detectBlockText(EMPTY_ACCOUNT) === null, "An empty/upsell account page is NOT flagged as blocked (distinct from a block)");
assert(detectBlockText("") === null, "Empty string is not flagged as blocked");

// ── Report signal gating (ok = positive 3-bureau signal, not raw length) ──
assert(hasReportSignal(REAL_REPORT) === true, "Report with all 3 bureau names has a positive signal");
assert(hasReportSignal(CLOUDFLARE_CHALLENGE) === false, "Cloudflare challenge page has no report signal → ok:false");
assert(hasReportSignal(EMPTY_ACCOUNT) === false, "Empty account page has no report signal → ok:false");
assert(hasReportSignal("Equifax and Experian only") === false, "Text missing a bureau does not pass the signal gate");

// ── The two are complementary: blocked vs empty are separable ──
assert(
  detectBlockText(CLOUDFLARE_CHALLENGE) !== null && detectBlockText(EMPTY_ACCOUNT) === null,
  "Blocked and empty pages are distinguishable (the core reliability fix)"
);

console.log(`\n══════════════════════════════════`);
console.log(`  Passed: ${passed}`);
console.log(`  Failed: ${failed}`);
console.log(`══════════════════════════════════\n`);
process.exit(failed > 0 ? 1 : 0);
