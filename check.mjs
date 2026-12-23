// Libra comparison engine. One implementation shared by the CLI (trial.mjs, test.mjs) and the browser bundle.
// Supported scope (controlled experiment): Stellar testnet, native asset contract transfers, one receiving
// pool contract, two customers A and B, one relevant transfer event per transaction, one page of RPC events.
// Amounts and routing IDs stay exact: BigInt internally, decimal strings when serialized.
import {Asset,Networks,xdr,scValToNative,encodeMuxedContractAddress} from '@stellar/stellar-sdk/base';
import {parseEnvelope,depositFromOperation,decodeEventId,Unverified} from './envelope.mjs';

export const network=Networks.TESTNET;
export const token=Asset.native().contractId(network);
export const LIMITS=Object.freeze({maxFileBytes:64000,maxJournalRows:200,customers:['A','B']});
export const STROOPS_PER_XLM=10_000_000n;

class Inconclusive extends Error {}
const need=(ok,reason)=>{if(!ok)throw new Inconclusive(reason);};
const decode=x=>scValToNative(xdr.ScVal.fromXDR(x,'base64'));
const canonical=x=>JSON.stringify(x,Object.keys(x).sort());
const short=h=>String(h).slice(0,12);

// Builds the trusted expectation for each confirmed deposit from ledger evidence plus the separately
// supplied route map. Never reads the journal under test.
function expectations({input:m,evidence:e,routes,envelopes}){
 need(m&&e&&Array.isArray(routes)&&Array.isArray(e?.receipts)&&Array.isArray(e?.events)&&Array.isArray(m?.hashes),
  'The run is missing its manifest, route map or evidence.');
 need(e.network===network,'The evidence comes from a network other than Stellar testnet.');
 need(e.token===token,'The evidence was collected for an asset contract other than native test XLM.');
 let pool;
 try{pool=new Asset('CDPOOL',m.sender).contractId(network);}catch{need(false,'The run manifest has an invalid sender account.');}
 need(m.pool===pool,'The pool contract in the manifest does not belong to the sender\'s CDPOOL asset.');
 need(routes.length===2,'The trusted route map must list exactly two customers (A and B).');
 need(e.receipts.length===3,'Expected three receipts: pool deployment, deposit A and deposit B.');
 need(e.receipts.every((r,i)=>r?.hash===m.hashes[i])&&m.hashes.length===3,'Receipt hashes do not match the run manifest.');
 need(new Set(m.hashes).size===3,'The run manifest repeats a transaction hash.');
 need(e.receipts[0].ledger===m.ledger,'The pool deployment ledger does not match the manifest.');
 for(const r of e.receipts){
  need(r.status==='SUCCESS','A receipt is not a confirmed successful transaction.');
  need(/^[0-9a-f]{64}$/.test(r.hash),'A receipt has a malformed transaction hash.');
 }
 const byId=new Map(),seen=new Map(),expected=new Map();
 for(const [i,r] of routes.entries()){
  need(r?.customer===LIMITS.customers[i],'The route map must list customer A first and customer B second.');
  need(typeof r.id==='string'&&/^\d{1,20}$/.test(r.id),'A routing ID in the route map is not an exact decimal string.');
  let w;try{w=encodeMuxedContractAddress(m.pool,r.id);}catch{need(false,'A routing ID cannot be encoded for this pool.');}
  need(w===r.w,'Route map W address for customer '+r.customer+' does not encode its routing ID on this pool.');
  need(!byId.has(r.id),'Two customers share one routing ID.');
  byId.set(r.id,{...r,receipt:e.receipts[i+1]});
 }
 for(const event of e.events){
  need(typeof event?.id==='string'&&/^\d+-\d+$/.test(event.id),'An event has a malformed event ID.');
  if(seen.has(event.id)){
   need(canonical(seen.get(event.id))===canonical(event),'Event '+event.id+' appears twice with different contents (conflicting evidence).');
   continue;
  }
  seen.set(event.id,event);
  need(event.type==='contract'&&event.contract===token,'Event '+event.id+' was not emitted by the native asset contract.');
  let topics,value;
  try{topics=event.topics.map(decode);value=decode(event.value);}catch{need(false,'Event '+event.id+' could not be decoded from XDR.');}
  need(canonical(topics)===canonical(['transfer',m.sender,m.pool,'native']),'Event '+event.id+' is not a native transfer from the sender to the pool.');
  const amount=value?.amount,id=value?.to_muxed_id;
  need(typeof id==='bigint'&&typeof amount==='bigint','Event '+event.id+' lacks an exact amount or routing ID.');
  const route=byId.get(String(id));
  need(route,'Event '+event.id+' pays routing ID '+id+', which is not in the trusted route map.');
  need(route.receipt.hash===event.hash&&route.receipt.ledger===event.ledger,'Event '+event.id+' does not belong to the receipt expected for routing ID '+id+'.');
  need(!expected.has(event.hash),'Transaction '+short(event.hash)+'… has more than one relevant transfer event (unsupported).');
  need(amount>0n&&String(amount)===route.units,'Event '+event.id+' amount differs from the route map\'s planned amount.');
  expected.set(event.hash,{
   customer:route.customer,units:amount,hash:event.hash,eventId:event.id,ledger:event.ledger,
   routingId:String(id),w:route.w,fee:route.receipt.fee,timestamp:route.receipt.timestamp
  });
 }
 need(expected.size===2,'Expected two transfer events in the evidence window; found '+expected.size+'. History may be incomplete.');
 verifyEnvelopes(m,envelopes,expected);
 return expected;
}

