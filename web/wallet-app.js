// Libra "Check your own deposits" page. Two kinds of deposits, each checked by its own shared checker:
// - wallet scans (wallet.mjs): any number of customers, W/M addresses, numeric and text memos;
// - the first page's two-customer runs (check.mjs): run 3, the fresh run, runs 1 and 2.
// The run selector, file import, export and row editing for both live here. The first page keeps only the live demo.
// Network: only "Find deposits", which sends the pasted address to Stellar testnet RPC and Horizon through reader.mjs
// (the same reader as scan.mjs). The address is not put in the page address or stored. Imported files never leave the tab.
import {serialize,check,parseJournalText,LIMITS} from '../src/check.mjs';
import {checkWallet,showRouting,WALLET_LIMITS,deposits} from '../src/wallet.mjs';
import {readScan,searchRange,receivingAddress,problemKind,READ_LIMITS} from '../src/reader.mjs';
import SAMPLES from './generated/wallets.js';
import RUNS from './generated/runs.js';
import {$,h,clone,announce,xlm,signed,stroops,ident,shortId,fullId,kv,download,setNext,checkBox,plural,rowsByTitle,SAY} from './ui.js';

// Every choice in the selector: wallet scans first, then the two-customer runs.
const RUN_PREFIX={fresh:'Fresh · ',replay:'Recorded · '};
const RUN_LABEL={replay:'Recorded testnet replay',fresh:'Fresh testnet run'};
const SOURCES=[...SAMPLES.map((s,i)=>({mode:'wallet',i,id:s.meta.id,title:s.meta.title})),
 ...RUNS.filter(r=>r.meta.kind!=='live').map((r,i)=>({mode:'run',i,id:r.meta.dir,title:RUN_PREFIX[r.meta.kind]+r.meta.title}))];
const state={src:0,found:null,scan:null,envelopes:null,routes:null,journal:null,evidenceSource:'sample',journalSource:'reference',importNames:[],edited:new Set(),result:null,stale:false,done:false,sawEditCheck:false};
const source=()=>SOURCES[state.src];
const isRun=()=>source().mode==='run';
const sample=()=>SAMPLES[source().i];
const run=()=>RUNS[source().i];
const STEP_BUTTONS=['btn-swap','btn-compare','btn-restore'];
// Wallet findings fall into three separate counts: wrong credits (journal rows), deposits with no known customer, deposits never credited.
const NO_CUSTOMER=new Set(['no-routing-id','unknown-routing-id','unsupported-routing-id']);
const DEPOSIT_KINDS=new Set([...NO_CUSTOMER,'missing']);
const NO_CUSTOMER_WHY={'no-routing-id':'no routing ID','unknown-routing-id':'routing ID not in the route map','unsupported-routing-id':'unsupported memo type'};
const counts=r=>({wrong:r.findings.filter(f=>!DEPOSIT_KINDS.has(f.kind)).length,
  noCustomer:r.findings.filter(f=>NO_CUSTOMER.has(f.kind)).length,missing:r.findings.filter(f=>f.kind==='missing').length});
const zeroBalances=b=>b&&Object.values(b).every(x=>x.difference===0n);
const okUnits=u=>/^[1-9]\d{0,37}$/.test(String(u));

