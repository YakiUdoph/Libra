// Saves the signed transaction envelopes for a recorded run from Horizon testnet (write-once), or rechecks them.
// Usage: node tools/envelopes.mjs run3 [--record]
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {parseEnvelope} from '../src/envelope.mjs';
import {runFolder} from './runs.mjs';
const [dir,mode]=process.argv.slice(2);
assert.match(dir??'',/^run\d{1,15}$/);
const folder=runFolder(dir);
const {hashes}=JSON.parse(readFileSync(folder+'/input.json','utf8'));
export async function horizonEnvelope(hash){
 assert.match(hash,/^[0-9a-f]{64}$/);
 const r=await fetch('https://horizon-testnet.stellar.org/transactions/'+hash,{signal:AbortSignal.timeout(35000)});
 assert.ok(r.ok,'Horizon HTTP '+r.status+' for '+hash);
 const j=await r.json();
 assert.equal(j.hash,hash);assert.equal(j.successful,true);
 parseEnvelope(j.envelope_xdr,hash);
 return {hash,ledger:j.ledger,envelopeXdr:j.envelope_xdr};
}
try{
 const transactions=[];for(const h of hashes)transactions.push(await horizonEnvelope(h));
 const out={source:'Horizon testnet /transactions/{hash} envelope_xdr',transactions};
 if(mode==='--record'){writeFileSync(folder+'/envelopes.json',JSON.stringify(out,null,2)+'\n',{flag:'wx'});console.log(dir,'recorded',transactions.length,'signed envelopes');}
 else{assert.deepEqual(out,JSON.parse(readFileSync(folder+'/envelopes.json','utf8')));console.log(dir,'signed envelopes match Horizon');}
}catch(e){console.error(String(e.message).slice(0,300));process.exitCode=1;}
