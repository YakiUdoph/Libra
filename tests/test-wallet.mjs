// Wallet mode: real testnet scans (22 Dec 2026) plus controlled tampering of saved evidence. Offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {xdr,nativeToScVal,scValToNative} from '@stellar/stellar-sdk/base';
import {serialize} from '../src/check.mjs';
import {checkWallet} from '../src/wallet.mjs';

const W='data/wallets/2026-12-22-five-customers';
const J=p=>JSON.parse(readFileSync(p,'utf8'));
const full={scan:J(W+'/evidence/scan.json'),envelopes:J(W+'/evidence/envelopes.json'),routes:J(W+'/routes.json'),journal:J(W+'/journal.json')};
const routedOnly={...full,scan:J(W+'/evidence-routed-only/scan.json'),envelopes:J(W+'/evidence-routed-only/envelopes.json')};
const plan=J(W+'/plan.json');
const run=(base,mut=()=>{})=>{const x=structuredClone(base);mut(x);return checkWallet(x);};
const fx=name=>J('tests/fixtures/wallet-'+name+'.json');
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
 const expired=J('data/scans/2026-12-22-expired-range/scan.json');
 const r=checkWallet({...structuredClone(full),scan:expired,envelopes:J('data/scans/2026-12-22-expired-range/envelopes.json'),routes:{...full.routes,receiving:expired.receiving}});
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
 const F='data/wallets/2026-12-22-fresh-run-pool';
 const r=checkWallet({scan:J(F+'/evidence/scan.json'),envelopes:J(F+'/evidence/envelopes.json'),routes:J(F+'/routes.json'),journal:J(F+'/journal.json')});
 assert.equal(r.status,'MATCH');
 assert.deepEqual(r.deposits.map(d=>[d.routingKind,d.routingId,d.expectedCustomer]),[['W address','9007199254740992','A'],['W address','9007199254740993','B']]);
});

test('CLI and engine agree; exit codes 0, 1 and 2',()=>{
 const cli=(...a)=>{try{return {code:0,out:execFileSync(process.execPath,['tools/wallet-check.mjs',...a],{encoding:'utf8'})};}catch(e){return {code:e.status,out:e.stdout};}};
 const ok=cli(W+'/evidence-routed-only',W+'/routes.json',W+'/journal.json');
 assert.equal(ok.code,0);assert.equal(ok.out.trim(),serialize(checkWallet(structuredClone(routedOnly))));
 const sw=cli(W+'/evidence-routed-only',W+'/routes.json','tests/fixtures/wallet-swapped-same-tx.json');
 assert.equal(sw.code,1);assert.equal(sw.out.trim(),serialize(run(routedOnly,x=>x.journal=fx('swapped-same-tx'))));
 assert.equal(cli('data/scans/2026-12-22-expired-range',W+'/routes.json',W+'/journal.json').code,2);
 assert.equal(cli(W+'/evidence-routed-only',W+'/routes.json','tests/fixtures/invalid-not-json.json').code,2);
});

// ---------- text memos (throwaway run, 22 Dec 2026) ----------
const T='data/wallets/2026-12-22-text-memo';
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
 const sw=run(textRouted,x=>x.journal=J('tests/fixtures/text-swapped-number-and-text-123.json'));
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
 const bom={scan:J('data/scans/2026-12-23-bom-memo/scan.json'),envelopes:J('data/scans/2026-12-23-bom-memo/envelopes.json'),
  routes:{receiving:'GBTNH2XSPKVCBAHZCB35FREY3RMWS27BJSEZC3CMLLB37QIX7X2KYHUD',routes:[{memoText:'bob-7',customer:'bob'},{memoText:'\uFEFFbob-7',customer:'mallory'}]}};
 const withBom='5886e2ca15803056fb3971b4e9775c757c89c6ca1bb4cb9878db8fccec9b0916',plain='a750112f8b9cae10a7f8e80ba37660971d374331678e6838440a3c30c4982330';
 const right=checkWallet({...structuredClone(bom),journal:[{hash:withBom,customer:'mallory',units:'100000000'},{hash:plain,customer:'bob',units:'50000000'}]});
 assert.equal(right.status,'MATCH');
 assert.deepEqual(right.deposits.map(d=>[d.routingType,d.routingId,d.expectedCustomer]),[['text','\uFEFFbob-7','mallory'],['text','bob-7','bob']]);
 const bobGetsBoth=checkWallet({...structuredClone(bom),journal:[{hash:withBom,customer:'bob',units:'100000000'},{hash:plain,customer:'bob',units:'50000000'}]});
 assert.equal(bobGetsBoth.status,'MISMATCH');
 assert.deepEqual(bobGetsBoth.findings.map(f=>[f.kind,f.expectedCustomer,f.observedCustomer]),[['wrong-customer','mallory','bob']]);
});

