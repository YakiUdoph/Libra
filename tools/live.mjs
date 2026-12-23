// Disposable public testnet research. No real wallets, mainnet or private inputs.
import * as S from '@stellar/stellar-sdk';
import {mkdirSync,writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {network,token,routes} from './routes.mjs';
import {runFolder} from './runs.mjs';
const server=new S.rpc.Server('https://soroban-testnet.stellar.org',{timeout:35000});
const dir='run'+Date.now(),folder=runFolder(dir); // data/runs/<id>
const save=(name,x)=>writeFileSync(folder+'/'+name+'.json',JSON.stringify(x,null,2)+'\n',{flag:'wx'});
let step='network';
async function run(){
 assert.equal(process.argv[2],'--testnet-only');
 const net=await server.getNetwork();
 assert.equal(net.passphrase,S.Networks.TESTNET);
 assert.ok(net.protocolVersion>=30);
 const key=S.Keypair.random(),sender=key.publicKey(),asset=new S.Asset('CDPOOL',sender);
 const pool=asset.contractId(network),rows=routes(pool,process.argv.includes('--equal'));
 mkdirSync(folder);save('routes',rows);console.log('Testnet only',dir,net.protocolVersion,sender);
 step='faucet';
 const result=await fetch('https://friendbot.stellar.org/?addr='+sender,{signal:AbortSignal.timeout(45000)});
 assert.ok(result.ok,'Friendbot HTTP '+result.status);await result.arrayBuffer();
 const hashes=[];let ledger;
 for (const row of [null,...rows]){
  step='prepare '+(row?.customer??'pool');
  const account=await server.getAccount(sender);
  const op=row?new S.Contract(token).call('transfer',S.Address.fromString(sender).toScVal(),
   S.Address.fromString(row.w).toScVal(),S.nativeToScVal(BigInt(row.units),{type:'i128'})):
   S.Operation.createStellarAssetContract({asset});
  const tx=new S.TransactionBuilder(account,{fee:'10000',networkPassphrase:network})
   .addOperation(op).setTimeout(160).build();
  const prepared=await server.prepareTransaction(tx);
  prepared.sign(key);
  const hash=Buffer.from(prepared.hash()).toString('hex');
  step='submit';console.log(step,hash);
  try{
   const submit=await server.sendTransaction(prepared);
   assert.equal(submit.hash,hash);
   assert.ok(['PENDING','DUPLICATE'].includes(submit.status),'RPC status '+submit.status);
  }catch(e){if(e.code==='ERR_ASSERTION')throw e;console.log('Checking uncertain submission by hash');}
  step='poll';let status;
  for(let i=0;i<10;i++){
   await sleep(1800);
   try{status=await server.getTransaction(hash);}catch{continue}
   if(status.status!=='NOT_FOUND')break;
  }
  assert.equal(status?.status,'SUCCESS');
  hashes.push(hash);ledger??=status.ledger;
  console.log(status.status,status.ledger);
 }
 save('input',{sender,pool,ledger,hashes});
}
run().catch(e=>{console.error('Stopped at',step,e.name);process.exitCode=1});
