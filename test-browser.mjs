// Real-browser checks of both pages: an installed Edge or Chrome, or Playwright's Firefox or WebKit, through playwright-core.
// Run: npm run build && npm run test:browser   (BROWSER=chrome|firefox|webkit instead of Edge)
// Screenshots go to test-screens/ (git-ignored; Firefox and WebKit in subfolders). Playwright cannot emulate
// a phone in Firefox, so its phone size is a 390x760 window with mouse clicks.
// The first page's real live run on testnet is in test-live.mjs (npm run test:live). Here Stellar testnet is cut off
// or answered by an offline stand-in inside the browser, so no test here can send anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright-core';
import {server} from './serve.mjs';

const PORT=4180,URL_='http://127.0.0.1:'+PORT+'/';
const BROWSER=process.env.BROWSER||'edge',ENGINE=BROWSER==='firefox'||BROWSER==='webkit'?BROWSER:'chromium';
const SHOTS='test-screens/'+(ENGINE==='chromium'?'':ENGINE+'/');mkdirSync(SHOTS,{recursive:true});
// WebKit, like Safari by default, leaves links out of the Tab order.
const SKIPS_LINKS=ENGINE==='webkit';
// In WebKit every Playwright screenshot makes the page log one CSP stylesheet refusal; it comes from the test tool,
// not the page (see test-live.mjs, where this was checked in isolation). Nothing else is ignored.
const toolNoise=p=>ENGINE==='webkit'&&/^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive/.test(p);
// The sizes the first page must fit without scrolling.
const DESKTOP={width:1270,height:731},PHONE={width:390,height:760},PHONE_OPTS=ENGINE==='firefox'?{}:{isMobile:true,hasTouch:true,deviceScaleFactor:2};
const SIZES=[['desktop',DESKTOP,{}],['mobile',PHONE,PHONE_OPTS]];
const STELLAR=/^https:\/\/(soroban-testnet|horizon-testnet|friendbot)\.stellar\.org\//;
let browser;
test.before(async()=>{
 for(const f of readdirSync(SHOTS))if(/^page[12]-/.test(f))rmSync(SHOTS+f);
 await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
 browser=ENGINE==='firefox'?await firefox.launch():ENGINE==='webkit'?await webkit.launch()
  :await chromium.launch({channel:BROWSER==='chrome'?'chrome':'msedge'});
});
test.after(async()=>{await browser?.close();server.close();});

async function open(viewport,extra={},path='',ctx=browser){
 const page=await ctx.newPage({viewport,...extra});
 const problems=[],requests=[];
 page.on('pageerror',e=>problems.push(e.message));
 page.on('console',m=>{if(m.type()==='error'&&!toolNoise(m.text()))problems.push(m.text());});
 page.on('request',r=>requests.push(r.url()));
 await page.goto(URL_+path);
 await page.evaluate(()=>document.fonts.ready);
 return {page,problems,requests};
}
// A testnet request the test itself cut off: Chromium logs ERR_INTERNET_DISCONNECTED, Firefox a CORS message naming the host.
const offline=p=>p.filter(x=>!/ERR_INTERNET_DISCONNECTED|Failed to load resource|Cross-Origin Request Blocked: .* https:\/\/(soroban-testnet|horizon-testnet|friendbot)\.stellar\.org\//.test(x));
// Copy buttons. Chromium: read the real clipboard back. Firefox and WebKit let Playwright grant no clipboard-read
// permission, so there the test records exactly what the page handed to the clipboard (writeText, or the
// execCommand fallback) and still lets the real copy happen.
async function clipContext(viewport){
 if(ENGINE==='chromium')return browser.newContext({viewport,permissions:['clipboard-read','clipboard-write']});
 const ctx=await browser.newContext({viewport});
 await ctx.addInitScript(()=>{
  const c=navigator.clipboard,w=c?.writeText?.bind(c);
  if(w)c.writeText=t=>{window.__copied=t;return w(t);};
  const ex=document.execCommand.bind(document);
  document.execCommand=(cmd,...a)=>{if(cmd==='copy')window.__copied=String(document.activeElement?.value??document.getSelection());return ex(cmd,...a);};
 });
 return ctx;
}
const clip=page=>ENGINE==='chromium'?page.evaluate(()=>navigator.clipboard.readText()):page.evaluate(()=>window.__copied);
const text=(page,sel)=>page.locator(sel).textContent();
const press=(page,sel,phone)=>phone&&ENGINE!=='firefox'?page.tap(sel):page.click(sel);
const cli=file=>{
 try{return JSON.parse(execFileSync(process.execPath,['trial.mjs','run3',file],{encoding:'utf8'}));}
 catch(e){return JSON.parse(e.stdout);}
};
async function tabTo(page,id,limit=80,key='Tab'){
 for(let i=0;i<limit;i++){
  await page.keyboard.press(key);
  if(await page.evaluate(x=>document.activeElement?.id===x,id))return;
 }
 throw new Error('could not reach #'+id+' by keyboard');
}
// Page 2 keeps long tables in closed sections: Tab to a section's title and press Enter, as a keyboard user would.
async function openByKeyboard(page,section,limit=80){
 for(let i=0;i<limit;i++){
  await page.keyboard.press('Tab');
  if(await page.evaluate(x=>document.activeElement?.tagName==='SUMMARY'&&document.activeElement.parentElement.id===x,section)){
   await page.keyboard.press('Enter');
   assert.equal(await page.locator('#'+section).evaluate(d=>d.open),true);return;
  }
 }
 throw new Error('could not reach the title of #'+section+' by keyboard');
}
const openAll=page=>page.evaluate(()=>document.querySelectorAll('details').forEach(d=>{d.open=true;}));
// Icon requests (favicon, Apple touch icon) depend on the browser; everything else a page loads is listed exactly.
const own=reqs=>[...new Set(reqs.map(u=>new URL(u).pathname))].filter(p=>!/^\/(favicon\.(ico|svg)|apple-touch-icon\.png)$/.test(p)).sort();
// First page: what the screen says right now.
const screen=page=>page.evaluate(()=>{
 const t=s=>document.querySelector(s).textContent;
 return {h:t('#h'),say:t('#say-text'),progress:t('#progress'),go:t('#go'),busy:document.querySelector('#go').getAttribute('aria-disabled'),
  r1:t('#r1 b'),r1s:document.querySelector('#r1').dataset.s,r2:t('#r2 b'),r2s:document.querySelector('#r2').dataset.s,status:document.querySelector('#r2').dataset.status,
  label:t('#label'),proof:!document.querySelector('#proof').hidden};
});
// The coins on the scale: shown or not, which pan (by x), and the red tag over each.
const coins=page=>page.evaluate(()=>[0,1].map(i=>{
 const c=document.getElementById('coin'+i),m=/translate\(([-\d.e]+) ([-\d.e]+)\)/.exec(c.getAttribute('transform')||'');
 const tag=document.getElementById('tag'+i);
 return {shown:c.style.display!=='none',x:m?+m[1]:null,y:m?+m[2]:null,pan:m?(+m[1]<400?'A':'B'):null,tag:tag.style.display!=='none'?tag.querySelector('text').textContent:null};
}));
// Everything on the first page inside the viewport, with no scrolling either way.
const fits=page=>page.evaluate(()=>{
 const de=document.documentElement,out=[];
 for(const s of ['header','#h','#say','#go','#r1','#r2','.stage svg','footer']){
  const r=document.querySelector(s).getBoundingClientRect();
  if(r.top<0||r.bottom>innerHeight+.5||r.left<0||r.right>innerWidth+.5)out.push(s+' '+JSON.stringify([r.top,r.bottom,r.left,r.right].map(Math.round)));
 }
 if(de.scrollHeight>innerHeight||de.scrollWidth>innerWidth)out.push('scroll '+de.scrollWidth+'x'+de.scrollHeight);
 return out;
});
const shot=(page,name)=>page.screenshot({path:SHOTS+'page1-'+name+'.png',caret:'initial'});
// The recorded deposits (run 3), shown after a live run stopped.
const RECORDED_H='Recorded on 19 December 2026';
const RECORDED_SAY='The live run did not finish. These are two real deposits made earlier: 50 for A, 50 for B. Now make the mistake a real app could make: mix them up.';
const stopped=page=>page.waitForFunction(()=>window.__libraLive?.phase==='stopped',null,{timeout:60000});
const flight=page=>page.waitForTimeout(1500); // coins fly for 1.1 s (plus 160 ms for the second)

// Offline stand-ins for testnet: getNetwork answers, everything else is cut. No transaction can be built or sent.
const fakeNetwork=(route,{friendbot})=>{
 const req=route.request(),u=new URL(req.url());
 if(u.host==='soroban-testnet.stellar.org'){
  const body=JSON.parse(req.postData()??'{}');
  if(body.method==='getNetwork')return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},
   body:JSON.stringify({jsonrpc:'2.0',id:body.id,result:{passphrase:'Test SDF Network ; September 2015',protocolVersion:23}})});
 }
 if(u.host==='friendbot.stellar.org'&&friendbot)return friendbot(route);
 return route.abort('internetdisconnected');
};

