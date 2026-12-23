// Libra first page: the approved design (one question, a scale, one main button, two results) connected to the real
// app. "Send two test deposits" loads live.js, which sends two real deposits on Stellar testnet from a throwaway
// account made in this tab. Each coin drops onto the scale only when its deposit is confirmed on the ledger.
// Every result shown comes from check.mjs, run in this tab: "Balances" is its balance totals and "Customers" its
// per-deposit verdict. "Mix them up" swaps the customers in a local copy of the credits, "Check with Libra" runs the
// checker on that copy and "Put it right" restores the original. If sending stops, one sentence says so. If nothing was
// submitted, the main button is "Try again" and a smaller link offers the recorded deposits; once any transaction was
// submitted, the main button offers only the recorded deposits and the page never sends again.
import {check,serialize} from '../src/check.mjs';
import RUNS from './generated/runs.js';
import {$,h,clone,plainXlm,xlm,copyText,announce,rowsByTitle,download,EXPLORER} from './ui.js';

const t0=performance.now();
const RECORDED=RUNS.find(r=>r.meta.kind==='replay');
const CUST=['A','B'];
const LIVE_UNITS='500000000'; // what live.js sends to each customer; the real amounts replace it as soon as they are known
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const still=()=>reduce.matches;
const zero=b=>!!b&&Object.values(b).every(x=>x.difference===0n);
const put=(el,text)=>{if(el.textContent!==text)el.textContent=text;};

// ---------- the scale: the approved design's drawing and motion ----------
// Coin i is the deposit sent to customer CUST[i]; at[i] is the pan it sits in (0 = customer A, 1 = customer B), which
// is the customer the credits give it to. The beam tilts by the weight in each pan, so two equal deposits keep it
// level even when they sit in the wrong pans.
let at=[0,1],fly=[null,null],on=[false,false],tagOn=[false,false],th=0,v=0,tagT=0,last=0,frame=0;
const end=i=>{const x=i?258:-258,y=13;return {x:400+x*Math.cos(th)-y*Math.sin(th),y:100+x*Math.sin(th)+y*Math.cos(th)};};
const rest=p=>{const e=end(p);return {x:e.x,y:e.y+200};};
const goal=()=>{let m=0;on.forEach((o,i)=>{if(o&&!fly[i])m+=at[i]?1:-1;});return m*.13;};
function draw(t){
 const dt=Math.max(0,Math.min((t-last)/1000||0,.03));last=t;
 const g0=goal();
 v+=(-46*(th-g0)-3.6*v)*dt;th+=v*dt;if(still()){th=g0;v=0;}
 $('beam').setAttribute('transform',`rotate(${th*180/Math.PI} 400 100)`);
 [0,1].forEach(i=>{const e=end(i),tr=`translate(${e.x} ${e.y})`;$('pan'+i).setAttribute('transform',tr);$('bowl'+i).setAttribute('transform',tr);});
 const tags=tagOn.some(Boolean);
 [0,1].forEach(i=>{let p=rest(at[i]),r=0;const f=fly[i];
  if(f&&still())fly[i]=null;
  else if(f){const k=(t-f.t0)/f.d;if(k>=1){fly[i]=null;v+=at[i]?.55:-.55;}else if(k<0){p=f.a;}else{const z=k<.5?2*k*k:1-(2-2*k)**2/2;p={x:f.a.x+(p.x-f.a.x)*z,y:f.a.y+(p.y-f.a.y)*(f.drop?k*k:z)-f.up*Math.sin(Math.PI*k)};r=f.drop?0:360*z*(at[i]?1:-1);}}
  $('coin'+i).setAttribute('transform',`translate(${p.x} ${p.y}) rotate(${r})`);$('coin'+i).style.display=on[i]?'':'none';
  tagT+=((tags?1:0)-tagT)*(still()?1:.1);const g=$('tag'+i);g.style.display=tagOn[i]&&tagT>.02?'':'none';g.setAttribute('transform',`translate(${p.x} ${p.y-112}) scale(${tagT})`);});
 const moving=fly.some(Boolean)||Math.abs(v)>1e-4||Math.abs(th-goal())>1e-4||Math.abs(tagT-(tags?1:0))>1e-3;
 frame=moving?requestAnimationFrame(draw):0;
}
function kick(){if(!frame){last=performance.now();frame=requestAnimationFrame(draw);}}
const coinText=(i,units)=>put($('coin'+i).querySelector('.amt'),xlm(units));
// A confirmed deposit drops into the pan of the customer whose address received it.
function drop(i,delay=0){on[i]=true;at[i]=i;fly[i]=still()?null:{a:{x:i?658:142,y:-190},t0:performance.now()+delay,d:650,up:0,drop:1};kick();}
function moveTo(next){
 const t=performance.now(),from=[rest(at[0]),rest(at[1])];
 next.forEach((p,i)=>{if(p==null||p===at[i])return;at[i]=p;fly[i]=still()?null:{a:from[i],t0:t+(i?160:0),d:1100,up:i?90:250};});
 kick();
}
function clearScale(){on=[false,false];fly=[null,null];at=[0,1];tagOn=[false,false];kick();}
function scaleTitle(){
 if(!on[0]&&!on[1])return 'An empty scale with a pan for customer A and a pan for customer B.';
 const g0=goal(),held=p=>[0,1].filter(i=>on[i]&&at[i]===p).map(i=>'the deposit for '+CUST[i]).join(' and ')||'nothing';
 return (g0===0?'A level scale. ':'A scale tipped toward customer '+(g0<0?'A':'B')+'. ')+CUST.map((c,p)=>'Customer '+c+' holds '+held(p)+'.').join(' ');
}