// ---------- the shared reader (reader.mjs): used by scan.mjs and by "Find deposits" on wallet.html ----------
// A stand-in for fetch that answers from raw testnet answers recorded on 23 Dec 2026, so these tests stay offline.
function replay(rec,{latest=rec.toLedger,oldest=rec.rpc.getHealth.oldestLedger,events}={}){
 const calls=[];
 const fetch=async(url,init={})=>{
  calls.push(String(url));
  const ok=x=>({ok:true,status:200,json:async()=>x});
  if(String(url).startsWith('https://horizon-testnet.stellar.org/transactions/')){
   const j=rec.horizon[String(url).split('/').pop()];return j?ok(j):{ok:false,status:404,json:async()=>({})};
  }
  if(String(url)!=='https://soroban-testnet.stellar.org')throw new TypeError('unexpected host '+url);
  const b=JSON.parse(init.body),answer=result=>ok({jsonrpc:'2.0',id:b.id,result});
  if(b.method==='getNetwork')return answer(rec.rpc.getNetwork);
  if(b.method==='getHealth')return answer({status:'healthy',latestLedger:latest,oldestLedger:oldest,ledgerRetentionWindow:120960});
  if(b.method==='getEvents'){const k='getEvents:'+(b.params.pagination?.cursor??'start'),x=events?events(b.params):rec.rpc[k];return x?.error?ok({jsonrpc:'2.0',id:b.id,error:x.error}):answer(x);}
  throw new Error('unexpected method '+b.method);
 };
 return {fetch,calls};
}
const BOM=J('tests/fixtures/stellar-answers-bom-memo.json');

test('the shared reader rebuilds the scan that scan.mjs saved, from recorded testnet answers',async()=>{
 const {readScan}=await import('../src/reader.mjs');
 const {fetch}=replay(BOM);
 const {scan,envelopes,problem}=await readScan({address:BOM.address,from:6399923,to:6399924,fetch});
 assert.equal(problem,null);
 const saved=J('data/scans/2026-12-23-bom-memo/scan.json'),without=({scannedAt,rpc,...x})=>x;
 assert.deepEqual(without(scan),without(saved),'same pages, events and completeness');
 assert.deepEqual(envelopes,J('data/scans/2026-12-23-bom-memo/envelopes.json'));
 assert.equal(scan.rpc.oldestLedger,BOM.rpc['getEvents:start'].oldestLedger);
});