test('first page opens on the approved design\'s question, with no request beyond its own files',async()=>{
 const {page,problems,requests}=await open(DESKTOP);
 assert.deepEqual(await screen(page),{h:'Did everyone get their own money?',
  say:'For teams building Stellar wallets and exchanges. Balances can match even when customers have each other’s money. Libra checks who each deposit was sent to.',progress:'',
  go:'Send two test deposits',busy:'false',r1:'Waiting',r1s:'',r2:'Waiting',r2s:'',status:'WAITING',label:'No deposits yet. Made-up customers.',proof:false});
 assert.equal(await text(page,'header a'),'Check your own deposits');
 assert.equal(await page.locator('header a').getAttribute('href'),'wallet.html');
 assert.deepEqual((await coins(page)).map(c=>c.shown),[false,false],'an empty scale until a deposit is confirmed');
 assert.equal(await text(page,'#svgt'),'An empty scale with a pan for customer A and a pan for customer B.');
 assert.equal(await page.locator('main button').count(),1,'one main button');
 assert.deepEqual(await fits(page),[]);
 assert.deepEqual(problems,[]);
 assert.deepEqual(own(requests),['/','/app.js','/fonts/Gabarito-latin-var.woff2','/logo.svg','/styles.css'],'live.js only on Send');
 await page.close();
});

for(const [name,viewport,extra] of SIZES){
 const phone=name==='mobile';
 test('first page ('+name+' '+viewport.width+'x'+viewport.height+'): testnet unreachable, recorded deposits, mix up, check, put it right; every result is the checker\'s and everything fits',async()=>{
  const {page,problems,requests}=await open(viewport,extra);
  const cut=[];
  await page.route(STELLAR,route=>{cut.push(route.request().postData()??route.request().url());return route.abort('internetdisconnected');});
  assert.deepEqual(await fits(page),[],'start');
  await shot(page,name+'-1-start');
  await press(page,'#go',phone);
  await stopped(page);
  let s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go,s.r1,s.r2,s.label,s.proof],['The live run stopped.','Stellar testnet did not answer, so nothing was sent.','Use the recorded deposits',
   'Not checked','Not checked','Live testnet deposits; this run did not finish. Made-up customers.',true]);
  const L=await page.evaluate(()=>window.__libraLive);
  assert.equal(L.stop,'unavailable');
  assert.deepEqual([L.stopInfo.step,L.stopInfo.phase],['network','getNetwork']);assert.match(L.stopInfo.detail,/Failed to fetch|NetworkError|Load failed/);assert.ok(Date.parse(L.stopInfo.at)>0);
  assert.ok(cut.length>=1&&cut.every(x=>!x.includes('sendTransaction')),'nothing was submitted');
  assert.ok(requests.some(u=>u.endsWith('/live.js')),'live.js loaded on demand');
  assert.deepEqual(await fits(page),[],'stopped');
  await shot(page,name+'-3-stopped');

  // the recorded deposits: both coins drop, and the checker's result is shown. The words say they are recorded, with
  // their date, that the live run did not finish and that these are real deposits made earlier, never "Both deposits arrived".
  await press(page,'#go',phone);await flight(page);
  s=await screen(page);
  assert.deepEqual(s,{h:RECORDED_H,say:RECORDED_SAY,progress:'',go:'Mix them up',busy:'false',
   r1:'✓ Match',r1s:'ok',r2:'✓ Correct',r2s:'ok',status:'MATCH',label:'Recorded testnet deposits from 19 December 2026. Made-up customers.',proof:true});
  assert.doesNotMatch(s.h+s.say,/arrived/);
  assert.deepEqual((await page.evaluate(()=>window.__libra)).status,'MATCH');
  let c=await coins(page);
  assert.deepEqual(c.map(x=>[x.shown,x.pan,x.tag]),[[true,'A',null],[true,'B',null]]);
  assert.equal(await text(page,'#svgt'),'A level scale. Customer A holds the deposit for A. Customer B holds the deposit for B.');
  assert.deepEqual(await fits(page),[],'sent');
  await shot(page,name+'-4-recorded');

  await press(page,'#go',phone);await page.waitForTimeout(450);
  await shot(page,name+'-5-during-mix');
  await flight(page);
  s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go,s.r1,s.r2,s.status],['The scale is still level.','Each customer still has 50, so the totals look perfect. Would you notice anything wrong?','Check with Libra','✓ Match','Not checked','NOT CHECKED']);
  c=await coins(page);
  assert.deepEqual(c.map(x=>[x.pan,x.tag]),[['B',null],['A',null]],'the coins changed pans');
  await page.waitForFunction(()=>Math.abs(parseFloat(/rotate\(([-\d.e]+)/.exec(document.getElementById('beam').getAttribute('transform'))[1]))<.3,null,{timeout:8000});
  c=await coins(page);
  assert.ok(Math.abs(c[0].y-c[1].y)<6,'still level: '+JSON.stringify(c));
  assert.deepEqual(await fits(page),[],'swap');
  await shot(page,name+'-6-mixed');

  await press(page,'#go',phone);await page.waitForTimeout(600);
  s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go,s.r1,s.r1s,s.r2,s.r2s,s.status],['Level, but wrong.','A has B’s money and B has A’s. The totals missed it. Libra didn’t.','Put it right','✓ Match','ok','✕ 2 are wrong','bad','MISMATCH']);
  assert.deepEqual((await coins(page)).map(x=>x.tag),['This is A’s money','This is B’s money']);
  const state=await page.evaluate(()=>window.__libra);
  assert.deepEqual(JSON.parse(state.result).findings,cli('fixtures/edited-swapped.json').findings,'browser and CLI findings identical');
  assert.ok(state.timeToBothWrongRowsMs>0);
  assert.deepEqual(await fits(page),[],'checked');
  await shot(page,name+'-7-checked');

  await press(page,'#go',phone);await flight(page);
  s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go,s.r1,s.r2,s.status],['Now it’s right.','Every deposit is back with the person it was sent to.','Try it again','✓ Match','✓ Correct','MATCH']);
  assert.deepEqual((await coins(page)).map(x=>[x.pan,x.tag]),[['A',null],['B',null]]);
  assert.deepEqual(await fits(page),[],'restored');
  await shot(page,name+'-8-put-right');
  await press(page,'#go',phone);
  s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go],[RECORDED_H,RECORDED_SAY,'Mix them up'],'"Try it again" goes back to the recorded deposits; nothing is sent');
  assert.equal(cut.filter(x=>x.includes('sendTransaction')).length,0);
  assert.deepEqual(offline(problems),[]);
  await page.close();
 });
}

