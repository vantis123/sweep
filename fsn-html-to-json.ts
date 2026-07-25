// Bridge: MFSN HTML report -> dispute_targets + inquiries in the KMK router's shape (reuses @sweep/parsers).
import { parseFSNAny } from "@sweep/parsers";
import { readFileSync } from "fs";
const NEG = (c: string) => ({ chargeoff: "Charge-off", collection: "Collection", late: "Late", latePayment: "Late",
  repossession: "Repossession", repo: "Repossession" } as any)[c] || (c ? c[0].toUpperCase()+c.slice(1) : "Derogatory");
const DEROG = /derogatory|charge|collection|late|repossess|past due|delinq|profit and loss/i;
try {
  const r: any = parseFSNAny(readFileSync(process.argv[2], "utf8"));
  const targets: any[] = [];
  for (const a of (r.accounts || [])) {
    if (!a.isNegative) continue;
    const brs = a.bureaus || {};
    let negB = Object.keys(brs).filter(b => {
      const d = brs[b] || {}; const rf = d.rawFields || {};
      return DEROG.test([d.paymentStatus, d.accountStatus, rf["account rating"]].join(" ")) || (d.pastDue > 0);
    });
    if (!negB.length) negB = Object.keys(brs);
    const first = brs[negB[0]] || Object.values(brs)[0] || {};
    targets.push({ account: a.creditor, negative_item: NEG(a.category),
      account_number: (first as any).accountNumber || "", balance: (first as any).balance ?? "",
      bureaus: negB });
  }
  for (const c of (r.collections || [])) {
    const brs = c.bureaus || {}; const first = Object.values(brs)[0] || {};
    targets.push({ account: c.creditor || c.name, negative_item: "Collection",
      account_number: (first as any).accountNumber || "", balance: (first as any).balance ?? "",
      bureaus: Object.keys(brs).length ? Object.keys(brs) : ["equifax","experian","transunion"] });
  }
  const inquiries = (r.inquiries || []).map((i: any) => ({ company: i.creditor || i.subscriber || i.name || "",
    bureau: (i.bureau || "").toLowerCase(), date: i.date || "" }));
  console.log("KMKJSON " + JSON.stringify({ ok: true, reportDate: r.reportDate,
    scores: r.scores, dispute_targets: targets, negatives: targets.map(t=>t.account), inquiries }));
} catch (e: any) { console.log("KMKJSON " + JSON.stringify({ ok: false, error: String(e).slice(0,200) })); }