// ---------- state ----------
// phase: start | busy | stopped | sent | swap | bad | good | unsure (the checker did not confirm the deposits)
const S={phase:'start',run:null,source:null,journal:null,result:null,pending:null,timed:null,
 // live.phase: idle | running | done | stopped. noResend is set once any transaction was submitted (or a stop's cause is
 // unknown) and never cleared.
 live:{phase:'idle',steps:{},current:null,addresses:null,stop:null,noResend:false}};
const deposit=c=>S.result?.receipts?.find(x=>x.customer===c)??S.pending?.receipts?.find(x=>x.customer===c);
const units=c=>deposit(c)?.units??S.live.addresses?.routes.find(r=>r.customer===c)?.units??LIVE_UNITS;
const amount=c=>plainXlm(units(c));
// The pan each deposit sits in: the customer the credits give it to.
const pans=journal=>CUST.map(c=>{const d=deposit(c),row=d&&journal.find(r=>r.hash===d.hash),p=row?CUST.indexOf(row.customer):-1;return p<0?null:p;});
const wrongRows=r=>r.findings?.filter(f=>f.row)??[];
// The exact case the design's words describe: both deposits credited to the other customer, every total still right.
const plainSwap=r=>r.status==='MISMATCH'&&zero(r.balances)&&r.findings.length===2&&
 CUST.every((c,i)=>r.findings.some(f=>f.kind==='wrong-customer'&&f.expectedCustomer===c&&f.observedCustomer===CUST[1-i]));