test('"See the proof": both W addresses, transactions and event IDs with copy buttons, and the checker\'s verdict per deposit',async()=>{
 const ctx=await clipContext(DESKTOP);
 const {page,problems}=await open(DESKTOP,{},'',ctx);
 await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 await page.click('#go');await stopped(page);
 await page.click('#proof');
 let recs=await text(page,'#recs');
 assert.match(recs,/^Live testnet deposits; this run did not finish\. Made-up customers\.What happenedStellar testnet did not answer, so nothing was sent\.Stopped whilereaching Stellar testnetErrorgetNetwork: .*(Failed to fetch|NetworkError|Load failed)/);
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('#d').evaluate(d=>d.open),false);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'proof','focus returns to See the proof');
 await page.click('#go');await flight(page);await page.click('#go');await flight(page);await page.click('#go');
 await page.click('#proof');
 assert.equal(await page.locator('#d').evaluate(d=>d.open),true);
 recs=await text(page,'#recs');
 const routes=JSON.parse(readFileSync('run3/routes.json','utf8')),input=JSON.parse(readFileSync('run3/input.json','utf8'));
 for(const r of routes)assert.ok(recs.includes(r.w)&&recs.includes(r.id),r.customer);
 for(const x of ['a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900','dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c',
  '0027211671541989376-0000000000',input.pool,input.hashes[0],input.sender])assert.ok(recs.includes(x),x);
 assert.match(recs,/^Recorded testnet deposits from 19 December 2026\. Made-up customers\.A50 XLM sent to ACredited toCustomer B, the wrong customer/);
 assert.match(recs,/B50 XLM sent to BCredited toCustomer A, the wrong customer/);
 assert.match(recs,/Rows 1 and 2: credited to the wrong customer\./);
 assert.match(recs,/Expected A 50 XLM, B 50 XLM\. Credited A 50 XLM, B 50 XLM\./);
 assert.deepEqual(await page.locator('#recs dd.w').evaluateAll(e=>e.map(x=>x.className)),['w bad','w bad']);
 const links=await page.locator('#recs a').evaluateAll(a=>a.map(x=>x.href));
 assert.deepEqual(await page.locator('#recs .xnote').evaluateAll(e=>e.map(x=>x.closest('dd').previousElementSibling.textContent+': '+x.textContent)),
  ['Transaction','Transaction'].map(d=>d+': This explorer can’t show this newer address type yet, so the receiver looks blank there.'),'one explorer note beside each deposit link, none on the contract set-up');
 assert.deepEqual(links,['a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900','dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c',input.hashes[0]].map(h=>'https://stellar.expert/explorer/testnet/tx/'+h));
 await page.click('#recs button[aria-label="Copy customer B’s deposit address"]');
 assert.equal(await clip(page),routes[1].w);
 await page.click('#recs button[aria-label="Copy deposit A’s event ID"]');
 assert.equal(await clip(page),'0027211671541989376-0000000000');
 await page.screenshot({path:SHOTS+'page1-desktop-9-proof.png'});
 await page.click('#x');
 // after "Put it right" the same cards say the right customer
 await page.click('#go');await flight(page);await page.click('#proof');
 assert.deepEqual(await page.locator('#recs dd.w').evaluateAll(e=>e.map(x=>x.className+' '+x.textContent)),['w ok Customer A','w ok Customer B']);
 assert.deepEqual(offline(problems),[]);
 await ctx.close();
});

test('first page by keyboard only: the one main button, then See the proof; visible focus',async()=>{
 const {page}=await open(DESKTOP);
 await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 if(SKIPS_LINKS){
  // WebKit, like Safari by default, leaves links out of the Tab order: the link still takes focus and shows its ring.
  assert.notEqual(await page.locator('#own').evaluate(a=>{a.focus();return getComputedStyle(a).outlineStyle;}),'none');
  await page.evaluate(()=>document.activeElement.blur());
 }else{
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Check your own deposits');
 }
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'go');
 assert.notEqual(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none','visible focus ring');
 await page.keyboard.press('Enter');await stopped(page);
 for(const want of ['Use the recorded deposits','Mix them up','Check with Libra','Put it right','Try it again']){
  assert.equal(await page.evaluate(()=>document.activeElement.id),'go','focus stays on the main button');
  assert.equal(await text(page,'#go'),want);
  await page.keyboard.press('Enter');await flight(page);
 }
 assert.equal((await screen(page)).go,'Mix them up');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'proof');
 await page.keyboard.press('Enter');
 assert.equal(await page.locator('#d').evaluate(d=>d.open),true);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'x','focus moves into the sheet');
 await page.keyboard.press('Enter');
 assert.equal(await page.locator('#d').evaluate(d=>d.open),false);
 await page.close();
});

