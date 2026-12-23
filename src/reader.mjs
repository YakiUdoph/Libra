// Reads every incoming native XLM transfer to one receiving address over a ledger range from Stellar testnet RPC
// (all pages), then each transaction's signed envelope from Horizon. Read-only; no keys. Browser-safe: plain fetch.
// Shared by scan.mjs (the command) and "Find deposits" on wallet.html, so both produce the same scan.
import {nativeToScVal,Address,StrKey} from '@stellar/stellar-sdk/base';
import {network,token} from './check.mjs';
import {parseCursor,WALLET_LIMITS} from './wallet.mjs';
import {parseEnvelope,splitAddress} from './envelope.mjs';

export const STELLAR=Object.freeze({rpc:'https://soroban-testnet.stellar.org',horizon:'https://horizon-testnet.stellar.org'});
// A busy address stops the read here, before any envelope is fetched: the page and the command both say so.
export const READ_LIMITS=Object.freeze({maxDeposits:500,pageLimit:100,horizonAtOnce:6});
// 5-second ledgers. Six days, not seven: testnet RPC keeps 120,960 ledgers (7 days), so a full week sits on its edge.
const LEDGERS={day:17280,six:103680};
const SAFETY=60; // ledgers kept clear of the oldest one RPC holds, so the range is not dropped while it is read

// A pasted address: G and C as they are; M and W give the account or contract inside. Never sent anywhere if refused.
export function receivingAddress(text){
 const a=String(text??'').trim();
 // Anything shaped like a secret key (even mistyped) is refused as one and never sent.
 if(/^S[A-Z2-7]{55}$/.test(a)||StrKey.isValidEd25519SecretSeed(a))return {ok:false,kind:'secret'};
 if(StrKey.isValidEd25519PublicKey(a))return {ok:true,address:a,pasted:'G'};
 if(StrKey.isValidContract(a))return {ok:true,address:a,pasted:'C'};
 if(StrKey.isValidMed25519PublicKey(a)||StrKey.isValidMuxedContract(a)){
  try{
   const s=splitAddress(a);
   if(s&&!s.unreadable&&(StrKey.isValidEd25519PublicKey(s.base)||StrKey.isValidContract(s.base)))return {ok:true,address:s.base,pasted:a[0]};
  }catch{}
 }
 return {ok:false,kind:'address'};
}

class Problem extends Error{constructor(kind,message){super(message);this.kind=kind;}}
// Testnet RPC stops any request after about 10 seconds (-32001, "request exceeded processing limit threshold").
// Windows of older ledgers often run over it; a repeat usually succeeds (23 Dec 2026: about half the tries on
// ledgers 2 to 6 days old failed, then the same request answered in 0.5–8 s). So that answer gets more tries.
const ATTEMPTS=3,BUSY_TRIES=8;
let pauseMs=1500;
const pause=()=>new Promise(r=>setTimeout(r,pauseMs));
export const setPauseForTests=ms=>{pauseMs=ms;};
// One JSON-RPC call; up to three tries, 1.5 s apart, on a network error (DNS and connection hiccups happen), and
// up to eight on RPC's time limit.
async function rpc(fetch,method,params){
 let last,busy=0;
 for(let attempt=0;attempt<ATTEMPTS;attempt++){
  let r;
  if(attempt||busy)await pause();
  try{r=await fetch(STELLAR.rpc,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,...(params?{params}:{})}),signal:AbortSignal.timeout(35000)});}
  catch(e){last=e;continue;}
  if(!r.ok){if(r.status>=500||r.status===429){last=new Error('RPC HTTP '+r.status);continue;}throw new Error('RPC HTTP '+r.status);}
  const j=await r.json();
  if(j.error?.code===-32001){
   if(++busy>=BUSY_TRIES)throw new Problem('busy','Stellar testnet RPC stopped the request '+BUSY_TRIES+' times at its time limit: '+String(j.error.message).slice(0,200));
   attempt--;continue;
  }
  if(j.error)throw new Error(String(j.error.message??JSON.stringify(j.error)).slice(0,300));
  return j.result;
 }
 throw new Problem('unreachable','Stellar testnet RPC did not answer: '+String(last?.message??last).slice(0,200));
}

// The last 24 hours ('day') or 6 days ('six'), never older than the oldest ledger RPC holds. When RPC no longer
// keeps the whole span, the range starts at what it keeps and `partial` gives the hours actually covered.
export async function searchRange(span,{fetch=globalThis.fetch}={}){
 if(!LEDGERS[span])throw new Error('Unknown search span: '+span);
 const h=await rpc(fetch,'getHealth');
 const to=h.latestLedger,want=to-LEDGERS[span]+1,from=Math.max(want,h.oldestLedger+SAFETY,1);
 return {fromLedger:from,toLedger:to,partial:from>want?{hours:Math.floor((to-from+1)*5/3600)}:null};
}

