// Libra wallet page. Runs the shared wallet.mjs locally against embedded or imported evidence. No network.
// Same order as the first screen: the problem, the next step, the two results, then the details.
import {serialize} from '../check.mjs';
import {checkWallet,showRouting,WALLET_LIMITS} from '../wallet.mjs';
import SAMPLES from './generated/wallets.js';
import {$,h,clone,announce,xlm,signed,ident,shortId,fullId,kv,download,setNext,checkBox,plural,rowsByTitle} from './ui.js';

const state={sample:0,scan:null,envelopes:null,routes:null,journal:null,evidenceSource:'sample',journalSource:'reference',importNames:[],edited:new Set(),result:null,stale:false,done:false,sawEditCheck:false};
const sample=()=>SAMPLES[state.sample];
const STEP_BUTTONS=['btn-swap','btn-compare','btn-restore'];
// Findings fall into three separate counts: wrong credits (journal rows), deposits with no known customer, deposits never credited.
const NO_CUSTOMER=new Set(['no-routing-id','unknown-routing-id','unsupported-routing-id']);
const DEPOSIT_KINDS=new Set([...NO_CUSTOMER,'missing']);
const NO_CUSTOMER_WHY={'no-routing-id':'no routing ID','unknown-routing-id':'routing ID not in the route map','unsupported-routing-id':'unsupported memo type'};
const counts=r=>({wrong:r.findings.filter(f=>!DEPOSIT_KINDS.has(f.kind)).length,
  noCustomer:r.findings.filter(f=>NO_CUSTOMER.has(f.kind)).length,missing:r.findings.filter(f=>f.kind==='missing').length});
const zeroBalances=b=>b&&Object.values(b).every(x=>x.difference===0n);

// ---------- context and sources ----------
function renderSources(){
  const ev=$('evidence-label'),en=$('evidence-note'),jl=$('journal-label'),jn=$('journal-note');
  let deposits,credits;
  if(state.evidenceSource==='imported'){ev.className='tag imported';ev.textContent='IMPORTED SCAN';en.textContent='Your scan.json and envelopes.json, read in this tab only.';deposits='Your imported scan';}
  else{ev.className='tag fresh';ev.textContent='RECORDED TESTNET SCAN';en.textContent=sample().meta.note;deposits='Recorded testnet scan';}
  if(state.journalSource==='imported'){jl.className='tag imported';jl.textContent='IMPORTED LOCAL FILE';jn.textContent=state.importNames.join(', ')+' · read in this tab only, never uploaded.';credits='your imported files';}
  else if(state.edited.size){jl.className='tag edited';jl.textContent='LOCAL EDITED COPY';jn.textContent='A deliberately edited copy of the made-up application credits. Edited rows: '+[...state.edited].sort((a,b)=>a-b).join(', ')+'.';credits='made-up customers, edited copy';}
  else{jl.className='tag reference';jl.textContent='SYNTHETIC APPLICATION EXPORT';jn.textContent='Made-up customers. The credits were written by the test application from what it meant to credit, not from the ledger.';credits='made-up customers';}
  $('context').textContent=deposits+' · '+credits+' · runs only in this tab';
}

