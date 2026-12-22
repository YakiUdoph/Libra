// Libra first screen. Runs the shared check.mjs locally against embedded evidence. No network requests.
// Order on screen: the problem, the next step, the two results (balance check and Libra's deposit check)
// with a drawing of which deposit was credited to which customer, then the details.
import {check,serialize,parseJournalText,LIMITS} from '../check.mjs';
import RUNS from './generated/runs.js';
import {$,h,s,clone,announce,xlm,signed,stroops,ident,kv,download,setNext,checkBox,plural,list,rowsByTitle,SAY} from './ui.js';

const t0=performance.now();

const state={run:0,source:'reference',journal:null,importName:null,edited:new Set(),result:null,stale:false,timed:null,done:false,sawEditCheck:false};
const run=()=>RUNS[state.run];
const STEP_BUTTONS=['btn-swap','btn-compare','btn-restore'];
const zeroBalances=b=>b&&Object.values(b).every(x=>x.difference===0n);

// ---------- context and sources ----------
function renderSources(){
  const r=run(),fresh=r.meta.kind==='fresh';
  $('evidence-label').textContent=fresh?'Fresh testnet run':'Recorded testnet replay';
  $('evidence-note').textContent=r.meta.note;
  const j=$('journal-label'),n=$('journal-note');
  let credits='made-up customers A and B';
  if(state.source==='imported'){
    j.textContent='Imported local file';credits='your imported credits file';
    n.textContent=state.importName+' · read in this tab only, never uploaded.'+(state.edited.size?' Edited after import: row '+[...state.edited].sort().join(', ')+'.':'');
  }else if(state.source==='edited'||state.edited.size){
    j.textContent='Local edited copy';credits='made-up customers A and B, edited copy';
    n.textContent='A deliberately edited copy of the made-up reference credits. Edited row'+(state.edited.size>1?'s':'')+': '+[...state.edited].sort().join(', ')+'.';
  }else{
    j.textContent='Made-up reference credits';
    n.textContent='Made-up customers A and B, credited from the testnet transactions by journal.py. Unedited.';
  }
  $('context').textContent=(fresh?'Fresh testnet run':'Recorded testnet replay')+' · '+credits+' · runs only in this tab';
}

// ---------- the two results ----------
function renderResults(){
  const res=state.result,bal=$('balance-check'),lib=$('status');
  if(state.stale||!res){
    checkBox(bal,{title:'Balances',icon:'…',cls:'stale',headline:'Not checked yet',detail:'Press Check.'});
    checkBox(lib,{title:'Customers',icon:'…',cls:'stale',headline:'Not checked yet',word:'NOT CHECKED',detail:'The credits changed. Press Check.'});
    return;
  }
  if(!res.balances)checkBox(bal,{title:'Balances',icon:'–',cls:'neutral',headline:'Not available',detail:'No balances without usable data.'});
  else if(zeroBalances(res.balances))checkBox(bal,{title:'Balances',icon:'✓',cls:'match',headline:'All add up',
    detail:'A '+xlm(res.balances.A.posted)+', B '+xlm(res.balances.B.posted)+', total '+xlm(res.balances.pool.posted)+'.'});
  else checkBox(bal,{title:'Balances',icon:'✗',cls:'mismatch',headline:'Off',
    detail:Object.entries({A:'A',B:'B',pool:'Total'}).filter(([k])=>res.balances[k].difference!==0n).map(([k,l])=>l+' off by '+signed(res.balances[k].difference)).join(', ')+'.'});

  const title='Customers';
  if(res.status==='MATCH')return checkBox(lib,{title,icon:'✓',cls:'match',headline:'All correct',word:'MATCH',detail:'Each deposit was credited once, to the right customer, with the exact amount.'});
  if(res.status==='INCONCLUSIVE')return checkBox(lib,{title,icon:'?',cls:'inconclusive',headline:"Can't tell",word:'INCONCLUSIVE',detail:res.reason+' Re-read the run evidence or use a run with complete history.'});
  if(res.status==='INVALID EXPORT')return checkBox(lib,{title,icon:'!',cls:'invalid',headline:"File can't be used",word:'INVALID EXPORT',detail:res.reason+' Fix the file and import it again, or press Restore.'});
  const wrong=res.findings.filter(f=>f.row).length,missing=res.findings.filter(f=>!f.row).length;
  const head=[wrong?plural(wrong,'wrong credit','wrong credits'):null,missing?plural(missing,'deposit not credited','deposits not credited'):null].filter(Boolean).join(' · ');
  checkBox(lib,{title,icon:'✗',cls:'mismatch',headline:head,word:'MISMATCH',
    detail:[rowsByTitle(res.findings.filter(f=>f.row)),missing?plural(missing,'confirmed deposit has','confirmed deposits have')+' no credit.':''].filter(Boolean).join(' ')});
}