// ---------- words: the approved design's, used only when the checker's result says the same ----------
function progressText(){
 const s=S.live.steps,done=k=>s[k]?.state==='done';
 if(done('B'))return 'Both confirmed. Reading them back…';
 if(done('A'))return 'A is confirmed. Sending '+amount('B')+' to B…';
 if(s.A)return 'Sending '+amount('A')+' to A…';
 if(s.deploy)return 'Setting up the contract…';
 if(s.account)return 'Making a throwaway test account…';
 return 'Connecting to Stellar testnet…';
}
function words(){
 const r=S.phase==='swap'?S.pending:S.result;
 switch(S.phase){
  case 'start':return ['Did everyone get their own money?','For teams building Stellar wallets and exchanges. Balances can match even when customers have each other’s money. Libra catches that.','Send two test deposits'];
  case 'busy':return ['Sending '+amount('A')+' to each customer','Two deposits are on their way to two different addresses.','Sending…'];
  case 'stopped':return ['The live run stopped.',S.live.stop.message,S.live.noResend?'Use the recorded deposits':'Try again'];
  case 'sent':if(S.source==='recorded')return ['Recorded on '+longDate(r.receipts.at(-1).timestamp),S.why+' These are two real deposits made earlier: '+amount('A')+' for A, '+amount('B')+' for B. Now make the mistake a real app could make: mix them up.','Mix them up'];
   return [amount('A')+' for A. '+amount('B')+' for B.','Both deposits arrived. Now make the mistake a real app could make: mix up the two customers.','Mix them up'];
  case 'swap':{
   const b=r.balances,same=zero(b)&&b.A.posted===b.B.posted;
   return [zero(b)?'The scale is still level.':'The totals changed.',
    (same?'Each customer still has '+plainXlm(b.A.posted)+', so the totals look perfect.':'The two customers are mixed up in a local copy.')+' Would you notice anything wrong?','Check with Libra'];
  }
  case 'bad':return plainSwap(r)?['Level, but wrong.','A has B’s money and B has A’s. The totals missed it. Libra didn’t.','Put it right']
   :['Libra found a problem.',r.status==='MISMATCH'?rowsByTitle(wrongRows(r))||'A confirmed deposit has no credit.':r.reason??'','Put it right'];
  case 'good':return ['Now it’s right.','Every deposit is back with the person it was sent to.','Try it again'];
  case 'unsure':return ['Libra can’t confirm these deposits.',r.reason??rowsByTitle(wrongRows(r)),S.source==='live'?'Use the recorded deposits':'Check your own deposits'];
 }
}
function customersWord(r){
 if(r.status==='MATCH')return ['Correct','ok'];
 if(r.status==='MISMATCH'){
  const w=wrongRows(r).length,m=r.findings.length-w;
  return [[w?(w===1?'1 is wrong':w+' are wrong'):null,m?m+' not credited':null].filter(Boolean).join(', '),'bad'];
 }
 return [r.status==='INCONCLUSIVE'?'Can’t tell':'Can’t be used',''];
}
function results(){
 const p=S.phase;
 if(p==='start'||p==='busy')return [['Waiting',''],['Waiting','','WAITING']];
 if(p==='stopped')return [['Not checked',''],['Not checked','','NOT CHECKED']];
 const r=p==='swap'?S.pending:S.result;
 const bal=!r.balances?['Not available','']:zero(r.balances)?['Match','ok']:['Off','bad'];
 return [bal,p==='swap'?['Not checked','','NOT CHECKED']:[...customersWord(r),r.status]];
}
const longDate=ts=>new Date(Number(ts)*1000).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const utc=ts=>new Date(Number(ts)*1000).toISOString().replace('T',' ').slice(0,16)+' UTC';
// The footer's true label: where the deposits on the scale come from. The customers are always made up.
function label(){
 const tail=' Made-up customers.',ts=S.result?.receipts?.at(-1)?.timestamp;
 if(S.source==='recorded')return 'Recorded testnet deposits from '+(ts?longDate(ts):'19 December 2026')+'.'+tail;
 if(S.source==='live')return 'Live testnet deposits, made just now'+(ts?' ('+utc(ts).slice(11)+')':'')+'.'+tail;
 if(S.phase==='busy')return 'Live testnet deposits, being made now.'+tail;
 if(S.phase==='stopped')return 'Live testnet deposits; this run did not finish.'+tail;
 return 'No deposits yet.'+tail;
}

