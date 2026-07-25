// Parameterized Sweep dispute-letter generator. Reads a JSON spec (argv[2] file path or stdin) and
// renders one signed Affidavit of Truth per bureau. Prints "LETTERS <json>" with the output paths.
import { renderAffidavitHtml, BUREAU_CONTACTS } from "@sweep/letter-engine";
import { renderLetterPdf } from "@sweep/pdf-renderer";
import { resolve } from "node:path";
import { existsSync, statSync, readFileSync } from "node:fs";

const spec = JSON.parse(process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8"));
const T = "/Users/Krownz/sweep/packages/letter-engine/templates";
const FCRA = resolve(T, "fcra-605b.pdf");
const BREACH = resolve(T, "breach-screenshot.png");
const reason = spec.reason || "These accounts are not mine. I never opened them. They are the result of identity theft and must be blocked under FCRA §605B.";
const out: any[] = [];
for (const j of spec.jobs) {
  const items = j.items.map((it: any) => ({ creditor: it.creditor, detail: it.detail || "Collection account", reasonText: reason }));
  const html = await renderAffidavitHtml({ client: spec.client, bureau: (BUREAU_CONTACTS as any)[j.bureau], date: spec.date, items, personalInfoItems: [], sharedReason: reason });
  const p = resolve(spec.outDir, `sweep-${spec.slug}-${j.bureau}-SIGNED.pdf`);
  await renderLetterPdf({ html, fcra605bPath: FCRA, breachImagePath: existsSync(BREACH) ? BREACH : undefined, outputPath: p });
  out.push({ bureau: j.bureau, path: p, sizeKB: Math.round(statSync(p).size / 1024) });
}
console.log("LETTERS " + JSON.stringify(out));
