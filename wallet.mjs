// Libra wallet check: a wallet team's own testnet deposits to one receiving address over a ledger range,
// a route map with any number of customers, and a journal export. Browser-safe; shared by CLI and browser.
//
// Supported routing (measured 22 Dec 2026, evidence/routing-probe.json): to_muxed_id reported as a u64 for
//  - native asset contract transfer to a W address (muxed contract) or an M address (muxed account)
//  - classic native payment to an M address, including several payments in one transaction
//  - classic native payment to a G account with a MemoID
// A text memo arrives as a string to_muxed_id: reported as an unsupported routing ID, never guessed.
// Deposits without to_muxed_id are reported as having no routing ID.
import {StrKey,xdr,scValToNative} from '@stellar/stellar-sdk/base';
import {network,token} from './check.mjs';
import {parseEnvelope,depositFromOperation,decodeEventId,Unverified} from './envelope.mjs';

export const WALLET_LIMITS=Object.freeze({maxFileBytes:2_000_000,maxRows:10_000,maxRoutes:10_000,maxRangeLedgers:200_000,maxPages:5_000});
const CUSTOMER=/^[A-Za-z0-9][A-Za-z0-9 ._@-]{0,63}$/;
const U64_MAX=(1n<<64n)-1n;
const END_OF_SCAN=4294967295;

class Inconclusive extends Error {}
const need=(ok,reason)=>{if(!ok)throw new Inconclusive(reason);};
const decode=x=>scValToNative(xdr.ScVal.fromXDR(x,'base64'));
const canonical=x=>JSON.stringify(x,Object.keys(x).sort());

export function parseCursor(c){
 const m=/^(\d{19})-(\d{10})$/.exec(String(c));
 if(!m)return null;
 const toid=BigInt(m[1]);
 return {ledger:Number(toid>>32n),endOfScan:Number(m[2])===END_OF_SCAN&&(toid&0xFFFFFFFFn)===0xFFFFFFFFn};
}

function validReceiving(a){
 return typeof a==='string'&&(StrKey.isValidEd25519PublicKey(a)||StrKey.isValidContract(a));
}