// ---------- "See the proof" ----------
function idRow(name,what,value,{tx=false,note=null}={}){
 return [h('dt',{},name),h('dd',{},h('span',{class:'id'},value),h('span',{class:'acts'},
  h('button',{type:'button',class:'link','aria-label':'Copy '+what,onclick:()=>copyText(value,what)},'Copy'),
  tx?h('a',{href:EXPLORER+value,target:'_blank',rel:'noopener noreferrer','aria-label':'View on Stellar: '+what+' (stellar.expert testnet explorer, new tab)'},'View on Stellar'):null),
  note?h('span',{class:'xnote'},note):null)];
}
// stellar.expert shows a blank receiver for transfers to W (muxed contract) addresses.
const W_NOTE='This explorer can’t show this newer address type yet, so the receiver looks blank there.';
const plainRow=(name,value)=>[h('dt',{},name),h('dd',{},value)];
const dot=c=>h('span',{class:'dot '+c.toLowerCase(),'aria-hidden':'true'},c);
function proofOfRun(){
 const r=S.phase==='swap'?null:S.result,base=S.phase==='swap'?S.pending:S.result,run=S.run;
 if(!base.receipts)return [h('div',{class:'rec'},h('p',{},'The deposits could not be verified: '+base.reason))];
 const cards=CUST.map(c=>{
  const d=deposit(c),row=S.journal.find(x=>x.hash===d.hash),f=r?.findings?.find(x=>x.row&&x.hash===d.hash);
  const credited=row?'Customer '+row.customer+(f?(f.kind==='wrong-customer'?', the wrong customer':' · '+f.title.toLowerCase()):''):'Nobody';
  return h('div',{class:'rec'},h('h3',{},dot(c),xlm(d.units)+' sent to '+c),
   h('dl',{},h('dt',{},'Credited to'),h('dd',{class:'w '+(r?(f?'bad':'ok'):'')},credited),
    ...idRow(c+'’s own deposit address','customer '+c+'’s deposit address',d.w),
    ...plainRow('Routing ID',h('span',{class:'id'},d.routingId)),
    ...idRow('Transaction','deposit '+c+'’s transaction',d.hash,{tx:true,note:W_NOTE}),
    ...idRow('Event ID','deposit '+c+'’s event ID',d.eventId),
    ...plainRow('Confirmed','Ledger '+d.ledger+', '+utc(d.timestamp))));
 });
 const b=base.balances,sum=b?'Expected A '+xlm(b.A.expected)+', B '+xlm(b.B.expected)+'. Credited A '+xlm(b.A.posted)+', B '+xlm(b.B.posted)+'.':'';
 const verdict=!r?'Not checked yet: press Check with Libra.':r.status==='MATCH'?'Each deposit was credited once, to the right customer, with the exact amount.'
  :r.status==='MISMATCH'?rowsByTitle(wrongRows(r))+(r.findings.length>wrongRows(r).length?' A confirmed deposit has no credit.':''):r.reason;
 return [...cards,
  h('div',{class:'rec'},h('h3',{},'One contract for both addresses'),h('dl',{},
   ...idRow('Contract','the receiving contract',run.input.pool),
   ...idRow('Contract set-up','the contract set-up transaction',run.input.hashes[0],{tx:true}),
   ...idRow('Sent from','the throwaway sending account',run.input.sender)),
   h('p',{},h('button',{type:'button',id:'btn-download-run',class:'link',onclick:downloadRun},'Download customer list and credits'),
    ' To check this run from a fresh read of Stellar: on Check your own deposits, paste the contract, press Find deposits, then import this file.')),
  h('div',{class:'rec'},h('h3',{},'Libra’s check, in this tab'),h('p',{},verdict),sum?h('p',{},sum):null,h('p',{},run.meta.note))];
}
// The run's customer list (route map) and its credits exactly as they stand now, including a mix-up, in one file that
// "Check your own deposits" imports after finding the run's deposits by its contract.
function downloadRun(){
 const run=S.run;
 download('libra-'+run.meta.dir+'-customers-and-credits.json',{format:'libra-customers-and-credits/1',receiving:run.input.pool,
  routes:run.routes.map(r=>({routingId:r.id,customer:r.customer})),credits:S.journal.map(({hash,customer,units})=>({hash,customer,units}))});
 announce('Downloaded the customer list and credits'+(S.journal.some((x,i)=>x.customer!==run.journal[i]?.customer)?', mixed up as they are now.':'.'));
}
const STEP_NAME={network:'reaching Stellar testnet',account:'making the throwaway account',deploy:'setting up the contract',A:'sending deposit A',B:'sending deposit B',read:'reading the deposits back'};
function proofOfStop(){
 const L=S.live,st=k=>L.steps[k]??{},state=k=>st(k).state==='done'?'Confirmed on the ledger'+(st(k).ledger?' (ledger '+st(k).ledger+')':'')
  :st(k).state==='uncertain'?'Sent but not confirmed; it will not be sent again':st(k).hash?'Signed, then stopped':'Not sent';
 const out=[h('div',{class:'rec'},h('h3',{},'What happened'),h('p',{},L.stop.message),h('dl',{},
  ...plainRow('Stopped while',STEP_NAME[L.stop.step]??String(L.stop.step)),
  ...plainRow('Error',h('span',{class:'err'},(L.stop.phase?L.stop.phase+': ':'')+(L.stop.detail??'none recorded'))),
  ...plainRow('Time',L.stop.at.replace('T',' ').slice(0,19)+' UTC')))];
 if(L.addresses){
  for(const [i,c] of CUST.entries()){
   const route=L.addresses.routes[i],s=st(c);
   out.push(h('div',{class:'rec'},h('h3',{},dot(c),xlm(route.units)+' for '+c),h('dl',{},
    ...plainRow('Status',h('span',{class:'w'},state(c))),
    ...idRow(c+'’s own deposit address','customer '+c+'’s deposit address',route.w),
    ...(s.hash?idRow('Transaction','deposit '+c+'’s transaction',s.hash,{tx:true}):[]))));
  }
  out.push(h('div',{class:'rec'},h('h3',{},'One contract for both addresses'),h('dl',{},
   ...plainRow('Set-up',state('deploy')),
   ...idRow('Contract','the receiving contract',L.addresses.pool),
   ...(st('deploy').hash?idRow('Contract set-up','the contract set-up transaction',st('deploy').hash,{tx:true}):[]),
   ...idRow('Sent from','the throwaway sending account',L.addresses.sender))));
 }
 return out;
}
function renderProof(){
 $('recs').replaceChildren(h('p',{class:'src'},label()),...(S.run?proofOfRun():S.live.stop?proofOfStop():[]));
}

