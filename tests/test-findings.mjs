// Row-level findings, exactness, input limits and CLI parity. Offline; no wallet or network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {check,serialize,parseJournalText,formatXlm,LIMITS} from '../src/check.mjs';
import {runFolder} from '../tools/runs.mjs';

const load=(dir,k)=>JSON.parse(readFileSync(runFolder(dir)+'/'+k+'.json','utf8'));
const run=dir=>Object.fromEntries(['input','evidence','routes','journal','envelopes'].map(k=>[k,load(dir,k)]));
const fixture=name=>JSON.parse(readFileSync('tests/fixtures/'+name+'.json','utf8'));
const run3=run('run3');
const withJournal=journal=>check({...structuredClone(run3),journal});
const [hashA,hashB]=run3.input.hashes.slice(1);

test('clean run3: two matched rows, 100 test XLM pooled, zero difference per customer',()=>{
 const r=withJournal(run3.journal);
 assert.equal(r.status,'MATCH');
 assert.deepEqual(r.rows.map(x=>x.status),['MATCHED','MATCHED']);
 assert.equal(r.balances.pool.posted,1_000_000_000n);
 assert.equal(formatXlm(r.balances.pool.posted),'100.0000000');
 for(const k of ['A','B','pool'])assert.equal(r.balances[k].difference,0n);
 assert.deepEqual(r.receipts.map(x=>[x.customer,x.hash,x.routingId]),[['A',hashA,'9007199254740992'],['B',hashB,'9007199254740993']]);
 assert.ok(r.receipts.every(x=>/^\d+-\d+$/.test(x.eventId)&&x.units===500_000_000n));
 assert.equal(r.findings.length,0);
});

test('swap in a local copy: one wrong-customer finding per receipt, opposite customers, balances unchanged',()=>{
 const r=withJournal(fixture('edited-swapped'));
 assert.equal(r.status,'MISMATCH');
 assert.equal(r.findings.length,2);
 const [f1,f2]=r.findings;
 assert.deepEqual([f1.kind,f2.kind],['wrong-customer','wrong-customer']);
 assert.deepEqual([f1.row,f1.hash,f1.expectedCustomer,f1.observedCustomer,f1.routingId],[1,hashA,'A','B','9007199254740992']);
 assert.deepEqual([f2.row,f2.hash,f2.expectedCustomer,f2.observedCustomer,f2.routingId],[2,hashB,'B','A','9007199254740993']);
 assert.notEqual(f1.eventId,f2.eventId);
 assert.equal(f1.expectedUnits,f1.observedUnits);
 for(const k of ['A','B','pool'])assert.equal(r.balances[k].difference,0n,k);
});

test('restore: original journal returns to MATCH and fixtures are byte-for-byte unchanged',()=>{
 assert.equal(withJournal(fixture('edited-swapped')).status,'MISMATCH');
 assert.equal(withJournal(run3.journal).status,'MATCH');
 for(const line of readFileSync('docs/evidence/fixtures.sha256','utf8').trim().split(/\r?\n/)){
  const [sum,file]=line.split(/\s+\*?/);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),sum,file);
 }
});

test('duplicate, missing, unknown and one-stroop postings each identify their row or receipt',()=>{
 const dup=withJournal(fixture('edited-duplicate'));
 assert.deepEqual(dup.findings.map(f=>[f.kind,f.row,f.hash]),[['duplicate',3,hashB]]);
 const miss=withJournal(fixture('edited-missing'));
 assert.deepEqual(miss.findings.map(f=>[f.kind,f.row,f.hash,f.expectedCustomer]),[['missing',null,hashB,'B']]);
 assert.equal(miss.balances.pool.difference,-500_000_000n);
 const unk=withJournal(fixture('edited-unknown-hash'));
 assert.deepEqual(unk.findings.map(f=>[f.kind,f.row]),[['unknown-transaction',1],['missing',null]]);
 const off=withJournal(fixture('edited-one-stroop'));
 assert.deepEqual(off.findings.map(f=>[f.kind,f.row,f.observedUnits-f.expectedUnits]),[['wrong-amount',1,1n]]);
 assert.equal(off.balances.A.difference,1n);
});

test('adjacent routing IDs above 2^53 stay distinct through serialization',()=>{
 const json=JSON.parse(serialize(withJournal(fixture('edited-swapped'))));
 assert.deepEqual(json.findings.map(f=>f.routingId),['9007199254740992','9007199254740993']);
 assert.equal(json.balances.A.expected,'500000000');
 assert.equal(Number('9007199254740993'),9007199254740992,'Number would have merged them');
});

test('expected customer comes from the trusted route map, never from the journal',()=>{
 // A journal that claims both receipts for A cannot change who the route map says was paid.
 const r=withJournal(run3.journal.map(x=>({...x,customer:'A'})));
 assert.deepEqual(r.findings.map(f=>[f.row,f.expectedCustomer,f.observedCustomer]),[[2,'B','A']]);
 // Swapping customers inside the route map breaks the W address binding: evidence is not trusted.
 const bad=structuredClone(run3);[bad.routes[0].id,bad.routes[1].id]=[bad.routes[1].id,bad.routes[0].id];
 assert.equal(check(bad).status,'INCONCLUSIVE');
});

