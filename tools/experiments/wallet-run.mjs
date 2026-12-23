// Throwaway testnet wallet run (22 Dec 2026): 5 synthetic customers, 21 deposits to one receiving G account,
// using every supported routing form plus deliberate unrouted cases. Disposable Friendbot accounts; keys stay
// in memory and are discarded. A submission with an uncertain outcome stops the run; nothing is resubmitted.
// Usage: node tools/experiments/wallet-run.mjs --testnet-only
// Writes data/wallets/runNNN/{plan,routes,journal}.json once. The journal is the synthetic application's own export:
// customers come from the plan (what the app intended), never from the ledger evidence.
import * as S from '@stellar/stellar-sdk';
import {mkdirSync,writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';

assert.equal(process.argv[2],'--testnet-only');
const server=new S.rpc.Server('https://soroban-testnet.stellar.org',{timeout:35000});
const network=S.Networks.TESTNET,token=S.Asset.native().contractId(network);
assert.equal((await server.getNetwork()).passphrase,network);
const dir='data/wallets/run'+Date.now();
mkdirSync(dir,{recursive:true});
const save=(n,x)=>writeFileSync(dir+'/'+n+'.json',JSON.stringify(x,null,2)+'\n',{flag:'wx'});

async function fund(kp){
 const r=await fetch('https://friendbot.stellar.org/?addr='+kp.publicKey(),{signal:AbortSignal.timeout(45000)});
 assert.ok(r.ok,'Friendbot '+r.status);await r.arrayBuffer();
}
async function submit(kp,ops,{memo,soroban=false}={}){
 const account=await server.getAccount(kp.publicKey());
 let b=new S.TransactionBuilder(account,{fee:'100000',networkPassphrase:network}).setTimeout(160);
 for(const op of ops)b=b.addOperation(op);
 if(memo)b=b.addMemo(memo);
 let tx=b.build();
 if(soroban)tx=await server.prepareTransaction(tx);
 tx.sign(kp);
 const hash=Buffer.from(tx.hash()).toString('hex');
 const sent=await server.sendTransaction(tx);
 if(sent.status==='ERROR')throw new Error('Rejected before inclusion: '+hash);
 for(let i=0;i<15;i++){
  await sleep(1800);
  let st;try{st=await server.getTransaction(hash);}catch{continue}
  if(st.status==='SUCCESS')return {hash,ledger:st.ledger,applicationOrder:st.applicationOrder};
  if(st.status==='FAILED')throw new Error('Failed on ledger: '+hash);
 }
 throw new Error('Uncertain outcome, stopping without resubmitting. Check hash '+hash);
}
// Event ID = TOID(ledger, application order, operation index) + "-" + event index 0, as RPC reports it.
const eventId=(ledger,order,op)=>String((BigInt(ledger)<<32n)|(BigInt(order)<<12n)|BigInt(op)).padStart(19,'0')+'-0000000000';

const senders=[S.Keypair.random(),S.Keypair.random()],receiver=S.Keypair.random();
for(const k of [...senders,receiver])await fund(k);
const G=receiver.publicKey();
const M=id=>new S.MuxedAccount(new S.Account(G,'0'),id).accountId();
const sac=(from,to,units)=>new S.Contract(token).call('transfer',S.Address.fromString(from).toScVal(),
 S.Address.fromString(to).toScVal(),S.nativeToScVal(BigInt(units),{type:'i128'}));
const pay=(destination,xlm)=>S.Operation.payment({destination,asset:S.Asset.native(),amount:xlm});
const XLM=x=>String(BigInt(Math.round(x*1e7)));

const customers=[['alice','1001'],['bob','1002'],['carol','1003'],['dave','1004'],['erin','1005'],['erin','1006']];
const routes={receiving:G,routes:customers.map(([customer,routingId])=>({routingId,customer}))};
// Each step: [label, sender index, kind, plan of deposits [customer|null, routingId|null, units], builder]
const steps=[];
for(const [c,id] of customers.slice(0,5))steps.push([c+' contract transfer to M',0,[[c,id,XLM(25)]],k=>submit(k,[sac(k.publicKey(),M(id),XLM(25))],{soroban:true})]);
for(const [c,id] of customers.slice(0,5))steps.push([c+' classic payment to M',1,[[c,id,XLM(10)]],k=>submit(k,[pay(M(id),'10')])]);
for(const [c,id] of customers.slice(0,4))steps.push([c+' classic payment to G with MemoID',1,[[c,id,XLM(c==='alice'?12.5:10)]],k=>submit(k,[pay(G,c==='alice'?'12.5':'10')],{memo:S.Memo.id(id)})]);
steps.push(['one transaction, four payments to M',0,[['alice','1001',XLM(5)],['bob','1002',XLM(5)],['carol','1003',XLM(5)],['erin','1006',XLM(5)]],
 k=>submit(k,[pay(M('1001'),'5'),pay(M('1002'),'5'),pay(M('1003'),'5'),pay(M('1006'),'5')])]);
steps.push(['payment to G without memo (no routing ID)',1,[[null,null,XLM(3)]],k=>submit(k,[pay(G,'3')])]);
steps.push(['payment to M with routing ID 9999 (not in route map)',1,[[null,'9999',XLM(2)]],k=>submit(k,[pay(M('9999'),'2')])]);
steps.push(['payment to G with text memo "1002" (unsupported)',1,[[null,'text:1002',XLM(1)]],k=>submit(k,[pay(G,'1')],{memo:S.Memo.text('1002')})]);

const plan={date:'2026-12-22',network:'testnet',receiving:G,senders:senders.map(k=>k.publicKey()),transactions:[]};
const journal=[];
try{
 for(const [label,si,deposits,go] of steps){
  const r=await go(senders[si]);
  assert.ok(Number.isInteger(r.applicationOrder),'RPC did not report applicationOrder for '+r.hash);
  const multi=deposits.length>1;
  plan.transactions.push({label,hash:r.hash,ledger:r.ledger,applicationOrder:r.applicationOrder,
   deposits:deposits.map(([customer,routingId,units],op)=>({op,customer,routingId,units,eventId:eventId(r.ledger,r.applicationOrder,op)}))});
  // The application posts only deposits it could route. Several deposits in one transaction carry their event ID.
  deposits.forEach(([customer,,units],op)=>{if(customer)journal.push({hash:r.hash,...(multi?{eventId:eventId(r.ledger,r.applicationOrder,op)}:{}),customer,units});});
  console.log(label,r.hash,r.ledger);
 }
}finally{
 plan.fromLedger=plan.transactions[0]?.ledger;plan.toLedger=plan.transactions.at(-1)?.ledger;
 save('plan',plan);save('routes',routes);save('journal',journal);
 console.log(dir,'deposits',plan.transactions.reduce((n,t)=>n+t.deposits.length,0),'ledgers',plan.fromLedger,'-',plan.toLedger);
}