// ---------- render ----------
function render(){
 const [head,say,button]=words();
 put($('h'),head);put($('say-text'),say);put($('progress'),S.phase==='busy'?progressText():'');
 const go=$('go');put(go,button);go.setAttribute('aria-disabled',String(S.phase==='busy'));
 results().forEach(([t,c,st],i)=>{const li=$('r'+(i+1));li.dataset.s=c;if(st)li.dataset.status=st;put(li.querySelector('b'),(c==='ok'?'✓ ':c==='bad'?'✕ ':'')+t);});
 put($('label'),label());
 $('proof').hidden=S.phase==='start'||S.phase==='busy';
 $('recorded').hidden=!(S.phase==='stopped'&&!S.live.noResend);
 put($('svgt'),scaleTitle());
 if($('d').open)renderProof();
 const L=S.live;
 // For tests and diagnosis: public data only, never a key.
 window.__libra={phase:S.phase,source:S.source,status:S.result?.status??null,result:S.result?serialize(S.result,0):null,
  elapsedMs:performance.now()-t0,timeToBothWrongRowsMs:S.timed};
 window.__libraLive={phase:L.phase,stop:L.stop?.kind??null,stopInfo:L.stop,noResend:L.noResend,
  hashes:['deploy','A','B'].map(k=>L.steps[k]?.hash??null),steps:L.steps};
}
const setPhase=p=>{S.phase=p;render();};

