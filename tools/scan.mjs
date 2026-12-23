// Reads every incoming native XLM transfer to one receiving address over a ledger range from Stellar testnet
// RPC (all pages), then fetches each transaction's signed envelope from Horizon. Read-only; no keys.
// The reading is done by reader.mjs, the same module "Find deposits" on wallet.html uses, so both give the same scan.
// Usage: node tools/scan.mjs --address G...|C...|M...|W... --from LEDGER --to LEDGER --out scans/NAME [--page-limit 100]
// An M or W address is read as the account or contract inside it. Writes NAME/scan.json and NAME/envelopes.json once.
// If RPC no longer holds part of the range, or the address has more than 500 deposits in it, the scan is still
// written, marked incomplete with the reason, so the checker reports INCONCLUSIVE.
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {WALLET_LIMITS} from '../src/wallet.mjs';
import {readScan,receivingAddress} from '../src/reader.mjs';

const arg=k=>{const i=process.argv.indexOf('--'+k);return i>0?process.argv[i+1]:undefined;};
const from=Number(arg('from')),to=Number(arg('to')),out=arg('out'),pageLimit=Number(arg('page-limit')??100);
function usage(msg){console.error(msg+'\nUsage: node tools/scan.mjs --address G...|C...|M...|W... --from LEDGER --to LEDGER --out scans/NAME [--page-limit 1-1000]');process.exit(2);}
const pasted=receivingAddress(arg('address'));
if(!pasted.ok)usage(pasted.kind==='secret'?'That is a secret key. Never share it; scan.mjs needs only the public address.':'--address must be a Stellar address: G account, C contract, or an M or W address.');
const address=pasted.address;
if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from)usage('--from and --to must be ledger numbers with from <= to.');
if(to-from+1>WALLET_LIMITS.maxRangeLedgers)usage('The range is limited to '+WALLET_LIMITS.maxRangeLedgers+' ledgers.');
if(!/^[\w./-]{1,120}$/.test(out??'')||out.includes('..'))usage('--out must be a new local directory path.');
if(!Number.isInteger(pageLimit)||pageLimit<1||pageLimit>1000)usage('--page-limit must be 1-1000.');
if(existsSync(out))usage('--out '+out+' already exists. Choose a new directory; scan.mjs never overwrites a scan.');

mkdirSync(out,{recursive:true}); // an existing --out was refused above; this only adds missing parent folders
if(pasted.pasted==='M'||pasted.pasted==='W')console.log('Reading '+address+', the '+(pasted.pasted==='M'?'account':'contract')+' inside the address given.');
const {scan,envelopes,problem}=await readScan({address,from,to,pageLimit});
writeFileSync(out+'/scan.json',JSON.stringify(scan,null,2)+'\n',{flag:'wx'});
writeFileSync(out+'/envelopes.json',JSON.stringify(envelopes,null,2)+'\n',{flag:'wx'});
console.log((scan.complete?'Complete':'INCOMPLETE')+' scan of '+address+' ledgers '+from+'–'+to+': '+scan.pages.length+' page(s), '+scan.events.length+' event(s), '+envelopes.transactions.length+' envelope(s).'+(scan.error?' Reason: '+scan.error:''));
process.exitCode=problem?2:0;
