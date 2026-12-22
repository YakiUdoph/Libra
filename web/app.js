// Libra browser view. Runs the shared check.mjs locally against embedded evidence. No network requests.
import {check,serialize,parseJournalText,formatXlm,LIMITS} from '../check.mjs';
import RUNS from './generated/runs.js';

const t0=performance.now();
const $=id=>document.getElementById(id);
const EXPLORER='https://stellar.expert/explorer/testnet/tx/';

function h(tag,attrs={},...kids){
  const el=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(v==null||v===false)continue;
    if(k==='class')el.className=v;
    else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);
    else el.setAttribute(k,v===true?'':v);
  }
  for(const kid of kids.flat(Infinity))if(kid!=null&&kid!==false)el.append(kid instanceof Node?kid:String(kid));
  return el;
}

const state={run:0,source:'reference',journal:null,importName:null,edited:new Set(),result:null,stale:false,timed:null};
const run=()=>RUNS[state.run];
const clone=x=>JSON.parse(JSON.stringify(x));
const announce=msg=>{const a=$('announce');a.textContent='';setTimeout(()=>{a.textContent=msg;},30);};
const xlm=u=>formatXlm(u)+' XLM';
const signed=u=>(BigInt(u)>0n?'+':'')+formatXlm(u)+' XLM';
const stroops=u=>String(u)+' stroops';

// ---------- identifiers with copy and explorer actions ----------
async function copyText(text,label){
  try{await navigator.clipboard.writeText(text);}
  catch{
    const ta=h('textarea',{class:'sr-only','aria-hidden':'true'},text);document.body.append(ta);ta.select();
    try{document.execCommand('copy');}finally{ta.remove();}
  }
  announce('Copied '+label);
}
function ident(value,label,{tx=false}={}){
  return h('span',{class:'idline'},
    h('span',{class:'id'},value),
    h('button',{type:'button',class:'small','aria-label':'Copy '+label,onclick:()=>copyText(value,label)},'Copy'),
    tx?h('a',{href:EXPLORER+value,target:'_blank',rel:'noopener noreferrer','aria-label':'Open '+label+' on stellar.expert testnet explorer (new tab)'},'Explorer ↗'):null);
}
const kv=pairs=>h('dl',{class:'kv'},pairs.filter(Boolean).map(([k,v])=>[h('dt',{},k),h('dd',{},v)]));

// ---------- sources ----------
function renderSources(){
  const r=run();
  const fresh=r.meta.kind==='fresh';
  $('evidence-label').className='tag '+(fresh?'fresh':'replay');
  $('evidence-label').textContent=fresh?'FRESH TESTNET RUN':'RECORDED TESTNET REPLAY';
  $('evidence-note').textContent=r.meta.note;
  const j=$('journal-label'),n=$('journal-note');
  if(state.source==='imported'){
    j.className='tag imported';j.textContent='IMPORTED LOCAL FILE';
    n.textContent=state.importName+' · read in this tab only, never uploaded.'+(state.edited.size?' Edited after import: row '+[...state.edited].sort().join(', ')+'.':'');
  }else if(state.source==='edited'||state.edited.size){
    j.className='tag edited';j.textContent='LOCAL EDITED COPY';
    n.textContent='Deliberately edited working copy of the synthetic reference journal. Edited row'+(state.edited.size>1?'s':'')+': '+[...state.edited].sort().join(', ')+'.';
  }else{
    j.className='tag reference';j.textContent='SYNTHETIC REFERENCE JOURNAL';
    n.textContent='Synthetic customers A and B, posted from Horizon transaction data by journal.py. Unedited.';
  }
}