// ---------- context and sources ----------
function renderSources(){
  const ev=$('evidence-label'),en=$('evidence-note'),jl=$('journal-label'),jn=$('journal-note');
  let deposits,credits;
  if(isRun()){
    deposits=RUN_LABEL[run().meta.kind];ev.textContent=deposits;en.textContent=run().meta.plain??run().meta.note;credits='made-up customers A and B';
    $('import-note').textContent='For this run, import one credits file. It never leaves this browser.';
  }else{
    if(state.evidenceSource==='found'){const f=state.found;ev.textContent='Found on Stellar testnet';en.textContent='Read just now, '+plural(f.transactions,'signed transaction','signed transactions')+' included.';deposits='Found on Stellar testnet';}
    else if(state.evidenceSource==='imported'){ev.textContent='Imported scan';en.textContent='Your scan.json and envelopes.json, read in this tab only.';deposits='Your imported scan';}
    else{ev.textContent='Recorded testnet scan';en.textContent=sample().meta.plain??sample().meta.note;deposits='Recorded testnet scan';}
    credits='made-up customers';
    $('import-note').textContent='Each file is recognised by its contents; files you leave out stay as they are. They never leave this browser.';
  }
  if(state.journalSource==='none'){jl.textContent='No customer list or credits yet';jn.textContent='Import yours. They never leave this browser.';credits='no credits yet';}
  else if(state.journalSource==='imported'&&waiting()){
    // One of the two files is in: say which, and which one is still needed.
    jl.textContent=state.routes?'Customer list added · credits still needed':'Credits added · customer list still needed';
    jn.textContent=state.importNames.join(', ')+' · read in this tab only; never sent anywhere. Import your '+missing()+' next.';credits='your imported files';
  }
  else if(state.journalSource==='imported'){jl.textContent='Imported local file';jn.textContent=state.importNames.join(', ')+' · read in this tab only; never sent anywhere.'+(state.edited.size?' Edited after import: row '+[...state.edited].sort((a,b)=>a-b).join(', ')+'.':'');credits='your imported files';}
  else if(state.edited.size){jl.textContent='Local edited copy';jn.textContent='A deliberately edited copy of the made-up '+(isRun()?'reference':'application')+' credits. Edited row'+(state.edited.size>1?'s':'')+': '+[...state.edited].sort((a,b)=>a-b).join(', ')+'.';credits+=', edited copy';}
  else if(isRun()){jl.textContent='Made-up reference credits';jn.textContent='Made-up customers A and B, credited from the testnet transactions by journal.py. Unedited.';}
  else{jl.textContent='Made-up application credits';jn.textContent='Made-up customers. The credits were written by the test application from what it meant to credit, not from the ledger.';}
  $('context').textContent=deposits+' · '+credits+' · runs only in this tab';
  $('starter').hidden=!(state.evidenceSource==='found'&&state.found.ids.length);
  $('btn-export').disabled=!Array.isArray(state.journal);
  $('journal-edit-note').textContent=isRun()?'You can change a credited customer or amount here, then press Check.':'You can change a credited customer here, then press Check.';
  $('deposits-note').textContent=isRun()?'Read from the saved testnet events and their signed transactions, so this works even if the explorer is down.'
    :'One row per transfer on the ledger, matched to its signed transaction by event ID. Copy buttons copy the full ID.';
}