test('the motion: coins drop and fly between pans; reduced motion moves them at once',async()=>{
 const {page}=await open(DESKTOP);
 await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 await page.click('#go');await stopped(page);
 await page.click('#go');await page.waitForTimeout(250);
 const falling=await coins(page);
 await flight(page);
 const landed=await coins(page);
 assert.ok(falling[0].y<landed[0].y-50,'coin A is still falling at 250 ms '+JSON.stringify({falling,landed}));
 await page.click('#go');await page.waitForTimeout(450);
 const mid=await coins(page);
 assert.ok(mid.every((c,i)=>Math.abs(c.x-landed[i].x)>20&&Math.abs(c.x-landed[1-i].x)>20),'both coins are in the air at 450 ms '+JSON.stringify(mid));
 await flight(page);
 const swapped=await coins(page);
 assert.ok(Math.abs(swapped[0].x-landed[1].x)<2&&Math.abs(swapped[1].x-landed[0].x)<2,'each coin ends in the other pan');
 await page.close();
 const r=await open(DESKTOP);
 await r.page.emulateMedia({reducedMotion:'reduce'});
 await r.page.route(STELLAR,x=>x.abort('internetdisconnected'));
 await r.page.click('#go');await stopped(r.page);await r.page.click('#go');await r.page.waitForTimeout(100);
 const a=await coins(r.page);assert.deepEqual(a.map(x=>x.pan),['A','B']);
 await r.page.click('#go');await r.page.waitForTimeout(100);
 const b=await coins(r.page);
 assert.deepEqual(b.map(x=>x.pan),['B','A'],'reduced motion: the coins are in the other pans at once');
 assert.ok(Math.abs(b[0].x-a[1].x)<1&&Math.abs(b[0].y-a[1].y)<1);
 await r.page.close();
});

test('while sending: "Waiting" in both results, short progress, no coin before a deposit is confirmed, the button does nothing',async()=>{
 const {page}=await open(DESKTOP);
 let release;const held=new Promise(r=>{release=r;});
 await page.route(STELLAR,route=>fakeNetwork(route,{friendbot:async r=>{await held;return r.abort('internetdisconnected');}}));
 await page.click('#go');
 await page.waitForFunction(()=>window.__libraLive?.steps?.account?.state==='active');
 const s=await screen(page);
 assert.deepEqual([s.h,s.say,s.progress,s.go,s.busy,s.r1,s.r2,s.status,s.label,s.proof],['Sending 50 to each customer','Two deposits are on their way to two different addresses.',
  'Making a throwaway test account…','Sending…','true','Waiting','Waiting','WAITING','Live testnet deposits, being made now. Made-up customers.',false]);
 assert.deepEqual((await coins(page)).map(c=>c.shown),[false,false],'no deposit is confirmed, so no coin');
 await page.click('#go',{force:true}); // aria-disabled: Playwright would wait for it to be enabled
 assert.equal(await page.evaluate(()=>window.__libraLive.phase),'running','pressing again starts nothing');
 assert.deepEqual(await fits(page),[]);
 await shot(page,'desktop-2-sending');
 release();
 await stopped(page);
 await page.close();
});

for(const [name,viewport,extra] of SIZES){
 test('when the testnet faucet fails ('+name+'): one short sentence, nothing sent, recorded deposits offered, all in view',async()=>{
  const {page,problems}=await open(viewport,extra);
  await page.route(STELLAR,route=>fakeNetwork(route,{friendbot:r=>r.fulfill({status:502,headers:{'access-control-allow-origin':'*'},body:'bad gateway'})}));
  await press(page,'#go',name==='mobile');
  await stopped(page);
  const L=await page.evaluate(()=>window.__libraLive);
  assert.equal(L.stop,'unavailable');
  assert.deepEqual([L.stopInfo.step,L.stopInfo.phase,L.stopInfo.detail],['account','friendbot','HTTP 502 bad gateway']);
  const s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go],['The live run stopped.','The testnet faucet refused, so nothing was sent.','Use the recorded deposits']);
  assert.deepEqual(await fits(page),[]);
  if(name==='mobile')await shot(page,'mobile-2-faucet-failed');
  await press(page,'#go',name==='mobile');await flight(page);
  const r=await screen(page);
  assert.deepEqual([r.h,r.say,r.label],[RECORDED_H,RECORDED_SAY,'Recorded testnet deposits from 19 December 2026. Made-up customers.']);
  assert.deepEqual(await fits(page),[],'recorded');
  assert.deepEqual(problems.filter(p=>!/ERR_INTERNET_DISCONNECTED|Failed to load resource|502/.test(p)),[]);
  await page.close();
 });
}

test('opens directly from disk with no server',async()=>{
 const page=await browser.newPage();
 await page.goto(new URL('dist/index.html',import.meta.url).href);
 assert.equal(await text(page,'#go'),'Send two test deposits');
 await page.goto(new URL('dist/wallet.html',import.meta.url).href);
 assert.equal(await page.locator('#status').getAttribute('data-status'),'MATCH');
 await page.close();
});

// ---------- page 2: check your own deposits ----------
const status=page=>page.locator('#status').getAttribute('data-status');
const highlighted=page=>page.evaluate(()=>{
 const b=[...document.querySelectorAll('.steps-bar button.primary')].map(x=>x.id);
 const nd=document.querySelector('#next-demo'),demo=!!nd&&!nd.hidden;
 return demo?(b.length?'both':'next-demo'):(b.length===1?b[0]:'count '+b.length);
});
const libra=page=>page.evaluate(()=>window.__libra);