// ---------- the two results ----------
function renderResults(){
  const r=state.result,bal=$('balance-check'),lib=$('status');
  if(state.stale||!r){
    checkBox(bal,{title:'Balance check',icon:'…',cls:'stale',headline:'Not checked yet',detail:'Press Check.'});
    checkBox(lib,{title:"Libra's deposit check",icon:'…',cls:'stale',headline:'Not checked yet',word:'NOT CHECKED',detail:'The inputs changed. Press Check.'});
    return;
  }
  if(!r.balances)checkBox(bal,{title:'Balance check',icon:'–',cls:'neutral',headline:'Not available',detail:'No balances without usable data.'});
  else{
    const n=Object.keys(r.balances).length,off=Object.entries(r.balances).filter(([,b])=>b.difference!==0n);
    const unrouted=r.totals?.unrouted?' Deposits with no known customer ('+xlm(r.totals.unrouted)+') are in no balance.':'';
    if(!off.length)checkBox(bal,{title:'Balance check',icon:'✓',cls:'match',headline:'Passes',detail:'All '+plural(n,'customer total','customer totals')+' as expected.'+unrouted});
    else checkBox(bal,{title:'Balance check',icon:'✗',cls:'mismatch',headline:'Fails',detail:off.map(([c,b])=>c+' off by '+signed(b.difference)).join(', ')+'.'+unrouted});
  }
  const title="Libra's deposit check";
  if(r.status==='MATCH')return checkBox(lib,{title,icon:'✓',cls:'match',headline:'Passes',word:'MATCH',detail:'Every deposit has a known customer and was credited once, to that customer, with the exact amount.'});
  if(r.status==='INCONCLUSIVE')return checkBox(lib,{title,icon:'?',cls:'inconclusive',headline:"Can't tell",word:'INCONCLUSIVE',detail:r.reason+' Re-scan a range that RPC still holds, or import a complete scan.'});
  if(r.status==='INVALID EXPORT')return checkBox(lib,{title,icon:'!',cls:'invalid',headline:"File can't be used",word:'INVALID EXPORT',detail:r.reason+' Fix the file and import it again, or press Restore.'});
  const c=counts(r);
  const head=c.wrong?plural(c.wrong,'wrong credit','wrong credits'):c.missing?plural(c.missing,'deposit not credited','deposits not credited'):plural(c.noCustomer,'deposit with no known customer','deposits with no known customer');
  const extra=h('p',{class:'counts',id:'counts'},
    h('span',{},'Wrong credits: ',h('strong',{},String(c.wrong))),
    h('span',{},'No known customer: ',h('strong',{},String(c.noCustomer))),
    c.missing?h('span',{},'Not credited: ',h('strong',{},String(c.missing))):null);
  const rows=r.findings.filter(f=>!DEPOSIT_KINDS.has(f.kind));
  checkBox(lib,{title,icon:'✗',cls:'mismatch',headline:head,word:'MISMATCH',extra,
    detail:[rows.length?rowsByTitle(rows):'',zeroBalances(r.balances)?'Every customer balance still matches.':''].filter(Boolean).join(' ')});
}