// ---------- evidence: completeness of the scan, then every event against its signed envelope ----------
function deposits(scan,envelopes){
 need(scan&&typeof scan==='object'&&scan.format==='libra-wallet-scan/1','The scan file is missing or is not a Libra wallet scan.');
 need(scan.network===network,'The scan comes from a network other than Stellar testnet.');
 need(scan.token===token,'The scan covers an asset other than native test XLM.');
 need(validReceiving(scan.receiving),'The scan has an invalid receiving address (use a G account or a C contract, not M or W).');
 const from=scan.fromLedger,to=scan.toLedger;
 need(Number.isInteger(from)&&Number.isInteger(to)&&from>0&&from<=to,'The scan has an invalid ledger range.');
 need(to-from+1<=WALLET_LIMITS.maxRangeLedgers,'The ledger range is longer than the supported '+WALLET_LIMITS.maxRangeLedgers+' ledgers.');
 const rpc0=scan.rpc??{};
 need(!(scan.error&&Number.isInteger(rpc0.oldestLedger)&&rpc0.oldestLedger>from),
  'Ledgers '+from+'–'+Math.min(to,(rpc0.oldestLedger??0)-1)+' are older than the RPC\'s retained history (oldest '+rpc0.oldestLedger+'). RPC keeps about 7 days, so part of the range is missing.');
 need(!scan.error,'The scan did not finish: '+String(scan.error).slice(0,300));
 need(scan.complete===true,'The scan is marked incomplete.');
 const rpc=scan.rpc??{};
 need(Number.isInteger(rpc.oldestLedger)&&rpc.oldestLedger<=from,
  'Ledgers '+from+'–'+Math.min(to,(rpc.oldestLedger??to+1)-1)+' are older than the RPC\'s retained history (oldest '+rpc.oldestLedger+'). RPC keeps about 7 days, so part of the range is missing.');
 need(Number.isInteger(rpc.latestLedger)&&rpc.latestLedger>=to,'Ledgers after '+rpc.latestLedger+' had not closed when the scan ran.');
 need(Array.isArray(scan.pages)&&scan.pages.length>0&&scan.pages.length<=WALLET_LIMITS.maxPages,'The scan has no page record.');
 need(Number.isInteger(scan.pageLimit)&&scan.pageLimit>0,'The scan has no page size.');
 let kept=0;
 for(const p of scan.pages){
  need(Number.isInteger(p?.count)&&p.count>=0&&p.count<=scan.pageLimit&&Number.isInteger(p.kept)&&p.kept<=p.count,'A scan page record is malformed.');
  kept+=p.kept;
 }
 // Complete when the last page's cursor marks the end of a scan at or past `to`, or when that page returned
 // events after `to` (RPC returns events in ledger order, so everything up to `to` was read).
 const lastPage=scan.pages.at(-1),last=parseCursor(lastPage.cursor);
 need(last&&((last.endOfScan&&last.ledger>=to)||lastPage.count>lastPage.kept),'The last page does not show that RPC scanned through ledger '+to+'. Some pages are missing.');
 need(scan.pages.slice(0,-1).every(p=>p.kept===p.count),'An earlier page dropped events; the page sequence is inconsistent.');
 need(Array.isArray(scan.events)&&scan.events.length===kept,'The number of saved events ('+(scan.events?.length)+') differs from the page records ('+kept+').');
 // Page chain: the first request starts at the range start; each later request continues from the previous
 // page's cursor; a full page's cursor is its own last event (observed RPC behavior, 22 Dec 2026).
 need(scan.pages[0].request?.startLedger===from,'The first page did not start at ledger '+from+'.');
 let at=0;
 for(const [i,p] of scan.pages.entries()){
  if(i>0)need(p.request?.cursor===scan.pages[i-1].cursor,'Page '+(i+1)+' does not continue from page '+i+'; some pages are missing.');
  const evs=scan.events.slice(at,at+p.kept);at+=p.kept;
  if(i<scan.pages.length-1)need(p.count===scan.pageLimit&&evs.at(-1)?.id===p.cursor,'Page '+(i+1)+' ended before the page size without being the last page, or its cursor is not its last event.');
 }

 const envByHash=new Map();
 for(const t of envelopes?.transactions??[])if(t&&typeof t.hash==='string')envByHash.set(t.hash,t);
 const parsed=new Map(),seen=new Map(),usedOps=new Set(),out=[];
 let prev=null;
 for(const ev of scan.events){
  need(typeof ev?.id==='string','An event has no ID.');
  const at=decodeEventId(ev.id);
  need(at,'Event '+ev.id+' has a malformed event ID.');
  if(seen.has(ev.id)){need(canonical(seen.get(ev.id))===canonical(ev),'Event '+ev.id+' appears twice with different contents (conflicting evidence).');continue;}
  need(prev===null||ev.id>prev,'Events are not in ledger order; the page sequence may be corrupted.');
  prev=ev.id;seen.set(ev.id,ev);
  need(at.ledger===ev.ledger&&ev.ledger>=from&&ev.ledger<=to,'Event '+ev.id+' lies outside the scanned range or does not encode its ledger.');
  need(ev.type==='contract'&&ev.contract===token,'Event '+ev.id+' was not emitted by the native asset contract.');
  need(/^[0-9a-f]{64}$/.test(ev.hash??''),'Event '+ev.id+' has a malformed transaction hash.');
  let topics,value;
  try{topics=ev.topics.map(decode);value=decode(ev.value);}catch{need(false,'Event '+ev.id+' could not be decoded from XDR.');}
  need(topics.length===4&&topics[0]==='transfer'&&topics[2]===scan.receiving&&topics[3]==='native',
   'Event '+ev.id+' is not a native transfer to the receiving address.');
  let amount,routing=null;
  if(typeof value==='bigint')amount=value;
  else{
   need(value&&typeof value==='object'&&typeof value.amount==='bigint'&&'to_muxed_id' in value,'Event '+ev.id+' has an unrecognized amount format.');
   amount=value.amount;routing=value.to_muxed_id;
  }
  need(amount>0n,'Event '+ev.id+' has a non-positive amount.');

  // Second source: the signed envelope, matched to this event's operation by its event ID.
  const env=envByHash.get(ev.hash);
  need(env,'The signed envelope for transaction '+ev.hash.slice(0,12)+'… (event '+ev.id+') is missing.');
  let d;
  try{
   if(!parsed.has(ev.hash))parsed.set(ev.hash,parseEnvelope(env.envelopeXdr,ev.hash));
   d=depositFromOperation(parsed.get(ev.hash),at.opIndex,token);
  }catch(err){if(err instanceof Unverified)need(false,err.message+' (event '+ev.id+')');throw err;}
  const opKey=ev.hash+':'+at.opIndex;
  need(!usedOps.has(opKey),'Operation '+at.opIndex+' of transaction '+ev.hash.slice(0,12)+'… emitted more than one deposit event (unsupported).');
  usedOps.add(opKey);
  need(d.to===scan.receiving,'The signed envelope for event '+ev.id+' pays '+d.to+', not the receiving address.');
  need(d.from===topics[1],'The signed envelope for event '+ev.id+' comes from a different sender than the event.');
  need(d.amount===amount,'The signed envelope for event '+ev.id+' pays '+d.amount+' stroops, but the event reports '+amount+'.');
  const same=(routing===null&&d.routingId===null)||(typeof routing==='bigint'&&d.routingId===routing)||(typeof routing==='string'&&d.routingId===routing);
  need(same,'The signed envelope for event '+ev.id+' carries routing ID '+String(d.routingId)+', but the event reports '+String(routing)+'.');

  const kind=routing===null?'none':typeof routing==='bigint'?(d.muxed?(d.to.startsWith('C')?'W address':'M address'):'memo ID'):'text memo';
  out.push({eventId:ev.id,hash:ev.hash,ledger:ev.ledger,opIndex:at.opIndex,from:topics[1],amount,
   routingId:typeof routing==='bigint'?routing.toString():routing===null?null:String(routing),routingKind:kind,operation:d.kind});
 }
 return out;
}

