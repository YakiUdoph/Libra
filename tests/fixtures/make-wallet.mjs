// Regenerates labeled wallet-journal fixtures from the synthetic application export of the 22 Dec wallet run.
// Every file here is a DELIBERATELY EDITED copy, never ledger evidence.
import {readFileSync,writeFileSync} from 'node:fs';
const base=JSON.parse(readFileSync(new URL('../../data/wallets/2026-12-22-five-customers/journal.json',import.meta.url),'utf8'));
const out=(name,rows)=>writeFileSync(new URL('wallet-'+name+'.json',import.meta.url),JSON.stringify(rows,null,2)+'\n');
const swap=(rows,i,j)=>{const r=structuredClone(rows);[r[i].customer,r[j].customer]=[r[j].customer,r[i].customer];return r;};
const multi=base.map((r,i)=>r.eventId?i:-1).filter(i=>i>=0);
const sac=base.findIndex(r=>r.customer==='alice'),sacB=base.findIndex(r=>r.customer==='bob');
out('swapped',swap(base,sac,sacB));                       // alice and bob, 25 XLM each, separate transactions
out('swapped-same-tx',swap(base,multi[0],multi[1]));      // alice and bob, 5 XLM each, one transaction
out('no-event-ids',base.map(({eventId,...r})=>r));        // multi-deposit transaction posted without event IDs
out('missing-and-duplicate',[...base.filter((r,i)=>i!==3),base[0]]);
out('invalid-customer',base.map((r,i)=>i===2?{...r,customer:''}:r));

// Text-memo run (22 Dec): swap alice (MemoID 123, 10 XLM) and bob (MemoText "123", 10 XLM). Same amount, same digits, different type.
const text=JSON.parse(readFileSync(new URL('../../data/wallets/2026-12-22-text-memo/journal.json',import.meta.url),'utf8'));
writeFileSync(new URL('text-swapped-number-and-text-123.json',import.meta.url),JSON.stringify(swap(text,0,1),null,2)+'\n');
