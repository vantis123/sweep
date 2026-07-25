// Headed recon: Navy Federal → personal loan application. Clicks + scrolls, screenshots each step.
const { chromium } = require('playwright');
const path = require('path');
const SHOT = '/private/tmp/claude-502/-Users-Krownz-vantis-hq/d20f60fd-3287-45d6-a4a8-c5949d27bf36/scratchpad';

const log = (m) => console.log(`[${new Date().toISOString().slice(11,19)}] ${m}`);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function slowScroll(page, steps = 6) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, 700);
    await sleep(600);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 350 });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  try {
    log('goto navyfederal.org');
    await page.goto('https://www.navyfederal.org/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(2500);
    // dismiss cookie/consent banners if present
    for (const t of ['Accept', 'Accept All', 'I Agree', 'Got it', 'Close']) {
      const b = page.locator(`button:has-text("${t}")`).first();
      if (await b.count().catch(() => 0)) { await b.click({ timeout: 2500 }).catch(() => {}); break; }
    }
    await page.screenshot({ path: path.join(SHOT, 'nfcu-1-home.png') });
    log('shot: home');
    await slowScroll(page, 4);
    await page.screenshot({ path: path.join(SHOT, 'nfcu-2-home-scrolled.png') });

    // Navigate to Personal Loans — try clicking the nav, fall back to direct URL
    let onLoans = false;
    try {
      log('click Loans & Cards nav');
      await page.getByRole('link', { name: /Loans\s*&\s*Cards/i }).first().click({ timeout: 6000 });
      await sleep(1500);
      const pl = page.getByRole('link', { name: /Personal Loans/i }).first();
      await pl.click({ timeout: 6000 });
      await sleep(2500);
      onLoans = true;
    } catch (e) { log('nav click path failed, using direct URL: ' + String(e).slice(0, 80)); }
    if (!onLoans) {
      await page.goto('https://www.navyfederal.org/loans-cards/personal-loans.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await sleep(2500);
    }
    log('URL now: ' + page.url());
    await page.screenshot({ path: path.join(SHOT, 'nfcu-3-personal-loans.png') });
    await slowScroll(page, 6);
    await page.screenshot({ path: path.join(SHOT, 'nfcu-4-personal-loans-scrolled.png'), fullPage: false });

    // Find the application / apply entry point
    let applied = false;
    for (const rx of [/Apply Now/i, /Apply for a Personal Loan/i, /Apply/i, /Get Started/i]) {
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
        log('APPLICATION URL: ' + target.url());
        await target.screenshot({ path: path.join(SHOT, 'nfcu-5-application.png') }).catch(() => {});
        applied = true;
        break;
      }
    }
    if (!applied) log('no Apply entry found on personal-loans page — see nfcu-4 screenshot');
    log('DONE — leaving browser OPEN for you. (closes in ~8 min)');
    await sleep(8 * 60 * 1000);
  } catch (e) {
    log('ERROR: ' + String(e));
    await page.screenshot({ path: path.join(SHOT, 'nfcu-error.png') }).catch(() => {});
  } finally {
    await browser.close();
  }
})();