// ---------- inputs supplied by the wallet team ----------
function validateRoutes(routes,receiving){
 if(!routes||typeof routes!=='object'||!Array.isArray(routes.routes))return 'Route map: expected {"receiving": "...", "routes": [{"routingId": "...", "customer": "..."}]}.';
 if(routes.receiving!==receiving)return 'Route map: it is for receiving address '+String(routes.receiving).slice(0,60)+', but the scan is for '+receiving+'.';
 if(!routes.routes.length||routes.routes.length>WALLET_LIMITS.maxRoutes)return 'Route map: between 1 and '+WALLET_LIMITS.maxRoutes+' routes are supported.';
 const ids=new Set();
 for(const [i,r] of routes.routes.entries()){
  const at='Route map entry '+(i+1)+': ';
  if(typeof r?.routingId!=='string'||!/^\d{1,20}$/.test(r.routingId)||BigInt(r.routingId)>U64_MAX||String(BigInt(r.routingId))!==r.routingId)return at+'routingId must be a whole number from 0 to 18446744073709551615 written as a string without leading zeros.';
  if(typeof r.customer!=='string'||!CUSTOMER.test(r.customer))return at+'customer must be 1–64 letters, digits, spaces or . _ @ - characters.';
  if(ids.has(r.routingId))return at+'routing ID '+r.routingId+' is listed twice.';
  ids.add(r.routingId);
 }
 return null;
}
function validateJournal(journal){
 if(!Array.isArray(journal))return 'Journal: expected a JSON array of postings.';
 if(journal.length>WALLET_LIMITS.maxRows)return 'Journal: '+journal.length+' rows; the supported limit is '+WALLET_LIMITS.maxRows+'.';
 for(const [i,x] of journal.entries()){
  const at='Journal row '+(i+1)+': ';
  if(!x||typeof x!=='object'||Array.isArray(x))return at+'each posting must be an object.';
  if(typeof x.hash!=='string'||!/^[0-9a-f]{64}$/.test(x.hash))return at+'hash must be the 64-character lowercase hex transaction hash.';
  if(x.eventId!==undefined&&(typeof x.eventId!=='string'||!decodeEventId(x.eventId)))return at+'eventId must look like 0027430659039440897-0000000000.';
  if(typeof x.customer!=='string'||!CUSTOMER.test(x.customer))return at+'customer must be 1–64 letters, digits, spaces or . _ @ - characters.';
  if(typeof x.units!=='string'||!/^[1-9]\d{0,37}$/.test(x.units))return at+'units must be a positive whole number of stroops written as a string.';
 }
 return null;
}

const TITLES={
 'wrong-customer':'Credited to the wrong customer','wrong-amount':'Credited with the wrong amount',
 'wrong-customer-and-amount':'Wrong customer and wrong amount','duplicate':'Duplicate posting of one deposit',
 'unknown-deposit':'Posting has no deposit in the scanned range','ambiguous-posting':'Transaction has several deposits; posting needs an event ID',
 'missing':'Deposit has no journal posting','no-routing-id':'Deposit has no routing ID',
 'unknown-routing-id':'Deposit routing ID is not in the route map','unsupported-routing-id':'Deposit uses an unsupported routing ID (text memo)'
};

