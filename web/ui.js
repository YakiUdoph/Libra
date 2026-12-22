// Small DOM helpers shared by both Libra pages. Text is always inserted as text nodes, never as HTML.

export const $=id=>document.getElementById(id);
export const EXPLORER='https://stellar.expert/explorer/testnet/tx/';

export function h(tag,attrs={},...kids){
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

export const clone=x=>JSON.parse(JSON.stringify(x));
export const announce=msg=>{const a=$('announce');a.textContent='';setTimeout(()=>{a.textContent=msg;},30);};
// Plain amounts: "50 XLM", "0.0000001 XLM". Trailing zeros are dropped; no digit is ever rounded away.
export function plainXlm(units){
  const v=BigInt(units),neg=v<0n,a=neg?-v:v;
  const frac=(a%10_000_000n).toString().padStart(7,'0').replace(/0+$/,'');
  return (neg?'-':'')+(a/10_000_000n).toString()+(frac?'.'+frac:'');
}
export const xlm=u=>plainXlm(u)+' XLM';
export const signed=u=>(BigInt(u)>0n?'+':'')+plainXlm(u)+' XLM';
export const stroops=u=>String(u)+' stroops';

export async function copyText(text,label){
  try{await navigator.clipboard.writeText(text);}
  catch{
    const ta=h('textarea',{class:'sr-only','aria-hidden':'true'},text);document.body.append(ta);ta.select();
    try{document.execCommand('copy');}finally{ta.remove();}
  }
  announce('Copied '+label);
}
export function ident(value,label,{tx=false}={}){
  return h('span',{class:'idline'},
    h('span',{class:'id'},value),
    h('button',{type:'button',class:'small','aria-label':'Copy '+label,onclick:()=>copyText(value,label)},'Copy'),
    tx?h('a',{href:EXPLORER+value,target:'_blank',rel:'noopener noreferrer','aria-label':'Open '+label+' on stellar.expert testnet explorer (new tab)'},'Explorer ↗'):null);
}
// A shortened identifier whose full value is in its accessible name and copied by its button.
export function shortId(value,label,{tx=false,keep=10}={}){
  const v=String(value);
  return h('span',{class:'idline nowrap'},
    h('span',{class:'id short',title:v},v.length>keep+2?v.slice(0,keep)+'…':v),
    h('button',{type:'button',class:'small','aria-label':'Copy full '+label+' '+v,onclick:()=>copyText(v,label)},'Copy'),
    tx?h('a',{href:EXPLORER+v,target:'_blank',rel:'noopener noreferrer','aria-label':'Open '+label+' '+v.slice(0,10)+' on stellar.expert testnet explorer (new tab)'},'↗'):null);
}
const SVGNS='http://www.w3.org/2000/svg';
export function s(tag,attrs={},...kids){
  const el=document.createElementNS(SVGNS,tag);
  for(const [k,v] of Object.entries(attrs))if(v!=null&&v!==false)el.setAttribute(k,v);
  for(const kid of kids.flat(Infinity))if(kid!=null&&kid!==false)el.append(kid instanceof Node?kid:String(kid));
  return el;
}
// A full identifier kept on one line, with a Copy button.
export function fullId(value,label){
  const v=String(value);
  return h('span',{class:'idline nowrap'},h('span',{class:'id short'},v),
    h('button',{type:'button',class:'small','aria-label':'Copy '+label+' '+v,onclick:()=>copyText(v,label)},'Copy'));
}
// One result box: title, icon and plain headline, optional status word, detail, optional extra nodes.
export function checkBox(el,{title,icon,cls,headline,word,detail,extra}){
  el.className='check '+cls;
  if(word)el.dataset.status=word;else delete el.dataset.status;
  el.replaceChildren(...[
    h('p',{class:'check-title'},title),
    h('p',{class:'check-head'},h('span',{class:'icon','aria-hidden':'true'},icon),h('span',{class:'headline'},headline)),
    extra??null,
    detail?h('p',{class:'detail'},detail):null].filter(Boolean));
}
// Plain words for screen-reader announcements; status codes stay in data attributes and the CLI.
export const SAY={'MATCH':'all credits correct','MISMATCH':'wrong credits found','INCONCLUSIVE':"can't tell",'INVALID EXPORT':"file can't be used"};
export const plural=(n,one,many)=>n+' '+(n===1?one:many);
export const list=a=>a.length<2?String(a[0]??''):a.slice(0,-1).join(', ')+' and '+a.at(-1);
// Groups row findings by title: "Rows 1 and 2: credited to the wrong customer."
export function rowsByTitle(findings){
  const m=new Map();
  for(const f of findings){const t=f.title.charAt(0).toLowerCase()+f.title.slice(1);m.set(t,[...(m.get(t)??[]),f.row]);}
  return [...m].map(([t,r])=>(r.length>1?'Rows ':'Row ')+list(r)+': '+t+'.').join(' ');
}
// One "next step" bar: exactly one of the step buttons is highlighted.
export function setNext(stepText,primaryId,ids){
  $('step').textContent=stepText;
  for(const id of ids){const b=$(id);if(b)b.classList.toggle('primary',id===primaryId);}
}
export const kv=pairs=>h('dl',{class:'kv'},pairs.filter(Boolean).map(([k,v])=>[h('dt',{},k),h('dd',{},v)]));

export function download(name,data){
  const blob=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'});
  const a=h('a',{href:URL.createObjectURL(blob),download:name});
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
