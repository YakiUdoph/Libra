// Libra live demo: two real test deposits on Stellar testnet, sent from a throwaway account made in this tab.
// Loaded only when the user presses "Send two real test deposits", so opening the page loads only its own files.
// The secret key exists only inside run() and is dropped when it returns; it is never stored, logged or sent.
// A transaction that was submitted but not confirmed is looked up by its hash only, and never sent again.
// Every stop carries the exact step, sub-phase, underlying error and time (Stop.step, .phase, .detail, .at), so a
// failed run can be diagnosed without guessing. None of these contain the key.
import {Server} from '@stellar/stellar-sdk/rpc';
import {Keypair,Asset,Networks,Contract,Address,nativeToScVal,scValToNative,TransactionBuilder,Operation,
 encodeMuxedContractAddress} from '@stellar/stellar-sdk/base';

export const ENDPOINTS={rpc:'https://soroban-testnet.stellar.org',horizon:'https://horizon-testnet.stellar.org',friendbot:'https://friendbot.stellar.org'};
const network=Networks.TESTNET,token=Asset.native().contractId(network);
const UNITS='500000000'; // 50 test XLM each, so the two deposits are equal and a swap keeps every balance right
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const FAUCET_RETRIES=3,FAUCET_WAIT=3000;
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const now=()=>new Date().toISOString();
// The exact error, as text: name, HTTP status if any, message. Never includes request bodies.
export const describe=e=>{
 if(e==null)return 'no answer';
 if(typeof e==='string')return e;
 const status=e.response?.status??e.status;
 return (e.name||'Error')+(status?' (HTTP '+status+')':'')+': '+String(e.message??e).slice(0,300);
};

// kind: 'unavailable' (nothing was sent), 'failed' (a transaction was refused or failed; nothing is pending),
// 'uncertain' (submitted, not confirmed; it is never sent again), 'readback' (deposits confirmed, reading them back failed).
// message is one short sentence for the page.
export class Stop extends Error{
 constructor(kind,message,extra={}){super(message);this.kind=kind;this.at=now();Object.assign(this,extra);}
}

export function addressesFor(pool){
 return ['A','B'].map((customer,i)=>{const id=String(2n**53n+BigInt(i));return {customer,id,w:encodeMuxedContractAddress(pool,id),units:UNITS};});
}

// Calls fn until it returns a value. fn may return undefined with a reason in note.why. Throws the last reason.
async function retry(times,wait,fn){
 const note={why:'no answer'};
 for(let i=0;i<times;i++){
  try{const v=await fn(note);if(v!==undefined)return v;}catch(e){note.why=describe(e);}
  if(i<times-1)await sleep(wait);
 }
 throw new Error('after '+times+' tries: '+note.why);
}

const LABEL={deploy:'the contract set-up',A:'deposit A',B:'deposit B'};
const cap=s=>s[0].toUpperCase()+s.slice(1);

