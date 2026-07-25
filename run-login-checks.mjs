import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const creds = JSON.parse(fs.readFileSync('/private/tmp/claude-502/-Users-Krownz/46963813-3249-4478-b89b-76457c500990/scratchpad/creds.json','utf8'));
const OUT = '/private/tmp/claude-502/-Users-Krownz/46963813-3249-4478-b89b-76457c500990/scratchpad/login-results.json';
const TSX = '/Users/Krownz/sweep/node_modules/.bin/tsx';
const results = [];
const mfsn = creds.filter(r => r.monitoring === 'MyFreeScoreNow' && r.user && r.pw && r.user !== '—');
console.log(`Running ${mfsn.length} MyFreeScoreNow checks...`);
for (const r of mfsn) {
  const t0 = Date.now();
  let rec = { name: r.name, prov: 'MFSN', user: r.user, ghl: r.ghl };
  try {
    const out = execFileSync(TSX, ['fsn-check-freshness.ts', r.user, r.pw, ...(r.last_import?[r.last_import]:[])], { cwd:'/Users/Krownz/sweep', timeout:120000, encoding:'utf8' });
    const m = out.match(/FRESHNESS (\{.*\})/);
    const j = m ? JSON.parse(m[1]) : { ok:false, error:'no FRESHNESS line', raw: out.slice(0,200) };
    rec = { ...rec, ...j };
  } catch (e) {
    rec.ok = false; rec.error = (e.stderr||e.message||'').toString().slice(0,300);
  }
  rec.secs = Math.round((Date.now()-t0)/1000);
  // classify login status
  rec.login = rec.error ? 'CHECK_FAILED' : (rec.needsReactivation ? 'INACTIVE_CARD' : (rec.ok ? 'WORKS' : 'UNKNOWN'));
  results.push(rec);
  fs.writeFileSync(OUT, JSON.stringify(results,null,1));
  console.log(`[${results.length}/${mfsn.length}] ${r.name.padEnd(22)} -> ${rec.login}${rec.daysAgo!=null?` (upd ${rec.daysAgo}d)`:''}${rec.error?` ERR:${rec.error.slice(0,60)}`:''} (${rec.secs}s)`);
}
console.log('MFSN DONE');
