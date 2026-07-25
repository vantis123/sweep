// Universal report bridge: parse ANY credit report (MyFreeScoreNow OR IdentityIQ, HTML) into the
// KMK router's dispute_targets shape. Detects the format and routes to the right EXISTING Sweep
// parser — originals untouched. FSN gets creditor-tag normalization + inquiry extraction (V2);
// IIQ uses extractIIQAccounts + listIIQDisputes.
import { parseFSNAny, extractIIQAccounts, listIIQDisputes } from "@sweep/parsers";
import * as cheerio from "cheerio";
import { readFileSync } from "fs";

const NEG = (c: string) => {
  const s = (c || "").toLowerCase();
  if (s.startsWith("late")) return "Late";
  return (({ chargeoff: "Charge-off", collection: "Collection", repossession: "Repossession",
    repo: "Repossession", derogatory: "Derogatory" }) as any)[s] || (c ? c[0].toUpperCase() + c.slice(1) : "Derogatory");
};
const DEROG = /derogatory|charge|collection|late|repossess|past due|delinq|profit and loss/i;
const bal = (b: any) => (b == null ? "" : String(b).replace(/[$,]/g, "").trim());

// Collapse the SAME account reported as separate tradelines across bureaus into one target with all
// its bureaus — even when each bureau masks the account number differently (e.g. CH4K2**** vs
// CH4K2PBC4***). Same creditor + account numbers that share a >=5-char prefix = same account.
function mergeSameAccount(targets: any[]): any[] {
  const norm = (s: any) => String(s || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const merged: any[] = [];
  for (const t of targets) {
    const tk = norm(t.account_number);
    let hit: any = null;
    for (const m of merged) {
      if (norm(m.account) !== norm(t.account)) continue;              // same creditor
      const mk = norm(m.account_number);
      const [short, long] = mk.length <= tk.length ? [mk, tk] : [tk, mk];
      // same account if one is empty, or they share a strong (>=5-char) leading prefix
      if (!short || !tk || !mk || (short.length >= 5 && long.startsWith(short.slice(0, 5)))) { hit = m; break; }
    }
    if (hit) {
      for (const b of t.bureaus) if (!hit.bureaus.includes(b)) hit.bureaus.push(b);
      if (norm(hit.account_number).length < tk.length) hit.account_number = t.account_number;  // keep longer #
    } else {
      merged.push({ ...t, bureaus: [...t.bureaus] });
    }
  }
  return merged;
}

function isIIQ(html: string): boolean {
  return /identityiq|identity iq/i.test(html.slice(0, 4000)) || /tradlines|@creditorName/.test(html);
}
function normalizeCreditorTags(html: string): string {
  return html.replace(/(<p[^>]*class="[^"]*\bh6\b[^"]*"[^>]*>\s*)<strong>([^<]+)<\/strong>/gi,
    '$1<strong data-uw-ignore-translate="true">$2</strong>');
}
const BUR = (s: string) => (s.match(/equifax|experian|transunion/i) || [""])[0].toLowerCase();

// MFSN: grid-cols-3 rows, SCOPED to just the Inquiries section (h5 Inquiries -> next </section>)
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
  let platform: string, targets: any[] = [], inquiries: any[] = [], scores: any = {};

  if (isIIQ(raw)) {
    platform = "identityiq";
    const disputes = listIIQDisputes(extractIIQAccounts(raw)) || [];
    // group by creditor+account so an item on 3 bureaus is ONE target with bureaus:[...]
    const byKey: any = {};
    for (const d of disputes) {
      const k = (d.creditor || "") + "|" + (d.accountNumber || "");
      if (!byKey[k]) byKey[k] = { account: d.creditor, negative_item: NEG(d.category),
        account_number: d.accountNumber || "", balance: bal(d.balance), bureaus: [] };
      if (d.bureau && !byKey[k].bureaus.includes(d.bureau)) byKey[k].bureaus.push(d.bureau);
    }
    targets = Object.values(byKey);
    inquiries = iiqInquiries(raw);
  } else {
    platform = "myfreescorenow";
    const r: any = parseFSNAny(normalizeCreditorTags(raw));
    scores = r.scores || {};
    for (const a of (r.accounts || [])) {
      if (!a.isNegative) continue;
      const brs = a.bureaus || {};
      let negB = Object.keys(brs).filter((b) => {
        const dd = brs[b] || {}; const rf = dd.rawFields || {};
        return DEROG.test([dd.paymentStatus, dd.accountStatus, rf["account rating"]].join(" ")) || (dd.pastDue > 0);
      });
      if (!negB.length) negB = Object.keys(brs);
      const first: any = brs[negB[0]] || Object.values(brs)[0] || {};
      targets.push({ account: a.creditor, negative_item: NEG(a.category), account_number: first.accountNumber || "",
        balance: bal(first.balance), bureaus: negB });
    }
    for (const c of (r.collections || [])) {
      const brs = c.bureaus || {}; const first: any = Object.values(brs)[0] || {};
      targets.push({ account: c.creditor || c.name, negative_item: "Collection", account_number: first.accountNumber || "",
        balance: bal(first.balance), bureaus: Object.keys(brs).length ? Object.keys(brs) : ["equifax", "experian", "transunion"] });
    }
    inquiries = fsnInquiries(raw);
  }
  const finalTargets = mergeSameAccount(targets);
  console.log("KMKJSON " + JSON.stringify({ ok: true, platform, scores,
    dispute_targets: finalTargets, negatives: finalTargets.map((t) => t.account), inquiries }));
} catch (e: any) {
  console.log("KMKJSON " + JSON.stringify({ ok: false, error: String(e).slice(0, 200) }));
}