// ---------- drawing: which deposit was credited to which customer ----------
// The only motion on the page: a line moves to its new customer over 600ms, and jumps
// at once for people who prefer reduced motion.
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
const flowNow=new Map();let flowFrames=[];
const ease=k=>k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
function moveLine(key,g,from,to){
  const line=g.querySelector('line'),dot=g.querySelector('circle'),label=g.querySelector('text');
  const put=y=>{line.setAttribute('y2',y.toFixed(2));dot.setAttribute('cy',y.toFixed(2));flowNow.set(key,y);};
  if(reduceMotion.matches||from==null||from===to)return put(to);
  put(from);label?.setAttribute('visibility','hidden');const t0=performance.now();
  const step=now=>{const k=Math.min(1,(now-t0)/600);put(from+(to-from)*ease(k));
    if(k<1)flowFrames.push(requestAnimationFrame(step));else label?.removeAttribute('visibility');};
  flowFrames.push(requestAnimationFrame(step));
}
function renderFlow(){
  const r=run(),base=check({...r,journal:r.journal}),box=$('flow');
  flowFrames.forEach(cancelAnimationFrame);flowFrames=[];
  if(!base.receipts){box.replaceChildren();$('flow-cap').textContent='';flowNow.clear();return;}
  const res=state.stale?null:state.result,checked=!!res?.rows;
  const deps=base.receipts,custs=['A','B'];
  const W=360,BW=128,BH=66,GAP=26,H=custs.length*(BH+GAP)-GAP+8;
  const y=i=>4+i*(BH+GAP);
  const lines=[],said=[];
  state.journal.forEach((row,i)=>{
    const d=deps.findIndex(x=>x.hash===row.hash),c=custs.indexOf(row.customer);
    if(d<0||c<0)return;
    const ok=checked?res.rows[i]?.status==='MATCHED':null;
    lines.push({d,c,ok,row:i+1});
    said.push('Deposit '+(d+1)+' should go to customer '+deps[d].customer+'; row '+(i+1)+' credits customer '+row.customer+(checked?(ok?' (correct)':' (wrong)'):'')+'.');
  });
  const credited=c=>state.journal.filter(x=>x.customer===custs[c]&&deps.some(d=>d.hash===x.hash)).reduce((a,x)=>a+(/^[1-9]\d*$/.test(x.units)?BigInt(x.units):0n),0n);
  const moves=[];
  const svg=s('svg',{viewBox:'0 0 '+W+' '+H,role:'img','aria-labelledby':'flow-desc',class:'flow-svg'},
    s('desc',{id:'flow-desc'},said.join(' ')||'No credits match these deposits.'),
    ...lines.map(l=>{
      const x1=BW,y1=y(l.d)+BH/2,x2=W-BW,y2=y(l.c)+BH/2;
      const lx=x1+(x2-x1)*.3,ly=y1+(y2-y1)*.3;
      const g=s('g',{class:'link '+(l.ok===null?'unchecked':l.ok?'ok':'bad'),'data-row':l.row},
        s('line',{x1,y1,x2,y2}),
        s('circle',{cx:x2,cy:y2,r:4}),
        l.ok===null?null:s('text',{x:lx,y:ly-8,'text-anchor':'middle',class:'link-label'},l.ok?'✓':'✗ wrong'));
      moves.push(()=>moveLine('row'+l.row,g,flowNow.get('row'+l.row),y2));
      return g;
    }),
    ...deps.map((d,i)=>s('g',{class:'node'},
      s('rect',{x:1,y:y(i),width:BW-2,height:BH,rx:10}),
      s('text',{x:12,y:y(i)+21,class:'node-title'},'Deposit '+(i+1)),
      s('text',{x:12,y:y(i)+40},xlm(d.units)),
      s('text',{x:12,y:y(i)+58,class:'node-note'},'for '+d.customer+' · ID …'+String(d.routingId).slice(-4)))),
    ...custs.map((c,i)=>s('g',{class:'node'},
      s('rect',{x:W-BW+1,y:y(i),width:BW-2,height:BH,rx:10}),
      s('text',{x:W-BW+12,y:y(i)+21,class:'node-title'},'Customer '+c),
      s('text',{x:W-BW+12,y:y(i)+40},'credited'),
      s('text',{x:W-BW+12,y:y(i)+58,class:'node-note'},xlm(credited(i))))));
  box.replaceChildren(svg);
  for(const k of [...flowNow.keys()])if(!lines.some(l=>'row'+l.row===k))flowNow.delete(k);
  moves.forEach(m=>m());
  const crossed=lines.some(a=>lines.some(b=>a.d<b.d&&a.c>b.c));
  $('flow-cap').textContent=crossed?'The lines cross: each deposit was credited to the other customer.'
    :'Each line goes from a deposit to the customer it was credited to.';
}

