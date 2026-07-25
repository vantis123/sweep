import { captureFSN } from "@sweep/playwright-flows";
import { writeFileSync } from "fs";
const [username, password, last4] = process.argv.slice(2);
const out = process.env.FSN_OUT || "/tmp/fsn-report.txt";
try {
  const r = await captureFSN({ username, password, last4, headed: true });
  if (r.text) writeFileSync(out, r.text);
  console.log("FSNRESULT " + JSON.stringify({ ok: r.ok, source: r.source, pdfPath: r.pdfPath, textLength: r.text ? r.text.length : 0, saved: out }));
} catch (e) {
  console.log("FSNRESULT " + JSON.stringify({ ok: false, error: (e as Error).message }));
}
