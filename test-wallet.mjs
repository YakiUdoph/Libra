// Wallet mode: real testnet scans (22 Dec 2026) plus controlled tampering of saved evidence. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {xdr,nativeToScVal,scValToNative} from '@stellar/stellar-sdk/base';
import {serialize} from './check.mjs';
import {checkWallet} from './wallet.mjs';

const W='wallets/run1797957622971';
const J=p=>JSON.parse(readFileSync(p,'utf8'));
const full={scan:J(W+'/evidence/scan.json'),envelopes:J(W+'/evidence/envelopes.json'),routes:J(W+'/routes.json'),journal:J(W+'/journal.json')};
const routedOnly={...full,scan:J(W+'/evidence-routed-only/scan.json'),envelopes:J(W+'/evidence-routed-only/envelopes.json')};
const plan=J(W+'/plan.json');
const run=(base,mut=()=>{})=>{const x=structuredClone(base);mut(x);return checkWallet(x);};
const fx=name=>J('fixtures/wallet-'+name+'.json');
const reencode=(ev,f)=>{const v=scValToNative(xdr.ScVal.fromXDR(ev.value,'base64'));f(v);
 ev.value=nativeToScVal(v,{type:{amount:['symbol','i128'],to_muxed_id:['symbol','u64']}}).toXDR('base64');};

test('real run: 5 customers, 21 deposits, 18 transactions, 5 RPC pages, every envelope verified',()=>{
 const r=checkWallet(structuredClone(full));
 assert.equal(r.scope.events,21);assert.equal(r.scope.transactions,18);assert.equal(r.scope.pages,5);
 assert.equal(new Set(r.deposits.filter(d=>d.expectedCustomer).map(d=>d.expectedCustomer)).size,5);
 assert.deepEqual([...new Set(r.deposits.map(d=>d.routingKind))].sort(),['M address','memo ID','memo text','none']);
 assert.equal(r.rows.length,18);assert.ok(r.rows.every(x=>x.status==='MATCHED'));
 for(const b of Object.values(r.balances))assert.equal(b.difference,0n);
 // The plan's 21 deposits all appear, with the event IDs the plan derived from RPC application order.
 const planned=plan.transactions.flatMap(t=>t.deposits.map(d=>d.eventId)).sort();
 assert.deepEqual(r.deposits.map(d=>d.eventId).sort(),planned);
});

test('deposits with no routing ID or an unknown one are reported, never assigned; text "1002" is not number 1002',()=>{
 const r=checkWallet(structuredClone(full));
 assert.equal(r.status,'MISMATCH');
 assert.deepEqual(r.findings.map(f=>[f.kind,f.routingId,f.expectedUnits]),
  [['no-routing-id',null,30000000n],['unknown-routing-id','9999',20000000n],['unknown-routing-id','1002',10000000n]]);
 assert.deepEqual(r.findings.map(f=>f.routingType),[null,'id','text']);
 assert.equal(r.totals.unrouted,60000000n);
 assert.equal(r.deposits.find(d=>d.routingKind==='memo text').expectedCustomer,null,'text "1002" is not treated as bob, who owns number 1002');
});

test('routed-only range is a clean MATCH',()=>{
 const r=checkWallet(structuredClone(routedOnly));
 assert.equal(r.status,'MATCH');assert.equal(r.scope.events,18);assert.equal(r.findings.length,0);
});

test('deliberate swap of equal deposits: two wrong rows, every balance unchanged',()=>{
 for(const [name,sameTx] of [['swapped',false],['swapped-same-tx',true]]){
  const r=run(routedOnly,x=>x.journal=fx(name));
  assert.equal(r.status,'MISMATCH',name);
  assert.deepEqual(r.findings.map(f=>[f.kind,f.expectedCustomer,f.observedCustomer]),[['wrong-customer','alice','bob'],['wrong-customer','bob','alice']],name);
  assert.equal(r.findings[0].expectedUnits,r.findings[1].expectedUnits,name+' equal amounts');
  for(const b of Object.values(r.balances))assert.equal(b.difference,0n,name);
  assert.equal(r.findings[0].hash===r.findings[1].hash,sameTx,name);
  assert.notEqual(r.findings[0].eventId,r.findings[1].eventId,name);
 }
});