// ---------- actions ----------
function loadLive(){
 if(window.LibraLive)return Promise.resolve(window.LibraLive);
 return new Promise((ok,no)=>{const sc=h('script',{src:'live.js'});sc.onload=()=>ok(window.LibraLive);sc.onerror=()=>{sc.remove();no(new Error('live.js'));};document.head.append(sc);});
}
// Shows a finished run: the checker runs on its credits; the page says "50 for A. 50 for B." only if it returns MATCH.
function show(run,source){
 Object.assign(S,{run,source,journal:clone(run.journal),pending:null});
 S.result=check({...run,journal:S.journal});
 tagOn=[false,false];
 S.result.receipts?.forEach(d=>coinText(CUST.indexOf(d.customer),d.units));
 moveTo(pans(S.journal));
 setPhase(S.result.status==='MATCH'?'sent':'unsure');
}
async function send(){
 const L=S.live;
 if(L.phase==='running'||L.noResend)return;
 Object.assign(L,{phase:'running',steps:{},current:null,addresses:null,stop:null});
 Object.assign(S,{run:null,source:null,journal:null,result:null,pending:null});
 clearScale();setPhase('busy');announce('Sending two real test deposits on Stellar testnet. This takes about half a minute.');
 let mod;
 try{mod=await loadLive();}
 catch{return stopped({kind:'unavailable',message:'The live demo could not load, so nothing was sent.',confirmed:0,step:'network',phase:'load live.js',detail:'script load failed'});}
 try{
  const r=await mod.run(ev=>{
   if(ev.step==='addresses'){L.addresses={sender:ev.sender,pool:ev.pool,routes:ev.routes};ev.routes.forEach((x,i)=>coinText(i,x.units));}
   else{
    const old=L.steps[ev.step];L.steps[ev.step]={...old,...ev,times:{...old?.times,[ev.state]:ev.at}};
    if(ev.state==='active')L.current=ev.step;
    if(ev.state==='done'&&CUST.includes(ev.step))drop(CUST.indexOf(ev.step));
   }
   render();
  });
  L.phase='done';
  show(r,'live');
  announce('Both deposits confirmed and read back.');
 }catch(e){stopped(e);}
}
function stopped(e){
 const L=S.live,kind=e?.kind??'uncertain';
 L.phase='stopped';
 L.stop={kind,message:e?.kind?e.message:'The live run stopped unexpectedly; nothing will be sent again.',confirmed:e?.confirmed??0,hash:e?.hash,hashes:e?.hashes,
  step:e?.step??L.current,phase:e?.phase??null,detail:e?.detail??(e?.kind?null:'page error: '+(e?.name||'Error')+': '+String(e?.message??e).slice(0,300)),at:e?.at??new Date().toISOString()};
 // A transaction is handed to the network right after its hash is reported: from then on it may be applied, so the page
 // never sends again. Only a run that stopped before that may be tried again.
 const submitted=!!(L.stop.hash||L.stop.hashes?.length||L.stop.confirmed||Object.values(L.steps).some(s=>s.hash));
 if(kind==='uncertain'||submitted)L.noResend=true;
 const step=L.stop.step;
 if(step&&L.steps[step]?.state!=='done')L.steps[step]={...L.steps[step],state:kind==='uncertain'?'uncertain':'stop'};
 setPhase('stopped');announce(L.stop.message+(L.noResend?' You can use the recorded deposits instead.':' You can try again, or use the recorded deposits.'));
}
// The recorded deposits stand in for a live run that stopped or could not be confirmed; the words say which.
function useRecorded(why){
 S.why=why;clearScale();drop(0,0);drop(1,400);
 show(RECORDED,'recorded');
}
function swap(){
 S.journal.forEach(row=>{const i=CUST.indexOf(row.customer);if(i>=0)row.customer=CUST[1-i];});
 S.pending=check({...S.run,journal:S.journal});tagOn=[false,false];
 moveTo(pans(S.journal));setPhase('swap');
}
function compare(){
 S.result=check({...S.run,journal:S.journal});S.pending=null;
 tagOn=CUST.map(c=>!!S.result.findings?.some(f=>f.kind==='wrong-customer'&&f.expectedCustomer===c));
 CUST.forEach((c,i)=>put($('tag'+i).querySelector('text'),'This is '+c+'’s money'));
 if(S.timed==null&&(S.result.findings?.filter(f=>f.kind==='wrong-customer').length??0)>=2)S.timed=performance.now()-t0;
 kick();setPhase('bad');
}
function restore(){
 S.journal=clone(S.run.journal);S.result=check({...S.run,journal:S.journal});S.pending=null;tagOn=[false,false];
 moveTo(pans(S.journal));setPhase(S.result.status==='MATCH'?'good':'unsure');
}
const ACTIONS={start:send,busy:()=>{},stopped:()=>S.live.noResend?useRecorded('The live run did not finish.'):send(),sent:swap,swap:compare,bad:restore,good:()=>setPhase('sent'),
 unsure:()=>{if(S.source==='live')useRecorded('Libra could not confirm the live deposits.');else location.href='wallet.html';}};

$('go').addEventListener('click',()=>ACTIONS[S.phase]());
$('recorded').addEventListener('click',()=>{useRecorded('The live run did not finish.');$('go').focus();});
$('proof').addEventListener('click',()=>{renderProof();$('d').showModal();});
$('x').addEventListener('click',()=>$('d').close());
// Return focus to "See the proof" ourselves: Safari and WebKit do not focus a button clicked with the mouse.
$('d').addEventListener('close',()=>{if(!$('proof').hidden)$('proof').focus();});
render();kick();
