// Libra live demo: two real test deposits on Stellar testnet, sent from a throwaway account made in this tab.
// Loaded only when the user presses "Send two real test deposits", so opening the page makes no network request.
// The secret key exists only inside run() and is dropped when it returns; it is never stored, logged or sent.
// A transaction that was submitted but not confirmed is looked up by its hash only, and never sent again.
import {Server} from '@stellar/stellar-sdk/rpc';
import {Keypair,Asset,Networks,Contract,Address,nativeToScVal,scValToNative,TransactionBuilder,Operation,
 encodeMuxedContractAddress} from '@stellar/stellar-sdk/base';

export const ENDPOINTS={rpc:'https://soroban-testnet.stellar.org',horizon:'https://horizon-testnet.stellar.org',friendbot:'https://friendbot.stellar.org'};
const network=Networks.TESTNET,token=Asset.native().contractId(network);
const UNITS='500000000'; // 50 test XLM each, so the two deposits are equal and a swap keeps every balance right
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');

// kind: 'unavailable' (testnet did not answer; no deposit is pending), 'failed' (a transaction was refused or
// failed on the ledger; nothing is pending), 'uncertain' (submitted, not confirmed; it is never sent again),
// 'readback' (deposits confirmed, reading them back failed).
export class Stop extends Error{constructor(kind,message,extra={}){super(message);this.kind=kind;Object.assign(this,extra);}}

export function addressesFor(pool){
 return ['A','B'].map((customer,i)=>{const id=String(2n**53n+BigInt(i));return {customer,id,w:encodeMuxedContractAddress(pool,id),units:UNITS};});
}

async function retry(times,wait,fn){
 let last;
 for(let i=0;i<times;i++){
  try{const v=await fn();if(v!==undefined)return v;}catch(e){last=e;}
  await sleep(wait);
 }
 throw last??new Error('not ready');
}

export async function run(report){
 const server=new Server(ENDPOINTS.rpc,{timeout:30000});
 report({step:'network',state:'active'});
 let net;
 try{net=await server.getNetwork();}
 catch{throw new Stop('unavailable','Stellar testnet is not responding right now.',{confirmed:0});}
 if(net.passphrase!==network)throw new Stop('unavailable','The server did not identify itself as Stellar testnet.',{confirmed:0});
 report({step:'network',state:'done'});

 let key=Keypair.random();
 const sender=key.publicKey(),asset=new Asset('CDPOOL',sender),pool=asset.contractId(network),routes=addressesFor(pool);
 report({step:'addresses',sender,pool,routes});
 try{
  report({step:'account',state:'active'});
  let r;
  try{r=await fetch(ENDPOINTS.friendbot+'/?addr='+sender,{signal:AbortSignal.timeout(45000)});}
  catch{throw new Stop('unavailable','The testnet faucet (Friendbot) is not responding right now.',{confirmed:0});}
  if(!r.ok)throw new Stop('unavailable','The testnet faucet (Friendbot) answered with an error (HTTP '+r.status+').',{confirmed:0});
  await r.arrayBuffer();
  report({step:'account',state:'done'});

  const hashes=[],ledgers=[];
  for(const row of [null,...routes]){
   const step=row?row.customer:'deploy',what=row?'The deposit to customer '+row.customer:'Setting up the receiving contract';
   report({step,state:'active'});
   let prepared;
   try{
    const account=await server.getAccount(sender);
    const op=row?new Contract(token).call('transfer',Address.fromString(sender).toScVal(),Address.fromString(row.w).toScVal(),
      nativeToScVal(BigInt(row.units),{type:'i128'})):Operation.createStellarAssetContract({asset});
    prepared=await server.prepareTransaction(new TransactionBuilder(account,{fee:'10000',networkPassphrase:network})
     .addOperation(op).setTimeout(160).build());
   }catch{throw new Stop(hashes.length?'failed':'unavailable',what+' could not be prepared: Stellar testnet did not answer. It was not sent.',{confirmed:hashes.length,step});}
   prepared.sign(key);
   const hash=hex(prepared.hash());
   report({step,state:'sent',hash});
   try{
    const sent=await server.sendTransaction(prepared);
    if(sent.status==='ERROR'||sent.status==='TRY_AGAIN_LATER')
     throw new Stop('failed',what+' was refused by Stellar testnet and was not applied. It was not sent again.',{confirmed:hashes.length,step,hash});
   }catch(e){if(e instanceof Stop)throw e;/* the answer was lost: look it up by hash below, never send it again */}
   let status;
   for(let i=0;i<14;i++){
    await sleep(1800);
    try{status=await server.getTransaction(hash);}catch{continue;}
    if(status.status!=='NOT_FOUND')break;
   }
   if(status?.status==='FAILED')throw new Stop('failed',what+' failed on the ledger. It was not sent again.',{confirmed:hashes.length,step,hash});
   if(status?.status!=='SUCCESS')throw new Stop('uncertain',what+' was signed and submitted, but Stellar testnet has not confirmed it. Libra will not send it again.',{confirmed:hashes.length,step,hash});
   hashes.push(hash);ledgers.push(status.ledger);
   report({step,state:'done',hash,ledger:status.ledger});
  }
  key=null;

  report({step:'read',state:'active'});
  try{
   const receipts=[];
   for(const hash of hashes){
    const tx=await retry(5,1500,async()=>{const t=await server.getTransaction(hash);return t.status==='SUCCESS'?t:undefined;});
    if(hash===hashes[0]&&scValToNative(tx.returnValue)!==pool)throw new Error('pool');
    receipts.push({hash,status:tx.status,ledger:tx.ledger,fee:String(tx.resultXdr.feeCharged),timestamp:String(tx.createdAt)});
   }
   const startLedger=receipts[1].ledger,endLedger=receipts[2].ledger+1;
   const addr=a=>Address.fromString(a).toScVal().toXDR('base64');
   const filters=[{type:'contract',contractIds:[token],topics:[[nativeToScVal('transfer',{type:'symbol'}).toXDR('base64'),addr(sender),addr(pool),'*']]}];
   const page=await retry(6,2000,async()=>{const p=await server.getEvents({startLedger,endLedger,filters,limit:50});return p.events.length===2?p:undefined;});
   const events=page.events.map(e=>({id:e.id,hash:e.txHash,ledger:e.ledger,contract:e.contractId.contractId(),type:e.type,
    topics:e.topic.map(t=>t.toXDR('base64')),value:e.value.toXDR('base64')}));
   const transactions=[];
   for(const hash of hashes)transactions.push(await retry(10,2000,async()=>{
    const res=await fetch(ENDPOINTS.horizon+'/transactions/'+hash,{signal:AbortSignal.timeout(20000)});
    if(!res.ok)return undefined;
    const j=await res.json();
    return j.hash===hash&&j.successful===true?{hash,ledger:j.ledger,envelopeXdr:j.envelope_xdr}:undefined;
   }));
   report({step:'read',state:'done'});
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
  }catch{throw new Stop('readback','Both deposits are confirmed, but reading them back from Stellar testnet failed.',{confirmed:3,hashes});}
 }finally{key=null;}
}