// ---------- result ----------
const STATUS_UI={
  'MATCH':['match','✓','Every journal row matches its confirmed deposit and the trusted route map.'],
  'MISMATCH':['mismatch','✗',''],
  'INCONCLUSIVE':['inconclusive','?','The evidence is incomplete or conflicting, so no clean result can be given. '],
  'INVALID EXPORT':['invalid','!','The journal could not be checked. ']
};
function renderStatus(){
  const box=$('status'),sum=$('summary'),res=state.result;
  box.replaceChildren();sum.replaceChildren();
  if(state.stale||!res){
    box.className='status stale';
    box.append(h('span',{class:'icon','aria-hidden':'true'},'…'),h('span',{class:'word'},'NOT CHECKED'),
      h('span',{class:'detail'},'The working copy changed since the last comparison. Press Compare to check it.'));
    return;
  }
  const [cls,icon,lead]=STATUS_UI[res.status];
  box.className='status '+cls;
  let detail=lead;
  if(res.status==='MISMATCH'){
    const rows=res.findings.filter(f=>f.row).map(f=>f.row),missing=res.findings.filter(f=>!f.row).length;
    detail=(rows.length?'Journal row'+(rows.length>1?'s ':' ')+rows.join(' and ')+' need'+(rows.length>1?'':'s')+' attention. ':'')
      +(missing?missing+' confirmed deposit'+(missing>1?'s have':' has')+' no posting. ':'')
      +(res.balances.A.difference===0n&&res.balances.B.difference===0n&&res.balances.pool.difference===0n?'Every balance still matches, so a balance check alone would pass.':'');
  }
  if(res.reason)detail+=res.reason+(res.status==='INVALID EXPORT'?' Fix the file and import it again, or press Restore.':' Re-read the run evidence or use a run with complete history.');
  box.append(h('span',{class:'icon','aria-hidden':'true'},icon),h('span',{class:'word'},res.status),h('span',{class:'detail'},detail));
  if(!res.balances){
    sum.append(h('div',{},h('dt',{},'Posting status'),h('dd',{},h('span',{class:'big'},'Not available'),'No row results are shown without verified evidence and a valid journal.')));
    return;
  }
  const ok=res.rows.filter(r=>r.status==='MATCHED').length;
  const bal=(label,b)=>h('div',{},h('dt',{},label),h('dd',{},
    h('span',{class:'big diff'},'Difference '+signed(b.difference)),
    'Expected '+xlm(b.expected),h('br'),'Posted '+xlm(b.posted)));
  sum.append(
    h('div',{},h('dt',{},'Posting status'),h('dd',{},h('span',{class:'big'},ok+' of '+res.rows.length+' rows match'),
      res.findings.length?res.findings.length+' finding'+(res.findings.length>1?'s':''):'No findings')),
    bal('Pool balance',res.balances.pool),bal('Customer A balance',res.balances.A),bal('Customer B balance',res.balances.B));
}

