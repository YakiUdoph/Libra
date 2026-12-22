// Libra first screen. Runs the shared check.mjs in this tab against embedded testnet evidence, or against a
// live run: "Send two real test deposits" loads live.js, which sends two deposits from a throwaway testnet
// account and reads them back. Nothing else on the page uses the network.
// Order on screen: the problem, the next step, the two results (balance check and Libra's deposit check)
// with a drawing of which deposit was credited to which customer, each customer's address, then the details.
import {check,serialize,parseJournalText,LIMITS} from '../check.mjs';
import RUNS from './generated/runs.js';
import {$,h,s,clone,announce,xlm,signed,stroops,ident,kv,download,setNext,checkBox,plural,list,rowsByTitle,copyText,SAY,EXPLORER} from './ui.js';

const t0=performance.now();

const state={run:0,source:'reference',journal:null,importName:null,edited:new Set(),result:null,stale:false,timed:null,done:false,sawEditCheck:false,
  // live run: phase idle | running | done | stopped. noResend is set after an uncertain result and never cleared.
  live:{phase:'idle',steps:{},current:null,addresses:null,stop:null,offer:false,noResend:false}};
const run=()=>RUNS[state.run];
const STEP_BUTTONS=['btn-send','btn-swap','btn-compare','btn-restore','btn-recorded'];
const KIND_LABEL={replay:'Recorded testnet replay',fresh:'Fresh testnet run',live:'Live testnet run from this tab'};
const zeroBalances=b=>b&&Object.values(b).every(x=>x.difference===0n);

// ---------- context and sources ----------
function renderSources(){
  const r=run(),live=r.meta.kind==='live';
  $('evidence-label').textContent=KIND_LABEL[r.meta.kind];
  $('evidence-note').textContent=r.meta.note;
  const j=$('journal-label'),n=$('journal-note');
  let credits=live?'credits written by this page':'made-up customers A and B';
  if(state.source==='imported'){
    j.textContent='Imported local file';credits='your imported credits file';
    n.textContent=state.importName+' · read in this tab only, never uploaded.'+(state.edited.size?' Edited after import: row '+[...state.edited].sort().join(', ')+'.':'');
  }else if(state.source==='edited'||state.edited.size){
    j.textContent='Local edited copy';credits+=', edited copy';
    n.textContent='A deliberately edited copy of the '+(live?'credits this page wrote':'made-up reference credits')+'. Edited row'+(state.edited.size>1?'s':'')+': '+[...state.edited].sort().join(', ')+'.';
  }else if(live){
    j.textContent='Credits written by this page';
    n.textContent='Written by this page for the two deposits it sent: the deposit to customer A\'s address credited to A, the one to B\'s address credited to B. Unedited.';
  }else{
    j.textContent='Made-up reference credits';
    n.textContent='Made-up customers A and B, credited from the testnet transactions by journal.py. Unedited.';
  }
  $('context').textContent=KIND_LABEL[r.meta.kind]+' · '+credits+' · checked in this tab';
}

// ---------- the two results ----------
function renderResults(){
  const res=state.result,bal=$('balance-check'),lib=$('status');
  if(state.live.phase==='running'){
    checkBox(bal,{title:'Balances',icon:'…',cls:'stale',headline:'Waiting for your new deposits'});
    checkBox(lib,{title:'Customers',icon:'…',cls:'stale',headline:'Waiting for your new deposits',word:'WAITING'});
    return;
  }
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
  if(state.live.phase==='running'){box.replaceChildren();$('flow-cap').textContent='Waiting for your new deposits.';flowNow.clear();return;}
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
  const L=state.live,res=state.result,original=state.source==='reference'&&!state.edited.size,busy=L.phase==='running';
  $('btn-send').disabled=busy||L.noResend;
  for(const id of ['btn-swap','btn-compare','btn-restore','btn-import','btn-export','run-select'])$(id).disabled=busy;
  if(busy)return setNext('Sending two real test deposits on Stellar testnet. This takes about half a minute.',null,STEP_BUTTONS);
  $('btn-send').hidden=L.offer;$('btn-recorded').hidden=!L.offer;
  if(L.offer)return setNext(stopText(),'btn-recorded',STEP_BUTTONS);
  if(state.stale)return setNext('Step 3 of 4 · Check the edited credits.','btn-compare',STEP_BUTTONS);
  if(original){
    if(state.done)return setNext('Done. Libra found the swapped credits; the balance check did not.',null,STEP_BUTTONS);
    if(L.phase==='idle')return setNext('Step 1 of 4 · Send one real test deposit to each customer\'s address on Stellar testnet.','btn-send',STEP_BUTTONS);
    return setNext('Step 2 of 4 · Swap the two customers in a local copy, as a faulty release might.','btn-swap',STEP_BUTTONS);
  }
  if(state.source==='imported')return setNext('Your file was checked. Press Restore to go back to the original credits.','btn-restore',STEP_BUTTONS);
  if(res?.status==='MISMATCH'&&zeroBalances(res.balances))
    return setNext('Step 4 of 4 · Libra found the wrong credits; the balance check did not. Press Restore.','btn-restore',STEP_BUTTONS);
  return setNext('Step 4 of 4 · Press Restore to go back to the original credits.','btn-restore',STEP_BUTTONS);
}

