// Render any credit-report HTML to PDF (so inquiries/accounts can be read from the clean, as-displayed table).
const { chromium } = require("/Users/Krownz/sweep/node_modules/playwright");
(async () => {
  const [htmlPath, pdfPath] = process.argv.slice(2);
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 1400 } });
    await p.goto("file://" + htmlPath, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
    await p.pdf({ path: pdfPath, format: "Letter", printBackground: true });
    console.log("RENDERED " + pdfPath);
  } catch (e) { console.log("RENDER_ERR " + String(e).slice(0, 150)); }
  finally { await b.close(); }
})();
