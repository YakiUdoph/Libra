// Reads every incoming native XLM transfer to one receiving address over a ledger range from Stellar testnet
// RPC (all pages), then fetches each transaction's signed envelope from Horizon. Read-only; no keys.
// Usage: node scan.mjs --address G...|C... --from LEDGER --to LEDGER --out scans/NAME [--page-limit 100]
// Writes NAME/scan.json and NAME/envelopes.json once. If RPC no longer holds part of the range, the scan is
// still written, marked incomplete with the RPC's reason, so the checker reports INCONCLUSIVE.
import * as S from '@stellar/stellar-sdk';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {network,token} from './check.mjs';
import {parseCursor,WALLET_LIMITS} from './wallet.mjs';
import {parseEnvelope} from './envelope.mjs';

const arg=k=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:undefined;};
const address=arg('address'),from=Number(arg('from')),to=Number(arg('to')),out=arg('out'),pageLimit=Number(arg('page-limit')??100);
function usage(msg){console.error(msg+'\nUsage: node scan.mjs --address G...|C... --from LEDGER --to LEDGER --out scans/NAME [--page-limit 1-1000]');process.exit(2);}
if(!(S.StrKey.isValidEd25519PublicKey(address??'')||S.StrKey.isValidContract(address??'')))usage('--address must be a G account or C contract (not M or W).');
if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from)usage('--from and --to must be ledger numbers with from <= to.');
if(to-from+1>WALLET_LIMITS.maxRangeLedgers)usage('The range is limited to '+WALLET_LIMITS.maxRangeLedgers+' ledgers.');
if(!/^[\w./-]{1,120}$/.test(out??'')||out.includes('..'))usage('--out must be a new local directory path.');
if(!Number.isInteger(pageLimit)||pageLimit<1||pageLimit>1000)usage('--page-limit must be 1-1000.');
if(existsSync(out))usage('--out '+out+' already exists. Choose a new directory; scan.mjs never overwrites a scan.');

const server=new S.rpc.Server('https://soroban-testnet.stellar.org',{timeout:35000});
const sym=S.nativeToScVal('transfer',{type:'symbol'}).toXDR('base64');
const filters=[{type:'contract',contractIds:[token],topics:[[sym,'*',S.Address.fromString(address).toScVal().toXDR('base64'),'*']]}];
const scan={format:'libra-wallet-scan/1',network,token,receiving:address,fromLedger:from,toLedger:to,pageLimit,
 scannedAt:new Date().toISOString(),rpc:{},pages:[],complete:false,error:null,events:[]};

async function readPages(){
 const net=await server.getNetwork();
 if(net.passphrase!==network)throw new Error('RPC is not on Stellar testnet.');
 let request={startLedger:from,endLedger:to+1,filters,limit:pageLimit};
 for(let n=0;n<WALLET_LIMITS.maxPages;n++){
  const page=await server.getEvents(request);
  if(n===0)scan.rpc.oldestLedger=page.oldestLedger;
  scan.rpc.latestLedger=page.latestLedger;
  const keep=page.events.filter(e=>e.ledger<=to);
  scan.pages.push({request:request.cursor?{cursor:request.cursor}:{startLedger:from,endLedger:to+1},count:page.events.length,kept:keep.length,cursor:page.cursor});
  for(const e of keep)scan.events.push({id:e.id,hash:e.txHash,ledger:e.ledger,
   contract:typeof e.contractId?.contractId==='function'?e.contractId.contractId():String(e.contractId),type:e.type,
   topics:e.topic.map(t=>t.toXDR('base64')),value:e.value.toXDR('base64')});
  const c=parseCursor(page.cursor);
  if(!c)throw new Error('RPC returned an unreadable cursor: '+page.cursor);
  if((c.endOfScan&&c.ledger>=to)||keep.length<page.events.length){
   return; // complete: RPC scanned through `to`, or returned an event after `to` (events arrive in ledger order)
  }
  if(c.endOfScan&&c.ledger>=page.latestLedger)throw new Error('RPC has only closed ledgers up to '+page.latestLedger+'; the range ends at '+to+'.');
  request={cursor:page.cursor,filters,limit:pageLimit};
 }
 throw new Error('More than '+WALLET_LIMITS.maxPages+' pages; narrow the ledger range.');
}

async function horizon(hash){
 for(let attempt=0;attempt<2;attempt++){ // read-only GET; one retry on a transient network error
  try{
   const r=await fetch('https://horizon-testnet.stellar.org/transactions/'+hash,{signal:AbortSignal.timeout(35000)});
   if(!r.ok)throw new Error('Horizon HTTP '+r.status+' for '+hash);
   const j=await r.json();
   if(j.hash!==hash||j.successful!==true)throw new Error('Horizon does not report '+hash+' as successful.');
   parseEnvelope(j.envelope_xdr,hash);
   return {hash,ledger:j.ledger,envelopeXdr:j.envelope_xdr};
  }catch(e){if(attempt)throw e;}
 }
}

mkdirSync(out,{recursive:false});
const envelopes={source:'Horizon testnet /transactions/{hash} envelope_xdr',transactions:[]};
let code=0;
try{
 await readPages();
 const hashes=[...new Set(scan.events.map(e=>e.hash))];
 for(const h of hashes)envelopes.transactions.push(await horizon(h));
 scan.complete=true;
}catch(e){
 scan.error=String(e?.message??e).slice(0,500);code=2;
 const range=/ledger range: (\d+) - (\d+)/.exec(scan.error); // RPC states its retained window when startLedger is too old
 if(range&&scan.rpc.oldestLedger===undefined){scan.rpc.oldestLedger=Number(range[1]);scan.rpc.latestLedger=Number(range[2]);}
}
writeFileSync(out+'/scan.json',JSON.stringify(scan,null,2)+'\n',{flag:'wx'});
writeFileSync(out+'/envelopes.json',JSON.stringify(envelopes,null,2)+'\n',{flag:'wx'});
console.log((scan.complete?'Complete':'INCOMPLETE')+' scan of '+address+' ledgers '+from+'–'+to+': '+scan.pages.length+' page(s), '+scan.events.length+' event(s), '+envelopes.transactions.length+' envelope(s).'+(scan.error?' Reason: '+scan.error:''));
process.exitCode=code;