// ---------- postings ----------
function editControls(i,row){
  const custId='cust-'+i,unitsId='units-'+i;
  const sel=h('select',{id:custId,onchange:e=>{state.journal[i].customer=e.target.value;markEdited(i);}},
    ['A','B'].map(c=>h('option',{value:c,selected:row.customer===c},'Customer '+c)));
  const inp=h('input',{type:'text',id:unitsId,inputmode:'numeric',value:row.units,autocomplete:'off',spellcheck:'false',
    onchange:e=>{state.journal[i].units=e.target.value.trim();markEdited(i);}});
  return h('div',{class:'edit'},h('label',{for:custId},'Posted customer'),sel,h('label',{for:unitsId},'Units (stroops)'),inp);
}
function postingCard(i,row,res){
  const r=res?.rows?.[i];
  const f=res?.findings?.find(x=>x.row===i+1);
  const bad=r&&r.status!=='MATCHED';
  const exp=r?.expected;
  const head=h('h3',{},'Row '+(i+1),
    r?h('span',{class:'verdict'},bad?'✗ '+f.title.toUpperCase():'✓ MATCHED'):h('span',{class:'verdict'},'Not checked'),
    state.edited.has(i+1)?h('span',{class:'tag edited'},'EDITED'):null);
  const amountLine=exp?[xlm(row.units)+' ('+stroops(row.units)+')',
    exp.units!==BigInt(/^[1-9]\d*$/.test(row.units)?row.units:0)?h('span',{class:'flag'},' · ledger shows '+xlm(exp.units)+' ('+stroops(exp.units)+')'):null]:xlm(/^[1-9]\d{0,37}$/.test(row.units)?row.units:'0');
  return h('article',{class:'card '+(r?(bad?'bad':'ok'):'neutral'),'aria-label':'Journal row '+(i+1)},head,
    kv([
      ['Journal posted to',h('span',{},'Customer '+row.customer,exp&&exp.customer!==row.customer?h('span',{class:'flag'},' · should be customer '+exp.customer):null)],
      exp?['Route map expects','Customer '+exp.customer+' (trusted route map, routing ID below)']:r?['Route map expects',h('span',{class:'flag'},'No confirmed deposit in the evidence has this transaction hash')]:null,
      ['Amount',amountLine],
      ['Transaction',ident(row.hash,'transaction hash for row '+(i+1),{tx:true})],
      exp?['Event ID',h('span',{},ident(exp.eventId,'event ID for row '+(i+1)),' ledger '+exp.ledger)]:null,
      exp?['Routing ID',ident(exp.routingId,'routing ID for row '+(i+1))]:null,
      ['Working copy',editControls(i,row)]
    ]));
}
function missingCard(f){
  return h('article',{class:'card bad','aria-label':'Missing posting'},h('h3',{},'No row',h('span',{class:'verdict'},'✗ '+f.title.toUpperCase())),
    kv([['Route map expects','Customer '+f.expectedCustomer+', '+xlm(f.expectedUnits)+' ('+stroops(f.expectedUnits)+')'],
      ['Transaction',ident(f.hash,'transaction hash of the unposted deposit',{tx:true})],
      ['Event ID',h('span',{},ident(f.eventId,'event ID of the unposted deposit'),' ledger '+f.ledger)],
      ['Routing ID',ident(f.routingId,'routing ID of the unposted deposit')]]));
}
function renderPostings(){
  const box=$('postings'),res=state.stale?null:state.result;
  const order=state.journal.map((row,i)=>i);
  if(res?.rows)order.sort((a,b)=>(res.rows[a].status==='MATCHED')-(res.rows[b].status==='MATCHED')||a-b);
  box.replaceChildren(
    ...(res?.findings??[]).filter(f=>f.kind==='missing').map(missingCard),
    ...order.map(i=>postingCard(i,state.journal[i],res)));
  if(!state.journal.length)box.append(h('p',{class:'note'},'The journal has no rows.'));
}

// ---------- evidence ----------
function renderEvidence(){
  const r=run(),box=$('receipts'),facts=$('run-facts');
  const base=check({...r,journal:r.journal});
  box.replaceChildren();facts.replaceChildren();
  if(!base.receipts){box.append(h('p',{class:'status inconclusive'},'Evidence for this run could not be verified: '+base.reason));return;}
  for(const x of base.receipts){
    box.append(h('article',{class:'card neutral','aria-label':'Deposit for customer '+x.customer},
      h('h3',{},'Deposit for customer '+x.customer,h('span',{class:'note'},'confirmed · ledger '+x.ledger)),
      kv([['Amount',xlm(x.units)+' ('+stroops(x.units)+')'],
        ['Routing ID',ident(x.routingId,'routing ID for customer '+x.customer)],
        ['Transaction',ident(x.hash,'transaction hash for customer '+x.customer,{tx:true})],
        ['Event ID',ident(x.eventId,'event ID for customer '+x.customer)],
        ['Destination (W)',ident(x.w,'muxed destination address for customer '+x.customer)],
        ['Fee charged',stroops(x.fee)],
        ['Confirmed at',new Date(Number(x.timestamp)*1000).toISOString().replace('.000Z',' UTC').replace('T',' ')]])));
  }
  const pair=(k,v)=>[h('dt',{},k),h('dd',{},v)];
  facts.append(...pair('Network','Stellar testnet (passphrase verified)'),
    ...pair('Pool contract',ident(r.input.pool,'pool contract')),
    ...pair('Sender (disposable)',ident(r.input.sender,'sender account')),
    ...pair('Pool deployment',ident(r.input.hashes[0],'pool deployment transaction',{tx:true})),
    ...pair('Asset contract',ident(r.evidence.token,'native asset contract')));
}