// ---------- details ----------
function findingCard(f){
  const isRow=!DEPOSIT_KINDS.has(f.kind);
  return h('article',{class:'card bad','aria-label':(isRow?'Credit row '+f.row:'Deposit')+': '+f.title},
    h('h3',{},isRow?'Row '+f.row:'Deposit',h('span',{class:'verdict'},'✗ '+f.title)),
    kv([
      ['Should be',f.kind==='ambiguous-posting'?'Unknown until the credit names one event ID':f.expectedCustomer?f.expectedCustomer+', '+xlm(f.expectedUnits):'No known customer'+(NO_CUSTOMER_WHY[f.kind]?' ('+NO_CUSTOMER_WHY[f.kind]+')':'')+(f.expectedUnits!=null?', '+xlm(f.expectedUnits):'')],
      ['Credited to',f.observedCustomer?f.observedCustomer+', '+xlm(f.observedUnits)+(f.postedRows?.length?' (row '+f.postedRows.join(', ')+')':''):'Nobody'],
      f.routingId!=null||f.routingKind?['Routing',showRouting(f.routingType,f.routingId)+(f.routingKind?' · '+f.routingKind:'')]:null,
      ['Transaction',ident(f.hash,'transaction hash',{tx:true})],
      f.eventId?['Event ID',h('span',{},ident(f.eventId,'event ID'),f.ledger?' ledger '+f.ledger:'')]:null,
      f.candidates?['Event IDs in this transaction',h('span',{class:'idlist'},f.candidates.map(c=>fullId(c,'event ID')))]:null
    ]));
}
function renderFindings(){
  const box=$('findings'),r=state.stale?null:state.result;
  box.replaceChildren();
  if(!r?.findings)return box.append(h('p',{class:'note'},state.stale?'Not checked yet.':'Nothing can be listed without verified deposits and usable files.'));
  if(!r.findings.length)return box.append(h('p',{class:'note'},'Nothing. Every deposit and every credit is correct.'));
  const c=counts(r);
  box.append(h('p',{class:'note'},plural(c.wrong,'wrong credit','wrong credits')+' · '+plural(c.noCustomer,'deposit','deposits')+' with no known customer'+(c.missing?' · '+plural(c.missing,'deposit','deposits')+' not credited':'')),
    ...r.findings.map(findingCard));
}
function table(id,head,rows){
  $(id).replaceChildren(h('thead',{},h('tr',{},head.map(x=>h('th',{scope:'col'},x)))),h('tbody',{},rows.map(r=>h('tr',{},r.map(c=>h('td',{},c))))));
}
const okUnits=u=>/^[1-9]\d{0,37}$/.test(String(u));
function renderTables(){
  const r=state.stale?null:state.result;
  table('balances',['Customer','Expected','Credited','Difference'],r?.balances?Object.entries(r.balances).map(([c,b])=>[c,xlm(b.expected),xlm(b.posted),h('strong',{},signed(b.difference))]):[]);
  const sum=$('summary');sum.replaceChildren();
  if(r?.totals){
    const t=r.totals;
    sum.append(
      h('div',{},h('dt',{},'Rows'),h('dd',{},h('span',{class:'big'},r.rows.filter(x=>x.status==='MATCHED').length+' of '+r.rows.length+' correct'))),
      h('div',{},h('dt',{},'Received'),h('dd',{},h('span',{class:'big'},xlm(t.received)),plural(r.scope.events,'deposit','deposits')+' in '+plural(r.scope.transactions,'transaction','transactions'))),
      h('div',{},h('dt',{},'Known customer / none'),h('dd',{},h('span',{class:'big'},xlm(t.routed)),'No known customer: '+xlm(t.unrouted))),
      h('div',{},h('dt',{},'Credited'),h('dd',{},h('span',{class:'big'},xlm(t.posted)),'Credited minus received: '+signed(t.difference))));
  }
  table('deposits',['Event ID','Transaction','Routing','Customer','Amount','Credited in row'],
    r?.deposits?r.deposits.map(d=>[
      h('div',{},fullId(d.eventId,'event ID'),h('div',{class:'note'},'ledger '+d.ledger)),
      shortId(d.hash,'transaction hash',{tx:true}),
      h('span',{class:'wrap-any'},showRouting(d.routingType,d.routingId)+' · '+d.routingKind),
      d.expectedCustomer??h('span',{class:'flag'},'No known customer ('+(NO_CUSTOMER_WHY[d.routing]??d.routing.replaceAll('-',' '))+')'),
      h('span',{class:'nowrap'},xlm(d.amount)),
      d.postedRows.join(', ')||'—']):[]);
  const customers=[...new Set((state.routes?.routes??[]).map(x=>x.customer))].sort();
  table('journal',['Row','Customer','Amount','Transaction','Event ID','Status'],
    (Array.isArray(state.journal)?state.journal:[]).map((row,i)=>{
      const st=r?.rows?.[i];
      const sel=h('select',{'aria-label':'Customer for credit row '+(i+1),onchange:e=>{state.journal[i].customer=e.target.value;markEdited(i);}},
        [...new Set([...customers,row.customer])].map(c=>h('option',{value:c,selected:c===row.customer},c)));
      return [String(i+1),sel,h('span',{class:'nowrap'},okUnits(row.units)?xlm(row.units):String(row.units)),shortId(String(row.hash),'transaction hash'),row.eventId?fullId(row.eventId,'event ID'):'—',
        st?(st.status==='MATCHED'?'✓ correct':h('span',{class:'flag'},'✗ '+(st.problems[0]??st.status).replaceAll('-',' '))):'not checked'];
    }));
  const scope=$('scope');scope.replaceChildren();
  if(r?.scope){
    const s=r.scope,pair=(k,v)=>[h('dt',{},k),h('dd',{},v)];
    scope.append(...pair('Receiving address',ident(s.receiving,'receiving address')),
      ...pair('Ledger range',s.fromLedger+'–'+s.toLedger+' (RPC held ledgers from '+s.retainedFrom+', latest '+s.latestLedger+')'),
      ...pair('Coverage',plural(s.pages,'RPC page','RPC pages')+' read in sequence, ending past ledger '+s.toLedger),
      ...pair('Signed transactions',s.transactions+' checked: hash recomputed, sender signature verified, and destination, routing ID and amount agree with each event'));
  }
}

// ---------- next step: highlight only the next useful button ----------
function renderNext(){
  const r=state.result,original=state.journalSource==='reference'&&state.evidenceSource==='sample'&&!state.edited.size;
  $('next-demo').hidden=true;
  if(state.stale)return setNext('Step 2 of 3 · Check the edited credits.','btn-compare',STEP_BUTTONS);
  if(original){
    if(state.done){
      $('next-demo').hidden=false;
      return setNext('Done. Libra found wrong credits that the balance check missed. Next: check your own deposits, or choose another recorded run under "Where the data comes from".',null,STEP_BUTTONS);
    }
    return setNext('Step 1 of 3 · Swap the customers on two equal deposits in a local copy, as a faulty release might.','btn-swap',STEP_BUTTONS);
  }
  if(state.journalSource==='imported')return setNext('Your files were checked. Press Restore to go back to the recorded run.','btn-restore',STEP_BUTTONS);
  if(r?.status==='MISMATCH'&&counts(r).wrong&&zeroBalances(r.balances))
    return setNext('Step 3 of 3 · Libra found the wrong credits; the balance check did not. Press Restore.','btn-restore',STEP_BUTTONS);
  return setNext('Step 3 of 3 · Press Restore to go back to the original credits.','btn-restore',STEP_BUTTONS);
}

