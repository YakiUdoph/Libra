// Live Stellar testnet checks of the browser demo, in a real browser. NOT part of CI: each full run sends
// three real testnet transactions from a throwaway Friendbot account made inside the page.
// Run: npm run test:live
//   BROWSER=chrome|firefox|webkit  another browser (default Edge)      LIVE_URL=...  test another static server
//   LIVE_SOAK=20 LIVE_PAUSE=20     only the soak: N full runs in a row, a pause in seconds between them, every third on a phone size
// Every run, passed or not, appends one line to evidence/live-browser-runs.txt: the time, the browser and size, each
// step's time after Send, the public transaction hashes, and for a stop the exact step, phase, error and time, plus
// every failed or error-status request to the Stellar hosts. No key ever leaves the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync,mkdirSync} from 'node:fs';
import {chromium,firefox,webkit} from 'playwright-core';
import {server} from './serve.mjs';

const PORT=4181,URL_=process.env.LIVE_URL||'http://127.0.0.1:'+PORT+'/';
const SHOTS='evidence/screens/'+(['firefox','webkit'].includes(process.env.BROWSER)?process.env.BROWSER+'/':''),LOG='evidence/live-browser-runs.txt';mkdirSync(SHOTS,{recursive:true});
const BROWSER=process.env.BROWSER||'edge',SOAK=Number(process.env.LIVE_SOAK||0),PAUSE=Number(process.env.LIVE_PAUSE||20);
const DESKTOP={width:1270,height:731},PHONE={width:390,height:760};
// Firefox has no mobile emulation in Playwright: the phone size there is the viewport only.
const PHONE_OPTS=BROWSER==='firefox'?{}:{isMobile:true,hasTouch:true,deviceScaleFactor:2};
const HOSTS=['soroban-testnet.stellar.org','horizon-testnet.stellar.org','friendbot.stellar.org'];
let browser;
test.before(async()=>{
 if(!process.env.LIVE_URL)await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
 browser=BROWSER==='firefox'?await firefox.launch():BROWSER==='webkit'?await webkit.launch()
  :await chromium.launch({channel:BROWSER==='chrome'?'chrome':'msedge'});
});
test.after(async()=>{await browser?.close();server.close();});

const rpcMethod=req=>{try{return JSON.parse(req.postData()??'{}').method??'';}catch{return '';}};
async function open(viewport,extra={}){
 const page=await browser.newPage({viewport,...extra});
 const problems=[],requests=[],net=[];
 page.on('pageerror',e=>problems.push(e.message));
 page.on('console',m=>{if(m.type()==='error'){const l=m.location();problems.push(m.text()+(l?.url?' @'+l.url+':'+l.lineNumber:''));}});
 page.on('request',r=>requests.push(r.url()));
 // Network evidence for diagnosis: every failed request and every error status from the Stellar hosts.
 const where=r=>{const u=new URL(r.url());return u.host+u.pathname.replace(/[0-9a-f]{64}/,'{hash}').replace(/G[A-Z2-7]{55}/,'{account}')+(rpcMethod(r)?' '+rpcMethod(r):'');};
 page.on('requestfailed',r=>{if(HOSTS.includes(new URL(r.url()).host))net.push(new Date().toISOString().slice(11,23)+' '+where(r)+' failed: '+(r.failure()?.errorText??'?'));});
 page.on('response',async r=>{
  if(!HOSTS.includes(new URL(r.url()).host))return;
  let bad=r.status()>=400?'HTTP '+r.status():'';
  if(!bad&&rpcMethod(r.request()))try{const j=await r.json();if(j.error)bad='JSON-RPC error '+JSON.stringify(j.error).slice(0,200);}catch{}
  if(bad)net.push(new Date().toISOString().slice(11,23)+' '+where(r.request())+' '+bad);
 });
 await page.goto(URL_);
 return {page,problems,requests,net};
}
const status=page=>page.locator('#r2').getAttribute('data-status');
const text=(page,sel)=>page.locator(sel).textContent();
const live=page=>page.evaluate(()=>JSON.parse(JSON.stringify(window.__libraLive)));
const primary=page=>page.locator('#go').textContent();
// The coins on the scale: is each one shown?
const coins=page=>page.evaluate(()=>[0,1].map(i=>document.getElementById('coin'+i).style.display!=='none'));
const settle=page=>page.waitForTimeout(750);
const finished=page=>page.waitForFunction(()=>['done','stopped'].includes(window.__libraLive?.phase),null,{timeout:240000,polling:500});
const external=requests=>requests.filter(u=>!u.startsWith(URL_)&&!u.startsWith('data:'));
// The whole first page inside the viewport, with no scrolling.
async function fits(page){
 return page.evaluate(()=>{const de=document.documentElement;return de.scrollHeight<=innerHeight&&de.scrollWidth<=innerWidth&&
  ['header','#h','#say','#go','#r1','#r2','.stage svg','footer'].every(s=>{const r=document.querySelector(s).getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+.5;});});
}
const press=(page,sel,phone)=>phone&&BROWSER!=='firefox'?page.tap(sel):page.click(sel);
const log=line=>appendFileSync(LOG,line+'\n');
// In WebKit, every Playwright screenshot makes the page log one CSP stylesheet refusal, whatever the screenshot
// options (checked in isolation: one per screenshot, none for clicks or reads). It comes from the test tool, not
// the page, so that one message is ignored in WebKit only.
const toolNoise=p=>BROWSER==='webkit'&&/^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive/.test(p);
// Each step's time after Send, from the page's own progress record.
function timings(L,t0){
 return ['network','account','deploy','A','B','read'].map(k=>{
  const t=L.steps?.[k]?.times,end=t?.done??t?.sent??t?.active;
  return k+' '+(end?((Date.parse(end)-t0)/1000).toFixed(1)+'s'+(t.done?'':' ('+L.steps[k].state+')'):'-');
 }).join(', ');
}

