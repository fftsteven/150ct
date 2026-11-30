/* Split: art, money and settle-up helpers. Plain script, sets window.S. */
(function(){
const PC={k:"#3a3633",w:"#fffdf8",G:"#1f6f40",y:"#f2c230"};
// A receipt with a coin that hops.
const RECEIPT=["................",".wwwwwwwwww.....",".wkkkwwkkkw.....",".wwwwwwwwww.....",".wkkkkkwkkw.....",".wwwwwwwwww.....",".wkkkwwwkkw.....",".wwwwwwwwww..yy.",".wkkkkwwkkw.yGGy",".wwwwwwwwww.yGGy",".wwwwwwwwww..yy.",".wkkkkkkkkw.....",".wwwwwwwwww.....",".w.w.w.w.w......","................","................"];
const grid=rows=>rows.map((r,y)=>[...r].map((c,x)=>PC[c]?`<rect x="${x}" y="${y}" width="1" height="1" fill="${PC[c]}"/>`:"").join("")).join("");
const receipt=()=>`<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${grid(RECEIPT.map(s=>s.replace(/[yG]/g,".")))}<g class="anim-b">${grid(RECEIPT.map(s=>s.replace(/[^yG]/g,".")))}</g></svg>`;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function copyText(t){
  try{await navigator.clipboard.writeText(t);return true}catch(e){}
  const a=document.createElement("textarea");a.value=t;a.setAttribute("readonly","");a.style.cssText="position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(a);a.select();a.setSelectionRange(0,t.length);
  let ok=false;try{ok=document.execCommand("copy")}catch(e){}
  a.remove();return ok;
}
const fmtDay=s=>new Date(s+"T12:00:00").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"});
// Amounts are stored in cents. Yen and won have no cents, so they split in steps of 100.
const ZERO=new Set(["JPY","KRW"]);
const step=cur=>ZERO.has(cur)?100:1;
function money(c,cur){
  const d=ZERO.has(cur)?0:2;
  try{return new Intl.NumberFormat("en-US",{style:"currency",currency:cur,minimumFractionDigits:d,maximumFractionDigits:d}).format(c/100)}
  catch(e){return (c/100).toFixed(d)}
}
// "12.50" or "1,200" -> cents, or null.
function cents(s){const n=Number(String(s).replace(/[^0-9.]/g,""));return isFinite(n)&&n>0?Math.round(n*100):null}
const plain=(c,cur)=>ZERO.has(cur)?String(Math.round(c/100)):(c/100).toFixed(2);
// Every browser's boxes merged, newest wins. Returns { "e:x": {...,at}, "p:y": {...,at} }.
function merge(rows){
  const best={};
  for(const r of rows)for(const [k,[v,at]] of Object.entries(r.s||{}))if(!best[k]||at>=best[k][1])best[k]=[v,at];
  const out={};for(const [k,[v,at]] of Object.entries(best))if(v!=null)out[k]={...v,at};return out;
}
// Boxes whose newest value is a delete (null).
function gone(rows){
  const best={};
  for(const r of rows)for(const [k,[v,at]] of Object.entries(r.s||{}))if(!best[k]||at>=best[k][1])best[k]=[v,at];
  return new Set(Object.keys(best).filter(k=>best[k][0]==null));
}
// The host's people, then anyone added on the link. A person box overrides the host's entry with the same id.
function people(ev,m,gone){
  const out=ev.people.filter(p=>!gone.has("p:"+p.id)).map(p=>({...p,...(m["p:"+p.id]||{}),id:p.id}));
  for(const [k,v] of Object.entries(m))if(k.startsWith("p:")&&!ev.people.some(p=>"p:"+p.id===k))out.push({...v,id:k.slice(2)});
  return out;
}
function expenses(m){
  return Object.entries(m).filter(([k])=>k.startsWith("e:")).map(([k,v])=>({...v,id:k.slice(2)})).sort((a,b)=>b.at-a.at);
}
// Even split in cents. Extras (e.add: { personId: cents }, like a beer) come off the top and go to that person;
// the rest is split evenly. Leftover cents go to the first people in the list, one each.
function shares(e,cur,order){
  const st=step(cur),ids=[...e.for].sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  const add=Object.fromEntries(ids.map(id=>[id,Math.round(((e.add||{})[id]||0)/st)]));
  const units=Math.max(0,Math.round(e.amt/st)-Object.values(add).reduce((a,b)=>a+b,0));
  const base=Math.floor(units/ids.length),rem=units-base*ids.length;
  return Object.fromEntries(ids.map((id,i)=>[id,(base+(i<rem?1:0)+add[id])*st]));
}
// Paid minus owed for each person. Positive: they're owed money. spent: their share of real costs.
function balances(ppl,exps,cur){
  const order=ppl.map(p=>p.id),bal=Object.fromEntries(order.map(id=>[id,0])),spent=Object.fromEntries(order.map(id=>[id,0]));
  for(const e of exps){
    bal[e.by]=(bal[e.by]||0)+e.amt;
    for(const [id,c] of Object.entries(shares(e,cur,order))){bal[id]=(bal[id]||0)-c;if(!e.pay)spent[id]=(spent[id]||0)+c}
  }
  return {bal,spent};
}
// Fewest payments: the biggest debt pays the biggest credit until everyone is at zero. At most n-1 payments.
function settle(bal){
  const cr=[],db=[];
  for(const [id,v] of Object.entries(bal)){if(v>0)cr.push([id,v]);else if(v<0)db.push([id,-v])}
  const by=(a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1);
  const out=[];
  cr.sort(by);db.sort(by);
  while(cr.length&&db.length){
    const c=cr[0],d=db[0],x=Math.min(c[1],d[1]);
    out.push({from:d[0],to:c[0],amt:x});
    c[1]-=x;d[1]-=x;
    if(!c[1])cr.shift();if(!d[1])db.shift();
    cr.sort(by);db.sort(by);
  }
  return out;
}
// Pay links open the app on a phone with the amount filled in. US dollars only.
function payLinks(p,amt,cur,note){
  if(cur!=="USD")return [];
  const a=plain(amt,cur),out=[];
  if(p.venmo)out.push(["Venmo","https://venmo.com/?txn=pay&recipients="+encodeURIComponent(p.venmo)+"&amount="+a+"&note="+encodeURIComponent(note)]);
  if(p.cash)out.push(["Cash App","https://cash.app/"+"$"+encodeURIComponent(p.cash)+"/"+a]);
  return out;
}
// How someone takes money, for text: ["Venmo @bo", "Cash App $bo", "Zelle 555 123 4567"].
const payText=p=>[p.venmo&&"Venmo @"+p.venmo,p.cash&&"Cash App $"+p.cash,p.zelle&&"Zelle "+p.zelle].filter(Boolean);
const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>(b%36).toString(36)).join("");
window.S={receipt,esc,copyText,fmtDay,money,cents,plain,merge,gone,people,expenses,shares,balances,settle,payLinks,payText,newId,step};
})();
