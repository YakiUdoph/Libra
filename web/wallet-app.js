// Libra wallet page. Runs the shared wallet.mjs locally against embedded or imported evidence. No network.
import {serialize} from '../check.mjs';
import {checkWallet,showRouting,WALLET_LIMITS} from '../wallet.mjs';
import SAMPLES from './generated/wallets.js';
import {$,h,clone,announce,xlm,signed,ident,kv,download} from './ui.js';

const state={sample:0,scan:null,envelopes:null,routes:null,journal:null,evidenceSource:'sample',journalSource:'reference',importNames:[],edited:new Set(),result:null,stale:false};
const sample=()=>SAMPLES[state.sample];
const DEPOSIT_KINDS=new Set(['no-routing-id','unknown-routing-id','unsupported-routing-id','missing']);

// ---------- sources ----------
function renderSources(){
  const ev=$('evidence-label'),en=$('evidence-note'),jl=$('journal-label'),jn=$('journal-note');
  if(state.evidenceSource==='imported'){ev.className='tag imported';ev.textContent='IMPORTED SCAN';en.textContent='Your scan.json and envelopes.json, read in this tab only.';}
  else{ev.className='tag fresh';ev.textContent='RECORDED TESTNET SCAN';en.textContent=sample().meta.note;}
  if(state.journalSource==='imported'){jl.className='tag imported';jl.textContent='IMPORTED LOCAL FILE';jn.textContent=state.importNames.join(', ')+' · read in this tab only, never uploaded.';}
  else if(state.edited.size){jl.className='tag edited';jl.textContent='LOCAL EDITED COPY';jn.textContent='Deliberately edited copy of the synthetic application export. Edited rows: '+[...state.edited].sort((a,b)=>a-b).join(', ')+'.';}
  else{jl.className='tag reference';jl.textContent='SYNTHETIC APPLICATION EXPORT';jn.textContent='Synthetic customers. The journal was written by the test application from what it intended to credit, not from the ledger.';}
}

// ---------- result ----------
const STATUS={MATCH:['match','✓'],MISMATCH:['mismatch','✗'],INCONCLUSIVE:['inconclusive','?'],'INVALID EXPORT':['invalid','!']};
function renderStatus(){
  const box=$('status'),sum=$('summary'),scope=$('scope'),r=state.result;
  box.replaceChildren();sum.replaceChildren();scope.replaceChildren();
  if(state.stale||!r){
    box.className='status stale';
    box.append(h('span',{class:'icon','aria-hidden':'true'},'…'),h('span',{class:'word'},'NOT CHECKED'),h('span',{class:'detail'},'The inputs changed since the last comparison. Press Compare to check them.'));
    return;
  }
  const [cls,icon]=STATUS[r.status];
  box.className='status '+cls;
  let detail=r.reason??'';
  if(r.status==='MATCH')detail='Every deposit is routed to a known customer and posted once, to that customer, with the exact amount.';
  if(r.status==='MISMATCH'){
    const rows=r.findings.filter(f=>!DEPOSIT_KINDS.has(f.kind)).length,dep=r.findings.length-rows;
    detail=r.findings.length+' finding'+(r.findings.length>1?'s':'')+': '+rows+' journal row'+(rows===1?'':'s')+' and '+dep+' deposit'+(dep===1?'':'s')+' need attention.'
      +(Object.values(r.balances).every(b=>b.difference===0n)?' Every customer balance still matches.':'');
  }
  if(r.status==='INCONCLUSIVE')detail+=' Re-scan a range that RPC still holds, or import a complete scan.';
  if(r.status==='INVALID EXPORT')detail+=' Fix the file and import it again, or press Restore.';
  box.append(h('span',{class:'icon','aria-hidden':'true'},icon),h('span',{class:'word'},r.status),h('span',{class:'detail'},detail));
  if(!r.scope)return;
  const t=r.totals;
  sum.append(
    h('div',{},h('dt',{},'Posting status'),h('dd',{},h('span',{class:'big'},r.rows.filter(x=>x.status==='MATCHED').length+' of '+r.rows.length+' rows match'),r.findings.length+' finding'+(r.findings.length===1?'':'s'))),
    h('div',{},h('dt',{},'Received'),h('dd',{},h('span',{class:'big'},xlm(t.received)),r.scope.events+' deposits in '+r.scope.transactions+' transactions')),
    h('div',{},h('dt',{},'Routed / unrouted'),h('dd',{},h('span',{class:'big'},xlm(t.routed)),'Unrouted '+xlm(t.unrouted))),
    h('div',{},h('dt',{},'Posted'),h('dd',{},h('span',{class:'big'},xlm(t.posted)),'Posted minus received '+signed(t.difference))));
  const s=r.scope,pair=(k,v)=>[h('dt',{},k),h('dd',{},v)];
  scope.append(...pair('Receiving address',ident(s.receiving,'receiving address')),
    ...pair('Ledger range',s.fromLedger+'–'+s.toLedger+' (RPC retained from '+s.retainedFrom+', latest '+s.latestLedger+')'),
    ...pair('Coverage',s.pages+' RPC page'+(s.pages===1?'':'s')+' read in sequence, ending past ledger '+s.toLedger),
    ...pair('Envelopes',s.transactions+' signed envelopes: hash recomputed, source signature verified, destination, routing ID and amount agree with each event'));
}