// ---------- details: credits row by row ----------
function editControls(i,row){
  const custId='cust-'+i,unitsId='units-'+i;
  const sel=h('select',{id:custId,onchange:e=>{state.journal[i].customer=e.target.value;markEdited(i);}},
    ['A','B'].map(c=>h('option',{value:c,selected:row.customer===c},'Customer '+c)));
  const inp=h('input',{type:'text',id:unitsId,inputmode:'numeric',value:row.units,autocomplete:'off',spellcheck:'false',
    onchange:e=>{state.journal[i].units=e.target.value.trim();markEdited(i);}});
  return h('div',{class:'edit'},h('label',{for:custId},'Credited customer'),sel,h('label',{for:unitsId},'Amount in stroops'),inp);
}
const okUnits=u=>/^[1-9]\d{0,37}$/.test(u);
function postingCard(i,row,res){
  const r=res?.rows?.[i],f=res?.findings?.find(x=>x.row===i+1),bad=r&&r.status!=='MATCHED',exp=r?.expected;
  const head=h('h3',{},'Row '+(i+1),
    h('span',{class:'verdict'},r?(bad?'✗ '+f.title:'✓ Correct'):'Not checked'),
    state.edited.has(i+1)?h('span',{class:'note'},'edited'):null);
  const amount=okUnits(row.units)?xlm(row.units)+' ('+stroops(row.units)+')':row.units;
  return h('article',{class:'card '+(r?(bad?'bad':'ok'):'neutral'),'aria-label':'Credit row '+(i+1)},head,
    kv([
      ['Credited to',h('span',{},'Customer '+row.customer,exp&&exp.customer!==row.customer?h('span',{class:'flag'},' · should be customer '+exp.customer):null)],
      exp?['Should be','Customer '+exp.customer+' (from the route map and the routing ID below)']:r?['Should be',h('span',{class:'flag'},'No confirmed deposit has this transaction hash')]:null,
      ['Amount',[amount,exp&&okUnits(row.units)&&exp.units!==BigInt(row.units)?h('span',{class:'flag'},' · the deposit was '+xlm(exp.units)+' ('+stroops(exp.units)+')'):null]],
      ['Transaction',ident(row.hash,'transaction hash for row '+(i+1),{tx:true})],
      exp?['Event ID',h('span',{},ident(exp.eventId,'event ID for row '+(i+1)),' ledger '+exp.ledger)]:null,
      exp?['Routing ID',ident(exp.routingId,'routing ID for row '+(i+1))]:null,
      ['Edit this copy',editControls(i,row)]
    ]));
}
function missingCard(f){
  return h('article',{class:'card bad','aria-label':'Deposit with no credit'},h('h3',{},'No row',h('span',{class:'verdict'},'✗ '+f.title)),
    kv([['Should be','Customer '+f.expectedCustomer+', '+xlm(f.expectedUnits)+' ('+stroops(f.expectedUnits)+')'],
      ['Transaction',ident(f.hash,'transaction hash of the deposit with no credit',{tx:true})],
      ['Event ID',h('span',{},ident(f.eventId,'event ID of the deposit with no credit'),' ledger '+f.ledger)],
      ['Routing ID',ident(f.routingId,'routing ID of the deposit with no credit')]]));
}
function renderPostings(){
  const box=$('postings'),res=state.stale?null:state.result;
  const order=state.journal.map((row,i)=>i);
  if(res?.rows)order.sort((a,b)=>(res.rows[a].status==='MATCHED')-(res.rows[b].status==='MATCHED')||a-b);
  box.replaceChildren(
    ...(res?.findings??[]).filter(f=>f.kind==='missing').map(missingCard),
    ...order.map(i=>postingCard(i,state.journal[i],res)));
  if(!state.journal.length)box.append(h('p',{class:'note'},'There are no credits to show.'));
  const sum=$('summary');sum.replaceChildren();
  if(!res?.balances){sum.append(h('div',{},h('dt',{},'Balances'),h('dd',{},state.stale?'Not checked yet.':'Not available.')));return;}
  const ok=res.rows.filter(x=>x.status==='MATCHED').length;
  const bal=(label,b)=>h('div',{},h('dt',{},label),h('dd',{},h('span',{class:'big diff'},'Difference '+signed(b.difference)),
    'Expected '+xlm(b.expected),h('br'),'Credited '+xlm(b.posted)));
  sum.append(h('div',{},h('dt',{},'Rows'),h('dd',{},h('span',{class:'big'},ok+' of '+res.rows.length+' correct'),
      res.findings.length?plural(res.findings.length,'finding','findings'):'No findings')),
    bal('Total',res.balances.pool),bal('Customer A',res.balances.A),bal('Customer B',res.balances.B));
}

