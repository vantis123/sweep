import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const creds = JSON.parse(fs.readFileSync('/private/tmp/claude-502/-Users-Krownz/46963813-3249-4478-b89b-76457c500990/scratchpad/import-check.json','utf8'));
const OUT = '/private/tmp/claude-502/-Users-Krownz/46963813-3249-4478-b89b-76457c500990/scratchpad/import-check-results.json';
const TSX = '/Users/Krownz/sweep/node_modules/.bin/tsx';
const results = [];
const runnable = creds.filter(r => r.user && r.pw && r.user !== '—');
console.log(`Running ${runnable.length} import-readiness checks...`);
for (const r of runnable) {
  const t0 = Date.now();
  const iiq = r.prov === 'Identity IQ';
  let rec = { name: r.name, prov: iiq?'IIQ':'FSN' };
  try {
    const args = iiq ? ['iiq-check-freshness.ts', r.user, r.pw, r.last4||''] : ['fsn-check-freshness.ts', r.user, r.pw];
    const out = execFileSync(TSX, args, { cwd:'/Users/Krownz/sweep', timeout:150000, encoding:'utf8' });
    const m = out.match(/FRESHNESS (\{.*\})/);
    const j = m ? JSON.parse(m[1]) : { ok:false, error:'no FRESHNESS line' };
    rec = { ...rec, ...j };
  } catch (e) { rec.ok=false; rec.error=(e.stderr||e.message||'').toString().slice(0,200); }
  rec.secs = Math.round((Date.now()-t0)/1000);
  const err=(rec.error||'').toLowerCase();
  rec.status = rec.needsReactivation ? 'INACTIVE_CARD'
    : err.includes('password') && err.includes('update') ? 'PW_RESET_REQUIRED'
    : err.includes('invalid') ? 'INVALID_LOGIN'
    : err.includes('lock') ? 'LOCKED'
    : err.includes('failed on all') ? 'LOGIN_FAILED'
    : rec.error ? 'CHECK_FAILED'
    : rec.ok ? 'WORKS' : 'UNKNOWN';
  results.push(rec);
  fs.writeFileSync(OUT, JSON.stringify(results,null,1));
  console.log(`[${results.length}/${runnable.length}] ${r.name.padEnd(26)} -> ${rec.status}${rec.daysAgo!=null?` (updated ${rec.daysAgo}d ago)`:''}${rec.lastUpdated?` [${rec.lastUpdated}]`:''} (${rec.secs}s)`);
}
console.log('IMPORT-CHECK DONE');
