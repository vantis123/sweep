import { captureFSN } from "@sweep/playwright-flows";
const [username, password, last4] = process.argv.slice(2);
try {
  const r = await captureFSN({ username, password, last4, headed: true });
  console.log("FSNRESULT " + JSON.stringify({
    ok: r.ok, pdfPath: r.pdfPath, source: r.source,
    reportUrl: r.reportUrl, error: r.error, warnings: r.warnings,
    textLength: r.text ? r.text.length : 0,
  }));
} catch (e) {
  console.log("FSNRESULT " + JSON.stringify({ ok: false, error: (e as Error).message }));
}