// ---------- details: ledger evidence ----------
function renderEvidence(){
  const r=run(),box=$('receipts'),facts=$('run-facts');
  const base=check({...r,journal:r.journal});
  box.replaceChildren();facts.replaceChildren();
  if(!base.receipts){box.append(h('p',{class:'check inconclusive'},'The deposits for this run could not be verified: '+base.reason));return;}
  base.receipts.forEach((x,i)=>box.append(h('article',{class:'card neutral','aria-label':'Deposit '+(i+1)+' for customer '+x.customer},
    h('h3',{},'Deposit '+(i+1)+' · for customer '+x.customer,h('span',{class:'note'},'confirmed · ledger '+x.ledger)),
    kv([['Amount',xlm(x.units)+' ('+stroops(x.units)+')'],
      ['Routing ID',ident(x.routingId,'routing ID for customer '+x.customer)],
      ['Transaction',ident(x.hash,'transaction hash for customer '+x.customer,{tx:true})],
      ['Event ID',ident(x.eventId,'event ID for customer '+x.customer)],
      ['Sent to (W address)',ident(x.w,'muxed destination address for customer '+x.customer)],
      ['Fee charged',stroops(x.fee)],
      ['Confirmed at',new Date(Number(x.timestamp)*1000).toISOString().replace('.000Z',' UTC').replace('T',' ')]]))));
  const pair=(k,v)=>[h('dt',{},k),h('dd',{},v)];
  facts.append(...pair('Network','Stellar testnet (passphrase verified)'),
    ...pair('Receiving contract',ident(r.input.pool,'receiving contract')),
    ...pair('Sender (throwaway)',ident(r.input.sender,'sender account')),
    ...pair('Contract set-up',ident(r.input.hashes[0],'contract set-up transaction',{tx:true})),
    ...pair('Asset contract',ident(r.evidence.token,'native asset contract')));
}

// ---------- next step: highlight only the next useful button ----------
function renderNext(){
  const res=state.result,original=state.source==='reference'&&!state.edited.size;
  $('next-demo').hidden=true;
  if(state.stale)return setNext('Step 2 of 3 · Check the edited credits.','btn-compare',STEP_BUTTONS);
  if(original){
    if(state.done){
      $('next-demo').hidden=false;
      return setNext('Done. Libra caught a swap that the balance check missed. Next: the same check with 5 customers, memos and four deposits in one transaction.',null,STEP_BUTTONS);
    }
    return setNext('Step 1 of 3 · Swap the two customers in a local copy, as a faulty release might.','btn-swap',STEP_BUTTONS);
  }
  if(state.source==='imported')return setNext('Your file was checked. Press Restore to go back to the original credits.','btn-restore',STEP_BUTTONS);
  if(res?.status==='MISMATCH'&&zeroBalances(res.balances))
    return setNext('Step 3 of 3 · Libra found the wrong credits; the balance check did not. Press Restore.','btn-restore',STEP_BUTTONS);
  return setNext('Step 3 of 3 · Press Restore to go back to the original credits.','btn-restore',STEP_BUTTONS);
}