// Sorts a reading or checking problem into the one plain message the page shows for it.
//  disagree: Stellar's answers contradict each other (RPC against Horizon, or the same event twice, differently).
//  unsupported: a deposit of a kind Libra cannot check yet.  old: RPC no longer keeps part of the range.
//  incomplete: anything else that stops Libra confirming it read every deposit.
export function problemKind(message){
 const m=String(message??'');
 if(/signed envelope for event|does not hash to|conflicting evidence|does not report \S+ as successful|signed envelope has no operation/.test(m))return 'disagree';
 if(/not a supported deposit type|unsupported kind|asset other than native|only direct transfers are supported|\(unsupported\)/.test(m))return 'unsupported';
 if(/ledger range: \d+ - \d+|older than the RPC's retained history/.test(m))return 'old';
 return 'incomplete';
}

// Returns {scan, envelopes, problem}. problem is null, or {kind:'unreachable'|'too-many'|'incomplete', message}.
// An incomplete scan is still returned, marked complete:false with the reason, so the checker says INCONCLUSIVE.
export async function readScan({address,from,to,pageLimit=READ_LIMITS.pageLimit,fetch=globalThis.fetch,now=()=>new Date()}){
 const sym=nativeToScVal('transfer',{type:'symbol'}).toXDR('base64');
 const filters=[{type:'contract',contractIds:[token],topics:[[sym,'*',Address.fromString(address).toScVal().toXDR('base64'),'*']]}];
 const scan={format:'libra-wallet-scan/1',network,token,receiving:address,fromLedger:from,toLedger:to,pageLimit,
  scannedAt:now().toISOString(),rpc:{},pages:[],complete:false,error:null,events:[]};
 const envelopes={source:'Horizon testnet /transactions/{hash} envelope_xdr',transactions:[]};

 async function readPages(){
  const net=await rpc(fetch,'getNetwork');
  if(net.passphrase!==network)throw new Error('RPC is not on Stellar testnet.');
  let request={startLedger:from,endLedger:to+1};
  for(let n=0;n<WALLET_LIMITS.maxPages;n++){
   const page=await rpc(fetch,'getEvents',{...request,filters,pagination:{...(request.cursor?{cursor:request.cursor}:{}),limit:pageLimit}});
   if(n===0)scan.rpc.oldestLedger=page.oldestLedger;
   scan.rpc.latestLedger=page.latestLedger;
   const keep=page.events.filter(e=>e.ledger<=to);
   scan.pages.push({request:request.cursor?{cursor:request.cursor}:{startLedger:from,endLedger:to+1},count:page.events.length,kept:keep.length,cursor:page.cursor});
   for(const e of keep)scan.events.push({id:e.id,hash:e.txHash,ledger:e.ledger,contract:e.contractId,type:e.type,topics:e.topic,value:e.value});
   if(scan.events.length>READ_LIMITS.maxDeposits)throw new Problem('too-many','More than '+READ_LIMITS.maxDeposits+' deposits in this range; scan a shorter range.');
   const c=parseCursor(page.cursor);
   if(!c)throw new Error('RPC returned an unreadable cursor: '+page.cursor);
   if((c.endOfScan&&c.ledger>=to)||keep.length<page.events.length)return; // RPC scanned through `to`, or returned an event after it
   if(c.endOfScan&&c.ledger>=page.latestLedger)throw new Error('RPC has only closed ledgers up to '+page.latestLedger+'; the range ends at '+to+'.');
   request={cursor:page.cursor};
  }
  throw new Error('More than '+WALLET_LIMITS.maxPages+' pages; narrow the ledger range.');
 }
 async function horizon(hash){
  let last;
  for(let attempt=0;attempt<ATTEMPTS;attempt++){ // read-only GET; retried like the RPC calls
   let r;
   if(attempt)await pause();
   try{r=await fetch(STELLAR.horizon+'/transactions/'+hash,{signal:AbortSignal.timeout(35000)});}
   catch(e){last=e;continue;}
   if(!r.ok){if(r.status>=500||r.status===429){last=new Error('Horizon HTTP '+r.status);continue;}throw new Error('Horizon HTTP '+r.status+' for '+hash);}
   const j=await r.json();
   if(j.hash!==hash||j.successful!==true)throw new Error('Horizon does not report '+hash+' as successful.');
   parseEnvelope(j.envelope_xdr,hash);
   return {hash,ledger:j.ledger,envelopeXdr:j.envelope_xdr};
  }
  throw new Problem('unreachable','Stellar testnet Horizon did not answer: '+String(last?.message??last).slice(0,200));
 }

 let problem=null;
 try{
  await readPages();
  const hashes=[...new Set(scan.events.map(e=>e.hash))],got=new Array(hashes.length);
  for(let i=0;i<hashes.length;i+=READ_LIMITS.horizonAtOnce)
   await Promise.all(hashes.slice(i,i+READ_LIMITS.horizonAtOnce).map(async(h,k)=>{got[i+k]=await horizon(h);}));
  envelopes.transactions.push(...got);
  scan.complete=true;
 }catch(e){
  scan.error=String(e?.message??e).slice(0,500);
  problem={kind:e instanceof Problem?e.kind:'incomplete',message:scan.error};
  const range=/ledger range: (\d+) - (\d+)/.exec(scan.error); // RPC states its retained window when startLedger is too old
  if(range&&scan.rpc.oldestLedger===undefined){scan.rpc.oldestLedger=Number(range[1]);scan.rpc.latestLedger=Number(range[2]);}
 }
 return {scan,envelopes,problem};
}