test('several deposits in one transaction are matched by event ID, never guessed',()=>{
 const r=run(routedOnly,x=>x.journal=fx('no-event-ids'));
 const amb=r.findings.filter(f=>f.kind==='ambiguous-posting');
 assert.equal(amb.length,4);
 assert.ok(amb.every(f=>f.candidates.length===4&&f.expectedCustomer===null));
 assert.equal(r.findings.filter(f=>f.kind==='missing').length,4);
 // An event ID from the wrong transaction does not match.
 const bad=run(routedOnly,x=>{const i=x.journal.findIndex(r=>r.eventId);x.journal[i].hash=x.journal[0].hash;});
 assert.ok(bad.findings.some(f=>f.kind==='unknown-deposit'));
});

test('missing and duplicate postings are identified',()=>{
 const r=run(routedOnly,x=>x.journal=fx('missing-and-duplicate'));
 assert.deepEqual(r.findings.map(f=>f.kind).sort(),['duplicate','missing']);
 assert.equal(r.findings.find(f=>f.kind==='duplicate').row,18);
});

test('incomplete coverage is INCONCLUSIVE',()=>{
 const expired=J('scans/expired-range/scan.json');
 const r=checkWallet({...structuredClone(full),scan:expired,envelopes:J('scans/expired-range/envelopes.json'),routes:{...full.routes,receiving:expired.receiving}});
 assert.equal(r.status,'INCONCLUSIVE');assert.match(r.reason,/older than the RPC's retained history.*about 7 days/);
 const cases={
  'last page lost':x=>{const p=x.scan.pages.pop();x.scan.events.splice(x.scan.events.length-p.kept);},
  'middle page lost':x=>{x.scan.pages.splice(1,1);x.scan.events.splice(5,5);},
  'event dropped':x=>x.scan.events.splice(3,1),
  'range not yet closed':x=>x.scan.rpc.latestLedger=x.scan.toLedger-1,
  'range before retention':x=>x.scan.rpc.oldestLedger=x.scan.fromLedger+1,
  'scan error recorded':x=>x.scan.error='timeout',
  'other network':x=>x.scan.network='Public Global Stellar Network ; September 2015',
  'event outside range':x=>x.scan.toLedger=x.scan.events.at(-1).ledger-1,
  'events reordered':x=>x.scan.events.reverse()
 };
 for(const [name,mut] of Object.entries(cases))assert.equal(run(full,mut).status,'INCONCLUSIVE',name);
 assert.match(run(full,cases['middle page lost']).reason,/page|events/);
});

test('signed envelopes must agree with events on hash, destination, routing ID and amount',()=>{
 const cases={
  'amount changed in event':[x=>reencode(x.scan.events[0],v=>v.amount+=1n),/pays 250000000 stroops, but the event reports 250000001/],
  'routing ID changed in event':[x=>reencode(x.scan.events[1],v=>v.to_muxed_id=1003n),/carries routing number 1002, but the event reports number 1003/],
  'envelope swapped between transactions':[x=>{const t=x.envelopes.transactions;[t[0].envelopeXdr,t[1].envelopeXdr]=[t[1].envelopeXdr,t[0].envelopeXdr];},/does not hash to/],
  'envelope missing':[x=>x.envelopes.transactions.splice(2,1),/signed envelope .* is missing/],
  'conflicting duplicate event':[x=>{const p=x.scan.pages.at(-1);p.count++;p.kept++;x.scan.events.push({...x.scan.events.at(-1),value:x.scan.events[0].value});},/conflicting/]
 };
 for(const [name,[mut,re]] of Object.entries(cases)){
  const r=run(full,mut);assert.equal(r.status,'INCONCLUSIVE',name);assert.match(r.reason,re,name);
 }
});

test('route maps and journals are validated with row-specific reasons',()=>{
 assert.match(run(routedOnly,x=>x.journal=fx('invalid-customer')).reason,/^Journal row 3: customer/);
 assert.match(run(routedOnly,x=>x.routes.receiving='GA'+'A'.repeat(54)).reason,/^Route map: it is for receiving address/);
 assert.match(run(routedOnly,x=>x.routes.routes.push({...x.routes.routes[0]})).reason,/listed twice/);
 assert.match(run(routedOnly,x=>x.routes.routes[0].routingId='18446744073709551616').reason,/18446744073709551615/);
 assert.match(run(routedOnly,x=>x.journal[0].eventId='nope').reason,/^Journal row 1: eventId/);
});

test('W-address pool through wallet mode: fresh run deposits with IDs 2^53 and 2^53+1',()=>{
 const F='wallets/fresh-run-pool';
 const r=checkWallet({scan:J(F+'/evidence/scan.json'),envelopes:J(F+'/evidence/envelopes.json'),routes:J(F+'/routes.json'),journal:J(F+'/journal.json')});
 assert.equal(r.status,'MATCH');
 assert.deepEqual(r.deposits.map(d=>[d.routingKind,d.routingId,d.expectedCustomer]),[['W address','9007199254740992','A'],['W address','9007199254740993','B']]);
});

test('CLI and engine agree; exit codes 0, 1 and 2',()=>{
 const cli=(...a)=>{try{return {code:0,out:execFileSync(process.execPath,['wallet-check.mjs',...a],{encoding:'utf8'})};}catch(e){return {code:e.status,out:e.stdout};}};
 const ok=cli(W+'/evidence-routed-only',W+'/routes.json',W+'/journal.json');
 assert.equal(ok.code,0);assert.equal(ok.out.trim(),serialize(checkWallet(structuredClone(routedOnly))));
 const sw=cli(W+'/evidence-routed-only',W+'/routes.json','fixtures/wallet-swapped-same-tx.json');
 assert.equal(sw.code,1);assert.equal(sw.out.trim(),serialize(run(routedOnly,x=>x.journal=fx('swapped-same-tx'))));
 assert.equal(cli('scans/expired-range',W+'/routes.json',W+'/journal.json').code,2);
 assert.equal(cli(W+'/evidence-routed-only',W+'/routes.json','fixtures/invalid-not-json.json').code,2);
});

// ---------- text memos (throwaway run, 22 Dec 2026) ----------
const T='wallets/text1797958655882';
const text={scan:J(T+'/evidence/scan.json'),envelopes:J(T+'/evidence/envelopes.json'),routes:J(T+'/routes.json'),journal:J(T+'/journal.json')};
const textRouted={...text,scan:J(T+'/evidence-routed-only/scan.json'),envelopes:J(T+'/evidence-routed-only/envelopes.json')};
const reencodeRouting=(ev,val)=>{const v=scValToNative(xdr.ScVal.fromXDR(ev.value,'base64'));
 ev.value=xdr.ScVal.scvMap([new xdr.ScMapEntry({key:nativeToScVal('amount',{type:'symbol'}),val:nativeToScVal(v.amount,{type:'i128'})}),
  new xdr.ScMapEntry({key:nativeToScVal('to_muxed_id',{type:'symbol'}),val})]).toXDR('base64');};

test('text memos route to customers; number 123 and text "123" stay separate',()=>{
 const r=checkWallet(structuredClone(text));
 const by=k=>r.deposits.filter(d=>d.routingType+':'+d.routingId===k).map(d=>d.expectedCustomer);
 assert.deepEqual(by('id:123'),['alice']);
 assert.deepEqual(by('text:123'),['bob','bob']);
 assert.deepEqual(by('text:café-7'),['carol','carol','carol']);
 assert.deepEqual(by('id:124'),['dave']);
 assert.equal(new Set(r.deposits.filter(d=>d.routingId==='café-7').map(d=>d.eventId)).size,3,'two of them share one transaction, separated by event ID');
 assert.ok(r.rows.every(x=>x.status==='MATCHED'));
 assert.deepEqual(r.findings.map(f=>[f.kind,f.routingType,f.routingId]),[
  ['unknown-routing-id','text','00123'],['unsupported-routing-id','text-invalid','ff313233'],['unsupported-routing-id','bytes','07'.repeat(32)]]);
 assert.equal(checkWallet(structuredClone(textRouted)).status,'MATCH');
});

test('a route for one type never catches the other type',()=>{
 const onlyNumber=run(text,x=>x.routes.routes=[{routingId:'123',customer:'alice'}]);
 assert.ok(onlyNumber.deposits.filter(d=>d.routingType==='text'&&d.routingId==='123').every(d=>d.routing==='unknown-routing-id'&&d.expectedCustomer===null));
 const onlyText=run(text,x=>x.routes.routes=[{memoText:'123',customer:'bob'}]);
 assert.equal(onlyText.deposits.find(d=>d.routingType==='id'&&d.routingId==='123').routing,'unknown-routing-id');
 const sw=run(textRouted,x=>x.journal=J('fixtures/text-swapped-number-and-text-123.json'));
 assert.deepEqual(sw.findings.map(f=>[f.kind,f.routingType,f.routingId,f.expectedCustomer,f.observedCustomer]),
  [['wrong-customer','id','123','alice','bob'],['wrong-customer','text','123','bob','alice']]);
 for(const b of Object.values(sw.balances))assert.equal(b.difference,0n);
});

test('text routing must agree with the signed envelope in type and value',()=>{
 const i=text.scan.events.findIndex(e=>e.hash===J(T+'/plan.json').transactions[1].hash); // text "123"
 const asNumber=run(text,x=>reencodeRouting(x.scan.events[i],nativeToScVal(123n,{type:'u64'})));
 assert.equal(asNumber.status,'INCONCLUSIVE');assert.match(asNumber.reason,/carries routing text "123", but the event reports number 123/);
 const otherText=run(text,x=>reencodeRouting(x.scan.events[i],nativeToScVal('124',{type:'string'})));
 assert.equal(otherText.status,'INCONCLUSIVE');assert.match(otherText.reason,/text "123", but the event reports text "124"/);
});

test('text route map entries are validated',()=>{
 assert.match(run(text,x=>x.routes.routes.push({memoText:'x'.repeat(29),customer:'zed'})).reason,/1–28 bytes/);
 assert.match(run(text,x=>x.routes.routes.push({memoText:'123',routingId:'5',customer:'zed'})).reason,/exactly one of routingId/);
 assert.match(run(text,x=>x.routes.routes.push({memoText:'123',customer:'zed'})).reason,/memo text "123" is listed twice/);
 assert.equal(run(text,x=>x.routes.routes.push({memoText:'124',customer:'zed'})).status,'MISMATCH','text "124" may coexist with number 124');
});

test('a text memo keeps its byte-order mark: "\\uFEFFbob-7" and "bob-7" are different routes',()=>{
 // Real testnet scan (23 Dec 2026): one payment with memo bytes EF BB BF "bob-7", one with plain "bob-7".
 const bom={scan:J('scans/bom-memo/scan.json'),envelopes:J('scans/bom-memo/envelopes.json'),
  routes:{receiving:'GBTNH2XSPKVCBAHZCB35FREY3RMWS27BJSEZC3CMLLB37QIX7X2KYHUD',routes:[{memoText:'bob-7',customer:'bob'},{memoText:'\uFEFFbob-7',customer:'mallory'}]}};
 const withBom='5886e2ca15803056fb3971b4e9775c757c89c6ca1bb4cb9878db8fccec9b0916',plain='a750112f8b9cae10a7f8e80ba37660971d374331678e6838440a3c30c4982330';
 const right=checkWallet({...structuredClone(bom),journal:[{hash:withBom,customer:'mallory',units:'100000000'},{hash:plain,customer:'bob',units:'50000000'}]});
 assert.equal(right.status,'MATCH');
 assert.deepEqual(right.deposits.map(d=>[d.routingType,d.routingId,d.expectedCustomer]),[['text','\uFEFFbob-7','mallory'],['text','bob-7','bob']]);
 const bobGetsBoth=checkWallet({...structuredClone(bom),journal:[{hash:withBom,customer:'bob',units:'100000000'},{hash:plain,customer:'bob',units:'50000000'}]});
 assert.equal(bobGetsBoth.status,'MISMATCH');
 assert.deepEqual(bobGetsBoth.findings.map(f=>[f.kind,f.expectedCustomer,f.observedCustomer]),[['wrong-customer','mallory','bob']]);
});
