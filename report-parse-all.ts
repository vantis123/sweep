// Universal report bridge — FULL-ACCOUNT variant of report-parse-all.ts's sibling
// report-parse-any.ts. That one outputs only the NEGATIVES (dispute_targets) for the letter
// router; the deletion diff (kmk-report-engine deletion_core) needs EVERY account on the report,
// otherwise a report saved as HTML is invisible to the report-over-report removal detection.
// Parses ANY credit-report HTML save (MyFreeScoreNow Classic OR IdentityIQ) into the
// read_mfsn_report/read_iiq_report account shape. Detection + parser reuse mirror
// report-parse-any.ts — originals untouched.
import { parseFSNAny, extractIIQAccounts } from "@sweep/parsers";
import * as cheerio from "cheerio";
import { readFileSync } from "fs";

const BUREAUS = ["transunion", "experian", "equifax"] as const;
const bal = (b: any) => (b == null || b === "" ? "" : String(b).replace(/[$,]/g, "").trim());
const NEGSTR = /derogatory|charge|collection|late|repossess|past due|delinq|profit and loss/i;

function isIIQ(html: string): boolean {
  return /identityiq|identity iq/i.test(html.slice(0, 4000)) || /tradlines|@creditorName/.test(html);
}
function normalizeCreditorTags(html: string): string {
  return html.replace(/(<p[^>]*class="[^"]*\bh6\b[^"]*"[^>]*>\s*)<strong>([^<]+)<\/strong>/gi,
    '$1<strong data-uw-ignore-translate="true">$2</strong>');
}
const BUR = (s: string) => (s.match(/equifax|experian|transunion/i) || [""])[0].toLowerCase();

// MFSN Classic: grid-cols-3 inquiry rows, scoped to the Inquiries section (same as report-parse-any)
function fsnInquiries(html: string) {
  const out: any[] = [];
  const m = /<h5[^>]*>\s*Inquiries\s*<\/h5>/i.exec(html);
  if (!m) return out;
  const end = html.indexOf("</section>", m.index);
  const seg = html.slice(m.index, end > m.index ? end : m.index + 14000);
  const $ = cheerio.load(seg);
  $("div.d-grid.grid-cols-3[data-uw-ignore-translate]").each((_, row) => {
    const c = $(row).find("p.grid-cell").map((_, p) => $(p).text().replace(/\s+/g, " ").trim()).get();
    if (c.length < 3 || !c[0] || /creditor name/i.test(c[0])) return;
    if (!/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(c[1])) return;
    let b = BUR(c[2]);
    if (!b) {
      const cls = ($(row).find("img").attr("class") || $(row).find("img").attr("alt") || "").toLowerCase();
      b = /tuc|transunion/.test(cls) ? "transunion" : /exp|experian/.test(cls) ? "experian" : /efx|equifax/.test(cls) ? "equifax" : "";
    }
    out.push({ company: c[0], date: c[1], bureau: b });
  });
  return out;
}

// IIQ: the inquiry table — rows of [Creditor Name, Type of Business, Date, Credit Bureau]
function iiqInquiries(html: string) {
  const $ = cheerio.load(html); const out: any[] = []; const seen = new Set<string>();
  $("table").each((_, tbl) => {
    if (!/date of inquiry/i.test($(tbl).text())) return;
    $(tbl).find("tr").each((_, tr) => {
      const cells = $(tr).find("td").map((_, td) => $(td).text().replace(/\s+/g, " ").trim()).get();
      const di = cells.findIndex((c) => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(c));
      const bi = cells.findIndex((c) => /equifax|experian|transunion/i.test(c));
      if (di < 0 || bi < 0 || !cells[0] || /creditor name/i.test(cells[0])) return;
      const key = cells[0] + "|" + cells[di] + "|" + BUR(cells[bi]);
      if (seen.has(key)) return; seen.add(key);
      out.push({ company: cells[0], date: cells[di], bureau: BUR(cells[bi]) });
    });
  });
  return out;
}

