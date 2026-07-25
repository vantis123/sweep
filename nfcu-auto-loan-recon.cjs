// Headed recon: Navy Federal Loans page → scroll → Auto Loans → application. Screenshots each step.
const { chromium } = require('playwright');
const path = require('path');
const SHOT = '/private/tmp/claude-502/-Users-Krownz-vantis-hq/d20f60fd-3287-45d6-a4a8-c5949d27bf36/scratchpad';

const log = (m) => console.log(`[${new Date().toISOString().slice(11,19)}] ${m}`);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function slowScroll(page, steps = 8) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, 650);
    await sleep(650);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 350 });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  try {
    // 1) Loans landing page
    log('goto Loans & Cards landing page');
    await page.goto('https://www.navyfederal.org/loans-cards.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(2500);
    for (const t of ['Accept', 'Accept All', 'I Agree', 'Got it', 'Close']) {
      const b = page.locator(`button:has-text("${t}")`).first();
      if (await b.count().catch(() => 0)) { await b.click({ timeout: 2500 }).catch(() => {}); break; }
    }
    log('URL: ' + page.url());
    await page.screenshot({ path: path.join(SHOT, 'nfcu-auto-1-loans.png') });
    log('shot: loans landing');

    // 2) scroll down the page
    await slowScroll(page, 8);
    await page.screenshot({ path: path.join(SHOT, 'nfcu-auto-2-loans-scrolled.png') });
    log('shot: loans scrolled');

    // 3) find + click Auto Loans (try the page, fall back to direct URL)
    let onAuto = false;
    for (const rx of [/^Auto Loans$/i, /Auto Loans/i, /Car Loans/i, /Auto/i]) {
      const el = page.getByRole('link', { name: rx }).first();
      if (await el.count().catch(() => 0)) {
        log('clicking Auto Loans link: ' + rx);
        await el.scrollIntoViewIfNeeded().catch(() => {});
        await sleep(600);
        await el.click({ timeout: 6000 }).catch(() => {});
        await sleep(2800);
        onAuto = /auto/i.test(page.url());
        if (onAuto) break;
      }
    }
    if (!onAuto) {
      log('auto-loans link not clicked, using direct URL');
      await page.goto('https://www.navyfederal.org/loans-cards/auto-loans.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await sleep(2500);
    }
    log('AUTO LOANS URL: ' + page.url());
    await page.screenshot({ path: path.join(SHOT, 'nfcu-auto-3-auto-loans.png') });
    await slowScroll(page, 6);
    await page.screenshot({ path: path.join(SHOT, 'nfcu-auto-4-auto-loans-scrolled.png') });

    // 4) find the auto-loan application / apply entry
    let applied = false;
    for (const rx of [/Apply Now/i, /Apply for an Auto Loan/i, /Get Pre-?approved/i, /Apply/i, /Get Started/i]) {
      const link = page.getByRole('link', { name: rx }).first();
      const btn = page.getByRole('button', { name: rx }).first();
      const el = (await link.count().catch(() => 0)) ? link : ((await btn.count().catch(() => 0)) ? btn : null);
      if (el) {
        log('clicking apply entry: ' + rx);
        const [popup] = await Promise.all([
          page.waitForEvent('popup', { timeout: 4000 }).catch(() => null),
          el.click({ timeout: 6000 }).catch(() => {}),
        ]);
        const target = popup || page;
        await sleep(3500);
        log('AUTO APPLICATION URL: ' + target.url());
        await target.screenshot({ path: path.join(SHOT, 'nfcu-auto-5-application.png') }).catch(() => {});
        applied = true;
        break;
      }
    }
    if (!applied) log('no Apply entry found on auto-loans page — see nfcu-auto-4 screenshot');
    log('DONE — leaving browser OPEN for you. (closes in ~8 min)');
    await sleep(8 * 60 * 1000);
  } catch (e) {
    log('ERROR: ' + String(e));
    await page.screenshot({ path: path.join(SHOT, 'nfcu-auto-error.png') }).catch(() => {});
  } finally {
    await browser.close();
  }
})();