test('page 2: the demo\'s two-customer runs, with the run selector, swap, check and restore',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html#run3');
 assert.equal(await page.locator('#sample-select option:checked').textContent(),'Recorded · Run 3 · two equal 50 test XLM deposits');
 assert.equal(await page.locator('#evidence-label').textContent(),'Recorded testnet replay');
 assert.match(await text(page,'#scope'),/ledgers 6335710–6335712/,'ledger numbers sit in the closed section');assert.doesNotMatch(await text(page,'#evidence-note'),/ledger|RPC/);
 assert.match(await text(page,'#context'),/^Recorded testnet replay · made-up customers A and B · runs only in this tab$/);
 assert.equal(await status(page),'MATCH');
 assert.equal(await highlighted(page),'btn-swap');
 await page.click('#btn-swap');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await page.locator('#journal-label').textContent(),'Local edited copy');
 await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 assert.equal(await page.locator('#balance-check').getAttribute('class'),'check match','Balances stays right');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Rows 1 and 2: credited to the wrong customer\./);
 assert.deepEqual(JSON.parse((await libra(page)).result).findings,cli('fixtures/edited-swapped.json').findings);
 const f=await text(page,'#findings');
 for(const s of ['9007199254740992','9007199254740993','a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900','Customer A, 50 XLM','Customer B, 50 XLM'])assert.ok(f.includes(s),s);
 assert.deepEqual(await page.locator('#balances strong').allTextContents(),['0 XLM','0 XLM','0 XLM']);
 await page.screenshot({path:SHOTS+'page2-run3-after-swap.png',fullPage:true});
 await page.click('#btn-restore');
 assert.equal(await status(page),'MATCH');
 assert.equal(await highlighted(page),'next-demo');
 // the fresh run is labelled separately and finds the same swap
 await page.selectOption('#sample-select',{label:'Fresh · Fresh run · two equal 50 test XLM deposits (22 Dec 2026)'});
 assert.equal(await page.locator('#evidence-label').textContent(),'Fresh testnet run');
 assert.match(await text(page,'#context'),/^Fresh testnet run · made-up customers/);
 await page.click('#btn-swap');await page.click('#btn-compare');
 const fr=JSON.parse((await libra(page)).result).findings;
 assert.deepEqual(fr.map(x=>[x.row,x.expectedCustomer,x.observedCustomer,x.routingId]),[[1,'A','B','9007199254740992'],[2,'B','A','9007199254740993']]);
 assert.ok(fr.every(x=>x.hash!=='a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900'));
 assert.deepEqual(problems,[]);
 await page.close();
});

test('page 2: imported credits files for run 3 use the same checker as the CLI; files on disk unchanged',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html#run3');
 const cases={'staging-clean':'MATCH','edited-swapped':'MISMATCH','edited-missing':'MISMATCH','edited-duplicate':'MISMATCH','edited-one-stroop':'MISMATCH','invalid-units':'INVALID EXPORT','invalid-not-json':'INVALID EXPORT'};
 for(const [name,expected] of Object.entries(cases)){
  await page.setInputFiles('#file-input','fixtures/'+name+'.json');
  await page.waitForFunction(()=>document.querySelector('#journal-label').textContent==='Imported local file');
  assert.equal(await status(page),expected,name);
  assert.equal(await highlighted(page),'btn-restore',name);
  const fromCli=cli('fixtures/'+name+'.json');
  assert.equal(fromCli.status,expected,name);
  if(expected==='INVALID EXPORT')assert.ok((await text(page,'#status')).includes(fromCli.reason),name);
  else assert.deepEqual(JSON.parse((await libra(page)).result),fromCli,name);
  if(name==='edited-missing'){
   assert.match(await text(page,'#findings'),/Confirmed deposit has no journal posting[\s\S]*dc6479f50c45e15c/i);
   assert.match(await text(page,'#status'),/1 deposit not credited/);
  }
  if(name==='invalid-not-json')await page.screenshot({path:SHOTS+'page2-invalid-import.png'});
  await page.click('#btn-restore');
  assert.equal(await page.locator('#sample-select option:checked').textContent(),'Recorded · Run 3 · two equal 50 test XLM deposits');
 }
 for(const line of readFileSync('evidence/fixtures.sha256','utf8').trim().split(/\r?\n/)){
  const [sum,file]=line.split(/\s+\*?/);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),sum,file);
 }
 await page.close();
});

test('page 2 by keyboard: edit one amount on run 3, check; every digit shown',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html#run3');
 await openByKeyboard(page,'journal-sec');
 await tabTo(page,'units-0');
 await page.keyboard.press('Control+A');await page.keyboard.type('500000001');await page.keyboard.press('Tab');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await highlighted(page),'btn-compare');
 await tabTo(page,'btn-compare',80,'Shift+Tab');await page.keyboard.press('Enter'); // Check is above the table: back up, not round the browser
 assert.equal(await status(page),'MISMATCH');
 assert.match(await text(page,'#findings'),/Credited with the wrong amount/);
 assert.match(await text(page,'#findings'),/Customer A, 50\.0000001 XLM/,'every digit shown, never rounded');
 assert.match(await text(page,'#balances'),/\+0\.0000001 XLM/);
 assert.match(await text(page,'#balance-check'),/Off[\s\S]*A off by \+0\.0000001 XLM/);
 await page.close();
});

