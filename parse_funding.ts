import { parseFSNAny } from "@sweep/parsers";
import { readFileSync } from "fs";
const r: any = parseFSNAny(readFileSync("/tmp/fsn-report.txt","utf8"));
const sc = r.scores||{};
const mins = [sc.transunion,sc.experian,sc.equifax].filter((x:any)=>x);
console.log("DATE", r.reportDate, "| TU", sc.transunion, "EX", sc.experian, "EQ", sc.equifax, "| lowest", Math.min(...mins));
const inq = r.inquiries||[];
console.log("inquiries:", inq.length, "| publicRecords:", (r.publicRecords||[]).length, "| accounts:", r.accounts.length);
let maxLimit=0, lates=0, utilFails:string[]=[], cards5k=false, cards10k=false;
for (const a of r.accounts){
  for (const [bk,b] of Object.entries(a.bureaus||{}) as any){
    const lim=b.creditLimit||b.highCredit||0, bal=b.balance||0;
    const ps=(b.paymentStatus||'')+' '+(b.rawFields?.['account rating']||'');
    if(/late|delinq|derog|collection|charge/i.test(ps)||a.isNegative) lates++;
    const isCard=/card|revolv|charge/i.test((b.rawFields?.['creditor type']||'')+a.category)|| (lim>0 && b.accountStatus==='Open');
    if(isCard && lim>0){
      if(lim>=5000) cards5k=true; if(lim>=10000) cards10k=true;
      if(bal/lim>0.30) utilFails.push(`${a.creditor} ${Math.round(bal/lim*100)}%`);
      if(lim>=Math.max(maxLimit,0)) maxLimit=Math.max(maxLimit,lim);
    }
  }
}
const low=Math.min(...mins);
console.log("\n=== FUNDING SCORECARD ===");
console.log(`1. Score 680+ (lowest): ${low>=680?'PASS':'FAIL'} (${low})`);
console.log(`2. No lates/derogs:     ${lates===0?'PASS':'FAIL'} (${lates} flagged)`);
console.log(`3. <2 inquiries/bureau: ${inq.length<2?'PASS':'REVIEW'} (${inq.length} total)`);
console.log(`4. Per-card util <30%:  ${utilFails.length===0?'PASS':'FAIL'} ${utilFails.join(', ')}`);
console.log(`5. Card $5K+ limit:     ${cards5k?'PASS':'FAIL'} (max card limit $${maxLimit})`);
console.log(`6. Card $10K+ limit:    ${cards10k?'PASS':'FAIL'}`);
