// Regenerates the labeled local journal fixtures from run3/journal.json (synthetic reference).
// Every file here is a DELIBERATELY EDITED or synthetic copy, never ledger evidence.
import {readFileSync,writeFileSync} from 'node:fs';
const base=JSON.parse(readFileSync(new URL('../../data/runs/2026-12-19-run3/journal.json',import.meta.url),'utf8'));
const out={
 'staging-clean':base,
 'edited-swapped':base.map(r=>({...r,customer:r.customer==='A'?'B':'A'})),
 'edited-missing':base.slice(0,1),
 'edited-duplicate':[...base,base[1]],
 'edited-one-stroop':base.map((r,i)=>i?r:{...r,units:String(BigInt(r.units)+1n)}),
 'edited-unknown-hash':base.map((r,i)=>i?r:{...r,hash:'0'.repeat(64)})
};
for(const [k,v] of Object.entries(out))writeFileSync(new URL(k+'.json',import.meta.url),JSON.stringify(v,null,2)+'\n');
writeFileSync(new URL('invalid-units.json',import.meta.url),JSON.stringify(base.map((r,i)=>i?r:{...r,units:'50.5'}),null,2)+'\n');
writeFileSync(new URL('invalid-not-json.json',import.meta.url),'[{"hash": "abc", oops\n');