const WR='wallets/run1797957622971';
test('page 2, 5-customer wallet scan: the swap works with no setup',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html#proof');
 assert.equal(await page.locator('#sample-select option:checked').textContent(),'5-customer proof run · 18 routed deposits');
 assert.equal(await text(page,'header a'),'Back to the demo');
 assert.match(await text(page,'#context'),/^Recorded testnet scan · made-up customers/);
 assert.equal(await highlighted(page),'btn-swap');
 assert.equal(await status(page),'MATCH');
 await page.screenshot({path:SHOTS+'page2-desktop-before.png'});
 await page.click('#btn-swap');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await highlighted(page),'btn-compare');
 await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 assert.equal(await highlighted(page),'btn-restore');
 assert.equal(await page.locator('#balance-check').getAttribute('class'),'check match');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Wrong credits: 2[\s\S]*No known customer: 0[\s\S]*Rows 15 and 16: credited to the wrong customer\. Every customer balance still matches\./);
 const ui=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 let out;try{out=execFileSync(process.execPath,['wallet-check.mjs',WR+'/evidence-routed-only',WR+'/routes.json','fixtures/wallet-swapped-same-tx.json'],{encoding:'utf8'});}catch(e){assert.equal(e.status,1);out=e.stdout;}
 assert.deepEqual(ui,JSON.parse(out),'browser and CLI results identical');
 assert.equal(ui.findings[0].hash,ui.findings[1].hash,'both rows are in one transaction');
 await page.screenshot({path:SHOTS+'page2-desktop-after-swap.png',fullPage:true});
 await page.click('#btn-restore');
 assert.equal(await status(page),'MATCH');
 assert.equal(await highlighted(page),'next-demo');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('page 2: wrong credits counted apart from deposits with no known customer; table fits; full IDs copy',async()=>{
 const ctx=await clipContext({width:1280,height:900});
 const {page,problems,requests}=await open({width:1280,height:900},{},'wallet.html#proof-full',ctx);
 await page.click('#deposits-sec summary');
 assert.equal(await status(page),'MISMATCH');
 assert.match(await text(page,'#status'),/3 deposits with no known customer[\s\S]*Wrong credits: 0[\s\S]*No known customer: 3/);
 assert.equal(await page.locator('#deposits tbody tr').count(),21);
 assert.equal(await page.locator('#journal tbody tr').count(),18);
 const f=await text(page,'#findings');
 assert.match(f,/Deposit has no routing ID/i);
 assert.equal((f.match(/✗ Deposit routing ID is not in the route map/g)||[]).length,2);
 assert.match(f,/text "1002"/);
 assert.match(await text(page,'#scope'),/5 RPC pages read in sequence/);
 await page.click('#btn-swap');await page.click('#btn-compare');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Wrong credits: 2[\s\S]*No known customer: 3/);
 const fit=await page.evaluate(()=>{const r=document.querySelector('#deposits').closest('.scroll');
  const h=[...document.querySelectorAll('#deposits tbody td:first-child .id')].map(e=>e.getBoundingClientRect().height);
  return {over:r.scrollWidth-r.clientWidth,maxIdHeight:Math.max(...h),lineHeight:parseFloat(getComputedStyle(document.querySelector('#deposits .id')).lineHeight)||20};});
 assert.ok(fit.over<=0,'deposits table needs no sideways scroll: '+fit.over+'px');
 assert.ok(fit.maxIdHeight<=fit.lineHeight+2,'event IDs on one line: '+JSON.stringify(fit));
 const ui=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 const labels=await page.locator('#deposits button').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label')));
 for(const d of ui.deposits){
  assert.ok(labels.some(l=>l.endsWith(' '+d.eventId)),'copy for '+d.eventId);
  assert.ok(labels.some(l=>l.endsWith(' '+d.hash)),'copy for '+d.hash);
 }
 const last=ui.deposits.at(-1);
 await page.click('#deposits button[aria-label="Copy full transaction hash '+last.hash+'"]');
 assert.equal(await clip(page),last.hash);
 await page.click('#deposits button[aria-label="Copy event ID '+last.eventId+'"]');
 assert.equal(await clip(page),last.eventId);
 assert.deepEqual(problems,[]);
 assert.deepEqual(own(requests),['/fonts/Gabarito-latin-var.woff2','/logo.svg','/styles.css','/wallet-app.js','/wallet.html']);
 await ctx.close();
});

test('page 2: text-memo run shows number 123 and text "123" as different routes',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html#text');
 assert.match(await text(page,'main'),/numeric memos and text memos \(UTF-8\)/);
 const d=await text(page,'#deposits');
 assert.match(d,/number 123 · memo IDalice/);
 assert.match(d,/text "123" · memo textbob/);
 assert.match(d,/text "café-7" · memo textcarol/);
 assert.match(await text(page,'#findings'),/unsupported routing ID[\s\S]*not UTF-8/i);
 assert.match(await text(page,'#status'),/Wrong credits: 0[\s\S]*No known customer: 3/);
 await page.click('#btn-swap');await page.click('#btn-compare');
 const r=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 assert.deepEqual(r.findings.filter(x=>x.kind==='wrong-customer').map(x=>[x.routingType,x.routingId]),[['id','123'],['text','123']]);
 await page.close();
});

test('page 2: importing your own wallet files; an expired range is INCONCLUSIVE; a scan imported on a run switches to the wallet check',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html');
 await page.setInputFiles('#file-input',['scans/expired-range/scan.json','scans/expired-range/envelopes.json']);
 await page.waitForFunction(()=>document.querySelector('#evidence-label').textContent==='Imported scan');
 assert.equal(await status(page),'INCONCLUSIVE');
 assert.match(await text(page,'#status'),/Can't tell[\s\S]*older than the RPC's retained history/);
 assert.equal(await highlighted(page),'btn-restore');
 await page.click('#btn-restore');
 await page.setInputFiles('#file-input',['fixtures/wallet-no-event-ids.json']);
 await page.waitForFunction(()=>document.querySelector('#journal-label').textContent==='Imported local file');
 assert.equal((await text(page,'#findings')).match(/Posting needs an event ID/gi).length,4);
 await page.setInputFiles('#file-input',['fixtures/invalid-not-json.json']);
 await page.waitForFunction(()=>document.querySelector('#status').dataset.status==='INVALID EXPORT');
 assert.match(await text(page,'#status'),/not valid JSON/);
 await page.selectOption('#sample-select',{label:'Recorded · Run 3 · two equal 50 test XLM deposits'});
 await page.setInputFiles('#file-input',['scans/expired-range/scan.json','scans/expired-range/envelopes.json']);
 await page.waitForFunction(()=>document.querySelector('#evidence-label').textContent==='Imported scan');
 assert.equal(await page.locator('#sample-select option:checked').textContent(),'5-customer proof run · 18 routed deposits');
 await page.close();
});

test('page 2 keyboard only: swap, check, restore, then the instructions',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html');
 assert.equal(await status(page),'MATCH');
 await tabTo(page,'btn-swap');await page.keyboard.press('Enter');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-compare');
 assert.notEqual(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MISMATCH');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-restore');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MATCH');
 if(SKIPS_LINKS)await page.locator('#next-demo a').focus(); // WebKit skips links on Tab, as Safari does by default
 else await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.textContent),'How to check your own deposits ↓');
 await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'how-h','the link moves focus to the instructions');
 await page.close();
});

test('page 2 on a 390x760 phone: no sideways scroll, touch targets, readable text',async()=>{
 for(const hash of ['#proof','#run3']){
  const {page,problems}=await open(PHONE,PHONE_OPTS,'wallet.html'+hash);
  await press(page,'#btn-swap',true);await press(page,'#btn-compare',true);
  assert.equal(await status(page),'MISMATCH');
  await openAll(page); // the tables in the closed sections must fit too
  const r=await page.evaluate(()=>({over:document.documentElement.scrollWidth-document.documentElement.clientWidth,
   small:[...document.querySelectorAll('.steps-bar button,.buttons button')].filter(b=>b.getBoundingClientRect().height<44).length,
   minFont:Math.min(...[...document.querySelectorAll('.check p,.step,.lead,.kv dd,.note')].map(e=>parseFloat(getComputedStyle(e).fontSize)))}));
  assert.ok(r.over<=0,hash+': horizontal overflow '+r.over+'px');
  assert.equal(r.small,0,hash+': buttons at least 44px tall');
  assert.ok(r.minFont>=14,hash+': min font '+r.minFont);
  await page.screenshot({path:SHOTS+'page2-mobile'+(hash==='#run3'?'-run3':'')+'.png'});
  assert.deepEqual(problems,[]);
  await page.close();
 }
});

