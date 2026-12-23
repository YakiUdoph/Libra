// Recovery helper (22 Dec 2026): rebuilds input.json and routes.json for a recorded run
// from its ORIGINAL transaction hashes, using public Horizon data. Writes once; never overwrites.
// Evidence and journal are then re-read with the existing read.mjs --record and journal.py --record.
import * as S from '@stellar/stellar-sdk';
import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {network,routes} from './routes.mjs';
import {runFolder} from './runs.mjs';
const [dir,equal,...hashes]=process.argv.slice(2);
assert.match(dir,/^run\d{1,15}$/);assert.ok(['equal','unequal'].includes(equal));assert.equal(hashes.length,3);
const txs=[];
for(const h of hashes){
 assert.match(h,/^[0-9a-f]{64}$/);
 const r=await fetch('https://horizon-testnet.stellar.org/transactions/'+h,{signal:AbortSignal.timeout(30000)});
 assert.ok(r.ok,'Horizon HTTP '+r.status);const j=await r.json();
 assert.equal(j.hash,h);assert.equal(j.successful,true);txs.push(j);
}
const sender=txs[0].source_account;assert.ok(txs.every(t=>t.source_account===sender));
const pool=new S.Asset('CDPOOL',sender).contractId(network);
const folder=runFolder(dir);
mkdirSync(folder);
const save=(n,x)=>writeFileSync(folder+'/'+n+'.json',JSON.stringify(x,null,2)+'\n',{flag:'wx'});
save('routes',routes(pool,equal==='equal'));
save('input',{sender,pool,ledger:txs[0].ledger,hashes});
console.log(dir,sender,pool,txs.map(t=>t.ledger));
