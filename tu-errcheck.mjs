import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = b.contexts()[0].pages().find(p => /ciam|transunion/.test(p.url()));
const info = await page.evaluate(() => {
  const txt = (s) => [...document.querySelectorAll(s)].map(e=>e.innerText.trim()).filter(Boolean);
  return {
    url: location.href,
    errors: txt('.alert, .error, [class*=error], [class*=Error], [role=alert], .pf-c-alert, .kc-feedback-text, #input-error, .alert-error'),
    anyRedText: [...document.querySelectorAll('*')].filter(e=>{const c=getComputedStyle(e);return /rgb\(2[0-5][0-9]/.test(c.color) && e.innerText && e.children.length===0 && e.innerText.length<120;}).map(e=>e.innerText.trim()).slice(0,6),
    usernameVal: (document.querySelector('#username')||{}).value ? 'FILLED' : 'empty',
    passwordVal: (document.querySelector('#password')||{}).value ? 'FILLED' : 'empty',
  };
});
console.log(JSON.stringify(info,null,2));
await b.close();
