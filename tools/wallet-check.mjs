// Checks a wallet team's journal export against a saved scan of its own testnet deposits. Offline.
// Usage: node tools/wallet-check.mjs SCAN_DIR routes.json journal.json [--text]
//   SCAN_DIR holds scan.json and envelopes.json written by scan.mjs.
// Exit codes: 0 MATCH, 1 MISMATCH, 2 INVALID EXPORT / INCONCLUSIVE / unreadable input.
import {open} from 'node:fs/promises';
import {join} from 'node:path';
import {serialize,formatXlm} from '../src/check.mjs';
import {checkWallet,showRouting,WALLET_LIMITS} from '../src/wallet.mjs';

async function readJson(path){
 const f=await open(path,'r');
 try{
  const info=await f.stat();
  if(!info.isFile()||info.size>WALLET_LIMITS.maxFileBytes)throw new Error(path+' is not a regular file under '+WALLET_LIMITS.maxFileBytes+' bytes.');
  const text=await f.readFile({encoding:'utf8'});
  try{return {ok:true,value:JSON.parse(text)};}catch{return {ok:false,reason:path+' is not valid JSON.'};}
 }finally{await f.close();}
}
const xlm=u=>u==null?'—':formatXlm(u)+' XLM';
function text(r,label){
 const out=['Libra wallet check · '+label,'STATUS: '+r.status];
 if(r.reason){out.push('Reason: '+r.reason);return out.join('\n');}
 const s=r.scope;
 out.push('Receiving '+s.receiving+' · ledgers '+s.fromLedger+'–'+s.toLedger+' · '+s.pages+' RPC page(s) · '+s.events+' deposit(s) in '+s.transactions+' transaction(s) · every envelope verified');
 out.push('Journal: '+r.rows.filter(x=>x.status==='MATCHED').length+' of '+r.rows.length+' rows match · received '+xlm(r.totals.received)+' · routed '+xlm(r.totals.routed)+' · unrouted '+xlm(r.totals.unrouted)+' · posted '+xlm(r.totals.posted));
 out.push('Customer balances (expected / posted / difference):');
 for(const [c,b] of Object.entries(r.balances))out.push('  '+c.padEnd(16)+xlm(b.expected)+' / '+xlm(b.posted)+' / '+(b.difference>0n?'+':'')+xlm(b.difference));
 for(const f of r.findings){
  out.push('',(f.row?'Row '+f.row:'Deposit')+' · '+f.title.toUpperCase());
  out.push('  transaction   '+f.hash);
  if(f.eventId)out.push('  event ID      '+f.eventId+(f.ledger?' (ledger '+f.ledger+')':''));
  if(f.candidates)out.push('  event IDs     '+f.candidates.join(', '));
  if(f.routingId!=null||f.routingKind)out.push('  routing       '+showRouting(f.routingType,f.routingId)+(f.routingKind?' · '+f.routingKind:''));
  out.push('  expected      '+(f.kind==='ambiguous-posting'?'unknown until the posting names one of the event IDs above':(f.expectedCustomer??'no customer from the route map')+', '+xlm(f.expectedUnits)));
  out.push('  journal       '+(f.observedCustomer?f.observedCustomer+', '+xlm(f.observedUnits):'no posting'));
 }
 return out.join('\n');
}
try{
 const args=process.argv.slice(2),asText=args.includes('--text'),[dir,routesPath,journalPath,...rest]=args.filter(a=>a!=='--text');
 if(!dir||!routesPath||!journalPath||rest.length)throw new Error('usage');
 const files=await Promise.all([join(dir,'scan.json'),join(dir,'envelopes.json'),routesPath,journalPath].map(readJson));
 const bad=files.find(f=>!f.ok);
 const r=bad?{status:'INVALID EXPORT',reason:bad.reason}:checkWallet({scan:files[0].value,envelopes:files[1].value,routes:files[2].value,journal:files[3].value});
 console.log(asText?text(r,dir+' vs '+journalPath):serialize(r));
 process.exitCode=r.status==='MATCH'?0:r.status==='MISMATCH'?1:2;
}catch{
 console.error('Unable to read the inputs. Use node tools/wallet-check.mjs SCAN_DIR routes.json journal.json [--text] with local JSON files under 2 MB.');
 process.exitCode=2;
}
