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
// The numbers a player plays off: their own tees if the host gave them different ones from the
// course lookup, otherwise the round's (typed or picked) rating, slope, par and hole handicaps.
function teeOf(ev,p){
  const t=p&&p.t&&Array.isArray(ev.tees)?ev.tees.find(x=>x.name===p.t&&x.name!==ev.tee):null;
  if(!t)return {rating:ev.rating,slope:ev.slope,par:ev.par,si:ev.si};
  return {rating:t.rating,slope:t.slope,par:Array.isArray(t.par)&&t.par.length===ev.holes?t.par:ev.par,si:Array.isArray(t.si)&&t.si.length===ev.holes?t.si:ev.si};
}
// Course handicap: the strokes a player gets today. Index x slope / 113 + (rating - par), the
// World Handicap System formula, when the tees' slope (and rating) are known. Without them the
// index is used as is. A 9 hole round uses half the index; an 18 hole rating typed for 9 holes is halved.
function courseHcp(ev,p){
  if(p.hcp==null)return null;
  const tee=teeOf(ev,p),nine=ev.holes===9,idx=nine?p.hcp/2:p.hcp;
  if(!tee.slope)return Math.round(idx);
  const par=tee.par.reduce((a,b)=>a+b,0);
  const rating=tee.rating==null?null:nine&&tee.rating>50?tee.rating/2:tee.rating;
  return Math.round(idx*tee.slope/113+(rating==null?0:rating-par));
}
// With hole handicaps, rank[h] is 1 for the hardest hole of this round, up to ev.holes.
function rankOf(si,n){
  if(!Array.isArray(si)||si.length!==n)return null;
  const order=si.map((v,i)=>[v,i+1]).sort((a,b)=>a[0]-b[0]),rank={};
  order.forEach(([,h],i)=>rank[h]=i+1);return rank;
}
const holeRank=(ev,p)=>rankOf(teeOf(ev,p).si,ev.holes);
// Strokes a course handicap gets on a hole: hardest holes first, a second lap past 18.
// A plus handicap gives strokes back on the easiest holes.
function strokesOn(ch,r,n){
  if(!ch||!r)return 0;
  const c=Math.abs(ch),k=Math.floor(c/n)+(ch>0?(r<=c%n?1:0):(r>n-c%n?1:0));
  return ch>0?k:-k;
}
// Per player: strokes, holes played, to par, net to par, out/in. With hole handicaps net is
// counted hole by hole; without them the course handicap is spread over the holes played.
// To par uses the par of the player's own tees.
function totals(ev,sc){
  return ev.players.map(p=>{
    const ch=courseHcp(ev,p),tee=teeOf(ev,p),rank=rankOf(tee.si,ev.holes);
    let strokes=0,thru=0,par=0,out=0,inn=0,given=0;
    for(let h=1;h<=ev.holes;h++){const v=sc[p.id+":"+h];if(v==null)continue;strokes+=v;thru++;par+=tee.par[h-1];if(rank)given+=strokesOn(ch,rank[h],ev.holes);if(h<=9)out+=v;else inn+=v}
    if(!rank&&ch!=null)given=Math.round(ch*thru/ev.holes);
    const tp=strokes-par;
    return {p,ch,strokes,thru,toPar:tp,net:tp-given,netStrokes:strokes-given,out,inn};
  });
}
// Strokes player p gets on hole h, or 0 when there are no hole handicaps.
function strokesFor(ev,p,h){const rank=holeRank(ev,p);return rank?strokesOn(courseHcp(ev,p),rank[h],ev.holes):0}
// Hole handicaps known for everyone, so strokes land on holes (dots, net skins).
const byHole=ev=>ev.players.length>0&&ev.players.every(p=>holeRank(ev,p));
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
// net: compare scores after each player's strokes on the hole.
function skins(ev,sc,net){
  const won={},holes=[];let carry=0;
  for(let h=1;h<=ev.holes;h++){
    const raw=ev.players.map(p=>sc[p.id+":"+h]);
    if(!ev.players.length||raw.some(v=>v==null))continue;
    const vals=net?raw.map((v,i)=>v-strokesFor(ev,ev.players[i],h)):raw;
    const lo=Math.min(...vals),who=ev.players.filter((p,i)=>vals[i]===lo);
    if(who.length===1){const n=1+carry;carry=0;won[who[0].id]=(won[who[0].id]||0)+n;holes.push({h,p:who[0],n})}
    else{carry++;holes.push({h,p:null,n:0})}
  }
  return {won,holes,carry};
}
window.G={flag,esc,copyText,fmtDay,toPar,merge,teeOf,courseHcp,holeRank,byHole,strokesOn,strokesFor,totals,ranked,skins,FLAG};
})();