test('incomplete or conflicting evidence is INCONCLUSIVE with a plain reason and no rows',()=>{
 const cases={
  'partial history':x=>x.evidence.events.pop(),
  'other network':x=>x.evidence.network='other',
  'conflicting event':x=>x.evidence.events.push({...x.evidence.events[0],value:x.evidence.events[1].value}),
  'missing evidence':x=>delete x.evidence
 };
 for(const [name,mutate] of Object.entries(cases)){
  const x=structuredClone(run3);mutate(x);const r=check(x);
  assert.equal(r.status,'INCONCLUSIVE',name);
  assert.ok(r.reason.length>20,name);
  assert.equal(r.rows,undefined,name);
 }
 const partial=structuredClone(run3);partial.evidence.events.pop();
 assert.match(check(partial).reason,/found 1\. History may be incomplete/);
});

test('invalid exports are INVALID EXPORT with an actionable, row-specific reason',()=>{
 assert.match(withJournal({rows:[]}).reason,/JSON array/);
 assert.match(withJournal(fixture('invalid-units')).reason,/^Row 1: units/);
 assert.match(withJournal([{...run3.journal[0],hash:'ABC'}]).reason,/^Row 1: hash/);
 assert.match(withJournal([run3.journal[0],{...run3.journal[1],customer:'C'}]).reason,/^Row 2: customer/);
 assert.match(withJournal(Array(LIMITS.maxJournalRows+1).fill(run3.journal[0])).reason,/supported limit/);
 assert.deepEqual(parseJournalText('x'.repeat(LIMITS.maxFileBytes+1)),{ok:false,reason:'The file is larger than the 64000-byte limit.'});
 assert.equal(parseJournalText(readFileSync('tests/fixtures/invalid-not-json.json','utf8')).ok,false);
});

test('CLI and engine produce identical findings and documented exit codes',()=>{
 const cli=file=>{
  try{return {code:0,out:execFileSync(process.execPath,['tools/trial.mjs','run3',file],{encoding:'utf8'})};}
  catch(e){return {code:e.status,out:e.stdout};}
 };
 const cases=[['staging-clean',0],['edited-swapped',1],['edited-missing',1],['edited-duplicate',1],['invalid-units',2],['invalid-not-json',2]];
 for(const [name,code] of cases){
  const r=cli('tests/fixtures/'+name+'.json');
  assert.equal(r.code,code,name);
  if(name!=='invalid-not-json')assert.equal(r.out.trim(),serialize(withJournal(fixture(name))),name);
 }
});

test('signed envelopes: hash recomputed, sender, destination, routing ID and amount must agree with events',async()=>{
 const {xdr,nativeToScVal,scValToNative,encodeMuxedContractAddress}=await import('@stellar/stellar-sdk/base');
 const reencode=(ev,f)=>{const v=scValToNative(xdr.ScVal.fromXDR(ev.value,'base64'));f(v);
  ev.value=nativeToScVal(v,{type:{amount:['symbol','i128'],to_muxed_id:['symbol','u64']}}).toXDR('base64');};
 const cases={
  'envelopes missing':[x=>delete x.envelopes,/signed envelopes for this run are missing/],
  'envelopes out of order':[x=>x.envelopes.transactions.reverse(),/in order/],
  'envelope bytes swapped':[x=>{const t=x.envelopes.transactions;[t[1].envelopeXdr,t[2].envelopeXdr]=[t[2].envelopeXdr,t[1].envelopeXdr];},/does not hash to/],
  'event amount and plan disagree with envelope':[x=>{reencode(x.evidence.events[0],v=>v.amount+=1n);x.routes[0].units='500000001';},/pays 500000000 stroops, but the event reports 500000001/],
  'event routing ID and route map disagree with envelope':[x=>{reencode(x.evidence.events[0],v=>v.to_muxed_id=42n);x.routes[0].id='42';x.routes[0].w=encodeMuxedContractAddress(x.input.pool,'42');},/different destination|routing ID/]
 };
 for(const [name,[mut,re]] of Object.entries(cases)){
  const x=structuredClone(run3);mut(x);const r=check(x);
  assert.equal(r.status,'INCONCLUSIVE',name);assert.match(r.reason,re,name);
 }
 // The intact evidence still verifies for every recorded run.
 for(const d of ['run1','run2','run3','run1797956179834'])assert.equal(check(run(d)).status,'MATCH',d);
});
test('a payment from a multisig account is accepted; the recomputed hash must still match',async()=>{
 const {parseEnvelope}=await import('../src/envelope.mjs');
 // Real testnet transaction (23 Dec 2026): the sending account's master key weight is 0, so its co-signer signed alone.
 const m=fixture('multisig-envelope');
 const p=parseEnvelope(m.envelopeXdr,m.hash);
 assert.equal(p.hash,m.hash);assert.equal(p.source,'GD55HB737AYHW2HLOPKDALLIVGND2XC5KSPKLYPFJCHCX34FNACMREIY');
 assert.throws(()=>parseEnvelope(m.envelopeXdr,'0'.repeat(64)),/does not hash to/);
 const bytes=Buffer.from(m.envelopeXdr,'base64');bytes[60]^=1; // one bit of the signed transaction body
 assert.throws(()=>parseEnvelope(bytes.toString('base64'),m.hash),/does not hash to|could not be decoded/);
});

test('tools/scan.mjs refuses an output folder that already exists, with a plain message and no stack trace',()=>{
 let r;
 try{execFileSync(process.execPath,['tools/scan.mjs','--address','GBTNH2XSPKVCBAHZCB35FREY3RMWS27BJSEZC3CMLLB37QIX7X2KYHUD','--from','1','--to','2','--out','tests/fixtures'],{encoding:'utf8',stdio:'pipe'});}
 catch(e){r=e;}
 assert.equal(r?.status,2);
 assert.match(r.stderr,/--out tests\/fixtures already exists/);
 assert.doesNotMatch(r.stderr,/\n\s+at |EEXIST/);
});