test('scan.mjs and wallet.html read Stellar only through reader.mjs',()=>{
 const cli=readFileSync('tools/scan.mjs','utf8'),page=readFileSync('web/wallet-app.js','utf8');
 assert.match(cli,/from '\.\.\/src\/reader\.mjs'/);assert.match(page,/from '\.\.\/src\/reader\.mjs'/);
 for(const [name,src] of [['scan.mjs',cli],['wallet-app.js',page]])assert.doesNotMatch(src,/getEvents|horizon-testnet|soroban-testnet|fetch\(/,name);
});

test('receiving address: G and C as they are; M and W give the account or contract inside; anything else is refused',async()=>{
 const {receivingAddress}=await import('../src/reader.mjs');
 const {MuxedAccount,Account,encodeMuxedContractAddress,Keypair}=await import('@stellar/stellar-sdk/base');
 const G='GBTNH2XSPKVCBAHZCB35FREY3RMWS27BJSEZC3CMLLB37QIX7X2KYHUD',C=J('data/runs/2026-12-19-run3/input.json').pool;
 const M=new MuxedAccount(new Account(G,'0'),'1001').accountId(),W=encodeMuxedContractAddress(C,'9007199254740992');
 assert.deepEqual(receivingAddress(G),{ok:true,address:G,pasted:'G'});
 assert.deepEqual(receivingAddress('  '+C+'\n'),{ok:true,address:C,pasted:'C'});
 assert.deepEqual(receivingAddress(M),{ok:true,address:G,pasted:'M'});
 assert.deepEqual(receivingAddress(W),{ok:true,address:C,pasted:'W'});
 for(const bad of ['','hello',G.slice(0,-1)+'A',G.toLowerCase(),'0x1234'])assert.deepEqual(receivingAddress(bad),{ok:false,kind:'address'},JSON.stringify(bad));
 assert.deepEqual(receivingAddress(Keypair.random().secret()),{ok:false,kind:'secret'});
 assert.deepEqual(receivingAddress('S'+'A'.repeat(55)),{ok:false,kind:'secret'},'a mistyped secret key is still refused as one');
});

test('search range: the last 24 hours or the last 6 days, never older than RPC holds, and says when it keeps less',async()=>{
 const {searchRange}=await import('../src/reader.mjs');
 const {fetch}=replay(BOM,{latest:1_000_000,oldest:879_041});
 assert.deepEqual(await searchRange('day',{fetch}),{fromLedger:982_721,toLedger:1_000_000,partial:null});
 assert.deepEqual(await searchRange('six',{fetch}),{fromLedger:896_321,toLedger:1_000_000,partial:null},'6 days = 103,680 ledgers, inside the 7 days RPC keeps');
 const short=replay(BOM,{latest:1_000_000,oldest:900_000});
 assert.deepEqual(await searchRange('six',{fetch:short.fetch}),{fromLedger:900_060,toLedger:1_000_000,partial:{hours:138}},'RPC keeps less than 6 days: start 60 ledgers after its oldest and give the hours covered');
 await assert.rejects(searchRange('week',{fetch}),/Unknown search span/);
});

test('each problem gets its own kind; "did not agree" only for a real disagreement between Stellar\'s answers',async()=>{
 const {problemKind}=await import('../src/reader.mjs');
 const reason=mut=>{const x=structuredClone(LONG);mut(x);const r=checkWallet(x);assert.equal(r.status,'INCONCLUSIVE');return r.reason;};
 const t=LONG.envelopes.transactions[0];
 // Real checker reasons
 assert.equal(problemKind(reason(x=>x.envelopes.transactions[0]={...t,envelopeXdr:x.envelopes.transactions[1].envelopeXdr})),'disagree','an envelope that does not hash to its transaction');
 assert.equal(problemKind(reason(x=>{x.scan.events.splice(1,0,{...x.scan.events[0],value:x.scan.events[1].value});x.scan.pages[1].count++;x.scan.pages[1].kept++;})),'disagree','the same event twice with different contents');
 assert.equal(problemKind(reason(x=>{x.scan.pages[0].cursor=marker(6380000);x.scan.pages[1].request.cursor=marker(6380000);x.scan.pages[1].cursor=marker(6385000);})),'incomplete','a broken page chain is not a disagreement');
 assert.equal(problemKind(reason(x=>{x.scan.rpc.oldestLedger=6380000;})),'old');
 assert.equal(problemKind(reason(x=>{x.scan.events.pop();x.scan.pages.pop();})),'incomplete');
 // Reader and RPC messages
 assert.equal(problemKind('startLedger must be within the ledger range: 6280089 - 6401048'),'old');
 assert.equal(problemKind('Operation 0 (pathPaymentStrictSend) is not a supported deposit type. Supported: native payment, create account and direct native asset transfer. (event 1)'),'unsupported');
 assert.equal(problemKind('Operation 0 is a contract call of an unsupported kind. (event 1)'),'unsupported');
 assert.equal(problemKind('Horizon does not report '+t.hash+' as successful.'),'disagree');
 assert.equal(problemKind('The signed envelope for event 1 pays 5 stroops, but the event reports 6.'),'disagree');
 assert.equal(problemKind('RPC has only closed ledgers up to 5; the range ends at 6.'),'incomplete');
 assert.equal(problemKind(undefined),'incomplete');
});

test('a busy address: the read stops after 500 deposits and says so, before asking Horizon',async()=>{
 const {readScan,READ_LIMITS}=await import('../src/reader.mjs');
 assert.equal(READ_LIMITS.maxDeposits,500);
 const e0=BOM.rpc['getEvents:start'].events[0];let n=0;
 const page=()=>({events:Array.from({length:100},()=>({...e0,id:String(++n).padStart(19,'0')+'-0000000000'})),cursor:'0027487459982008320-'+String(n).padStart(10,'0'),latestLedger:6400661,oldestLedger:6279702});
 const {fetch,calls}=replay(BOM,{events:page});
 const {scan,problem}=await readScan({address:BOM.address,from:6399923,to:6399924,fetch});
 assert.equal(problem.kind,'too-many');assert.equal(scan.complete,false);
 assert.match(scan.error,/More than 500 deposits/);
 assert.ok(calls.every(u=>!u.includes('horizon')),'no envelope fetched');
});

test('RPC\'s time limit (-32001) is tried again, up to 8 times a request; then the read says Stellar was busy',async()=>{
 const {readScan,setPauseForTests}=await import('../src/reader.mjs');
 setPauseForTests(1);
 try{
  const limit={error:{code:-32001,message:'[-32001] request exceeded processing limit threshold'}};
  let n=0;
  const flaky=replay(BOM,{events:p=>++n<=7?limit:BOM.rpc['getEvents:'+(p.pagination?.cursor??'start')]});
  const ok=await readScan({address:BOM.address,from:6399923,to:6399924,fetch:flaky.fetch});
  assert.equal(ok.problem,null,'answered on the 8th try');assert.equal(ok.scan.complete,true);assert.equal(n,8);
  n=0;
  const stuck=replay(BOM,{events:()=>{n++;return limit;}});
  const busy=await readScan({address:BOM.address,from:6399923,to:6399924,fetch:stuck.fetch});
  assert.equal(busy.problem.kind,'busy');assert.equal(n,8);assert.equal(busy.scan.complete,false);
 }finally{setPauseForTests(1500);}
});

test('Stellar not reachable, and no deposits: each is told apart',async()=>{
 const {readScan}=await import('../src/reader.mjs');
 const down=await readScan({address:BOM.address,from:6399923,to:6399924,fetch:async()=>{throw new TypeError('fetch failed');}});
 assert.equal(down.problem.kind,'unreachable');assert.equal(down.scan.complete,false);
 const {fetch}=replay(BOM,{events:()=>({events:[],cursor:'0027487468571852799-4294967295',latestLedger:6400661,oldestLedger:6279702})});
 const none=await readScan({address:BOM.address,from:6399923,to:6399924,fetch});
 assert.equal(none.problem,null);assert.equal(none.scan.complete,true);assert.equal(none.scan.events.length,0);
});

// ---------- long ranges: RPC reads at most about 10,000 ledgers per request ----------
// Real scan (23 Dec 2026, scan.mjs): ledgers 6376000–6401060 of the 5-customer receiving address. RPC answered three
// pages: an empty one ending at ledger 6385999, a short one with the 22 Dec deposits ending at 6395998, and the
// last one with a deposit sent on 23 Dec (7 XLM to carol, MemoID 1003 by M address) and a marker past the range end.
const LONG={scan:J('data/scans/2026-12-23-long-range/scan.json'),envelopes:J('data/scans/2026-12-23-long-range/envelopes.json'),routes:J(W+'/routes.json'),
 journal:[...J(W+'/journal.json'),{hash:'c19171bf5511921554fab8ab38cf95dca84d1e78efe22d1ef46d9dbefac48743',customer:'carol',units:'70000000'}]};
const marker=ledger=>String((BigInt(ledger+1)<<32n)-1n).padStart(19,'0')+'-4294967295';
const ledgerOf=c=>Number(BigInt(c.split('-')[0])>>32n);
// The same scan as RPC would answer with smaller windows: page 1 split into two empty pages, page 2 into two short pages.
function split(base){
 const x=structuredClone(base),[p0,p1,p2]=x.scan.pages,cut=x.scan.events.findIndex(e=>e.ledger>6386805);
 const a={request:p0.request,count:0,kept:0,cursor:marker(6380999)},b={request:{cursor:a.cursor},count:0,kept:0,cursor:p0.cursor};
 const c={request:p1.request,count:cut,kept:cut,cursor:marker(6386805)},d={request:{cursor:c.cursor},count:p1.count-cut,kept:p1.kept-cut,cursor:p1.cursor};
 x.scan.pages=[a,b,c,d,p2];return x;
}
// Moves n events from the end of page i to the start of page i+1 (or back when n<0), keeping the event list as it is.
const shift=(x,i,n)=>{const p=x.scan.pages;p[i].count-=n;p[i].kept-=n;p[i+1].count+=n;p[i+1].kept+=n;};
// RPC and Horizon answers rebuilt from a saved scan, page by page, as testnet gave them.
function answersFrom({scan,envelopes}){
 const byRequest=new Map();let at=0;
 for(const p of scan.pages){byRequest.set(p.request.cursor??'start',{events:scan.events.slice(at,at+p.count).map(e=>({id:e.id,txHash:e.hash,ledger:e.ledger,contractId:e.contract,type:e.type,topic:e.topics,value:e.value})),cursor:p.cursor,latestLedger:scan.rpc.latestLedger,oldestLedger:scan.rpc.oldestLedger});at+=p.kept;}
 return {address:scan.receiving,rpc:{getNetwork:BOM.rpc.getNetwork,...Object.fromEntries([...byRequest].map(([k,v])=>['getEvents:'+k,v]))},
  horizon:Object.fromEntries(envelopes.transactions.map(t=>[t.hash,{hash:t.hash,ledger:t.ledger,successful:true,envelope_xdr:t.envelopeXdr}]))};
}

test('a long range read in RPC windows: short and empty pages that end with an end-of-scan marker are complete',()=>{
 assert.deepEqual(LONG.scan.pages.map(p=>[p.count,ledgerOf(p.cursor)]),[[0,6385999],[22,6395998],[1,6401070]]);
 for(const [name,x] of [['real',LONG],['split into 5 pages',split(LONG)]]){
  const r=checkWallet(structuredClone(x));
  assert.notEqual(r.status,'INCONCLUSIVE',name+': '+r.reason);
  assert.equal(r.deposits.length,23,name);
  assert.equal(r.scope.pages,x.scan.pages.length,name);
  const late=r.deposits.find(d=>d.hash.startsWith('c19171bf'));
  assert.deepEqual([late.ledger,late.routingId,late.expectedCustomer,late.postedRows.length],[6401054,'1003','carol',1],name);
  assert.ok(r.findings.every(f=>!['wrong-customer','wrong-amount','duplicate','missing'].includes(f.kind)),name+': only deposits with no known customer are reported');
 }
});

test('the shared reader follows end-of-scan markers through short and empty pages, and the result checks',async()=>{
 const {readScan}=await import('../src/reader.mjs');
 for(const [name,x] of [['real',LONG],['split into 5 pages',split(LONG)]]){
  const rec=answersFrom(x),{fetch}=replay(rec,{latest:x.scan.rpc.latestLedger,oldest:x.scan.rpc.oldestLedger});
  const {scan,envelopes,problem}=await readScan({address:rec.address,from:6376000,to:6401060,fetch});
  assert.equal(problem,null,name);
  const without=({scannedAt,rpc,...y})=>y;
  assert.deepEqual(without(scan),without(x.scan),name+': same pages and events');
  assert.equal(checkWallet({scan,envelopes,routes:LONG.routes,journal:LONG.journal}).deposits.length,23,name);
 }
});

test('long-range evidence that was cut, reordered or edited stays INCONCLUSIVE',()=>{
 const drop=(x,i)=>{const p=x.scan.pages,before=p.slice(0,i).reduce((n,q)=>n+q.kept,0);x.scan.events.splice(before,p[i].kept);p.splice(i,1);};
 const cases={
  'a short page with deposits removed':[LONG,x=>drop(x,1)],
  'an empty short page removed':[split(LONG),x=>drop(x,1)],
  'the first, empty page removed':[LONG,x=>drop(x,0)],
  'two pages swapped':[LONG,x=>{const p=x.scan.pages,e=x.scan.events;[p[1],p[2]]=[p[2],p[1]];x.scan.events=[...e.slice(22),...e.slice(0,22)];}],
  'two middle pages swapped':[split(LONG),x=>{const p=x.scan.pages,e=x.scan.events,n=p[2].kept;[p[2],p[3]]=[p[3],p[2]];x.scan.events=[...e.slice(n,22),...e.slice(0,n),...e.slice(22)];}],
  'a page repeated':[LONG,x=>x.scan.pages.splice(1,0,structuredClone(x.scan.pages[0]))],
  'a page repeated, chained to its copy':[LONG,x=>x.scan.pages.splice(1,0,{...structuredClone(x.scan.pages[0]),request:{cursor:x.scan.pages[0].cursor}})],
  'a changed cursor':[LONG,x=>x.scan.pages[1].cursor=marker(6399000)],
  'a cursor that is not an end-of-scan marker':[LONG,x=>{const c=x.scan.events[21].id;x.scan.pages[1].cursor=c;x.scan.pages[2].request.cursor=c;}],
  'a marker that goes backwards':[split(LONG),x=>{x.scan.pages[1].cursor=marker(6379999);x.scan.pages[2].request.cursor=marker(6379999);}],
  'a marker at the end of the range on a page that is not the last':[LONG,x=>{x.scan.pages[1].cursor=marker(6401060);x.scan.pages[2].request.cursor=marker(6401060);}],
  'an event placed after its page\'s marker':[LONG,x=>shift(x,1,1)],
  'an event of the next page at its marker':[split(LONG),x=>shift(x,2,-1)],
  'a missing last page':[LONG,x=>{x.scan.events.pop();x.scan.pages.pop();}]
 };
 for(const [name,[base,mut]] of Object.entries(cases)){
  const x=structuredClone(base);mut(x);
  const r=checkWallet(x);
  assert.equal(r.status,'INCONCLUSIVE',name);if(process.env.SHOW)console.log(name,'=>',r.reason);
 }
});