// ---------- actions ----------
function markEdited(i){
  state.edited.add(i+1);
  if(state.source==='reference')state.source='edited';
  state.stale=true;renderAll();
}
function compare(){
  state.result=check({...run(),journal:state.journal});
  state.stale=false;
  window.__libra={status:state.result.status,result:serialize(state.result,0),source:state.source,elapsedMs:performance.now()-t0};
  if(!state.timed&&state.result.findings?.filter(f=>f.kind==='wrong-customer').length>=2){
    state.timed=performance.now()-t0;
    $('timer').textContent='Time from opening Libra to both wrong rows shown: '+(state.timed/1000).toFixed(1)+' s (measured in this tab).';
    window.__libra.timeToBothWrongRowsMs=state.timed;
  }
  renderAll();
  announce('Result: '+state.result.status+(state.result.findings?.length?', '+state.result.findings.length+' findings':''));
}
function swap(){
  state.journal.forEach((row,i)=>{if(row.customer==='A'||row.customer==='B'){row.customer=row.customer==='A'?'B':'A';state.edited.add(i+1);}});
  if(state.source==='reference')state.source='edited';
  state.stale=true;renderAll();announce('Customers swapped in the local copy. Press Compare.');
}
function restore(){
  state.journal=clone(run().journal);state.source='reference';state.importName=null;state.edited.clear();
  compare();announce('Original synthetic reference journal restored. Result: '+state.result.status);
}
function importFile(file){
  if(!file)return;
  const fail=reason=>{
    state.journal=[];state.source='imported';state.importName=file.name;state.edited.clear();
    state.result={status:'INVALID EXPORT',reason};state.stale=false;renderAll();$('result').focus();
  };
  if(file.size>LIMITS.maxFileBytes)return fail('The file is '+file.size+' bytes; the limit is '+LIMITS.maxFileBytes+' bytes.');
  file.text().then(text=>{
    const p=parseJournalText(text);
    if(!p.ok)return fail(p.reason);
    state.journal=p.journal;state.source='imported';state.importName=file.name;state.edited.clear();
    state.result=check({...run(),journal:p.journal});
    if(state.result.status==='INVALID EXPORT'){const reason=state.result.reason;return fail(reason);}
    state.journal=p.journal;compare();$('result').focus();
  },()=>fail('The file could not be read.'));
}
function exportCopy(){
  const blob=new Blob([JSON.stringify(state.journal,null,2)+'\n'],{type:'application/json'});
  const a=h('a',{href:URL.createObjectURL(blob),download:run().meta.dir+'-working-copy.json'});
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  announce('Working copy exported. Check it with node trial.mjs '+run().meta.dir+' '+run().meta.dir+'-working-copy.json --text');
}

function renderAll(){renderSources();renderStatus();renderPostings();}

function init(){
  const sel=$('run-select');
  RUNS.forEach((r,i)=>sel.append(h('option',{value:i},(r.meta.kind==='fresh'?'Fresh · ':'Replay · ')+r.meta.title)));
  sel.addEventListener('change',()=>{state.run=Number(sel.value);renderEvidence();restore();});
  $('btn-compare').addEventListener('click',compare);
  $('btn-swap').addEventListener('click',swap);
  $('btn-restore').addEventListener('click',restore);
  $('btn-import').addEventListener('click',()=>$('file-input').click());
  $('file-input').addEventListener('change',e=>{importFile(e.target.files[0]);e.target.value='';});
  $('btn-export').addEventListener('click',exportCopy);
  renderEvidence();restore();
}
init();