// ---------- actions ----------
function renderAll(){renderSources();renderNext();renderResults();renderFlow();renderPostings();}
function markEdited(i){
  state.edited.add(i+1);
  if(state.source==='reference')state.source='edited';
  state.stale=true;renderAll();
}
function compare(){
  state.result=check({...run(),journal:state.journal});
  state.stale=false;
  if(state.source!=='reference'||state.edited.size)state.sawEditCheck=true;
  window.__libra={status:state.result.status,result:serialize(state.result,0),source:state.source,elapsedMs:performance.now()-t0};
  if(!state.timed&&state.result.findings?.filter(f=>f.kind==='wrong-customer').length>=2){
    state.timed=performance.now()-t0;
    $('timer').textContent='Time from opening Libra to both wrong credits shown: '+(state.timed/1000).toFixed(1)+' s (measured in this tab).';
    window.__libra.timeToBothWrongRowsMs=state.timed;
  }
  renderAll();
  announce('Result: '+SAY[state.result.status]+(state.result.findings?.length?', '+plural(state.result.findings.length,'finding','findings'):''));
}
function swap(){
  state.journal.forEach((row,i)=>{if(row.customer==='A'||row.customer==='B'){row.customer=row.customer==='A'?'B':'A';state.edited.add(i+1);}});
  if(state.source==='reference')state.source='edited';
  state.stale=true;renderAll();announce('Customers swapped in the local copy. Next: press Check.');
}
function restore(user){
  if(user&&state.sawEditCheck)state.done=true;
  state.sawEditCheck=false;
  state.journal=clone(run().journal);state.source='reference';state.importName=null;state.edited.clear();
  compare();announce('Original credits restored. Result: '+SAY[state.result.status]+'.');
}
function importFile(file){
  if(!file)return;
  const fail=reason=>{
    state.journal=[];state.source='imported';state.importName=file.name;state.edited.clear();state.sawEditCheck=true;
    state.result={status:'INVALID EXPORT',reason};state.stale=false;renderAll();$('result').focus();
  };
  if(file.size>LIMITS.maxFileBytes)return fail('The file is '+file.size+' bytes; the limit is '+LIMITS.maxFileBytes+' bytes.');
  file.text().then(text=>{
    const p=parseJournalText(text);
    if(!p.ok)return fail(p.reason);
    state.journal=p.journal;state.source='imported';state.importName=file.name;state.edited.clear();
    state.result=check({...run(),journal:p.journal});
    if(state.result.status==='INVALID EXPORT')return fail(state.result.reason);
    compare();$('result').focus();
  },()=>fail('The file could not be read.'));
}
function exportCopy(){
  download(run().meta.dir+'-working-copy.json',state.journal);
  announce('Copy exported. Check it with node trial.mjs '+run().meta.dir+' '+run().meta.dir+'-working-copy.json --text');
}

function init(){
  const sel=$('run-select');
  RUNS.forEach((r,i)=>sel.append(h('option',{value:i},(r.meta.kind==='fresh'?'Fresh · ':'Replay · ')+r.meta.title)));
  sel.addEventListener('change',()=>{state.run=Number(sel.value);state.done=false;state.sawEditCheck=false;renderEvidence();restore(false);});
  $('btn-compare').addEventListener('click',compare);
  $('btn-swap').addEventListener('click',swap);
  $('btn-restore').addEventListener('click',()=>restore(true));
  $('btn-import').addEventListener('click',()=>$('file-input').click());
  $('file-input').addEventListener('change',e=>{importFile(e.target.files[0]);e.target.value='';});
  $('btn-export').addEventListener('click',exportCopy);
  renderEvidence();restore(false);
}
init();