try {
  const raw = readFileSync(process.argv[2], "utf8");
  let platform: string, fmt: string, accounts: any[] = [], inquiries: any[] = [], scores: any = {};
  const personal: any[] = [];

  if (isIIQ(raw)) {
    platform = "identityiq"; fmt = "html-iiq";
    const ext = extractIIQAccounts(raw);
    for (const a of ext.accounts || []) {
      const per: any = a.perBureau || {};
      const reports = BUREAUS.filter((b) => Object.keys(per[b] || {}).length > 0);
      if (!reports.length) continue;
      const negB = BUREAUS.filter((b) => a.perBureauNegative?.[b]?.negative);
      const g = (b: string, k: string) => (per[b] || {})[k] || "";
      const first = (k: string) => reports.map((b) => g(b, k)).find((v) => v && v !== "-") || "";
      accounts.push({
        name: a.creditor, type: "", negative_item: negB.length ? (a.perBureauNegative[negB[0]].category || "Derogatory") : "",
        account_number: first("Account #") || first("Account #:"),
        balance: bal(first("Balance") || first("Balance:")),
        date_opened: first("Date Opened") || first("Date Opened:"),
        reports_on: reports, negative: negB.length > 0, negative_bureaus: negB,
        bureaus: Object.fromEntries(BUREAUS.map((b) => [b, per[b] || {}])),
      });
    }
    inquiries = iiqInquiries(raw);
  } else {
    platform = "myfreescorenow"; fmt = "html-fsn";
    const r: any = parseFSNAny(normalizeCreditorTags(raw));
    scores = r.scores || {};
    const all = [...(r.accounts || []), ...((r.collections || []) as any[])];
    for (const a of all) {
      const brs: any = a.bureaus || {};
      const reports = BUREAUS.filter((b) => brs[b] && Object.keys(brs[b]).length > 0);
      if (!reports.length) continue;
      const negB = reports.filter((b) => {
        const dd = brs[b] || {}; const rf = dd.rawFields || {};
        return NEGSTR.test([dd.paymentStatus, dd.accountStatus, rf["account rating"]].join(" ")) || (dd.pastDue > 0);
      });
      const first = (k: string) => reports.map((b) => (brs[b] || {})[k]).find((v: any) => v != null && v !== "") ?? "";
      accounts.push({
        name: a.creditor, type: a.category || "", negative_item: a.isNegative ? (a.category || "Derogatory") : "",
        account_number: first("accountNumber"), balance: bal(first("balance")),
        date_opened: first("dateOpened"),
        reports_on: reports, negative: !!a.isNegative || negB.length > 0, negative_bureaus: negB,
        bureaus: Object.fromEntries(reports.map((b) => [b, brs[b] || {}])),
      });
    }
    inquiries = (r.inquiries || []).length
      ? (r.inquiries || []).map((i: any) => ({ company: i.creditor, bureau: i.bureau, date: i.date }))
      : fsnInquiries(raw);
    // personal info entries for the report-over-report diff (addresses / employers / aka)
    const pi: any = r.personalInfo || {};
    for (const b of BUREAUS) {
      const cur = pi.currentAddress?.[b]; if (cur) personal.push({ kind: "address", value: String(cur) });
      for (const p of pi.previousAddresses?.[b] || []) personal.push({ kind: "address", value: String(p) });
      const emp = pi.employer?.[b]; if (emp) personal.push({ kind: "employer", value: String(emp) });
    }
  }
  // dedupe personal by (kind,value-normalized)
  const seenP = new Set<string>(); const personalOut: any[] = [];
  for (const p of personal) {
    const v = p.value.replace(/\s+/g, " ").trim().toUpperCase();
    const k = p.kind + "|" + v;
    if (!v || seenP.has(k)) continue; seenP.add(k);
    personalOut.push({ kind: p.kind, value: v });
  }
  console.log("KMKJSON " + JSON.stringify({ ok: true, platform, fmt, scores, accounts,
    inquiries, personal_info: personalOut }));
} catch (e: any) {
  console.log("KMKJSON " + JSON.stringify({ ok: false, error: String(e).slice(0, 200) }));
}
