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

// ── IdentityIQ three-bureau tables ───────────────────────────────────────────────
// Layout (verified against real archived reports, 2026-08-16):
//     [ ''             , 'TransUnion', 'Experian', 'Equifax' ]   <- header NAMES the columns
//     [ 'Credit Score:', '537'       , '551'     , '-'       ]
//     [ 'Lender Rank:' , 'Unfavorable', ...                  ]
// Column order is read from the header rather than assumed — reports do reorder the bureaus.
// A '-' cell means that bureau is not reporting (security freeze, minor's file, or no record)
// and must stay ABSENT, never become 0.
function iiqBureauTable(html: string, marker: RegExp) {
  const $ = cheerio.load(html);
  const out: Record<string, Record<string, string>> = {};
  // Select the table by a label it CONTAINS. The id="Summary" / id="CreditScore" anchors sit
  // beside their tables rather than wrapping them, so an ancestor selector finds nothing —
  // this is the same $("table") + text-test idiom iiqInquiries already uses below.
  $("table").each((_, tbl) => {
    if (!marker.test($(tbl).text())) return;
    let cols: (string | null)[] | null = null;
    $(tbl).find("tr").each((_, tr) => {
      const cells = $(tr).find("td,th").map((_, td) => $(td).text().replace(/\s+/g, " ").trim()).get();
      if (cells.length < 2) return;
      const asB = cells.map((c) => (/^(transunion|experian|equifax)$/i.test(c) ? c.toLowerCase() : null));
      if (asB.filter(Boolean).length >= 2) { cols = asB; return; }
      if (!cols) return;
      const label = cells[0].replace(/:\s*$/, "").trim().toLowerCase();
      if (!label) return;
      const row = out[label] || {};
      for (let k = 1; k < cells.length && k < cols.length; k++) {
        const b = cols[k];
        if (b) row[b] = cells[k];
      }
      if (Object.keys(row).length) out[label] = row;
    });
  });
  return out;
}

const NUMCELL = (v?: string) => {
  if (!v) return null;
  const m = v.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = parseFloat(m[0]);
  return Number.isFinite(n) ? n : null;
};

// The IIQ branch below never extracted scores: every one of the 833 HTML credit reports in the
// Drive archive indexed with scores {} while their accounts parsed fine (measured 2026-08-16).
function iiqScores(html: string) {
  const t = iiqBureauTable(html, /credit score/i);
  const row = t["credit score"] || t["score"] || null;
  if (!row) return {};
  const out: any = {};
  for (const b of ["transunion", "experian", "equifax"]) {
    const n = NUMCELL(row[b]);
    // A credit score is 300-850. Anything outside that is NOT a score and must be omitted, never
    // stored. Verified 2026-08-17: 15 reports across 5 clients printed Equifax as literal "0"
    // while Experian and TransUnion were valid — Equifax simply was not reporting for them
    // (frozen file or no record), and the report prints 0 rather than "-". Storing 0 would have
    // told those clients their Equifax score was zero, and dragged every average down.
    // NULL means "no score on this report"; 0 would mean "a score of zero was measured".
    if (n !== null && n >= 300 && n <= 850) out[b] = n;
  }
  return out;
}

// Summary block — totals, balances, delinquencies, inquiries-in-2-years, per bureau.
function iiqSummary(html: string) {
  const t = iiqBureauTable(html, /total accounts/i);
  const out: any = { transunion: {}, experian: {}, equifax: {} };
  for (const [label, row] of Object.entries(t)) {
    const key = label.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    for (const b of ["transunion", "experian", "equifax"]) {
      if (row[b] !== undefined) out[b][key] = NUMCELL(row[b]);
    }
  }
  return out;
}

// Public records. "None Reported" is a real answer and is recorded as such — distinct from
// "we never looked", which is what an empty list alone would imply.
function iiqPublicRecords(html: string) {
  const $ = cheerio.load(html);
  const sec = $("#PublicInformation");
  if (!sec.length) return { parsed: false, none_reported: false, items: [] };
  const cut = sec.text().replace(/\s+/g, " ").split(/Creditor Contacts/i)[0];
  if (/none reported/i.test(cut)) return { parsed: true, none_reported: true, items: [] };
  const items: any[] = [];
  sec.find("table").each((_, tbl) => {
    $(tbl).find("tr").each((_, tr) => {
      const c = $(tr).find("td").map((_, td) => $(td).text().replace(/\s+/g, " ").trim()).get();
      if (c.length >= 2 && c[0] && !/type|status|date filed/i.test(c[0])) items.push(c);
    });
  });
  return { parsed: true, none_reported: false, items };
}

// Report header: reference number, report date, and the security-freeze / fraud-alert notices.
// A frozen or alerted file is WHY a bureau column reads '-'; without capturing this, a freeze
// is indistinguishable from a parse failure.
function iiqReportMeta(html: string) {
  const $ = cheerio.load(html);
  const body = $("body").text().replace(/\s+/g, " ");
  const head = $("#reportTop").text().replace(/\s+/g, " ").trim();
  const top = head || body;
  const ref = top.match(/Reference\s*#:\s*([A-Z0-9]+)/i);
  const date = top.match(/Report Date:\s*([0-9]{1,2}\/[0-9]{1,2}\/[0-9]{4})/i);
  return {
    reference_no: ref ? ref[1] : null,
    report_date: date ? date[1] : null,
    // these notices sit outside #reportTop in some layouts — scan the whole document
    security_freeze: /SECURITY FREEZE/i.test(body),
    fraud_alert: /FRAUD ALERT/i.test(body),
  };
}

try {
  const raw = readFileSync(process.argv[2], "utf8");
  let platform: string, fmt: string, accounts: any[] = [], inquiries: any[] = [], scores: any = {};
  let summary: any = null, publicRecords: any = null, reportMeta: any = null;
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
    scores = iiqScores(raw);
    summary = iiqSummary(raw);
    publicRecords = iiqPublicRecords(raw);
    reportMeta = iiqReportMeta(raw);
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
    inquiries, personal_info: personalOut,
    summary, public_records: publicRecords, report_meta: reportMeta }));
} catch (e: any) {
  console.log("KMKJSON " + JSON.stringify({ ok: false, error: String(e).slice(0, 200) }));
}