// ---------- live run: progress, stop message, addresses ----------
const LIVE_STEPS=[['network','Reach Stellar testnet'],['account','Make a throwaway testnet account'],
  ['deploy','Set up the receiving contract'],['A','Send 50 XLM to customer A\'s address'],['B','Send 50 XLM to customer B\'s address'],
  ['read','Read both deposits back from the ledger']];
const txLink=(hash,label,shown='transaction '+hash.slice(0,8)+'… ↗')=>h('a',{href:EXPLORER+hash,target:'_blank',rel:'noopener noreferrer',
  'aria-label':'Open the '+label+' transaction '+hash.slice(0,10)+' on stellar.expert testnet explorer (new tab)'},shown);
function renderProgress(){
  const L=state.live,box=$('live-progress');
  // For tests and diagnosis: public data only (no key). stopInfo has the exact step, phase, error and time of a stop.
  window.__libraLive={phase:L.phase,stop:L.stop?.kind??null,stopInfo:L.stop,noResend:L.noResend,
    hashes:['deploy','A','B'].map(k=>L.steps[k]?.hash??null),steps:L.steps};
  box.hidden=L.phase==='idle';
  if(L.phase==='done'){
    box.replaceChildren(h('li',{class:'done summary-line'},h('span',{class:'icon','aria-hidden':'true'},'✓'),
      h('span',{},'Both confirmed:'),txLink(L.steps.A.hash,'deposit to customer A','Deposit A ↗'),h('span',{},'·'),txLink(L.steps.B.hash,'deposit to customer B','Deposit B ↗')));
    return;
  }
  const ICON={done:'✓',active:'…',sent:'…',stop:'✗',uncertain:'?'};
  // After a stop, list only the step that failed and the steps with a transaction link, so the message and the
  // recorded-run button stay in view on a phone.
  const shown=([k])=>L.phase==='running'||L.steps[k]&&(L.steps[k].hash||['stop','uncertain'].includes(L.steps[k].state));
  box.replaceChildren(...LIVE_STEPS.filter(shown).map(([k,label])=>{
    const st=L.steps[k]??{};
    return h('li',{class:st.state??'todo'},h('span',{class:'icon','aria-hidden':'true'},ICON[st.state]??'·'),h('span',{},label),
      st.hash?h('span',{},txLink(st.hash,label.toLowerCase())):null,
      st.state==='sent'?h('span',{},'waiting for the ledger'):st.state==='uncertain'?h('span',{},'not confirmed · not sent again'):null);
  }));
}
// The stop message: one short sentence, shown as the step text while the recorded run is offered.
// Transaction links and what was confirmed stay in the progress list.
const stopText=()=>state.live.stop.message;
const plainId=(value,label)=>h('span',{class:'idline'},h('span',{class:'addr'},value),
  h('button',{type:'button',class:'small','aria-label':'Copy '+label,onclick:()=>copyText(value,label)},'Copy'));
function renderAddresses(){
  const L=state.live,r=run();
  let pool=r.input.pool,routes=r.routes,note;
  if(r.meta.kind==='live')note='Made in this tab for your live run. One contract receives both deposits; each W address is that contract plus the customer\'s routing ID.';
  else if(L.addresses&&(L.phase==='running'||L.offer)){
    ({pool,routes}=L.addresses);
    note='Made in this tab for the live run'+(L.phase==='running'?'.':', which did not finish.')+' One contract receives both deposits; each W address is that contract plus the customer\'s routing ID.';
  }else note=KIND_LABEL[r.meta.kind]+'. One contract received both deposits; each W address is that contract plus the customer\'s routing ID.'+
    (L.phase==='idle'?' "Send two real test deposits" makes a new contract and two new addresses.':'');
  $('addr-note').textContent=note;
  $('addr-list').replaceChildren(h('dt',{},'Contract'),h('dd',{},plainId(pool,'receiving contract')),
    ...routes.flatMap(x=>[h('dt',{},'Customer '+x.customer),h('dd',{},plainId(x.w,'deposit address for customer '+x.customer),
      h('span',{class:'note'},'routing ID '+x.id+' · '+xlm(x.units)))]));
}