// One full live run. Never throws: returns {ok, why} and always writes one log line.
async function liveOnce(tag,name,viewport,extra,shots){
 const phone=viewport===PHONE;
 const {page,problems,requests,net}=await open(viewport,extra);
 let t0=Date.now(),L=null,why=null;
 try{
  assert.equal(await primary(page),'Send two test deposits');
  assert.deepEqual(external(requests),[],'opening the page makes no third-party request');
  assert.ok(!requests.some(u=>u.endsWith('/live.js')),'live.js is loaded only on demand');
  if(shots)await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-1-before.png'});
  t0=Date.now();
  await press(page,'#go',phone);
  // No coin before a deposit is confirmed; coin A as soon as deposit A is, while B is still on its way.
  await page.waitForFunction(()=>window.__libraLive?.steps?.deploy,null,{timeout:120000});
  assert.deepEqual(await coins(page),[false,false],'no coin before a confirmed deposit');
  assert.match(await text(page,'#r1'),/Waiting/,'old results replaced while sending');
  assert.match(await text(page,'#r2'),/Waiting/);
  await page.waitForFunction(()=>window.__libraLive?.steps?.A?.state==='done'||window.__libraLive?.phase!=='running',null,{timeout:120000});
  const early=await page.evaluate(()=>({B:window.__libraLive.steps.B?.state??null,coins:[0,1].map(i=>document.getElementById('coin'+i).style.display!=='none'),progress:document.querySelector('#progress').textContent}));
  if(early.B!=='done'){
   assert.deepEqual(early.coins,[true,false],'coin A dropped on confirmation, coin B not yet: '+JSON.stringify(early));
   assert.match(early.progress,/^A is confirmed\. Sending 50 to B…$/);
  }
  await page.waitForTimeout(700);
  if(shots)await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-2-deposit-A-confirmed.png'});
  await finished(page);
  L=await live(page);
  if(L.phase!=='done')throw new Error('live run stopped');
  await page.waitForTimeout(800);
  assert.equal(await status(page),'MATCH');
  assert.equal(await text(page,'#h'),'50 for A. 50 for B.');
  assert.match(await text(page,'#r1'),/✓ Match/);assert.match(await text(page,'#r2'),/✓ Correct/);
  assert.match(await text(page,'#label'),/^Live testnet deposits, made just now \(\d\d:\d\d UTC\)\. Made-up customers\.$/);
  assert.deepEqual(await coins(page),[true,true]);
  assert.equal(await primary(page),'Mix them up');
  assert.ok(await fits(page),'the page fits after the live run');
  if(shots)await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-3-sent.png'});
  // the proof: the new W addresses and both deposit links
  await press(page,'#proof',phone);
  const recs=await text(page,'#recs');
  assert.match(recs,/A’s own deposit addressW[A-Z2-7]{68}/);assert.match(recs,/B’s own deposit addressW[A-Z2-7]{68}/);
  assert.ok(!recs.includes('WATIMPLINIYHYHBDXN45'),'new addresses, not the recorded run\'s');
  const links=await page.locator('#recs a').evaluateAll(a=>a.map(x=>x.href));
  assert.deepEqual(links,[L.hashes[1],L.hashes[2],L.hashes[0]].map(x=>'https://stellar.expert/explorer/testnet/tx/'+x),'deposit and set-up links');
  if(shots)await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-4-proof.png'});
  await press(page,'#x',phone);
  await press(page,'#go',phone);await page.waitForTimeout(450);
  if(shots)await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-5-during-mix.png'});
  await page.waitForTimeout(1200);
  assert.equal(await text(page,'#h'),'The scale is still level.');
  await press(page,'#go',phone);await settle(page);
  assert.equal(await status(page),'MISMATCH');
  assert.match(await text(page,'#r1'),/✓ Match/);
  assert.match(await text(page,'#r2'),/✕ 2 are wrong/);
  assert.equal(await text(page,'#h'),'Level, but wrong.');
  await page.mouse.move(0,0);
  if(shots)await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-6-after-check.png'});
  await press(page,'#go',phone);await page.waitForTimeout(1500);
  assert.equal(await status(page),'MATCH');
  assert.equal(await text(page,'#h'),'Now it’s right.');
  if(shots)await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-7-put-right.png'});
  const hosts=new Set(external(requests).map(u=>new URL(u).host));
  assert.ok([...hosts].every(x=>HOSTS.includes(x)),'only Stellar testnet hosts: '+[...hosts]);
  assert.deepEqual(problems.filter(p=>!toolNoise(p)),[]);
 }catch(e){
  why=e.message;
  try{L??=await live(page);}catch{}
 }
 const secs=Math.round((Date.now()-t0)/1000),ok=!why;
 const s=L?.stopInfo;
 log(new Date().toISOString()+' '+tag+' '+name+' '+BROWSER+(process.env.LIVE_URL?' (static server '+process.env.LIVE_URL+')':'')+' '+(ok?'PASS':'FAIL')+' in '+secs+'s'+
  ' · steps after Send: '+(L?timings(L,t0):'-')+
  (ok?' · MATCH, coin A shown on its confirmation, swapped MISMATCH (2 are wrong, balances match), restored MATCH':'')+
  (s?' · STOP kind='+s.kind+' step='+s.step+' phase='+s.phase+' at='+s.at+' message="'+s.message+'" error="'+s.detail+'"':'')+
  (!ok&&!s?' · test failure: '+why:'')+
  ' · hashes set-up '+(L?.hashes?.[0]??'-')+' A '+(L?.hashes?.[1]??'-')+' B '+(L?.hashes?.[2]??'-')+
  (net.length?' · network: '+net.join(' | '):' · network: no failed requests')+
  (problems.length?' · page errors: '+problems.join(' | ').slice(0,400):''));
 await page.close();
 return {ok,why:why&&(s?s.step+'/'+s.phase+': '+s.detail:why)};
}

