// Experiment (22 Dec 2026): which testnet deposits does Stellar RPC report with to_muxed_id?
// Disposable Friendbot accounts only. Keys live in memory and are discarded. No retries after submission.
// Usage: node tools/experiments/routing-probe.mjs --testnet-only   (writes docs/evidence/routing-probe.json once)
import * as S from '@stellar/stellar-sdk';
import {writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';

assert.equal(process.argv[2],'--testnet-only');
const server=new S.rpc.Server('https://soroban-testnet.stellar.org',{timeout:35000});
const network=S.Networks.TESTNET,token=S.Asset.native().contractId(network);
assert.equal((await server.getNetwork()).passphrase,network);

async function fund(kp){
 const r=await fetch('https://friendbot.stellar.org/?addr='+kp.publicKey(),{signal:AbortSignal.timeout(45000)});
 assert.ok(r.ok,'Friendbot '+r.status);await r.arrayBuffer();
}
async function submit(kp,ops,memo,soroban=false){
 const account=await server.getAccount(kp.publicKey());
 let b=new S.TransactionBuilder(account,{fee:'100000',networkPassphrase:network}).setTimeout(160);
 for(const op of ops)b=b.addOperation(op);
 if(memo)b=b.addMemo(memo);
 let tx=b.build();
 if(soroban)tx=await server.prepareTransaction(tx);
 tx.sign(kp);
 const hash=Buffer.from(tx.hash()).toString('hex');
 const sent=await server.sendTransaction(tx);
 if(sent.status==='ERROR')return {hash,submit:'ERROR',error:sent.errorResult?.toXDR?.('base64')??null};
 for(let i=0;i<12;i++){
  await sleep(1800);
  let st;try{st=await server.getTransaction(hash);}catch{continue}
  if(st.status!=='NOT_FOUND')return {hash,submit:sent.status,status:st.status,ledger:st.ledger};
 }
 return {hash,submit:sent.status,status:'UNKNOWN (not retried)'};
}

const sender=S.Keypair.random(),receiver=S.Keypair.random();
await fund(sender);await fund(receiver);
const G=receiver.publicKey();
const asset=new S.Asset('CDPOOL',sender.publicKey()),pool=asset.contractId(network);
const M=id=>new S.MuxedAccount(new S.Account(G,'0'),id).accountId();
const W=id=>S.encodeMuxedContractAddress(pool,id);
const sac=(to,units)=>new S.Contract(token).call('transfer',S.Address.fromString(sender.publicKey()).toScVal(),
 S.Address.fromString(to).toScVal(),S.nativeToScVal(BigInt(units),{type:'i128'}));
const pay=(destination,amount)=>S.Operation.payment({destination,asset:S.Asset.native(),amount});

const results={date:'2026-12-22',network:'testnet',sender:sender.publicKey(),receiverG:G,poolC:pool,cases:[]};
const deploy=await submit(sender,[S.Operation.createStellarAssetContract({asset})]);
results.deploy=deploy;
const cases=[
 ['A','SAC transfer to W (muxed contract), id 1001',()=>submit(sender,[sac(W('1001'),'10000000')],undefined,true)],
 ['B','SAC transfer to M (muxed account), id 1002',()=>submit(sender,[sac(M('1002'),'20000000')],undefined,true)],
 ['C','Classic payment to M, id 1003',()=>submit(sender,[pay(M('1003'),'3')])],
 ['D','Classic payment to G with MemoID 1004',()=>submit(sender,[pay(G,'4')],S.Memo.id('1004'))],
 ['E','Classic payment to G with MemoText "1005"',()=>submit(sender,[pay(G,'5')],S.Memo.text('1005'))],
 ['F','SAC transfer to G with MemoID 1006',()=>submit(sender,[sac(G,'60000000')],S.Memo.id('1006'),true)],
 ['G','Classic payment to G, no memo',()=>submit(sender,[pay(G,'7')])],
 ['H','One classic tx, two payments to M ids 1008 and 1009',()=>submit(sender,[pay(M('1008'),'8'),pay(M('1009'),'8')])],
 ['I','SAC transfer to plain C pool, no id',()=>submit(sender,[sac(pool,'90000000')],undefined,true)],
 ['J','SAC transfer to W, id 18446744073709551615 (u64 max)',()=>submit(sender,[sac(W('18446744073709551615'),'10000000')],undefined,true)]
];
for(const [key,label,go] of cases){
 let r;try{r=await go();}catch(e){r={error:String(e.message).slice(0,300)};}
 results.cases.push({key,label,...r});console.log(key,label,JSON.stringify(r));
}
const ledgers=results.cases.map(c=>c.ledger).filter(Boolean);
const startLedger=Math.min(...ledgers),endLedger=Math.max(...ledgers)+1;
const addr=a=>S.Address.fromString(a).toScVal().toXDR('base64');
const sym=S.nativeToScVal('transfer',{type:'symbol'}).toXDR('base64');
const page=await server.getEvents({startLedger,endLedger,limit:100,
 filters:[{type:'contract',contractIds:[token],topics:[[sym,'*',addr(G),'**']]},{type:'contract',contractIds:[token],topics:[[sym,'*',addr(pool),'**']]}]});
const norm=v=>JSON.parse(JSON.stringify(v,(_,x)=>typeof x==='bigint'?x.toString():x instanceof Uint8Array||Buffer.isBuffer(x)?'bytes:'+Buffer.from(x).toString('hex'):x));
results.events=page.events.map(e=>({id:e.id,hash:e.txHash,ledger:e.ledger,type:e.type,contract:typeof e.contractId?.contractId==='function'?e.contractId.contractId():String(e.contractId),
 topics:e.topic.map(t=>norm(S.scValToNative(t))),valueType:e.value.constructor.name,value:norm(S.scValToNative(e.value)),
 valueXdr:e.value.toXDR('base64'),topicsXdr:e.topic.map(t=>t.toXDR('base64'))}));
for(const c of results.cases){
 const ev=results.events.filter(e=>e.hash===c.hash);
 c.events=ev.map(e=>({id:e.id,to:e.topics[2],toMuxedId:e.value?.to_muxed_id??null,amount:e.value?.amount??e.value}));
 c.verdict=c.status!=='SUCCESS'?'not settled':!ev.length?'no event from RPC':ev.every(e=>e.value?.to_muxed_id!=null)?'to_muxed_id reported':'no to_muxed_id';
 console.log(c.key,c.verdict,JSON.stringify(c.events));
}
writeFileSync('docs/evidence/routing-probe.json',JSON.stringify(results,null,2)+'\n',{flag:'wx'});
