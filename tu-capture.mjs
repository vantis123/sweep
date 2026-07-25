// CDP selector-capture for full TransUnion calibration. Attaches to the debuggable Chrome,
// finds the active TransUnion tab, dumps DOM *structure* (input names, button selectors,
// labels, headings, links) and saves it under a page label. Input VALUES are never read —
// PII-safe by construction (value is coerced to "" before anything is emitted).
//
//   node tu-capture.mjs <label>     e.g. node tu-capture.mjs credit-freeze
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "fs";

const label = (process.argv[2] || "page").replace(/[^a-z0-9-]/gi, "-").toLowerCase();
const OUT = "/Users/Krownz/kmk-report-engine/browser/selectors/transunion";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
let page = null;
for (const c of browser.contexts()) for (const p of c.pages())
  if (/transunion|tui\.|service\.transunion|ciam/.test(p.url())) { page = p; break; }
if (!page) { console.log(JSON.stringify({ error: "no TransUnion tab found", urls: browser.contexts().flatMap(c => c.pages().map(p => p.url())) })); process.exit(0); }

const snap = await page.evaluate(() => {
  const sel = (el) => {
    if (el.id) return `#${CSS.escape(el.id)}`;
    if (el.name) return `${el.tagName.toLowerCase()}[name="${el.name}"]`;
    const da = [...el.attributes].find(a => /^data-(test|qa|automation|id|track)/.test(a.name));
    if (da) return `[${da.name}="${da.value}"]`;
    const al = el.getAttribute("aria-label"); if (al) return `${el.tagName.toLowerCase()}[aria-label="${al.replace(/"/g, "'")}"]`;
    return null;
  };
  const grab = (els) => [...els].map(el => ({
    tag: el.tagName.toLowerCase(), type: el.getAttribute("type") || undefined,
    id: el.id || undefined, name: el.getAttribute("name") || undefined,
    placeholder: el.getAttribute("placeholder") || undefined,
    aria: el.getAttribute("aria-label") || undefined, role: el.getAttribute("role") || undefined,
    text: ((el.innerText || "") + (el.value && "")).trim().slice(0, 50) || undefined, // value -> "" never emitted
    selector: sel(el),
  }));
  return {
    url: location.href, title: document.title,
    headings: [...document.querySelectorAll("h1,h2,h3")].map(h => h.innerText.trim().slice(0, 90)).filter(Boolean).slice(0, 15),
    inputs: grab(document.querySelectorAll("input,select,textarea")),
    buttons: grab(document.querySelectorAll('button,a[role="button"],[type="submit"],[role="button"]')).filter(b => b.text || b.aria || b.id).slice(0, 40),
    navlinks: [...document.querySelectorAll("a,[role=tab],nav *")].map(a => ({ text: (a.innerText || "").trim().slice(0, 40), href: a.getAttribute?.("href") || undefined })).filter(l => l.text && l.text.length < 40).slice(0, 40),
  };
});

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/${label}.json`, JSON.stringify(snap, null, 2));
console.log(`✓ [${label}]  ${snap.url}`);
console.log(`  title: ${snap.title}`);
console.log(`  headings: ${snap.headings.slice(0,3).join(" | ")}`);
console.log(`  inputs: ${snap.inputs.length}  buttons: ${snap.buttons.length}  -> saved ${label}.json`);
await browser.close();
