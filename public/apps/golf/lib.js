/* Golf: art and scoring helpers. Plain script, sets window.G. */
(function(){
const PC={k:"#3a3633",r:"#e5484d",g:"#7cc05a",G:"#4e9a3a",W:"#fffdf8",h:"#1d2a17"};
// A pin flag on the green with a ball. The flag waves.
const FLAG=["................",".....krr........",".....krrrr......",".....krrrrrr....",".....krrrrrrrr..",".....krrrrrr....",".....krrrr......",".....krr........",".....k..........",".....k..........",".....k......WW..","..gggkgggg.WWWW.",".gggghhgggWWWWgg","gggggggggggWWggg",".GGGGGGGGGGGGGG.","................"];
const grid=rows=>rows.map((r,y)=>[...r].map((c,x)=>PC[c]?`<rect x="${x}" y="${y}" width="1" height="1" fill="${PC[c]}"/>`:"").join("")).join("");
const flag=()=>`<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${grid(FLAG.map(s=>s.replace(/r/g,".")))}<g class="anim-b">${grid(FLAG.map(s=>s.replace(/[^r]/g,".")))}</g></svg>`;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function copyText(t){
  try{await navigator.clipboard.writeText(t);return true}catch(e){}
  const a=document.createElement("textarea");a.value=t;a.setAttribute("readonly","");a.style.cssText="position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(a);a.select();a.setSelectionRange(0,t.length);
  let ok=false;try{ok=document.execCommand("copy")}catch(e){}
  a.remove();return ok;
}
const fmtDay=s=>new Date(s+"T12:00:00").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"});
// Golf style: E for even, +3, -2.
const toPar=n=>n===0?"E":n>0?"+"+n:String(n);
// Every browser's boxes merged, newest wins. Returns { "p1:7": 5 }.
function merge(rows){
  const best={};
  for(const r of rows)for(const [k,[v,at]] of Object.entries(r.s||{}))if(!best[k]||at>=best[k][1])best[k]=[v,at];
  const out={};for(const [k,[v]] of Object.entries(best))if(v!=null)out[k]=v;return out;
}
// Per player: strokes, holes played, to par, net to par (handicap spread over holes played), out/in.
function totals(ev,sc){
  return ev.players.map(p=>{
    let strokes=0,thru=0,par=0,out=0,inn=0;
    for(let h=1;h<=ev.holes;h++){const v=sc[p.id+":"+h];if(v==null)continue;strokes+=v;thru++;par+=ev.par[h-1];if(h<=9)out+=v;else inn+=v}
    const tp=strokes-par;
    const net=p.hcp==null?tp:tp-Math.round(p.hcp*thru/ev.holes);
    return {p,strokes,thru,toPar:tp,net,out,inn};
  });
}
// Leaderboard order: players who've started first, then lowest to par, then most holes played.
function ranked(rows,key){
  const r=[...rows].sort((a,b)=>(!a.thru)-(!b.thru)||a[key]-b[key]||b.thru-a.thru||a.p.name.localeCompare(b.p.name));
  let pos=0;
  return r.map((x,i)=>{
    if(!x.thru)return {...x,pos:""};
    if(i===0||r[i-1][key]!==x[key]||!r[i-1].thru)pos=i+1;
    const tie=r.some((y,j)=>j!==i&&y.thru&&y[key]===x[key]);
    return {...x,pos:(tie?"T":"")+pos};
  });
}
// Skins: on each hole everyone has finished, a lone low score wins the skin plus any carried over.
function skins(ev,sc){
  const won={},holes=[];let carry=0;
  for(let h=1;h<=ev.holes;h++){
    const vals=ev.players.map(p=>sc[p.id+":"+h]);
    if(!ev.players.length||vals.some(v=>v==null))continue;
    const lo=Math.min(...vals),who=ev.players.filter((p,i)=>vals[i]===lo);
    if(who.length===1){const n=1+carry;carry=0;won[who[0].id]=(won[who[0].id]||0)+n;holes.push({h,p:who[0],n})}
    else{carry++;holes.push({h,p:null,n:0})}
  }
  return {won,holes,carry};
}
window.G={flag,esc,copyText,fmtDay,toPar,merge,totals,ranked,skins,FLAG};
})();
