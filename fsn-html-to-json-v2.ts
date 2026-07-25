// V2 bridge: MFSN HTML report -> dispute_targets + inquiries, in the KMK router's shape.
// Keeps the original @sweep/parsers UNTOUCHED. Adds two things it misses:
//   1. creditor-tag normalization  -> lets the parser read reports that mark creditors as
//      <p class="h6"><strong>NAME</strong></p> (no data-uw attr) — e.g. Makayla's 37 accounts.
//   2. inquiry extraction          -> the Inquiries section (grid-cols-3 rows) the parser ignores.
import { parseFSNAny } from "@sweep/parsers";
import * as cheerio from "cheerio";
import { readFileSync } from "fs";

const NEG = (c: string) => (({ chargeoff: "Charge-off", collection: "Collection", late: "Late",
  latePayment: "Late", repossession: "Repossession", repo: "Repossession" }) as any)[c] ||
  (c ? c[0].toUpperCase() + c.slice(1) : "Derogatory");
const DEROG = /derogatory|charge|collection|late|repossess|past due|delinq|profit and loss/i;

// give the parser the marker it looks for on reports that use <p class="h6"><strong>NAME</strong>
function normalizeCreditorTags(html: string): string {
  return html.replace(/(<p[^>]*class="[^"]*\bh6\b[^"]*"[^>]*>\s*)<strong>([^<]+)<\/strong>/gi,
    '$1<strong data-uw-ignore-translate="true">$2</strong>');
}

function extractInquiries(html: string) {
  const $ = cheerio.load(html);
  const out: any[] = [];
  $("h5").each((_, h) => {
    if (!/^\s*inquiries\s*$/i.test($(h).text())) return;
    const $sec = $(h).closest("section");
    $sec.find("div.d-grid.grid-cols-3").each((_, row) => {
      const cells = $(row).find("p.grid-cell").map((_, p) => $(p).text().replace(/\s+/g, " ").trim()).get();
      if (cells.length < 3) return;
      if (/creditor name/i.test(cells[0]) || !cells[0]) return;            // skip header / blanks
      if (!/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(cells[1])) return;           // a real inquiry row has a DATE in col 2
      let bureau = (cells[2] || "").toLowerCase();
      if (!/equifax|experian|transunion/.test(bureau)) {                   // bureau may be a logo img
        const cls = ($(row).find("img").attr("class") || $(row).find("img").attr("alt") || "").toLowerCase();
        bureau = /tuc|transunion/.test(cls) ? "transunion" : /exp|experian/.test(cls) ? "experian" :
                 /efx|equifax/.test(cls) ? "equifax" : bureau;
      }
      out.push({ company: cells[0], date: cells[1], bureau });
    });
  });
  return out;
}

try {
  const raw = readFileSync(process.argv[2], "utf8");
  const html = normalizeCreditorTags(raw);
  const r: any = parseFSNAny(html);
  const targets: any[] = [];
  for (const a of (r.accounts || [])) {
    if (!a.isNegative) continue;
    const brs = a.bureaus || {};
    let negB = Object.keys(brs).filter((b) => {
      const d = brs[b] || {}; const rf = d.rawFields || {};
      return DEROG.test([d.paymentStatus, d.accountStatus, rf["account rating"]].join(" ")) || (d.pastDue > 0);
    });
    if (!negB.length) negB = Object.keys(brs);
    const first: any = brs[negB[0]] || Object.values(brs)[0] || {};
    targets.push({ account: a.creditor, negative_item: NEG(a.category), account_number: first.accountNumber || "",
      balance: first.balance ?? "", bureaus: negB });
  }
  for (const c of (r.collections || [])) {
    const brs = c.bureaus || {}; const first: any = Object.values(brs)[0] || {};
    targets.push({ account: c.creditor || c.name, negative_item: "Collection", account_number: first.accountNumber || "",
      balance: first.balance ?? "", bureaus: Object.keys(brs).length ? Object.keys(brs) : ["equifax", "experian", "transunion"] });
  }
  const inquiries = extractInquiries(raw);
  console.log("KMKJSON " + JSON.stringify({ ok: true, reportDate: r.reportDate, scores: r.scores,
    dispute_targets: targets, negatives: targets.map((t) => t.account), inquiries }));
} catch (e: any) {
  console.log("KMKJSON " + JSON.stringify({ ok: false, error: String(e).slice(0, 200) }));
}