// ---------- actions ----------
function renderAll(){renderSources();renderNext();renderResults();renderFindings();renderTables();}
function markEdited(i){state.edited.add(i+1);state.stale=true;renderAll();}
function compare(){
  state.result=checkWallet({scan:state.scan,envelopes:state.envelopes,routes:state.routes,journal:state.journal});
  state.stale=false;
  if(state.journalSource!=='reference'||state.evidenceSource!=='sample'||state.edited.size)state.sawEditCheck=true;
  window.__libraWallet={status:state.result.status,result:serialize(state.result,0)};
  renderAll();announce('Result: '+state.result.status+(state.result.findings?', '+plural(state.result.findings.length,'finding','findings'):''));
}
function restore(user){
  if(user&&state.sawEditCheck)state.done=true;
  state.sawEditCheck=false;
  const s=sample();
  Object.assign(state,{scan:clone(s.scan),envelopes:clone(s.envelopes),routes:clone(s.routes),journal:clone(s.journal),
    evidenceSource:'sample',journalSource:'reference',importNames:[]});
  state.edited.clear();compare();
}
function swap(){
  // Two equal deposits credited to different customers. Prefer a pair inside one multi-deposit transaction
  // (told apart only by event ID); otherwise the first equal pair.
  const j=state.journal;
  if(!Array.isArray(j))return;
  const all=j.flatMap((r,a)=>j.slice(a+1).map((s,n)=>[a,a+1+n])).filter(([a,b])=>j[a].units===j[b].units&&j[a].customer!==j[b].customer);
  const pair=all.find(([a,b])=>j[a].eventId&&j[a].hash===j[b].hash)??all[0];
  if(!pair)return announce('No two equal deposits are credited to different customers here.');
  const [a,b]=pair;[j[a].customer,j[b].customer]=[j[b].customer,j[a].customer];
  state.edited.add(a+1);state.edited.add(b+1);state.stale=true;renderAll();
  announce('Swapped the customers on rows '+(a+1)+' and '+(b+1)+' in the local copy. Next: press Check.');
}
function kind(x){
  if(x&&typeof x==='object'&&!Array.isArray(x)){
    if(x.format==='libra-wallet-scan/1')return 'scan';
    if(Array.isArray(x.transactions))return 'envelopes';
    if(Array.isArray(x.routes))return 'routes';
  }
  if(Array.isArray(x))return 'journal';
  return null;
}
async function importFiles(files){
  if(!files.length)return;
  const fail=reason=>{state.result={status:'INVALID EXPORT',reason};state.stale=false;state.journalSource='imported';renderAll();$('result').focus();};
  const names=[];
  const next={};
  for(const f of files){
    if(f.size>WALLET_LIMITS.maxFileBytes)return fail(f.name+' is '+f.size+' bytes; the limit is '+WALLET_LIMITS.maxFileBytes+'.');
    let x;try{x=JSON.parse(await f.text());}catch{return fail(f.name+' is not valid JSON.');}
    const k=kind(x);
    if(!k)return fail(f.name+' is not a scan, envelopes, route map or credits file.');
    if(next[k])return fail('Two files of the same kind ('+k+') were selected.');
    next[k]=x;names.push(f.name+' ('+k+')');
  }
  Object.assign(state,next);
  if(next.scan||next.envelopes)state.evidenceSource='imported';
  state.journalSource='imported';state.importNames=names;state.edited.clear();
  compare();$('result').focus();
}

function init(){
  const sel=$('sample-select');
  SAMPLES.forEach((s,i)=>sel.append(h('option',{value:i},s.meta.title)));
  // Deep link: wallet.html#proof, #text, ... opens that sample directly.
  const want=SAMPLES.findIndex(s=>'#'+s.meta.id===location.hash);
  if(want>=0){state.sample=want;sel.value=String(want);}
  sel.addEventListener('change',()=>{state.sample=Number(sel.value);state.done=false;state.sawEditCheck=false;restore(false);});
  $('btn-compare').addEventListener('click',compare);
  $('btn-swap').addEventListener('click',swap);
  $('btn-restore').addEventListener('click',()=>restore(true));
  $('btn-import').addEventListener('click',()=>$('file-input').click());
  $('file-input').addEventListener('change',e=>{importFiles([...e.target.files]);e.target.value='';});
  $('btn-export').addEventListener('click',()=>download('wallet-working-journal.json',state.journal));
  $('next-demo').querySelector('a').addEventListener('click',e=>{e.preventDefault();const t=$('how-h');t.scrollIntoView();t.focus();});
  restore(false);
}
init();