// ---------- the two results ----------
function renderResults(){
  const r=state.result,bal=$('balance-check'),lib=$('status');
  if(waiting()){
    checkBox(bal,{title:'Balances',icon:'…',cls:'stale',headline:'Not checked yet',detail:'Needs your credits.'});
    checkBox(lib,{title:'Customers',icon:'…',cls:'stale',headline:'Not checked yet',word:'NOT CHECKED',detail:'Add your '+missing()+'.'});
    return;
  }
  if(state.stale||!r){
    checkBox(bal,{title:'Balances',icon:'…',cls:'stale',headline:'Not checked yet',detail:'Press Check.'});
    checkBox(lib,{title:'Customers',icon:'…',cls:'stale',headline:'Not checked yet',word:'NOT CHECKED',detail:'The inputs changed. Press Check.'});
    return;
  }
  if(!r.balances)checkBox(bal,{title:'Balances',icon:'–',cls:'neutral',headline:'Not available',detail:'No balances without usable data.'});
  else if(isRun()){
    if(zeroBalances(r.balances))checkBox(bal,{title:'Balances',icon:'✓',cls:'match',headline:'All add up',detail:'A '+xlm(r.balances.A.posted)+', B '+xlm(r.balances.B.posted)+', total '+xlm(r.balances.pool.posted)+'.'});
    else checkBox(bal,{title:'Balances',icon:'✗',cls:'mismatch',headline:'Off',
      detail:Object.entries({A:'A',B:'B',pool:'Total'}).filter(([k])=>r.balances[k].difference!==0n).map(([k,l])=>l+' off by '+signed(r.balances[k].difference)).join(', ')+'.'});
  }else{
    const n=Object.keys(r.balances).length,off=Object.entries(r.balances).filter(([,b])=>b.difference!==0n);
    const unrouted=r.totals?.unrouted?' Deposits with no known customer ('+xlm(r.totals.unrouted)+') are in no balance.':'';
    if(!off.length)checkBox(bal,{title:'Balances',icon:'✓',cls:'match',headline:'All add up',detail:'All '+plural(n,'customer total','customer totals')+' as expected.'+unrouted});
    else checkBox(bal,{title:'Balances',icon:'✗',cls:'mismatch',headline:'Off',detail:off.map(([c,b])=>c+' off by '+signed(b.difference)).join(', ')+'.'+unrouted});
  }
  const title='Customers';
  if(r.status==='MATCH')return checkBox(lib,{title,icon:'✓',cls:'match',headline:'All correct',word:'MATCH',
    detail:isRun()?'Each deposit was credited once, to the right customer, with the exact amount.':'Every deposit has a known customer and was credited once, to that customer, with the exact amount.'});
  if(r.status==='INCONCLUSIVE')return checkBox(lib,{title,icon:'?',cls:'inconclusive',headline:"Can't tell",word:'INCONCLUSIVE',detail:r.reason+(isRun()?' Re-read the run evidence or use a run with complete history.':' Re-scan a range that RPC still holds, or import a complete scan.')});
  if(r.status==='INVALID EXPORT')return checkBox(lib,{title,icon:'!',cls:'invalid',headline:"File can't be used",word:'INVALID EXPORT',detail:r.reason+' Fix the file and import it again, or press Restore.'});
  if(isRun()){
    const wrong=r.findings.filter(f=>f.row).length,missing=r.findings.filter(f=>!f.row).length;
    const head=[wrong?plural(wrong,'wrong credit','wrong credits'):null,missing?plural(missing,'deposit not credited','deposits not credited'):null].filter(Boolean).join(' · ');
    return checkBox(lib,{title,icon:'✗',cls:'mismatch',headline:head,word:'MISMATCH',
      detail:[rowsByTitle(r.findings.filter(f=>f.row)),missing?plural(missing,'confirmed deposit has','confirmed deposits have')+' no credit.':'',zeroBalances(r.balances)?'Every customer balance still matches.':''].filter(Boolean).join(' ')});
  }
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
function table(id,head,rows){
  $(id).replaceChildren(h('thead',{},h('tr',{},head.map(x=>h('th',{scope:'col'},x)))),h('tbody',{},rows.map(r=>h('tr',{},r.map(c=>h('td',{},c))))));
}
function walletFinding(f){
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
function runFinding(f){
  const row=f.row?state.journal[f.row-1]:null;
  return h('article',{class:'card bad','aria-label':(f.row?'Credit row '+f.row:'Deposit with no credit')+': '+f.title},
    h('h3',{},f.row?'Row '+f.row:'No row',h('span',{class:'verdict'},'✗ '+f.title)),
    kv([
      ['Should be',f.expectedCustomer?'Customer '+f.expectedCustomer+', '+xlm(f.expectedUnits)+' ('+stroops(f.expectedUnits)+')':h('span',{class:'flag'},'No confirmed deposit has this transaction hash')],
      ['Credited to',row?'Customer '+row.customer+', '+(okUnits(row.units)?xlm(row.units)+' ('+stroops(row.units)+')':row.units):'Nobody'],
      f.routingId?['Routing ID',ident(f.routingId,'routing ID for '+(f.row?'row '+f.row:'the deposit with no credit'))]:null,
      ['Transaction',ident(f.hash,'transaction hash for '+(f.row?'row '+f.row:'the deposit with no credit'),{tx:true})],
      f.eventId?['Event ID',h('span',{},ident(f.eventId,'event ID for '+(f.row?'row '+f.row:'the deposit with no credit')),' ledger '+f.ledger)]:null
    ]));
}
function renderFindings(){
  const box=$('findings'),r=state.stale?null:state.result;
  box.replaceChildren();
  if(!r?.findings)return box.append(h('p',{class:'note'},state.stale||waiting()?'Not checked yet.':'Nothing can be listed without verified deposits and usable files.'));
  if(!r.findings.length)return box.append(h('p',{class:'note'},'Nothing. Every deposit and every credit is correct.'));
  if(isRun())return box.append(...r.findings.map(runFinding));
  const c=counts(r);
  box.append(h('p',{class:'note'},plural(c.wrong,'wrong credit','wrong credits')+' · '+plural(c.noCustomer,'deposit','deposits')+' with no known customer'+(c.missing?' · '+plural(c.missing,'deposit','deposits')+' not credited':'')),
    ...r.findings.map(walletFinding));
}
const statusCell=st=>st?(st.status==='MATCHED'?'✓ correct':h('span',{class:'flag'},'✗ '+(st.problems[0]??st.status).replaceAll('-',' '))):'not checked';
function renderWalletTables(){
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
  const cells=d=>[
      h('div',{},fullId(d.eventId,'event ID'),h('div',{class:'note'},'ledger '+d.ledger)),
      shortId(d.hash,'transaction hash',{tx:true}),
      h('span',{class:'wrap-any'},showRouting(d.routingType,d.routingId)+' · '+d.routingKind)];
  // Deposits just found are listed at once, before any check: no customer or credit is shown until the team's
  // customer list and credits are added and checked.
  table('deposits',['Event ID','Transaction','Routing','Customer','Amount','Credited in row'],
    r?.deposits?r.deposits.map(d=>[...cells(d),
      d.expectedCustomer??h('span',{class:'flag'},'No known customer ('+(NO_CUSTOMER_WHY[d.routing]??d.routing.replaceAll('-',' '))+')'),
      h('span',{class:'nowrap'},xlm(d.amount)),
      d.postedRows.join(', ')||'—'])
    :waiting()&&state.found?state.found.list.map(d=>[...cells(d),state.routes?'Not checked yet':'Not added yet',h('span',{class:'nowrap'},xlm(d.amount)),
      Array.isArray(state.journal)?'Not checked yet':'Not added yet']):[]);
  const customers=[...new Set((state.routes?.routes??[]).map(x=>x.customer))].sort();
  table('journal',['Row','Customer','Amount','Transaction','Event ID','Status'],
    (Array.isArray(state.journal)?state.journal:[]).map((row,i)=>{
      const sel=h('select',{'aria-label':'Customer for credit row '+(i+1),onchange:e=>{state.journal[i].customer=e.target.value;markEdited(i);}},
        [...new Set([...customers,row.customer])].map(c=>h('option',{value:c,selected:c===row.customer},c)));
      return [String(i+1),sel,h('span',{class:'nowrap'},okUnits(row.units)?xlm(row.units):String(row.units)),shortId(String(row.hash),'transaction hash'),row.eventId?fullId(row.eventId,'event ID'):'—',statusCell(r?.rows?.[i])];
    }));
  const scope=$('scope');scope.replaceChildren();
  if(r?.scope){
    const s=r.scope,pair=(k,v)=>[h('dt',{},k),h('dd',{},v)];
    scope.append(...pair('Receiving address',ident(s.receiving,'receiving address')),
      ...pair('Ledger range',s.fromLedger+'–'+s.toLedger+' (RPC held ledgers from '+s.retainedFrom+', latest '+s.latestLedger+')'),
      ...pair('Coverage',plural(s.pages,'RPC page','RPC pages')+' read in sequence, ending past ledger '+s.toLedger),
      ...pair('Signed transactions',s.transactions+' checked: hash recomputed from the signed envelope, and destination, routing ID and amount agree with each event'));
    if(state.evidenceSource==='sample')scope.append(...pair('Recorded',sample().meta.note));
  }
}
function renderRunTables(){
  const r=state.stale?null:state.result,R=run(),base=check({...R,journal:R.journal});
  table('balances',['Customer','Expected','Credited','Difference'],r?.balances?Object.entries({A:'A',B:'B',pool:'Total'}).map(([k,l])=>[l,xlm(r.balances[k].expected),xlm(r.balances[k].posted),h('strong',{},signed(r.balances[k].difference))]):[]);
  const sum=$('summary');sum.replaceChildren();
  if(r?.rows)sum.append(h('div',{},h('dt',{},'Rows'),h('dd',{},h('span',{class:'big'},r.rows.filter(x=>x.status==='MATCHED').length+' of '+r.rows.length+' correct'),
    r.findings.length?plural(r.findings.length,'finding','findings'):'No findings')));
  const rowsFor=hash=>state.journal.map((x,i)=>x.hash===hash?i+1:null).filter(Boolean);
  table('deposits',['Event ID','Transaction','Routing','Customer','Amount','Credited in row'],
    (base.receipts??[]).map(d=>[
      h('div',{},fullId(d.eventId,'event ID for customer '+d.customer),h('div',{class:'note'},'ledger '+d.ledger)),
      shortId(d.hash,'transaction hash for customer '+d.customer,{tx:true}),
      h('div',{},shortId(d.w,'deposit address for customer '+d.customer,{keep:12}),h('div',{class:'note'},'routing ID '+d.routingId)),
      d.customer,h('span',{class:'nowrap'},xlm(d.units)),rowsFor(d.hash).join(', ')||'—']));
  table('journal',['Row','Customer','Amount in stroops','Transaction','Status'],
    state.journal.map((row,i)=>{
      const sel=h('select',{id:'cust-'+i,'aria-label':'Customer for credit row '+(i+1),onchange:e=>{state.journal[i].customer=e.target.value;markEdited(i);}},
        ['A','B'].map(c=>h('option',{value:c,selected:row.customer===c},'Customer '+c)));
      const inp=h('input',{type:'text',id:'units-'+i,'aria-label':'Amount in stroops for credit row '+(i+1),inputmode:'numeric',value:row.units,autocomplete:'off',spellcheck:'false',
        onchange:e=>{state.journal[i].units=e.target.value.trim();markEdited(i);}});
      return [String(i+1),sel,h('div',{},inp,h('div',{class:'note'},okUnits(row.units)?xlm(row.units):'not a whole number of stroops')),
        shortId(String(row.hash),'transaction hash for row '+(i+1),{tx:/^[0-9a-f]{64}$/.test(row.hash)}),statusCell(r?.rows?.[i])];
    }));
  const pair=(k,v)=>[h('dt',{},k),h('dd',{},v)];
  $('scope').replaceChildren(...pair('Network','Stellar testnet (passphrase verified)'),
    ...pair('Receiving contract',ident(R.input.pool,'receiving contract')),
    ...pair('Sender (throwaway)',ident(R.input.sender,'sender account')),
    ...pair('Contract set-up',ident(R.input.hashes[0],'contract set-up transaction',{tx:true})),
    ...pair('Asset contract',ident(R.evidence.token,'native asset contract')),
    ...pair('Recorded',R.meta.note));
}

// ---------- next step: highlight only the next useful button ----------
function renderNext(){
  const r=state.result,original=state.journalSource==='reference'&&state.evidenceSource==='sample'&&!state.edited.size;
  $('next-demo').hidden=true;
  if(waiting())return setNext('Add your '+missing()+' in step 2, then press Check.',null,STEP_BUTTONS);
  if(state.stale)return setNext('Press Check to check the edited credits.','btn-compare',STEP_BUTTONS);
  if(original){
    if(state.done){
      $('next-demo').hidden=false;
      return setNext('Done. Libra found wrong credits that the balance check missed. Next: check your own deposits, or choose other deposits above.',null,STEP_BUTTONS);
    }
    return setNext(isRun()?'Try it: swap the two customers in a local copy, as a faulty release might, then press Check.'
      :'Try it: swap the customers on two equal deposits in a local copy, as a faulty release might, then press Check.','btn-swap',STEP_BUTTONS);
  }
  if(state.journalSource==='imported')return setNext('Your files were checked. Press Restore to go back to the recorded deposits.','btn-restore',STEP_BUTTONS);
  const wrong=isRun()?r?.findings?.some(f=>f.row):r?.status==='MISMATCH'&&counts(r).wrong;
  if(r?.status==='MISMATCH'&&wrong&&zeroBalances(r.balances))
    return setNext('Libra found the wrong credits; the balance check did not. Press Restore.','btn-restore',STEP_BUTTONS);
  return setNext('Press Restore to go back to the original credits.','btn-restore',STEP_BUTTONS);
}

// Long tables and file formats sit in closed sections; open the one holding el, then move focus there.
function reveal(el){const d=el.closest('details');if(d)d.open=true;el.scrollIntoView();el.focus();}

// ---------- actions ----------
function renderAll(){renderSources();renderNext();renderResults();renderFindings();(isRun()?renderRunTables:renderWalletTables)();}
function markEdited(i){state.edited.add(i+1);state.stale=true;renderAll();}
function compare(){
  // Only one of the two files is in: show what was added at once, and check nothing yet.
  if(waiting()){renderAll();return announce('Add your '+missing()+' in step 2 first.');}
  if(isRun()){
    state.result=check({...run(),journal:state.journal});
    window.__libra={status:state.result.status,result:serialize(state.result,0),source:state.journalSource};
  }else{
    state.result=checkWallet({scan:state.scan,envelopes:state.envelopes,routes:state.routes,journal:state.journal});
    window.__libraWallet={status:state.result.status,result:serialize(state.result,0)};
  }
  state.stale=false;
  if(state.journalSource!=='reference'||state.evidenceSource!=='sample'||state.edited.size)state.sawEditCheck=true;
  renderAll();announce('Result: '+SAY[state.result.status]+(state.result.findings?', '+plural(state.result.findings.length,'finding','findings'):''));
}
function restore(user){
  stopSearch();forgetFound();
  if(user&&state.sawEditCheck)state.done=true;
  state.sawEditCheck=false;
  if(isRun())Object.assign(state,{scan:null,envelopes:null,routes:null,journal:clone(run().journal)});
  else{const s=sample();Object.assign(state,{scan:clone(s.scan),envelopes:clone(s.envelopes),routes:clone(s.routes),journal:clone(s.journal)});}
  Object.assign(state,{evidenceSource:'sample',journalSource:'reference',importNames:[]});
  state.edited.clear();compare();
}
function swap(){
  const j=state.journal;
  if(!Array.isArray(j))return;
  if(isRun()){
    j.forEach((row,i)=>{if(row.customer==='A'||row.customer==='B'){row.customer=row.customer==='A'?'B':'A';state.edited.add(i+1);}});
    state.stale=true;renderAll();return announce('Customers swapped in the local copy. Next: press Check.');
  }
  // Two equal deposits credited to different customers. Prefer a pair inside one multi-deposit transaction
  // (told apart only by event ID); otherwise the first equal pair.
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
    if(x.format==='libra-customers-and-credits/1')return 'both';
    if(Array.isArray(x.routes))return 'routes';
  }
  if(Array.isArray(x))return 'journal';
  return null;
}
function choose(i){if(Number.isNaN(i))return;state.src=i;$('sample-select').value=String(i);state.done=false;state.sawEditCheck=false;restore(false);}
async function importFiles(files){
  if(!files.length)return;
  stopSearch();
  const fail=(reason,names=files.map(f=>f.name))=>{
    if(isRun())state.journal=[];
    Object.assign(state,{result:{status:'INVALID EXPORT',reason},stale:false,journalSource:'imported',importNames:names,sawEditCheck:true});
    state.edited.clear();renderAll();$('result').focus();
  };
  const read=[];
  for(const f of files){
    if(f.size>WALLET_LIMITS.maxFileBytes)return fail(f.name+' is '+f.size+' bytes; the limit is '+WALLET_LIMITS.maxFileBytes+'.');
    const text=await f.text().catch(()=>null);
    if(text==null)return fail(f.name+' could not be read.');
    let x=null;try{x=JSON.parse(text);}catch{}
    read.push({f,text,x,k:kind(x)});
  }
  // A two-customer run takes one credits file, checked by check.mjs exactly as `node tools/trial.mjs` does.
  if(isRun()&&read.length===1&&!['scan','envelopes','routes','both'].includes(read[0].k)){
    const {f,text}=read[0];
    if(f.size>LIMITS.maxFileBytes)return fail('The file is '+f.size+' bytes; the limit is '+LIMITS.maxFileBytes+' bytes.',[f.name]);
    const p=parseJournalText(text);
    if(!p.ok)return fail(p.reason,[f.name]);
    const r=check({...run(),journal:p.journal});
    if(r.status==='INVALID EXPORT')return fail(r.reason,[f.name]);
    Object.assign(state,{journal:p.journal,journalSource:'imported',importNames:[f.name]});state.edited.clear();
    compare();return $('result').focus();
  }
  if(isRun())choose(0); // wallet files: switch to the wallet check first
  const next={},names=[];
  for(const {f,x,k} of read){
    if(f.size>WALLET_LIMITS.maxFileBytes)return fail(f.name+' is '+f.size+' bytes; the limit is '+WALLET_LIMITS.maxFileBytes+'.');
    if(x===null)return fail(f.name+' is not valid JSON.');
    if(!k)return fail(f.name+' is not a scan, envelopes, route map or credits file.');
    // The first page's download: one file holding a run's customer list (route map) and its credits.
    const parts=k==='both'?{routes:{receiving:x.receiving,routes:x.routes},journal:x.credits}:{[k]:x};
    if(Object.keys(parts).some(p=>next[p]))return fail('Two files of the same kind ('+Object.keys(parts).filter(p=>next[p]).join(', ')+') were selected.');
    Object.assign(next,parts);names.push(f.name+' ('+(k==='both'?'customer list and credits':k)+')');
  }
  Object.assign(state,next);
  if(next.scan||next.envelopes){state.evidenceSource='imported';forgetFound();}
  state.journalSource='imported';state.importNames=names;state.edited.clear();
  compare();$('result').focus();
}
// ---------- "Find deposits": read the pasted address's deposits from Stellar testnet ----------
// Each search has a number; only the newest one may change the page, so a slow or failed older search never shows.
let searchSeq=0;
const WHEN={day:'in the last 24 hours',six:'in the last 6 days'};
// One plain message per problem; see problemKind in reader.mjs for which problem is which.
const PROBLEM={unreachable:'Stellar testnet did not answer. Try again in a minute.',
  incomplete:'Libra could not confirm that it read every deposit. Try again in a minute.',
  disagree:'Stellar’s answers did not agree with each other, so Libra cannot use them. Try again in a minute.',
  unsupported:'One of these deposits is a kind Libra cannot check yet, so Libra cannot use this search.',
  old:'Stellar testnet no longer keeps the oldest part of that time. Try the last 24 hours.',
  busy:'Stellar testnet was too busy to read that much. Try again in a minute, or try the last 24 hours.'};
const problemSays=message=>PROBLEM[problemKind(message)];
const waiting=()=>state.evidenceSource==='found'&&(!state.routes||!Array.isArray(state.journal));
// What is still needed before found deposits can be checked.
const missing=()=>!state.routes&&!Array.isArray(state.journal)?'customer list and credits':state.routes?'credits':'customer list';
function stopSearch(){if(/^Searching/.test($('find-status').textContent))$('find-status').textContent='Search stopped.';searchSeq++;}
function forgetFound(){state.found=null;$('found-option')?.remove();$('find-status').textContent='';}
const shortAddr=a=>a.slice(0,6)+'…'+a.slice(-6);
async function findDeposits(){
  const seq=++searchSeq,mine=()=>seq===searchSeq,say=t=>{if(mine())$('find-status').textContent=t;};
  const span=$('range-six').checked?'six':'day';
  let when=WHEN[span];
  const a=receivingAddress($('address').value);
  if(!a.ok)return say(a.kind==='secret'?'That is a secret key. Never share it. Libra needs only your public address.':'That is not a Stellar address. Paste one that starts with G, C, M or W.');
  say('Searching '+when+'…'+(span==='six'?' This can take a few minutes.':''));
  let range,res;
  try{range=await searchRange(span);res=await readScan({address:a.address,from:range.fromLedger,to:range.toLedger});}
  catch(e){return say(PROBLEM[e?.kind]&&e.kind!=='incomplete'?PROBLEM[e.kind]:problemSays(e?.message));}
  if(!mine())return;
  // RPC no longer keeps the whole span: say how much was searched.
  const older=range.partial?' Stellar testnet no longer keeps all of the last 6 days.':'';
  if(range.partial)when='in the last '+range.partial.hours+' hours';
  if(res.problem)return say(res.problem.kind==='too-many'?'More than '+READ_LIMITS.maxDeposits+' deposits '+when+'. Libra stops there. '+(span==='six'?'Try the last 24 hours, or scan':'Scan')+' a shorter range with scan.mjs.'
    :res.problem.kind==='unreachable'||res.problem.kind==='busy'?PROBLEM[res.problem.kind]:problemSays(res.problem.message));
  if(!res.scan.events.length)return say('No deposits to this address '+when+'.'+older);
  let found;
  try{found=deposits(res.scan,res.envelopes);}catch(e){return say(problemSays(e?.message));}
  const ids=new Map();
  for(const d of found)if(d.routingType==='id'||d.routingType==='text')ids.set(d.routingType+':'+d.routingId,d.routingType==='id'?{routingId:d.routingId,customer:''}:{memoText:d.routingId,customer:''});
  // The sample's customers, credits and result are cleared: nothing is checked until the team adds its own.
  if(isRun())state.src=SOURCES.findIndex(x=>x.mode==='wallet');
  Object.assign(state,{found:{address:a.address,count:found.length,transactions:new Set(found.map(d=>d.hash)).size,ids:[...ids.values()],when,list:found},
    scan:res.scan,envelopes:res.envelopes,routes:null,journal:null,result:null,stale:false,
    evidenceSource:'found',journalSource:'none',importNames:[],done:false,sawEditCheck:false});
  state.edited.clear();
  const sel=$('sample-select');
  if(!$('found-option'))sel.prepend(h('option',{id:'found-option',value:'found'},'Your deposits · found on Stellar testnet'));
  sel.value='found';
  say(plural(found.length,'deposit','deposits')+' found '+when+', to '+shortAddr(a.address)+(a.pasted==='M'?', the account inside the address you pasted.':a.pasted==='W'?', the contract inside the address you pasted.':'.')+older);
  // For tests and diagnosis: public chain data only.
  window.__libraFound={address:a.address,fromLedger:range.fromLedger,toLedger:range.toLedger,count:found.length,scan:res.scan,envelopes:res.envelopes};
  renderAll();
  $('deposits-sec').open=true; // show what was found straight away
}
function starterList(){download('starter-customer-list.json',{receiving:state.found.address,routes:state.found.ids});}

function exportCopy(){
  if(isRun()){
    const name=run().meta.dir+'-working-copy.json';download(name,state.journal);
    announce('Copy exported. Check it with node tools/trial.mjs '+run().meta.dir+' '+name+' --text');
  }else download('wallet-working-journal.json',state.journal);
}

function init(){
  const sel=$('sample-select');
  const group=(label,mode)=>h('optgroup',{label},SOURCES.map((s,i)=>s.mode===mode?h('option',{value:i},s.title):null));
  sel.append(group('Wallet scans · any number of customers','wallet'),group('The demo’s two-customer runs','run'));
  // Deep link: wallet.html#proof, #text, #run3, ... opens that choice directly.
  const want=SOURCES.findIndex(s=>'#'+s.id===location.hash);
  if(want>=0)state.src=want;
  sel.value=String(state.src);
  sel.addEventListener('change',()=>{if(sel.value!=='found')choose(Number(sel.value));});
  $('btn-find').addEventListener('click',findDeposits);
  $('address').addEventListener('keydown',e=>{if(e.key==='Enter')findDeposits();});
  $('btn-starter').addEventListener('click',starterList);
  $('btn-compare').addEventListener('click',compare);
  $('btn-swap').addEventListener('click',swap);
  $('btn-restore').addEventListener('click',()=>restore(true));
  $('btn-import').addEventListener('click',()=>$('file-input').click());
  $('btn-import-scan').addEventListener('click',()=>$('file-input').click());
  $('file-input').addEventListener('change',e=>{importFiles([...e.target.files]);e.target.value='';});
  $('btn-export').addEventListener('click',exportCopy);
  for(const a of [$('next-demo').querySelector('a'),$('scan-help').querySelector('a')])a.addEventListener('click',e=>{e.preventDefault();reveal($('how-h'));});
  // A link or address naming something inside a closed section opens that section first.
  const fromHash=()=>{let t=null;try{t=location.hash.length>1&&document.getElementById(decodeURIComponent(location.hash.slice(1)));}catch{}if(t&&t.closest('details'))reveal(t);};
  addEventListener('hashchange',fromHash);fromHash();
  restore(false);
}
init();