// Independent second source: signed envelopes from Horizon. Each hash is recomputed from the envelope and the
// source must be the run's sender; each deposit operation must agree with its RPC event on destination, routing ID and amount.
function verifyEnvelopes(m,env,expected){
 need(Array.isArray(env?.transactions)&&env.transactions.length===3,'The signed envelopes for this run are missing.');
 need(env.transactions.every((t,i)=>t?.hash===m.hashes[i]),'The signed envelopes do not list the run\'s transactions in order.');
 try{
  const parsed=env.transactions.map(t=>parseEnvelope(t.envelopeXdr,t.hash));
  need(parsed.every(p=>p.source===m.sender),'A signed envelope has a source account other than the run sender.');
  need(parsed.every(p=>p.inner.operations.length===1),'A signed envelope has more than one operation.');
  for(const x of expected.values()){
   const at=decodeEventId(x.eventId);
   need(at&&at.ledger===x.ledger,'Event '+x.eventId+' does not encode its own ledger.');
   const d=depositFromOperation(parsed[m.hashes.indexOf(x.hash)],at.opIndex,token);
   need(d.kind==='contract transfer'&&d.from===m.sender,'The signed envelope for event '+x.eventId+' is not a transfer from the sender.');
   need(d.to===m.pool&&d.destination===x.w,'The signed envelope for event '+x.eventId+' pays a different destination than the event.');
   need(d.routing?.type==='id'&&d.routing.value===x.routingId,'The signed envelope for event '+x.eventId+' carries routing ID '+d.routing?.value+', but the event reports '+x.routingId+'.');
   need(d.amount===x.units,'The signed envelope for event '+x.eventId+' pays '+d.amount+' stroops, but the event reports '+x.units+'.');
  }
 }catch(err){if(err instanceof Unverified)need(false,err.message);throw err;}
}

function validateJournal(journal){
 if(!Array.isArray(journal))return 'The journal must be a JSON array of postings.';
 if(journal.length>LIMITS.maxJournalRows)return 'The journal has '+journal.length+' rows; the supported limit is '+LIMITS.maxJournalRows+'.';
 for(const [i,x] of journal.entries()){
  const row='Row '+(i+1)+': ';
  if(!x||typeof x!=='object'||Array.isArray(x))return row+'each posting must be an object with hash, customer and units.';
  if(!LIMITS.customers.includes(x.customer))return row+'customer must be "A" or "B".';
  if(typeof x.units!=='string'||!/^[1-9]\d{0,37}$/.test(x.units))return row+'units must be a positive whole number of stroops written as a string, for example "500000000".';
  if(typeof x.hash!=='string'||!/^[0-9a-f]{64}$/.test(x.hash))return row+'hash must be the 64-character lowercase hex transaction hash.';
 }
 return null;
}

const KIND_TITLES={
 'wrong-customer':'Credited to the wrong customer',
 'wrong-amount':'Credited with the wrong amount',
 'wrong-customer-and-amount':'Wrong customer and wrong amount',
 'duplicate':'Duplicate posting of one deposit',
 'unknown-transaction':'Posting has no confirmed deposit in the evidence',
 'missing':'Confirmed deposit has no journal posting'
};