export function checkWallet({scan,envelopes,routes,journal}){
 let deps;
 try{deps=deposits(scan,envelopes);}
 catch(err){return {status:'INCONCLUSIVE',reason:err instanceof Inconclusive?err.message:'The scan evidence could not be verified.'};}
 const bad=validateRoutes(routes,scan.receiving)??validateJournal(journal);
 if(bad)return {status:'INVALID EXPORT',reason:bad};

 const routeMap=new Map(routes.routes.map(r=>[r.routingId,r.customer]));
 for(const d of deps){
  d.expectedCustomer=d.routingKind==='text memo'||d.routingId===null?null:routeMap.get(d.routingId)??null;
  d.routing=d.routingId===null?'no-routing-id':d.routingKind==='text memo'?'unsupported-routing-id':d.expectedCustomer?'routed':'unknown-routing-id';
  d.postedBy=[];
 }
 const byEvent=new Map(deps.map(d=>[d.eventId,d])),byHash=new Map();
 for(const d of deps){if(!byHash.has(d.hash))byHash.set(d.hash,[]);byHash.get(d.hash).push(d);}

 const rows=[],findings=[];
 for(const [i,x] of journal.entries()){
  const units=BigInt(x.units),problems=[];
  let dep=null;
  if(x.eventId!==undefined){
   dep=byEvent.get(x.eventId)??null;
   if(dep&&dep.hash!==x.hash)dep=null;
   if(!dep)problems.push('unknown-deposit');
  }else{
   const list=byHash.get(x.hash)??[];
   if(!list.length)problems.push('unknown-deposit');
   else if(list.length>1)problems.push('ambiguous-posting');
   else dep=list[0];
  }
  if(dep){
   if(dep.postedBy.length)problems.push('duplicate');
   dep.postedBy.push(i+1);
   if(dep.routing==='routed'){
    const c=dep.expectedCustomer!==x.customer,a=dep.amount!==units;
    if(c||a)problems.push(c&&a?'wrong-customer-and-amount':c?'wrong-customer':'wrong-amount');
   }
  }
  const row={row:i+1,hash:x.hash,eventId:dep?.eventId??x.eventId??null,observedCustomer:x.customer,observedUnits:units,
   status:problems.length?'NEEDS ATTENTION':dep&&dep.routing!=='routed'?'POSTED UNROUTED DEPOSIT':'MATCHED',problems,
   expectedCustomer:dep?.expectedCustomer??null,expectedUnits:dep?.amount??null,routingId:dep?.routingId??null,
   candidates:problems.includes('ambiguous-posting')?byHash.get(x.hash).map(d=>d.eventId):undefined};
  rows.push(row);
  if(problems.length)findings.push({kind:problems[0],title:TITLES[problems[0]],problems,row:i+1,hash:x.hash,eventId:row.eventId,
   ledger:dep?.ledger??null,routingId:row.routingId,expectedCustomer:row.expectedCustomer,observedCustomer:x.customer,
   expectedUnits:row.expectedUnits,observedUnits:units,candidates:row.candidates});
 }
 for(const d of deps){
  if(d.routing!=='routed'){
   findings.push({kind:d.routing,title:TITLES[d.routing],problems:[d.routing],row:d.postedBy[0]??null,postedRows:d.postedBy,hash:d.hash,eventId:d.eventId,
    ledger:d.ledger,routingId:d.routingId,routingKind:d.routingKind,expectedCustomer:null,observedCustomer:d.postedBy.length?journal[d.postedBy[0]-1].customer:null,
    expectedUnits:d.amount,observedUnits:d.postedBy.length?BigInt(journal[d.postedBy[0]-1].units):null});
  }else if(!d.postedBy.length){
   findings.push({kind:'missing',title:TITLES.missing,problems:['missing'],row:null,hash:d.hash,eventId:d.eventId,ledger:d.ledger,
    routingId:d.routingId,routingKind:d.routingKind,expectedCustomer:d.expectedCustomer,observedCustomer:null,expectedUnits:d.amount,observedUnits:null});
  }
 }

 const customers=[...new Set([...routes.routes.map(r=>r.customer),...journal.map(x=>x.customer)])].sort();
 const balances=Object.fromEntries(customers.map(c=>[c,{expected:0n,posted:0n,difference:0n}]));
 let received=0n,routed=0n,posted=0n;
 for(const d of deps){received+=d.amount;if(d.routing==='routed'){routed+=d.amount;balances[d.expectedCustomer].expected+=d.amount;}}
 for(const x of journal){posted+=BigInt(x.units);balances[x.customer].posted+=BigInt(x.units);}
 for(const b of Object.values(balances))b.difference=b.posted-b.expected;
 return {
  status:findings.length?'MISMATCH':'MATCH',
  scope:{receiving:scan.receiving,fromLedger:scan.fromLedger,toLedger:scan.toLedger,pages:scan.pages.length,events:deps.length,
   transactions:byHash.size,retainedFrom:scan.rpc.oldestLedger,latestLedger:scan.rpc.latestLedger},
  totals:{received,routed,unrouted:received-routed,posted,difference:posted-received},
  balances,deposits:deps.map(({postedBy,...d})=>({...d,postedRows:postedBy})),rows,findings
 };
}
