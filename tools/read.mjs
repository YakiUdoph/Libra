import * as S from '@stellar/stellar-sdk';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {network,token,routes} from './routes.mjs';
import {runFolder} from './runs.mjs';
const dir=process.argv[2];assert.match(dir,/^run\d{1,15}$/);
const folder=runFolder(dir),path=key=>folder+'/'+key+'.json';
const load=key=>JSON.parse(readFileSync(path(key),'utf8'));
const save=(key,x)=>writeFileSync(path(key),JSON.stringify(x,null,2)+'\n',{flag:'wx'});
const server=new S.rpc.Server('https://soroban-testnet.stellar.org',{timeout:35000});
async function read(){
 const {sender,pool,ledger,hashes}=load('input');
 const net=await server.getNetwork();assert.equal(net.passphrase,network);
 assert.equal(pool,new S.Asset('CDPOOL',sender).contractId(network));
 assert.equal(hashes.length,3);assert.equal(new Set(hashes).size,3);
 const receipts=await Promise.all(hashes.map(async hash=>{
  assert.match(hash,/^[0-9a-f]{64}$/);
  const tx=await server.getTransaction(hash);
  assert.equal(tx.status,'SUCCESS');
  if(hash===hashes[0])assert.equal(S.scValToNative(tx.returnValue),pool);
  return {hash,status:tx.status,ledger:tx.ledger,fee:String(tx.resultXdr.feeCharged),timestamp:String(tx.createdAt)};
 }));
 assert.equal(receipts[0].ledger,ledger);
 const startLedger=receipts[1].ledger,endLedger=receipts[2].ledger+1;
 assert.ok(endLedger>startLedger&&endLedger-startLedger<1000);
 const addr=a=>S.Address.fromString(a).toScVal().toXDR('base64');
 const filters=[{type:'contract',contractIds:[token],topics:[[S.nativeToScVal('transfer',{type:'symbol'}).toXDR('base64'),addr(sender),addr(pool),'*']]}];
 const page=await server.getEvents({startLedger,endLedger,filters,limit:50});
 assert.ok(page.oldestLedger<=startLedger&&page.latestLedger>=endLedger-1);
 assert.equal(page.events.length,2);
 const events=page.events.map(e=>({
  id:e.id,hash:e.txHash,ledger:e.ledger,contract:e.contractId.contractId(),type:e.type,
  topics:e.topic.map(t=>t.toXDR('base64')),value:e.value.toXDR('base64')
 }));
 const result={network,token,receipts,events};
 console.log(dir,receipts,page.events.map(e=>S.scValToNative(e.value)));
 if(process.argv[3]==='--record')save('evidence',result);
 else assert.deepEqual(result,load('evidence'));
}
read().catch(e=>{console.error(String(e.message).slice(0,400));process.exitCode=1});