export async function run(report){
 const server=new Server(ENDPOINTS.rpc,{timeout:30000});
 // A page error while showing progress must never look like a Stellar failure: it is kept apart and logged.
 const tell=ev=>{try{report({...ev,at:now()});}catch(e){console.error('Libra progress display error: '+describe(e));}};
 tell({step:'network',state:'active'});
 let net;
 try{net=await server.getNetwork();}
 catch(e){throw new Stop('unavailable','Stellar testnet did not answer, so nothing was sent.',{confirmed:0,step:'network',phase:'getNetwork',detail:describe(e)});}
 if(net.passphrase!==network)throw new Stop('unavailable','The server is not Stellar testnet, so nothing was sent.',{confirmed:0,step:'network',phase:'getNetwork',detail:'passphrase '+net.passphrase});
 tell({step:'network',state:'done'});

 let key=Keypair.random();
 const sender=key.publicKey(),asset=new Asset('CDPOOL',sender),pool=asset.contractId(network),routes=addressesFor(pool);
 tell({step:'addresses',sender,pool,routes});
 try{
  tell({step:'account',state:'active'});
  // If the faucet does not answer, or answers with a server error, it is asked again up to 3 times for the same address.
  // Before each new try, RPC is asked whether the account exists already (the faucet's answer may have been lost on its
  // way back), so the account is never funded twice. A plain refusal (4xx) is not asked again.
  let funded=false,tries=0,why=null;
  while(!funded&&tries<=FAUCET_RETRIES){
   if(tries){
    await sleep(FAUCET_WAIT);
    try{await server.getAccount(sender);funded=true;break;}catch{/* not funded yet, or RPC did not answer: ask the faucet again */}
   }
   tries++;
   let r;
   try{r=await fetch(ENDPOINTS.friendbot+'/?addr='+sender,{signal:AbortSignal.timeout(45000)});}
   catch(e){why=['The testnet faucet did not answer, so nothing was sent.',describe(e)];continue;}
   if(r.ok){await r.arrayBuffer();funded=true;break;}
   const body=(await r.text().catch(()=>'')).slice(0,300);
   why=['The testnet faucet refused, so nothing was sent.','HTTP '+r.status+' '+body];
   if(r.status<500)break;
  }
  if(!funded)throw new Stop('unavailable',why[0],{confirmed:0,step:'account',phase:'friendbot',detail:why[1]+(tries>1?'; asked the faucet '+tries+' times':'')});
  tell({step:'account',state:'done'});

  const hashes=[],ledgers=[];
  for(const row of [null,...routes]){
   const step=row?row.customer:'deploy',label=LABEL[step];
   tell({step,state:'active'});
   let prepared,phase='getAccount';
   try{
    const account=await server.getAccount(sender);
    phase='prepareTransaction';
    const op=row?new Contract(token).call('transfer',Address.fromString(sender).toScVal(),Address.fromString(row.w).toScVal(),
      nativeToScVal(BigInt(row.units),{type:'i128'})):Operation.createStellarAssetContract({asset});
    prepared=await server.prepareTransaction(new TransactionBuilder(account,{fee:'10000',networkPassphrase:network})
     .addOperation(op).setTimeout(160).build());
   }catch(e){throw new Stop(hashes.length?'failed':'unavailable','Stellar testnet stopped answering, so '+label+' was not sent.',{confirmed:hashes.length,step,phase,detail:describe(e)});}
   prepared.sign(key);
   const hash=hex(prepared.hash());
   tell({step,state:'sent',hash});
   let sendDetail='accepted';
   try{
    const sent=await server.sendTransaction(prepared);
    sendDetail='status '+sent.status;
    if(sent.status==='ERROR'||sent.status==='TRY_AGAIN_LATER'){
     let code='';try{code=' '+sent.errorResult?.result()?.switch()?.name;}catch{}
     throw new Stop('failed','Stellar testnet refused '+label+', so it was not applied.',{confirmed:hashes.length,step,phase:'sendTransaction',hash,detail:sendDetail+code});
    }
   }catch(e){if(e instanceof Stop)throw e;sendDetail='no answer to sendTransaction: '+describe(e);/* look it up by hash below, never send it again */}
   let status,polls=0,last='no answer';
   for(let i=0;i<14;i++){
    await sleep(1800);polls++;
    try{status=await server.getTransaction(hash);last=status.status;}catch(e){last=describe(e);continue;}
    if(status.status!=='NOT_FOUND')break;
   }
   const pollDetail=sendDetail+'; polled getTransaction '+polls+' times, last answer: '+last;
   if(status?.status==='FAILED')throw new Stop('failed',cap(label)+' failed on the ledger.',{confirmed:hashes.length,step,phase:'getTransaction',hash,detail:pollDetail});
   if(status?.status!=='SUCCESS')throw new Stop('uncertain',cap(label)+' was sent but not confirmed; it will not be sent again.',{confirmed:hashes.length,step,phase:'getTransaction',hash,detail:pollDetail});
   hashes.push(hash);ledgers.push(status.ledger);
   tell({step,state:'done',hash,ledger:status.ledger,polls});
  }
  key=null;

  // Reading back is read-only and safe to repeat, so it waits generously (up to about 25 s for each part) for RPC and
  // Horizon to catch up with a just-confirmed ledger. Two development runs stopped about 7 s after deposit B was
  // confirmed, and their data was complete when re-read later. The error was not recorded; the timing matches the
  // earlier receipt read giving up after 5 tries over 7.5 s, which is the most likely cause, not a proven one.
  tell({step:'read',state:'active'});
  let phase='receipts';
  try{
   const receipts=[];
   for(const hash of hashes){
    const tx=await retry(12,2000,async note=>{const t=await server.getTransaction(hash);note.why='status '+t.status;return t.status==='SUCCESS'?t:undefined;});
    if(hash===hashes[0]&&scValToNative(tx.returnValue)!==pool)throw new Error('the set-up returned a different contract');
    receipts.push({hash,status:tx.status,ledger:tx.ledger,fee:String(tx.resultXdr.feeCharged),timestamp:String(tx.createdAt)});
   }
   phase='events';
   const startLedger=receipts[1].ledger,endLedger=receipts[2].ledger+1;
   const addr=a=>Address.fromString(a).toScVal().toXDR('base64');
   const filters=[{type:'contract',contractIds:[token],topics:[[nativeToScVal('transfer',{type:'symbol'}).toXDR('base64'),addr(sender),addr(pool),'*']]}];
   const page=await retry(12,2000,async note=>{const p=await server.getEvents({startLedger,endLedger,filters,limit:50});note.why=p.events.length+' events';return p.events.length===2?p:undefined;});
   const events=page.events.map(e=>({id:e.id,hash:e.txHash,ledger:e.ledger,contract:e.contractId.contractId(),type:e.type,
    topics:e.topic.map(t=>t.toXDR('base64')),value:e.value.toXDR('base64')}));
   phase='envelopes';
   const transactions=[];
   for(const hash of hashes)transactions.push(await retry(15,2000,async note=>{
    const res=await fetch(ENDPOINTS.horizon+'/transactions/'+hash,{signal:AbortSignal.timeout(20000)});
    if(!res.ok){note.why='Horizon HTTP '+res.status+' for '+hash.slice(0,8);return undefined;}
    const j=await res.json();
    if(j.hash===hash&&j.successful===true)return {hash,ledger:j.ledger,envelopeXdr:j.envelope_xdr};
    note.why='Horizon answered successful='+j.successful;return undefined;
   }));
   tell({step:'read',state:'done'});
   const when=new Date(Number(receipts[2].timestamp)*1000).toISOString().replace('T',' ').slice(0,16)+' UTC';
   return {
    meta:{dir:'live',kind:'live',title:'Your run · two equal 50 test XLM deposits ('+when+')',
     note:'Sent from this tab on Stellar testnet at '+when+', ledgers '+ledgers[0]+'–'+ledgers[2]+', from a throwaway account made in this tab. Its key was kept in memory only and is gone. Read back from testnet RPC (events) and Horizon (signed transactions).'},
    input:{sender,pool,ledger:ledgers[0],hashes},
    routes,
    evidence:{network,token,receipts,events},
    // The credits this page wrote for the deposits it sent: deposit A to customer A, deposit B to customer B.
    journal:routes.map((r,i)=>({hash:hashes[i+1],customer:r.customer,units:r.units})),
    envelopes:{source:'Horizon testnet /transactions/{hash} envelope_xdr',transactions}
   };
  }catch(e){throw new Stop('readback','Both deposits went through, but reading them back failed.',{confirmed:3,hashes,step:'read',phase,detail:describe(e)});}
 }finally{key=null;}
}
