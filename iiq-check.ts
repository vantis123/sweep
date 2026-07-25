import { captureIIQ } from "@sweep/playwright-flows";
import { writeFileSync } from "fs";
const [u,p,l4] = process.argv.slice(2);
try {
  const r:any = await captureIIQ({ username:u, password:p, last4:l4, headed:true });
  if (r.text) writeFileSync("/tmp/iiq.html", r.text);
  console.log("IIQRESULT " + JSON.stringify({ ok:r.ok, source:r.source, textLength:r.text?r.text.length:0, error:r.error }));
} catch(e){ console.log("IIQRESULT " + JSON.stringify({ ok:false, error:(e as Error).message.slice(0,160) })); }
