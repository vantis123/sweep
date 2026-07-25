/**
 * EXPERIAN-CALIBRATE — interactive selector-capture for Experian (usa.experian.com).
 * Experian's FingerprintJS blocks debug-port Chrome, so we CANNOT use the TransUnion
 * connectOverCDP harness. Instead this ONE long-running Patchright process holds the
 * authenticated session and takes commands from a file, so the orchestrator can drive it
 * across separate tool calls (write a command -> read the result) while Phillip narrates.
 *
 *   node experian-calibrate.js --user <email> --pass <pw>     # logs in, then waits for commands
 *
 * Command channel (JSON):  write {cmd,arg,label} to /tmp/exp-cmd.json  ->  result at /tmp/exp-out.json
 *   {cmd:"url"}                         -> current url + masked headings
 *   {cmd:"goto", arg:"<url>"}           -> navigate
 *   {cmd:"capture", label:"<name>"}     -> dump masked DOM structure -> selectors/experian/<name>.json
 *   {cmd:"clickables"}                  -> dump every visible clickable (cards/tiles/links)
 *   {cmd:"clickText", arg:"<text>"}     -> click first element whose text matches
 *   {cmd:"click", arg:"<selector>"}     -> click a CSS selector
 *   {cmd:"fill", arg:"<selector>", label:"<value>"} -> fill a field (VALUE never logged)
 *   {cmd:"keepalive"}                   -> dismiss popups / extend session
 * 2FA: when login needs a code, write it to /tmp/exp-2fa-code.txt (operator relays the client's code).
 */
const { chromium } = require('/Users/Krownz/arvantis tech organization/node_modules/patchright-core');
const fs = require('fs');
const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rd = (a, b) => a + Math.floor(Math.random() * (b - a));
const A = {};
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) { A[a.slice(2)] = process.argv[++i]; } }

const CODE_FILE = '/tmp/exp-2fa-code.txt';
const CMD_FILE = '/tmp/exp-cmd.json';
const OUT_FILE = '/tmp/exp-out.json';
const SEL_DIR = '/Users/Krownz/kmk-report-engine/browser/selectors/experian';
fs.mkdirSync(SEL_DIR, { recursive: true });
const writeOut = o => fs.writeFileSync(OUT_FILE, JSON.stringify(o, null, 2));

// PII-safe DOM-structure dump — input VALUES are coerced to "" and never emitted.
const DUMP = () => {
  const sel = el => el.id ? `#${CSS.escape(el.id)}` : (el.name ? `${el.tagName.toLowerCase()}[name="${el.name}"]`
    : (el.getAttribute('aria-label') ? `${el.tagName.toLowerCase()}[aria-label="${el.getAttribute('aria-label').replace(/"/g, "'")}"]` : null));
  const grab = els => [...els].map(el => ({
    tag: el.tagName.toLowerCase(), type: el.getAttribute('type') || undefined,
    id: el.id || undefined, name: el.getAttribute('name') || undefined,
    placeholder: el.getAttribute('placeholder') || undefined, aria: el.getAttribute('aria-label') || undefined,
    maxlen: el.maxLength > 0 ? el.maxLength : undefined,
    text: ((el.innerText || '') + (el.value && '')).trim().slice(0, 50) || undefined,
    sel: sel(el),
  }));
  return {
    headings: [...document.querySelectorAll('h1,h2,h3,legend,label')].map(h => h.innerText.trim().slice(0, 90)).filter(Boolean).slice(0, 16),
    inputs: grab(document.querySelectorAll('input,select,textarea')).filter(i => i.type !== 'hidden'),
    buttons: grab(document.querySelectorAll('button,a[role="button"],[type="submit"],[role="button"],a')).filter(b => b.text || b.aria).slice(0, 45),
  };
};
// PII-safe DOM dump across EVERY frame (Experian renders forms in iframes). Values never read.
async function capture(p) {
  const frames = [];
  for (const f of p.frames()) {
    try { const d = await f.evaluate(DUMP); if (d.inputs.length || d.buttons.length || d.headings.length) frames.push({ frame: f.url().slice(0, 70), ...d }); } catch {}
  }
  return { url: p.url(), title: await p.title().catch(() => ''), frames,
    headings: frames.flatMap(f => f.headings).slice(0, 18), inputs: frames.flatMap(f => f.inputs), buttons: frames.flatMap(f => f.buttons) };
}
// frame-aware action: try fn(frame) in each frame until one succeeds; returns the matching frame url
async function actInFrames(p, fn) {
  let lastErr;
  for (const f of p.frames()) { try { await fn(f); return f.url().slice(0, 60); } catch (e) { lastErr = e; } }
  throw lastErr || new Error('no frame matched');
}
async function keepalive(p) {
  for (const f of p.frames()) {
    await f.evaluate(() => { ['button[title="Close"]', '.lp_close', '[aria-label="close"]', '[aria-label="Close"]'].forEach(s => { const e = document.querySelector(s); if (e) { try { e.click(); } catch {} } }); }).catch(() => {});
  }
}