if(SOAK){
 test('soak: '+SOAK+' full live runs in a row, every third on a 390x760 phone',{timeout:SOAK*(300+PAUSE)*1000},async()=>{
  const fails=[];
  for(let i=1;i<=SOAK;i++){
   const phone=i%3===0;
   const r=await liveOnce('soak '+i+'/'+SOAK,phone?'mobile':'desktop',phone?PHONE:DESKTOP,phone?PHONE_OPTS:{},false);
   console.log('# run',i,r.ok?'PASS':'FAIL '+r.why);
   if(!r.ok)fails.push(i+': '+r.why);
   if(i<SOAK)await new Promise(res=>setTimeout(res,PAUSE*1000));
  }
  log(new Date().toISOString()+' soak summary '+BROWSER+': '+(SOAK-fails.length)+' of '+SOAK+' passed'+(fails.length?' · failures: '+fails.join(' | '):''));
  assert.deepEqual(fails,[]);
 });
}else{
 test('live testnet run on desktop: two real deposits, swap, check, restore',async()=>{
  const r=await liveOnce('full','desktop',DESKTOP,{},true);assert.ok(r.ok,r.why);
 });
 test('live testnet run on a 390x760 phone',async()=>{
  const r=await liveOnce('full','mobile',PHONE,PHONE_OPTS,true);assert.ok(r.ok,r.why);
 });
 for(const [name,viewport,extra] of [['mobile',PHONE,PHONE_OPTS],['desktop',DESKTOP,{}]]){
  test('uncertain result ('+name+'): the reply to deposit B is lost; it is looked up by hash and never sent again',async()=>{
   const {page,problems}=await open(viewport,extra);
   let sends=0;
   await page.route('https://soroban-testnet.stellar.org/**',route=>{
    if((route.request().postData()??'').includes('"sendTransaction"')&&++sends===3)return route.abort('connectionreset');
    return route.continue();
   });
   await press(page,'#go',viewport===PHONE);
   await finished(page);
   const L=await live(page);
   assert.equal(L.phase,'stopped');assert.equal(L.stop,'uncertain',JSON.stringify(L.stopInfo));assert.equal(L.noResend,true);
   await page.waitForTimeout(8000);
   assert.equal(sends,3,'deposit B was never sent again');
   assert.equal(await text(page,'#h'),'The live run stopped.');
   assert.equal(await text(page,'#say-text'),'Deposit B was sent but not confirmed; it will not be sent again.');
   assert.equal(await primary(page),'Use the recorded deposits');
   await page.waitForTimeout(800);
   assert.ok(await fits(page),'the message and the next button fit without scrolling');
   assert.deepEqual(await coins(page),[true,false],'coin A (confirmed) on the scale, coin B (not confirmed) not');
   await page.mouse.move(0,0);
   await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-8-uncertain.png'});
   await press(page,'#proof',viewport===PHONE);
   assert.ok(await page.locator('#recs a[href$="'+L.hashes[2]+'"]').count(),'link to the unconfirmed transaction');
   assert.match(await text(page,'#recs'),/B50 XLM for BStatusSent but not confirmed; it will not be sent again/);
   await page.screenshot({caret:'initial',path:SHOTS+'live-'+name+'-9-uncertain-proof.png'});
   await press(page,'#x',viewport===PHONE);
   await press(page,'#go',viewport===PHONE);
   assert.match(await text(page,'#label'),/^Recorded testnet deposits from 19 December 2026\./);
   assert.equal(await primary(page),'Mix them up');
   assert.equal(await status(page),'MATCH');
   assert.equal(await page.evaluate(()=>window.__libraLive.noResend),true,'no send after an uncertain result');
   assert.ok(!(await page.locator('#go').textContent()).includes('Send'),'the main button never offers Send again');
   assert.equal(sends,3);
   assert.deepEqual(problems.filter(p=>!toolNoise(p)&&!/ERR_CONNECTION_RESET|Failed to load resource|NS_ERROR|network|Cross-Origin Request Blocked.*soroban-testnet\.stellar\.org/i.test(p)),[]);
   log(new Date().toISOString()+' uncertain '+name+' '+BROWSER+' PASS · set-up '+L.hashes[0]+' and A '+L.hashes[1]+' confirmed · B '+L.hashes[2]+
    ' signed, its submission cut off inside the browser before reaching the network; '+L.stopInfo.detail+'; never resent (3 sendTransaction calls in total)');
   await page.close();
  });
 }
}
