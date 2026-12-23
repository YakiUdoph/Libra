import {readFileSync} from 'node:fs';
import {check} from '../src/check.mjs';
import {runFolder} from '../tools/runs.mjs';
import * as S from '@stellar/stellar-sdk';
import assert from 'node:assert/strict';

for(const dir of process.argv.length>2?process.argv.slice(2):['run1','run2','run3']){
 assert.match(dir,/^run\d{1,15}$/);
 const get=k=>{
  const data=readFileSync(runFolder(dir)+'/'+k+'.json','utf8');assert.ok(data.length<64000);
  return JSON.parse(data);
 };
 const original=Object.fromEntries(['input','evidence','routes','journal','envelopes'].map(k=>[k,get(k)]));
 const delta=BigInt(original.routes[1].units)-BigInt(original.routes[0].units);
 let n=0;
 function trial(name,mutate,status='INCONCLUSIVE',issue){
  const x=structuredClone(original);mutate(x);
  const out=check(x);assert.equal(out.status,status,name);
  if(issue)assert.ok(out.issues.includes(issue),name);
  console.log(dir,++n,name,out.status,out.difference??'');
  return out;
 }
 trial('reference',()=>{},'MATCH');
 const swap=trial('swap customers',x=>x.journal.forEach(r=>r.customer=r.customer==='A'?'B':'A'),'MISMATCH','wrong posting');
 assert.equal(swap.totalDelta,0n);
 assert.deepEqual(swap.difference,{A:delta,B:-delta});
 trial('rounded identifiers',x=>{
  const bad=new Map(x.routes.map(r=>[Number(r.id),r.customer]));assert.equal(bad.size,1);
  x.journal.forEach((r,i)=>r.customer=bad.get(Number(x.routes[i].id)));
 },'MISMATCH','wrong posting');
 trial('duplicate credit',x=>x.journal.push(x.journal[1]),'MISMATCH','duplicate');
 trial('missing credit',x=>x.journal.pop(),'MISMATCH','missing');
 trial('reverse and replay',x=>x.evidence.events.push(...[...x.evidence.events].reverse()),'MATCH');
 trial('partial history',x=>x.evidence.events.pop());
 trial('wrong token',x=>x.evidence.events[0].contract=x.input.pool);
 trial('other network',x=>x.evidence.network='other');
 trial('unmapped ID',x=>{x.routes[0].id='42';x.routes[0].w=S.encodeMuxedContractAddress(x.input.pool,'42');});
 trial('conflicting event',x=>x.evidence.events.push({...x.evidence.events[0],value:x.evidence.events[1].value}));
 trial('unknown hash',x=>x.journal[0].hash='0'.repeat(64),'MISMATCH','unmapped transaction');
 trial('invalid units',x=>x.journal[0].units='1.2','INVALID EXPORT');
 trial('invalid event',x=>x.evidence.events[0].value='invalid');
 trial('one stroop off',x=>x.journal[0].units=String(BigInt(x.journal[0].units)+1n),'MISMATCH','wrong posting');
 assert.equal(n,15); console.log(dir,'PASS',n,'offline cases');
}