function findingCard(f){
  const isRow=!DEPOSIT_KINDS.has(f.kind);
  return h('article',{class:'card bad','aria-label':(isRow?'Journal row '+f.row:'Deposit')+': '+f.title},
    h('h3',{},isRow?'Row '+f.row:'Deposit',h('span',{class:'verdict'},'✗ '+f.title.toUpperCase())),
    kv([
      ['Expected',f.kind==='ambiguous-posting'?'Unknown until the posting names one event ID':f.expectedCustomer?f.expectedCustomer+', '+xlm(f.expectedUnits):'No customer from the route map'+(f.expectedUnits!=null?', '+xlm(f.expectedUnits):'')],
      ['Journal',f.observedCustomer?f.observedCustomer+', '+xlm(f.observedUnits)+(f.postedRows?.length?' (row '+f.postedRows.join(', ')+')':''):'No posting'],
      f.routingId!=null||f.routingKind?['Routing',showRouting(f.routingType,f.routingId)+(f.routingKind?' · '+f.routingKind:'')]:null,
      ['Transaction',ident(f.hash,'transaction hash',{tx:true})],
      f.eventId?['Event ID',h('span',{},ident(f.eventId,'event ID'),f.ledger?' ledger '+f.ledger:'')]:null,
      f.candidates?['Event IDs in this transaction',h('span',{},f.candidates.map(c=>h('span',{class:'id'},c+' ')))]:null
    ]));
}
function renderFindings(){
  const box=$('findings'),r=state.stale?null:state.result;
  box.replaceChildren();
  if(!r?.findings)return box.append(h('p',{class:'note'},state.stale?'Not checked yet.':'No findings are shown without verified evidence and valid inputs.'));
  if(!r.findings.length)return box.append(h('p',{class:'note'},'No findings.'));
  box.append(...r.findings.map(findingCard));
}
function table(id,head,rows){
  $(id).replaceChildren(h('thead',{},h('tr',{},head.map(x=>h('th',{scope:'col'},x)))),h('tbody',{},rows.map(r=>h('tr',{},r.map(c=>h('td',{},c))))));
}
function renderTables(){
  const r=state.stale?null:state.result;
  table('balances',['Customer','Expected','Posted','Difference'],r?.balances?Object.entries(r.balances).map(([c,b])=>[c,xlm(b.expected),xlm(b.posted),h('strong',{},signed(b.difference))]):[]);
  table('deposits',['Event ID','Transaction','Ledger','Routing','Customer','Amount','Posted rows'],
    r?.deposits?r.deposits.map(d=>[h('span',{class:'id'},d.eventId),h('span',{class:'id'},d.hash.slice(0,16)+'…'),String(d.ledger),
      showRouting(d.routingType,d.routingId)+' · '+d.routingKind,d.expectedCustomer??h('span',{class:'flag'},d.routing.replaceAll('-',' ')),xlm(d.amount),d.postedRows.join(', ')||'—']):[]);
  const customers=[...new Set((state.routes?.routes??[]).map(x=>x.customer))].sort();
  table('journal',['Row','Customer','Units (stroops)','Transaction','Event ID','Status'],
    (Array.isArray(state.journal)?state.journal:[]).map((row,i)=>{
      const st=r?.rows?.[i];
      const sel=h('select',{'aria-label':'Customer for journal row '+(i+1),onchange:e=>{state.journal[i].customer=e.target.value;markEdited(i);}},
        [...new Set([...customers,row.customer])].map(c=>h('option',{value:c,selected:c===row.customer},c)));
      return [String(i+1),sel,row.units,h('span',{class:'id'},String(row.hash).slice(0,16)+'…'),row.eventId?h('span',{class:'id'},row.eventId):'—',
        st?(st.status==='MATCHED'?'✓ matched':h('span',{class:'flag'},'✗ '+(st.problems[0]??st.status).replaceAll('-',' '))):'not checked'];
    }));
}

// ---------- actions ----------
function renderAll(){renderSources();renderStatus();renderFindings();renderTables();}
function markEdited(i){state.edited.add(i+1);state.stale=true;renderAll();}
function compare(){
  state.result=checkWallet({scan:state.scan,envelopes:state.envelopes,routes:state.routes,journal:state.journal});
  state.stale=false;
  window.__libraWallet={status:state.result.status,result:serialize(state.result,0)};
  renderAll();announce('Result: '+state.result.status+(state.result.findings?', '+state.result.findings.length+' findings':''));
}
function restore(){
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
  if(!pair)return announce('No two equal deposits credited to different customers in this journal.');
  const [a,b]=pair;[j[a].customer,j[b].customer]=[j[b].customer,j[a].customer];
  state.edited.add(a+1);state.edited.add(b+1);state.stale=true;renderAll();
  announce('Swapped the customers on rows '+(a+1)+' and '+(b+1)+' in the local copy. Press Compare.');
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
    if(!k)return fail(f.name+' is not a scan, envelopes, route map or journal file.');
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
  const tryit=()=>{document.getElementById('tryit').hidden=SAMPLES[state.sample]?.meta.id!=='proof';};
  tryit();
  sel.addEventListener('change',()=>{state.sample=Number(sel.value);tryit();restore();});
  $('btn-compare').addEventListener('click',compare);
  $('btn-swap').addEventListener('click',swap);
  $('btn-restore').addEventListener('click',restore);
  $('btn-import').addEventListener('click',()=>$('file-input').click());
  $('file-input').addEventListener('change',e=>{importFiles([...e.target.files]);e.target.value='';});
  $('btn-export').addEventListener('click',()=>download('wallet-working-journal.json',state.journal));
  restore();
}
init();