(async () => {
  const ctx = await chromium.launchPersistentContext('/Users/Krownz/.experian-pr-profile', { headless: false, channel: 'chrome', viewport: null });
  let p = ctx.pages()[0] || await ctx.newPage(); await p.bringToFront();
  const type = async (s, t) => { const el = p.locator(s).first(); await el.click(); await sleep(rd(200, 400)); await p.keyboard.press('Meta+A').catch(() => {}); await p.keyboard.press('Delete'); for (const c of t) await p.keyboard.type(c, { delay: rd(60, 130) }); };

  // ---- login (skip if already authed in the persistent profile) ----
  try {
    await p.goto('https://usa.experian.com/login/index', { waitUntil: 'domcontentloaded' }); await sleep(4000);
    const needLogin = /sign in to your account/i.test(await p.evaluate(() => document.body.innerText));
    if (needLogin && A.user && A.pass) {
      await type('#username, input[name=username], input[type=email]', A.user); await sleep(600);
      await type('input[type=password]', A.pass); await sleep(500);
      await p.keyboard.press('Enter');
      await p.locator('button:has-text("Sign In")').first().click().catch(() => {});
      await sleep(9000);
      const twofa = await p.evaluate(() => /verification code|one.?time|we sent|enter the code|text message|call you|how.*receive|send.*code/i.test(document.body.innerText));
      if (twofa) {
        await p.locator('label:has-text("Text"), button:has-text("Text"), input[value*=text]').first().click().catch(() => {});
        await p.locator('button:has-text("Send"), button:has-text("Continue"), button:has-text("Get code")').first().click().catch(() => {});
        console.log('NEED_2FA_CODE — write the texted code to ' + CODE_FILE);
        try { fs.unlinkSync(CODE_FILE); } catch {}
        let code = null;
        for (let i = 0; i < 100 && !code; i++) { await sleep(3000); if (fs.existsSync(CODE_FILE)) code = fs.readFileSync(CODE_FILE, 'utf8').trim(); }
        if (code) {
          const cf = p.locator('input[type=text], input[type=tel], input[autocomplete=one-time-code]').first();
          await cf.click(); for (const c of code) await p.keyboard.type(c, { delay: rd(80, 150) });
          await p.locator('button:has-text("Verify"), button:has-text("Submit"), button:has-text("Continue")').first().click().catch(() => {});
          await sleep(8000);
        }
      }
    }
  } catch (e) { console.error('LOGIN_WARN', e.message.slice(0, 140)); }
  const fin = await p.evaluate(() => ({ url: location.href.slice(0, 60), loggedIn: !/sign in to your account/i.test(document.body.innerText) }));
  console.log('READY ' + JSON.stringify(fin) + ' — command channel live at ' + CMD_FILE);
  writeOut({ ready: true, ...fin });

  // ---- command loop ----
  try { fs.unlinkSync(CMD_FILE); } catch {}
  for (;;) {
    await sleep(1200);
    if (!fs.existsSync(CMD_FILE)) continue;
    let cmd; try { cmd = JSON.parse(fs.readFileSync(CMD_FILE, 'utf8')); } catch { continue; }
    try { fs.unlinkSync(CMD_FILE); } catch {}
    // re-acquire the live page each command — Experian flows close/replace the page object
    try {
      const live = ctx.pages().filter(pg => !pg.isClosed());
      if (live.length) p = live[live.length - 1];
      else p = await ctx.newPage();
    } catch (e) { writeOut({ ok: false, error: 'browser context dead, needs relaunch: ' + (e.message || '').slice(0, 80), url: '' }); continue; }
    try {
      let usedFrame;
      if (cmd.cmd === 'goto') { await p.goto(cmd.arg, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await sleep(2800); }
      else if (cmd.cmd === 'clickText') { usedFrame = await actInFrames(p, f => f.getByText(cmd.arg, { exact: false }).first().click({ timeout: 4000 })); await sleep(2800); }
      else if (cmd.cmd === 'click') { usedFrame = await actInFrames(p, f => f.locator(cmd.arg).first().click({ timeout: 4000 })); await sleep(2800); }
      else if (cmd.cmd === 'fill') { usedFrame = await actInFrames(p, f => f.locator(cmd.arg).first().fill(cmd.label ?? '', { timeout: 4000 })); }
      else if (cmd.cmd === 'front') { await p.bringToFront(); }
      else if (cmd.cmd === 'scroll') { await p.bringToFront().catch(() => {}); await p.mouse.wheel(0, cmd.arg ? Number(cmd.arg) : 700); await sleep(800); }
      else if (cmd.cmd === 'key') { await p.bringToFront().catch(() => {}); await p.keyboard.press(cmd.arg); await sleep(1200); }
      else if (cmd.cmd === 'type') { await p.bringToFront().catch(() => {}); for (const c of (cmd.label ?? '')) await p.keyboard.type(c, { delay: rd(60, 130) }); await sleep(400); }
      if (cmd.cmd === 'shot' || cmd.cmd === 'scroll' || cmd.shot) { await p.bringToFront().catch(() => {}); await p.screenshot({ path: '/tmp/exp-shot.png' }).catch(e => fs.writeFileSync('/tmp/exp-shot-err.txt', e.message)); }
      if (cmd.cmd === 'shot' || cmd.cmd === 'scroll') { writeOut({ ok: true, cmd: cmd.cmd, shot: '/tmp/exp-shot.png', url: p.url() }); continue; }
      if (cmd.cmd === 'shot') { writeOut({ ok: true, cmd: 'shot', shot: '/tmp/exp-shot.png', url: p.url() }); continue; }
      const snap = await capture(p);
      if (cmd.cmd === 'capture' && cmd.label) fs.writeFileSync(path.join(SEL_DIR, `${cmd.label.replace(/[^a-z0-9-]/gi, '-')}.json`), JSON.stringify(snap, null, 2));
      writeOut({ ok: true, cmd: cmd.cmd, usedFrame, url: snap.url, title: snap.title, headings: snap.headings.slice(0, 8), inputs: snap.inputs.length, buttons: snap.buttons.length, frames: snap.frames.length, saved: cmd.cmd === 'capture' ? cmd.label : undefined });
    } catch (e) { writeOut({ ok: false, cmd: cmd.cmd, error: (e.message || '').split('\n')[0].slice(0, 160), url: p.url() }); }
  }
})();
