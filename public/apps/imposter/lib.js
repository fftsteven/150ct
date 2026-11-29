/* Imposter: art and shared helpers. Plain script, sets window.I. */
(function(){
// Topic ids and names. Words live on the server so nobody can peek. Keep in sync with apps/imposter/words.js.
const TOPICS=[["food","Food"],["places","Places"],["animals","Animals"],["jobs","Jobs"],["home","Around the house"],["sports","Sports and games"],["wear","Things you wear"],["events","Holidays and events"]];
const PC={k:"#2b2540",w:"#fffdf8",p:"#7b5cd6",P:"#5a3fb0",y:"#ffd23f",r:"#e5484d",s:"#f2c7a5"};
// A card held face down with a question mark, and a little hat on the one who doesn't know.
const CARD=["................","....kkkkkkkk....","...kppppppppk...","...kpPPPPPPpk...","...kpPwwwwPpk...","...kpPPPPwPpk...","...kpPPPwwPpk...","...kpPPPwPPpk...","...kpPPPPPPpk...","...kpPPPwPPpk...","...kpPPPPPPpk...","...kppppppppk...","....kkkkkkkk....","................","................","................"];
const grid=rows=>rows.map((r,y)=>[...r].map((c,x)=>PC[c]?`<rect x="${x}" y="${y}" width="1" height="1" fill="${PC[c]}"/>`:"").join("")).join("");
const card=()=>`<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><g class="anim-b">${grid(CARD)}</g></svg>`;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function copyText(t){
  try{await navigator.clipboard.writeText(t);return true}catch(e){}
  const a=document.createElement("textarea");a.value=t;a.setAttribute("readonly","");a.style.cssText="position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(a);a.select();a.setSelectionRange(0,t.length);
  let ok=false;try{ok=document.execCommand("copy")}catch(e){}
  a.remove();return ok;
}
window.I={TOPICS,card,esc,copyText,CARD};
})();
