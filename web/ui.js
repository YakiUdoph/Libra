// Small DOM helpers shared by both Libra pages. Text is always inserted as text nodes, never as HTML.
import {formatXlm} from '../check.mjs';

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
export const xlm=u=>formatXlm(u)+' XLM';
export const signed=u=>(BigInt(u)>0n?'+':'')+formatXlm(u)+' XLM';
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
export const kv=pairs=>h('dl',{class:'kv'},pairs.filter(Boolean).map(([k,v])=>[h('dt',{},k),h('dd',{},v)]));

export function download(name,data){
  const blob=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'});
  const a=h('a',{href:URL.createObjectURL(blob),download:name});
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
