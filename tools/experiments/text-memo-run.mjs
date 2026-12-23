// Throwaway testnet run (22 Dec 2026): text memos as routing IDs, kept separate from numeric IDs.
// Disposable Friendbot accounts; keys stay in memory and are discarded. An uncertain submission stops the run
// and is never resubmitted.
// Usage: node tools/experiments/text-memo-run.mjs --testnet-only
// Writes data/wallets/textNNN/{plan,routes,journal,raw-events}.json once. The journal is the synthetic application's
// export of what it intended to credit, never derived from ledger evidence.
import * as S from '@stellar/stellar-sdk';
import {mkdirSync,writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';

assert.equal(process.argv[2],'--testnet-only');
const server=new S.rpc.Server('https://soroban-testnet.stellar.org',{timeout:35000});
const network=S.Networks.TESTNET,token=S.Asset.native().contractId(network);
assert.equal((await server.getNetwork()).passphrase,network);
const dir='data/wallets/text'+Date.now();
mkdirSync(dir,{recursive:true});
const save=(n,x)=>writeFileSync(dir+'/'+n+'.json',JSON.stringify(x,null,2)+'\n',{flag:'wx'});

async function fund(kp){
 const r=await fetch('https://friendbot.stellar.org/?addr='+kp.publicKey(),{signal:AbortSignal.timeout(45000)});
 assert.ok(r.ok,'Friendbot '+r.status);await r.arrayBuffer();
}
async function submit(kp,ops,memo){
 const account=await server.getAccount(kp.publicKey());
 let b=new S.TransactionBuilder(account,{fee:'100000',networkPassphrase:network}).setTimeout(160);
 for(const op of ops)b=b.addOperation(op);
 if(memo)b=b.addMemo(memo);
 const tx=b.build();tx.sign(kp);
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
const eventId=(ledger,order,op)=>String((BigInt(ledger)<<32n)|(BigInt(order)<<12n)|BigInt(op)).padStart(19,'0')+'-0000000000';

const sender=S.Keypair.random(),receiver=S.Keypair.random();
await fund(sender);await fund(receiver);
const G=receiver.publicKey();
const M=id=>new S.MuxedAccount(new S.Account(G,'0'),id).accountId();
const pay=(destination,xlm)=>S.Operation.payment({destination,asset:S.Asset.native(),amount:xlm});
const units=x=>String(BigInt(Math.round(x*1e7)));

const routes={receiving:G,routes:[
 {routingId:'123',customer:'alice'},      // numeric 123: MemoID or M address
 {memoText:'123',customer:'bob'},         // text "123": must never match numeric 123
 {memoText:'café-7',customer:'carol'},
 {routingId:'124',customer:'dave'}
]};
// [label, ops, memo, deposits: [customer|null, units]]
const steps=[
 ['MemoID 123 (alice)',[pay(G,'10')],S.Memo.id('123'),[['alice',units(10)]]],
 ['MemoText "123" (bob)',[pay(G,'10')],S.Memo.text('123'),[['bob',units(10)]]],
 ['MemoText "123" again (bob)',[pay(G,'4')],S.Memo.text('123'),[['bob',units(4)]]],
 ['MemoText "café-7" (carol)',[pay(G,'6')],S.Memo.text('café-7'),[['carol',units(6)]]],
 ['One transaction, two payments under MemoText "café-7" (carol)',[pay(G,'3'),pay(G,'3')],S.Memo.text('café-7'),[['carol',units(3)],['carol',units(3)]]],
 ['M address id 124 (dave)',[pay(M('124'),'5')],null,[['dave',units(5)]]],
 ['MemoText "00123" (not in the route map)',[pay(G,'2')],S.Memo.text('00123'),[[null,units(2)]]],
 ['MemoText with bytes that are not UTF-8',[pay(G,'1')],S.Memo.text(Buffer.from([0xff,0x31,0x32,0x33])),[[null,units(1)]]],
 ['MemoHash',[pay(G,'1')],S.Memo.hash(Buffer.alloc(32,7).toString('hex')),[[null,units(1)]]]
];
const plan={date:'2026-12-22',network:'testnet',receiving:G,sender:sender.publicKey(),transactions:[]};
const journal=[];
try{
 for(const [label,ops,memo,deposits] of steps){
  const r=await submit(sender,ops,memo);
  assert.ok(Number.isInteger(r.applicationOrder),'RPC did not report applicationOrder for '+r.hash);
  const multi=deposits.length>1;
  plan.transactions.push({label,hash:r.hash,ledger:r.ledger,applicationOrder:r.applicationOrder,
   deposits:deposits.map(([customer,u],op)=>({op,customer,units:u,eventId:eventId(r.ledger,r.applicationOrder,op)}))});
  deposits.forEach(([customer,u],op)=>{if(customer)journal.push({hash:r.hash,...(multi?{eventId:eventId(r.ledger,r.applicationOrder,op)}:{}),customer,units:u});});
  console.log(label,r.hash,r.ledger);
 }
}finally{
 plan.fromLedger=plan.transactions[0]?.ledger;plan.toLedger=plan.transactions.at(-1)?.ledger;
 save('plan',plan);save('routes',routes);save('journal',journal);
}
// Record exactly what RPC reports for each memo type, including raw value XDR.
const sym=S.nativeToScVal('transfer',{type:'symbol'}).toXDR('base64');
const page=await server.getEvents({startLedger:plan.fromLedger,endLedger:plan.toLedger+1,limit:100,
 filters:[{type:'contract',contractIds:[token],topics:[[sym,'*',S.Address.fromString(G).toScVal().toXDR('base64'),'*']]}]});
const show=v=>typeof v==='bigint'?{bigint:v.toString()}:v instanceof Uint8Array?{bytes:Buffer.from(v).toString('hex')}:typeof v==='string'?{string:v,utf8hex:Buffer.from(v).toString('hex')}:v;
const raw=page.events.map(e=>{const v=S.scValToNative(e.value);
 return {id:e.id,hash:e.txHash,label:plan.transactions.find(t=>t.hash===e.txHash)?.label,valueXdr:e.value.toXDR('base64'),
  amount:String(typeof v==='bigint'?v:v.amount),toMuxedId:typeof v==='bigint'?null:show(v.to_muxed_id)};});
save('raw-events',raw);
for(const r of raw)console.log(r.label,'→',JSON.stringify(r.toMuxedId));
console.log(dir,'ledgers',plan.fromLedger,'-',plan.toLedger);