// ---------- actions ----------
function renderAll(){renderSources();renderNext();renderProgress();renderResults();renderFlow();renderAddresses();renderPostings();}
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
  state.live.offer=false;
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
// ---------- live run ----------
function loadLive(){
  if(window.LibraLive)return Promise.resolve(window.LibraLive);
  return new Promise((ok,no)=>{const sc=h('script',{src:'live.js'});sc.onload=()=>ok(window.LibraLive);sc.onerror=()=>{sc.remove();no(new Error('live.js'));};document.head.append(sc);});
}
function fillRuns(){
  const PREFIX={fresh:'Fresh · ',replay:'Replay · ',live:'Live · '};
  $('run-select').replaceChildren(...RUNS.map((r,i)=>h('option',{value:i},PREFIX[r.meta.kind]+r.meta.title)));
  $('run-select').value=String(state.run);
}
function useRun(i){state.live.offer=false;state.run=i;fillRuns();state.done=false;state.sawEditCheck=false;renderEvidence();restore(false);}
async function send(){
  const L=state.live;
  if(L.phase==='running'||L.noResend)return;
  Object.assign(L,{phase:'running',steps:{},current:null,addresses:null,stop:null,offer:false});
  renderAll();announce('Sending two real test deposits on Stellar testnet.');
  const stop=e=>{
    const kind=e?.kind??'uncertain';
    L.phase='stopped';L.offer=true;
    L.stop={kind,message:e?.kind?e.message:'The live run stopped unexpectedly; nothing will be sent again.',confirmed:e?.confirmed??0,hash:e?.hash,hashes:e?.hashes,
      step:e?.step??L.current,phase:e?.phase??null,detail:e?.detail??(e?.kind?null:'page error: '+(e?.name||'Error')+': '+String(e?.message??e).slice(0,300)),at:e?.at??new Date().toISOString()};
    if(kind==='uncertain')L.noResend=true;
    const at=e?.step??L.current;
    if(at&&L.steps[at]?.state!=='done')L.steps[at]={...L.steps[at],state:kind==='uncertain'?'uncertain':'stop'};
    renderAll();announce(stopText()+' You can use the recorded testnet run instead.');
  };
  let mod;
  try{mod=await loadLive();}catch{return stop({kind:'unavailable',message:'The live demo could not load, so nothing was sent.',confirmed:0,step:'network',phase:'load live.js',detail:'script load failed'});}
  try{
    const r=await mod.run(ev=>{
      if(ev.step==='addresses')L.addresses={pool:ev.pool,routes:ev.routes};
      else{const old=L.steps[ev.step];L.steps[ev.step]={...old,...ev,times:{...old?.times,[ev.state]:ev.at}};if(ev.state==='active')L.current=ev.step;}
      renderProgress();renderAddresses();
    });
    const old=RUNS.findIndex(x=>x.meta.kind==='live');
    if(old>=0)RUNS.splice(old,1);
    RUNS.push(r);L.phase='done';
    useRun(RUNS.length-1);
    announce('Both deposits confirmed and read back. Result: '+SAY[state.result.status]+'.');
  }catch(e){stop(e);}
}
function useRecorded(){
  const L=state.live;L.offer=false;
  useRun(RUNS.findIndex(x=>x.meta.kind==='replay'));
  announce('Using the recorded testnet replay. Next: Swap customers.');
}
function exportCopy(){
  download(run().meta.dir+'-working-copy.json',state.journal);
  announce('Copy exported. Check it with node trial.mjs '+run().meta.dir+' '+run().meta.dir+'-working-copy.json --text');
}

function init(){
  const sel=$('run-select');fillRuns();
  sel.addEventListener('change',()=>useRun(Number(sel.value)));
  $('btn-send').addEventListener('click',send);
  $('btn-recorded').addEventListener('click',useRecorded);
  $('btn-compare').addEventListener('click',compare);
  $('btn-swap').addEventListener('click',swap);
  $('btn-restore').addEventListener('click',()=>restore(true));
  $('btn-import').addEventListener('click',()=>$('file-input').click());
  $('file-input').addEventListener('change',e=>{importFile(e.target.files[0]);e.target.value='';});
  $('btn-export').addEventListener('click',exportCopy);
  renderEvidence();restore(false);
}
init();