test('page 2 starts with three short steps, then the result; tables, details and file formats are closed',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html');
 assert.deepEqual(await page.locator('.get > li h2').allTextContents(),['1Get your deposits','2Add your customer list and credits','3Press Check']);
 const top=s=>page.locator(s).evaluate(e=>e.getBoundingClientRect().top+scrollY);
 const steps=await page.locator('.get').evaluate(e=>e.getBoundingClientRect().bottom+scrollY);
 assert.ok(steps<await top('#result')&&await top('#result')<await top('#findings-h')&&await top('#findings-h')<await top('#journal-sec'),'steps, then the result, then the closed sections');
 assert.deepEqual(await page.locator('details').evaluateAll(d=>d.map(x=>[x.id,x.open])),
  [['journal-sec',false],['deposits-sec',false],['balances-sec',false],['scope-sec',false],['how',false]]);
 assert.doesNotMatch(await text(page,'#step'),/Step \d of 3/,'the hint does not compete with the three steps');
 assert.doesNotMatch(await text(page,'#evidence-note'),/ledger|RPC|\d{7}/,'step 1 says in plain words what the deposits are');
 assert.match(await text(page,'#scope'),/ledgers 6386797–6386821, read from RPC in 5 pages/,'ledger and RPC details are in the closed section');
 const gaps=await page.evaluate(()=>{const b=s=>document.querySelector(s).getBoundingClientRect();
  return {hint:b('.steps-bar').top-b('#step').bottom,step1:b('#btn-import-scan').top-b('#evidence-note').bottom,step2:b('#btn-import').top-b('#journal-note').bottom,after:b('#import-note').top-b('#btn-export').bottom};});
 for(const [k,v] of Object.entries(gaps))assert.ok(v>=12,'space between text and buttons ('+k+'): '+v+'px');
 assert.equal(await page.locator('.cmd').evaluateAll(c=>c.filter(x=>/^\s*[.,;]/.test(x.nextSibling?.textContent||'')).length),0,'no stray full stop after a code box');
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#btn-import-scan')]);
 assert.ok(chooser.isMultiple(),'step 1 opens the file picker');
 await page.click('#btn-swap');await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 await page.click('#btn-restore'); // the instructions link appears once the try-out is done
 await page.click('#next-demo a');
 assert.equal(await page.locator('#how').evaluate(d=>d.open),true,'the link opens the instructions');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'how-h');
 const deep=await open(DESKTOP,{},'wallet.html#how-h');
 assert.equal(await deep.page.locator('#how').evaluate(d=>d.open),true,'an address naming a closed section opens it');
 assert.deepEqual([...problems,...deep.problems],[]);
 await deep.page.close();await page.close();
});