export function check(sample){
 let expected;
 try{expected=expectations(sample);}
 catch(err){return {status:'INCONCLUSIVE',reason:err instanceof Inconclusive?err.message:'The evidence could not be verified.'};}
 const invalid=validateJournal(sample.journal);
 if(invalid)return {status:'INVALID EXPORT',reason:invalid};
 const difference={A:0n,B:0n},postedBy={A:0n,B:0n},expectedBy={A:0n,B:0n};
 for(const x of expected.values()){difference[x.customer]-=x.units;expectedBy[x.customer]+=x.units;}
 const seen=new Set(),issues=[],rows=[],findings=[];
 for(const [i,x] of sample.journal.entries()){
  const units=BigInt(x.units),target=expected.get(x.hash),problems=[];
  if(!target){issues.push('unmapped transaction');problems.push('unknown-transaction');}
  else if(target.customer!==x.customer||target.units!==units){
   issues.push('wrong posting');
   problems.push(target.customer!==x.customer&&target.units!==units?'wrong-customer-and-amount':target.customer!==x.customer?'wrong-customer':'wrong-amount');
  }
  if(seen.has(x.hash)){issues.push('duplicate');problems.unshift('duplicate');}
  seen.add(x.hash);
  difference[x.customer]+=units;postedBy[x.customer]+=units;
  const row={row:i+1,hash:x.hash,observedCustomer:x.customer,observedUnits:units,
   status:problems.length?'NEEDS ATTENTION':'MATCHED',problems,expected:target?{...target}:null};
  rows.push(row);
  if(problems.length)findings.push({kind:problems[0],title:KIND_TITLES[problems[0]],problems,row:i+1,hash:x.hash,
   eventId:target?.eventId??null,ledger:target?.ledger??null,routingId:target?.routingId??null,w:target?.w??null,
   expectedCustomer:target?.customer??null,observedCustomer:x.customer,expectedUnits:target?.units??null,observedUnits:units});
 }
 for(const t of expected.values())if(!seen.has(t.hash)){
  issues.push('missing');
  findings.push({kind:'missing',title:KIND_TITLES.missing,problems:['missing'],row:null,hash:t.hash,eventId:t.eventId,
   ledger:t.ledger,routingId:t.routingId,w:t.w,expectedCustomer:t.customer,observedCustomer:null,expectedUnits:t.units,observedUnits:null});
 }
 const expectedTotal=expectedBy.A+expectedBy.B,postedTotal=postedBy.A+postedBy.B;
 return {
  status:issues.length?'MISMATCH':'MATCH',issues,difference,totalDelta:difference.A+difference.B,
  balances:{
   A:{expected:expectedBy.A,posted:postedBy.A,difference:difference.A},
   B:{expected:expectedBy.B,posted:postedBy.B,difference:difference.B},
   pool:{expected:expectedTotal,posted:postedTotal,difference:postedTotal-expectedTotal}
  },
  receipts:[...expected.values()].sort((a,b)=>a.customer<b.customer?-1:1),
  rows,findings
 };
}

// Exact serialization shared by CLI and browser: BigInt becomes a decimal string, never a Number.
export const serialize=(result,space=2)=>JSON.stringify(result,(_,v)=>typeof v==='bigint'?v.toString():v,space);

// Bounded parse of a local journal export. Same rules for CLI files and browser imports.
export function parseJournalText(text){
 if(typeof text!=='string')return {ok:false,reason:'The file could not be read as text.'};
 if(new TextEncoder().encode(text).length>LIMITS.maxFileBytes)return {ok:false,reason:'The file is larger than the '+LIMITS.maxFileBytes+'-byte limit.'};
 try{return {ok:true,journal:JSON.parse(text)};}
 catch{return {ok:false,reason:'The file is not valid JSON.'};}
}

// Exact stroop to XLM text, e.g. 500000000n -> "50.0000000".
export function formatXlm(units){
 const v=BigInt(units),neg=v<0n,a=neg?-v:v;
 return (neg?'-':'')+(a/STROOPS_PER_XLM).toString()+'.'+(a%STROOPS_PER_XLM).toString().padStart(7,'0');
}
