// Signed-envelope verification shared by the run checker (check.mjs) and the wallet checker (wallet.mjs).
// Recomputes each transaction hash from the saved signed envelope, checks a signature from the source
// account, and decodes the exact operation an event came from (by the operation index in its event ID).
// Browser-safe: no node: imports.
import {TransactionBuilder,FeeBumpTransaction,Keypair,Networks,Address,MuxedAccount,StrKey,
 encodeMuxedContractAddress,extractBaseAddress,scValToNative} from '@stellar/stellar-sdk/base';

export class Unverified extends Error {}
const need=(ok,reason)=>{if(!ok)throw new Unverified(reason);};
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const short=h=>String(h).slice(0,12)+'…';

// Event IDs are "<TOID>-<event index>". TOID = ledger << 32 | transaction order << 12 | operation index.
export function decodeEventId(id){
 const m=/^(\d{19})-(\d{10})$/.exec(String(id));
 if(!m)return null;
 const toid=BigInt(m[1]);
 return {ledger:Number(toid>>32n),txOrder:Number((toid>>12n)&0xFFFFFn),opIndex:Number(toid&0xFFFn),eventIndex:Number(m[2])};
}

// Classic amounts are decimal strings with up to 7 places. Convert without floating point.
export function stroopsFromDecimal(s){
 const m=/^(\d+)(?:\.(\d{1,7}))?$/.exec(String(s));
 if(!m)return null;
 return BigInt(m[1])*10_000_000n+BigInt((m[2]??'').padEnd(7,'0')||'0');
}

// Splits any destination into its base address and routing ID (BigInt) if it is muxed.
export function splitAddress(a){
 if(typeof a!=='string')return null;
 if(a.startsWith('M')){
  const mx=MuxedAccount.fromAddress(a,'0');
  return {base:mx.baseAccount().accountId(),routingId:BigInt(mx.id())};
 }
 if(a.startsWith('W')){
  const base=extractBaseAddress(a);
  // The SDK has no W decoder for the ID; read the 8 trailing bytes of the decoded payload and re-encode to prove it.
  const raw=StrKey.decodeMuxedContract?StrKey.decodeMuxedContract(a):null;
  let id=null;
  if(raw&&raw.length>=40){id=0n;for(const b of raw.slice(32,40))id=(id<<8n)|BigInt(b);}
  if(id===null||encodeMuxedContractAddress(base,String(id))!==a)return {base,routingId:null,unreadable:true};
  return {base,routingId:id};
 }
 return {base:a,routingId:null};
}

export function parseEnvelope(envelopeXdr,expectedHash){
 let tx;
 try{tx=TransactionBuilder.fromXDR(envelopeXdr,Networks.TESTNET);}
 catch{need(false,'The signed envelope for '+short(expectedHash)+' could not be decoded.');}
 const hash=hex(tx.hash());
 need(hash===expectedHash,'The signed envelope does not hash to '+short(expectedHash)+' (recomputed '+short(hash)+').');
 const inner=tx instanceof FeeBumpTransaction?tx.innerTransaction:tx;
 // At least one signature must come from the inner transaction's source account.
 const kp=Keypair.fromPublicKey(inner.source);
 const innerHash=inner.hash();
 const sigBytes=s=>{const v=typeof s.signature==='function'?s.signature():s.signature;return v?.bytes??v;};
 need(inner.signatures.some(s=>{try{return kp.verify(innerHash,sigBytes(s));}catch{return false;}}),
  'Transaction '+short(expectedHash)+' carries no valid signature from its source account '+inner.source+'.');
 return {tx,inner,hash,source:inner.source};
}

// Typed routing value. Numeric IDs (W, M, MemoID) and text memos never compare equal: {type:'id',value:'123'}
// and {type:'text',value:'123'} are different keys. Text must be valid UTF-8; anything else is kept as hex.
const utf8=new TextDecoder('utf-8',{fatal:true});
export const routingKey=r=>r?r.type+':'+r.value:null;
export const sameRouting=(a,b)=>routingKey(a)===routingKey(b);
export function routingFromBytes(type,bytes){
 const raw=bytes instanceof Uint8Array?bytes:Uint8Array.from(bytes??[]);
 if(type==='text'){try{return {type:'text',value:utf8.decode(raw)};}catch{return {type:'text-invalid',value:hex(raw)};}}
 return {type:'bytes',value:hex(raw)};
}
export function routingFromMemo(memo){
 if(!memo||memo.type==='none')return null;
 if(memo.type==='id')return {type:'id',value:BigInt(memo.value).toString()};
 const raw=typeof memo.value==='string'?new TextEncoder().encode(memo.value):memo.value;
 return routingFromBytes(memo.type==='text'?'text':'bytes',raw);
}
const idRouting=id=>id==null?null:{type:'id',value:String(id)};

// Decodes the deposit carried by one operation: sender, destination, typed routing and exact amount.
export function depositFromOperation({inner},opIndex,token){
 const op=inner.operations[opIndex];
 need(op,'The signed envelope has no operation '+opIndex+'.');
 const from=op.source??inner.source;
 const fromBase=splitAddress(from).base;
 const memo=inner.memo;
 const memoRouting=routingFromMemo(memo);
 if(op.type==='payment'){
  need(op.asset.isNative(),'Operation '+opIndex+' pays an asset other than native XLM.');
  const to=splitAddress(op.destination);
  return {kind:'classic payment',from:fromBase,to:to.base,routing:idRouting(to.routingId)??memoRouting,amount:stroopsFromDecimal(op.amount),muxed:to.routingId!=null,memo:memo?.type??'none'};
 }
 if(op.type==='createAccount'){
  return {kind:'create account',from:fromBase,to:op.destination,routing:memoRouting,amount:stroopsFromDecimal(op.startingBalance),muxed:false,memo:memo?.type??'none'};
 }
 if(op.type==='invokeHostFunction'){
  const inv=op.func?.invokeContract;
  need(inv,'Operation '+opIndex+' is a contract call of an unsupported kind.');
  const fn=new TextDecoder().decode(inv.functionName?.bytes??new Uint8Array());
  need(Address.fromScAddress(inv.contractAddress).toString()===token&&fn==='transfer'&&inv.args?.length===3,
   'Operation '+opIndex+' is not a direct native asset transfer call (only direct transfers are supported).');
  const [a,b,c]=inv.args.map(x=>scValToNative(x));
  const to=splitAddress(b);
  need(typeof c==='bigint','Operation '+opIndex+' has a non-integer amount.');
  return {kind:'contract transfer',from:splitAddress(a).base,to:to.base,routing:idRouting(to.routingId),amount:c,muxed:to.routingId!=null,destination:b,memo:'none'};
 }
 need(false,'Operation '+opIndex+' ('+op.type+') is not a supported deposit type. Supported: native payment, create account and direct native asset transfer.');
}