test('page 2, step 1: one short line says how to get a scan and links to the instructions, which it opens',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html');
 assert.equal(await text(page,'#scan-help'),'Make this file with scan.mjs. See How to check your own deposits.');
 assert.equal(await page.locator('#how').evaluate(d=>d.open),false);
 await page.click('#scan-help a');
 assert.equal(await page.locator('#how').evaluate(d=>d.open),true,'the link opens the instructions');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'how-h');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('page 2 with a malformed address (#%) still loads the sample and shows its result',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html#%');
 assert.equal(await status(page),'MATCH');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('page 2 refuses a file over 2 MB before reading it',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html');
 await page.evaluate(()=>{window.__read=0;const t=File.prototype.text;File.prototype.text=function(){window.__read++;return t.call(this);};});
 await page.setInputFiles('#file-input',{name:'big.json',mimeType:'application/json',buffer:Buffer.alloc(2_000_001,32)});
 await page.waitForFunction(()=>document.querySelector('#status').dataset.status==='INVALID EXPORT');
 assert.match(await text(page,'#status'),/big\.json is 2000001 bytes; the limit is 2000000/);
 assert.equal(await page.evaluate(()=>window.__read),0,'the file was not read');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('npm start: a missing file or a bad address gets 404 and the server keeps running',async()=>{
 const {spawn}=await import('node:child_process');
 const port=4193,child=spawn(process.execPath,['start.mjs'],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
 let err='',out='';child.stderr.on('data',d=>err+=d);
 await new Promise((ok,no)=>{child.stdout.on('data',d=>{out+=d;if(out.includes('Libra on http'))ok();});child.once('exit',()=>no(new Error('server exited: '+err)));});
 try{
  const get=async p=>(await fetch('http://127.0.0.1:'+port+p)).status;
  for(const p of ['/robots.txt','/missing.js','/%','/%E0%A4%A']){assert.equal(await get(p),404,p);}
  assert.equal(await get('/'),200,'still running after the bad requests');
  assert.equal(child.exitCode,null);assert.equal(err,'');
 }finally{child.kill();}
});

test('the built site ships the Apache-2.0 licence texts of the bundled Stellar SDK and js-xdr',async()=>{
 for(const f of ['stellar-sdk-LICENSE.txt','js-xdr-LICENSE.txt']){
  assert.match(readFileSync('dist/licenses/'+f,'utf8'),/Apache License\s+Version 2\.0, January 2004/,f);
  assert.equal((await fetch(URL_+'licenses/'+f)).status,200,f);
 }
});

test('logo beside the name on both pages; favicon, Apple touch icon and 1200x630 link preview',async()=>{
 const png=f=>{const b=readFileSync(f);assert.equal(b.toString('latin1',1,4),'PNG',f);return [b.readUInt32BE(16),b.readUInt32BE(20)];};
 assert.deepEqual(png('web/og.png'),[1200,630]);
 assert.deepEqual(png('web/apple-touch-icon.png'),[180,180]);
 const ico=readFileSync('web/favicon.ico'),n=ico.readUInt16LE(4),sizes=[];
 for(let i=0;i<n;i++){const e=6+16*i,off=ico.readUInt32LE(e+12);sizes.push(ico[e]);assert.equal(ico.toString('latin1',off+1,off+4),'PNG');}
 assert.deepEqual(sizes,[16,32,48]);
 for(const f of ['logo.svg','favicon.svg']){
  const colours=[...new Set(readFileSync('web/'+f,'utf8').match(/#[0-9a-f]{6}/gi))].sort();
  assert.deepEqual(colours,['#2b3210','#b4cb50'],f+': olive and avocado only');
 }
 for(const path of ['','wallet.html']){
  const {page,problems}=await open(DESKTOP,{},path);
  const logo=await page.locator('header .logo').evaluate(l=>{const i=l.querySelector('img'),r=i.getBoundingClientRect();
   return {text:l.textContent,src:i.getAttribute('src'),alt:i.alt,loaded:i.complete&&i.naturalWidth>0,w:Math.round(r.width)};});
  assert.deepEqual(logo,{text:'Libra',src:'logo.svg',alt:'',loaded:true,w:logo.w},path);
  assert.ok(logo.w>=20&&logo.w<=32,'logo sized to the name: '+logo.w);
  const links=await page.locator('link[rel~="icon"],link[rel="apple-touch-icon"]').evaluateAll(l=>l.map(x=>x.rel+' '+x.getAttribute('href')));
  assert.deepEqual(links,['icon favicon.ico','icon favicon.svg','apple-touch-icon apple-touch-icon.png']);
  for(const f of ['favicon.ico','favicon.svg','apple-touch-icon.png','og.png']){
   const r=await page.request.get(URL_+f);assert.equal(r.status(),200,f);
  }
  if(!path){
   const meta=await page.locator('meta[property^="og:"],meta[name="twitter:card"]').evaluateAll(m=>Object.fromEntries(m.map(x=>[x.getAttribute('property')||x.name,x.content])));
   assert.equal(meta['og:image'],'og.png');assert.equal(meta['og:image:width'],'1200');assert.equal(meta['og:image:height'],'630');
   assert.equal(meta['og:title'],'Libra · did everyone get their own money?');assert.equal(meta['twitter:card'],'summary_large_image');
   assert.deepEqual(await fits(page),[],'the first page still fits with the logo');
  }
  assert.deepEqual(problems,[]);
  await page.close();
 }
});

test('accessibility: axe finds no WCAG 2.1 A/AA problems on either page, at every step, desktop and phone, with the proof open',async()=>{
 const axe=readFileSync('node_modules/axe-core/axe.min.js','utf8');
 const report=[];
 const run=async(page,where)=>{
  if(!await page.evaluate(()=>!!window.axe))await page.addScriptTag({content:axe});
  const r=await page.evaluate(()=>axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
  for(const v of r.violations)report.push(where+': '+v.id+' ('+v.impact+') '+v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' | '));
 };
 for(const [name,vp,extra] of SIZES){
  const page=await browser.newPage({viewport:vp,...extra,bypassCSP:true}); // only so the test can inject axe
  await page.route(STELLAR,r=>r.abort('internetdisconnected'));
  await page.goto(URL_);
  await run(page,'index '+name+' start');
  await page.click('#go');await stopped(page);await run(page,'index '+name+' stopped');
  for(const step of ['sent','swap','bad','good']){await page.click('#go');await flight(page);await run(page,'index '+name+' '+step);}
  await page.click('#proof');await run(page,'index '+name+' proof');
  await page.close();
  for(const path of ['wallet.html#proof','wallet.html#proof-full','wallet.html#run3']){
   const p=await browser.newPage({viewport:vp,...extra,bypassCSP:true});
   await p.goto(URL_+path);
   await run(p,path+' '+name+' before');
   await p.click('#btn-swap');await p.click('#btn-compare');
   await run(p,path+' '+name+' after');
   await openAll(p);await run(p,path+' '+name+' sections open');
   await p.close();
  }
 }
 assert.deepEqual(report,[]);
});

test('style rules (UI_STYLE.md): Gabarito from this site, the design\'s colours, one dark main button, no shadows, gradients or capitals, code font only for IDs',async()=>{
 for(const path of ['','wallet.html#proof']){
  const {page,requests}=await open(DESKTOP,{},path);
  if(path){await page.click('#btn-swap');await page.click('#btn-compare');}
  else{await page.route(STELLAR,r=>r.abort('internetdisconnected'));await page.click('#go');await stopped(page);await page.click('#go');await flight(page);}
  await page.mouse.move(0,0);
  const r=await page.evaluate(async()=>{
   await document.fonts.ready;
   const all=[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length);
   const cs=e=>getComputedStyle(e);
   const filled=all.filter(e=>e.tagName==='BUTTON'&&cs(e).backgroundColor==='rgb(43, 50, 16)').map(e=>e.id);
   const caps=all.filter(e=>cs(e).textTransform==='uppercase').length;
   const shadows=all.filter(e=>cs(e).boxShadow!=='none'||cs(e).textShadow!=='none').length;
   const gradients=all.filter(e=>cs(e).backgroundImage!=='none').length;
   const mono=all.filter(e=>/monospace|Consolas|Menlo/.test(cs(e).fontFamily)&&e.childElementCount===0&&e.textContent.trim());
   const monoNotId=mono.filter(e=>!e.classList.contains('id')&&!e.classList.contains('err')).map(e=>e.tagName+'.'+e.className);
   const shout=[...document.body.querySelectorAll('*')].filter(e=>e.childElementCount===0&&!e.closest('.id,code,.cmd')&&/\b[A-Z]{5,}\b/.test(e.textContent)).map(e=>e.textContent.slice(0,40));
   return {gabarito:document.fonts.check('900 16px Gabarito'),family:cs(document.body).fontFamily,filled,caps,shadows,gradients,monoNotId,shout,
    page:cs(document.body).backgroundColor,ink:cs(document.body).color,foot:cs(document.querySelector('footer')).backgroundColor};
  });
  assert.ok(r.gabarito&&/^"?Gabarito/.test(r.family),'Gabarito loaded: '+r.family);
  assert.deepEqual(r.filled,[path?'btn-restore':'go'],path+': one dark, filled main button');
  assert.equal(r.caps,0);assert.equal(r.shadows,0);assert.equal(r.gradients,0);
  assert.deepEqual(r.monoNotId,[],path+': code font only for IDs');
  assert.deepEqual(r.shout,[],path+': no words in capitals');
  assert.deepEqual([r.page,r.ink,r.foot],['rgb(180, 203, 80)','rgb(43, 50, 16)','rgb(43, 50, 16)']);
  assert.ok(requests.some(u=>u.endsWith('/fonts/Gabarito-latin-var.woff2')),'font served from this site');
  assert.ok(requests.every(u=>u.startsWith(URL_)||STELLAR.test(u)),'no third-party requests beyond Stellar testnet (cut off here) after Send');
  await page.close();
 }
 assert.equal(createHash('sha256').update(readFileSync('web/fonts/Gabarito-latin-var.woff2')).digest('hex'),'780dd129f53815f23c37d4b786c98139c3cfa3086c391ec0bb9aa40d26e7a8fe','the font file of the approved design');
 assert.match(readFileSync('web/fonts/Gabarito-OFL.txt','utf8'),/SIL Open Font License, Version 1\.1/);
});
