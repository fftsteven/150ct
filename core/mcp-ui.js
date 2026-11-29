// MCP Apps views: small cards that Claude, ChatGPT and other MCP Apps hosts show in the chat
// after a 150ct tool runs (spec: io.modelcontextprotocol/ui, 2026-01-26).
// Purely additive: clients without UI support ignore _meta and keep using the text links.
//
// Each view is one self-contained HTML page served as a ui:// resource. It talks to the host
// over postMessage JSON-RPC (ui/initialize, tool-input, tool-result, open-link, size-changed).
// Leads with "Send to the group" carrying the guest link; the host link sits below, marked private.

export const UI_MIME = "text/html;profile=mcp-app";

// Pixel art and colors match the landing shelf (public/shared/shelf.js).
const PC = {
  s: "#8b3a1e", d: "#4a2210", w: "#f4ead8", b: "#8a5a2b", g: "#6aa84f", G: "#2f6b2f", y: "#f2c230", k: "#3a3633",
  r: "#c62828", o: "#e8862e", l: "#a9c7d8", n: "#2b59c3", p: "#f48fb1",
  F: "#8b3f1c", W: "#fffdf8", P: "#5a3fb0", Q: "#7b5cd6", e: "#d9cbb3", T: "#c8742f", U: "#e6a157", V: "#8f4a1c",
};
const ART = {
  card: ["................", "....kkkkkkkk....", "...kQQQQQQQQk...", "...kQPPPPPPQk...", "...kQPWWWWPQk...", "...kQPPPPWPQk...", "...kQPPPWWPQk...", "...kQPPPWPPQk...", "...kQPPPPPPQk...", "...kQPPPWPPQk...", "...kQPPPPPPQk...", "...kQQQQQQQQk...", "....kkkkkkkk....", "................", "................", "................"],
  gift: ["................", ".....r...r......", "......r.r.......", ".......r........", "..pppppppppppp..", "..pppppprppppp..", "..pppppprppppp..", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "................", "................"],
  roast: ["................", "................", "................", "................", "..W..........W..", ".WW..UUUUUU..WW.", "..TTUUUUUUUUTT..", "...TTTUUUUTTTT..", "..UTTTTTTTTTTTV.", "..TTTTTTTTTTTTV.", "..TTTTTTTTTTTVV.", "...VTTTTTTTTVV..", "..eWVVVVVVVVVWe.", ".eWWWWWWWWWWWWWe", "..eeWWWWWWWWee..", "....eeeeeeee...."],
  cal: ["................", "..k..k..........", ".rrrrrr.........", ".rrrrrr..k..k...", ".wwwwww.nnnnnn..", ".wkwkww.nnnnnn..", ".wwwwwy.wwwwww..", ".wkwwkw.wkwkww..", ".wwwwww.ywwwww..", ".wkwkww.wkwwkw..", ".wwwwww.wwwwww..", "........wkwkww..", "........wwwwww..", "................", "................", "................"],
  bag: ["................", "................", ".....kkkkkk.....", "....k......k....", "....k......k....", "..wwwwwwwwwwee..", "..wwwwwwwwwwee..", "..wwrrwrrwwwee..", "..wrrrrrrrwwee..", "..wrrrrrrrwwee..", "..wwrrrrrwwwee..", "..wwwrrrwwwwee..", "..wwwwrwwwwwee..", "..wwwwwwwwwwee..", "..eeeeeeeeeeee..", "................"],
  ball: ["................", "................", "................", "................", "................", "................", "................", "....dddddddd....", "..ddFFFFFFFFdd..", ".dFWFFWFFWFFWFd.", ".dFWFWWWWWWFWFd.", ".dFWFFWFFWFFWFd.", "..ddFFFFFFFFdd..", "....dddddddd....", "................", "................"],
  flag: ["................", ".....krr........", ".....krrrr......", ".....krrrrrr....", ".....krrrrrrrr..", ".....krrrrrr....", ".....krrrr......", ".....krr........", ".....k..........", ".....k..........", ".....k......WW..", "..gggkgggg.WWWW.", ".ggggkkgggWWWWgg", "gggggggggggWWggg", ".GGGGGGGGGGGGGG.", "................"],
  receipt: ["................", "...wwwwwwwwww...", "...wkkkwwkkkw...", "...wwwwwwwwww...", "...wkkkkkwkkw...", "...wwwwwwwwww...", "...wkkkwwwkkw...", "...wwwwwwwwww...", "...wkkkkwwkkw...", "...wwwwwwwwww...", "...wwwwwwwwww...", "...wkkkkkkkkw...", "...wwwwwwwwww...", "...w.w.w.w.w....", "................", "................"],
  globe: ["................", ".....kkkkkk.....", "...kknnnnggkk...", "..knnggnnngggk..", "..kngggnnnnggk..", ".knnggggnnnnnnk.", ".knnnggnnnnggnk.", ".knnnngnnnggggk.", ".knnnnnnnngggnk.", ".kngnnnnnnnggnk.", ".knggnnnnnnnnnk.", "..knggnnnnnnnk..", "..knnggnnnnnnk..", "...kknngnnnkk...", ".....kkkkkk.....", "................"],
  cookies: ["................", "................", "................", "..........l...l.", "..........l...l.", "...UUU....lWWWl.", "..UTkTU...lWWWl.", "..TTTkT...lWWWl.", "..VVVVV...lWWWl.", ".UUU.UUU..lWWWl.", "UTkTUTkTU.lWWWl.", "VVVVVVVVV.lWWWl.", "WWWWWWWWW.lWWWl.", ".eeeeeee..lllll.", "................", "................"],
};
const grid = (rows) => rows.map((r, y) => [...r].map((c, x) => PC[c] ? `<rect x="${x}" y="${y}" width="1" height="1" fill="${PC[c]}"/>` : "").join("")).join("");
const sprite = (k) => `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${grid(ART[k])}</svg>`;

// One entry per tool that gets a card. `summary` runs in the view, on the tool's arguments
// (helpers in the page: day, clock, n). mode "link" = guest + host link, "tz" = times + one
// link to send, "grams" = the answer only.
const LINK_DESC = (what) => `Shows the new ${what} link with a Send to the group button and the private host link.`;
const VIEWS = {
  create_gift_exchange: {
    uri: "ui://150ct/gift-exchange.html", name: "Secret Santa card", description: LINK_DESC("Secret Santa"),
    mode: "link", kind: "Secret Santa", art: "gift", hero: "#7a1f45", bg: "#f7d6e6", fallbackTitle: "Gift exchange",
    note: "Each person taps their own name to see who they're buying for. Nobody else sees the pairs.",
    summary: `a=>[n(a.names,"person","people"),a.budget,day(a.date)]`,
  },
  create_potluck: {
    uri: "ui://150ct/potluck.html", name: "Potluck card", description: LINK_DESC("potluck sign-up"),
    mode: "link", kind: "Potluck", art: "roast", hero: "#b4501e", bg: "#ffd9c2", fallbackTitle: "Potluck",
    note: "Guests claim what they'll bring, so nothing doubles up. They can add dishes too.",
    summary: `a=>[[day(a.date),clock(a.time)].filter(Boolean).join(", "),a.where,n(a.dishes,"dish","dishes")&&n(a.dishes,"dish","dishes")+" listed"]`,
  },
  create_date_poll: {
    uri: "ui://150ct/date-poll.html", name: "When works card", description: LINK_DESC("date poll"),
    mode: "link", kind: "When works", art: "cal", hero: "#1f4e5f", bg: "#d7e6ff", fallbackTitle: "When works?",
    note: "Everyone taps the days they're free. The best day shows at the top, and the group picks.",
    summary: `a=>{const d=Array.isArray(a.days)?a.days.slice().sort():[];return [n(d,"day","days"),d.length>1?day(d[0],1)+" to "+day(d[d.length-1],1):day(d[0]),a.fromHour!=null&&a.toHour!=null?clock(pad(a.fromHour)+":00")+" to "+clock(pad(a.toHour%24)+":00"):""]}`,
  },
  create_registry: {
    uri: "ui://150ct/registry.html", name: "Registry card", description: LINK_DESC("gift registry"),
    mode: "link", kind: "Registry", art: "bag", hero: "#1f5c5a", bg: "#d3ece8", fallbackTitle: "Gift registry",
    note: "Guests tap a gift to say they'll get it. Others see it as taken, never who took it.",
    summary: `a=>[n(a.items,"gift","gifts"),day(a.date),a.surprise?"Surprise mode":""]`,
  },
  create_squares: {
    uri: "ui://150ct/squares.html", name: "Squares card", description: LINK_DESC("football squares"),
    mode: "link", kind: "Squares", art: "ball", hero: "#2f6b34", bg: "#d6ecd2", fallbackTitle: "Football squares",
    note: "Guests tap their own squares. Lock the grid from your host link to draw the numbers.",
    summary: `a=>[a.topTeam&&a.sideTeam?a.topTeam+" vs "+a.sideTeam:(a.topTeam||a.sideTeam),a.cost&&a.cost+" a square",day(a.date)]`,
  },
  create_golf_scorecard: {
    uri: "ui://150ct/golf.html", name: "Scorecard card", description: LINK_DESC("golf scorecard"),
    mode: "link", kind: "Scorecard", art: "flag", hero: "#1f7a52", bg: "#d3eadf", fallbackTitle: "Golf round", titleKey: "course",
    note: "Anyone with the link taps in scores. Everyone sees the same card and leaderboard.",
    summary: `a=>[n(a.players,"player","players"),(a.holes||18)+" holes",a.skins?"Skins":"",day(a.date)]`,
  },
  create_expense_split: {
    uri: "ui://150ct/split.html", name: "Split card", description: LINK_DESC("shared expense tab"),
    mode: "link", kind: "Split", art: "receipt", hero: "#1f6f52", bg: "#d8eedc", fallbackTitle: "Shared tab",
    note: "Everyone adds what they paid. The tab shows who owes who in the fewest payments.",
    summary: `a=>[n(a.people,"person","people"),a.currency&&a.currency!=="USD"?a.currency:"",day(a.date)]`,
  },
  create_party_game: {
    uri: "ui://150ct/party-game.html", name: "Imposter card", description: LINK_DESC("Imposter or Mafia game room"),
    mode: "link", kind: "Imposter", art: "card", hero: "#5a3fb0", bg: "#e3dcf7", fallbackTitle: "Game night",
    note: "Everyone opens the link on their own phone and types their name. Deal each round from your host link.",
    summary: `a=>[a.game==="mafia"?"Mafia":"Imposter",a.game==="mafia"?(a.mafia?a.mafia+" mafia":""):(a.imposters>1?a.imposters+" imposters":""),Array.isArray(a.ownWords)&&a.ownWords.length?n(a.ownWords,"word","words")+" of your own":""]`,
  },
  compare_time_zones: {
    uri: "ui://150ct/time-zones.html", name: "Time zones card", description: "Shows each person's local time (or the hours that work for everyone) with a Send to the group button.",
    mode: "tz", kind: "Time zones", art: "globe", hero: "#2b6f8f", bg: "#d6e8f5", fallbackTitle: "Time zones",
    note: "The link shows the day side by side, in each reader's own time.",
    summary: `a=>[n(a.people,"city","cities"),day(a.date)]`,
  },
  cups_to_grams: {
    uri: "ui://150ct/grams.html", name: "To Grams card", description: "Shows the cups to grams answer.",
    mode: "grams", kind: "To Grams", art: "cookies", hero: "#4a6fa5", bg: "#fbe3c8", fallbackTitle: "To Grams",
    note: "Dry goods follow the King Arthur chart, liquids use USDA cup weights.",
    summary: `a=>[]`,
  },
};

export const toolUi = (name) => VIEWS[name] && { ui: { resourceUri: VIEWS[name].uri } };

export const uiResources = () => Object.values(VIEWS).map(({ uri, name, description }) => ({ uri, name, description, mimeType: UI_MIME }));

const RESOURCE_META = {
  ui: {
    csp: { connectDomains: [], resourceDomains: ["https://fonts.googleapis.com", "https://fonts.gstatic.com"] },
    permissions: { clipboardWrite: {} },
    prefersBorder: false,
  },
};

export function readUi(uri) {
  const v = Object.values(VIEWS).find((x) => x.uri === uri);
  if (!v) return null;
  return { contents: [{ uri, mimeType: UI_MIME, text: page(v), _meta: RESOURCE_META }] };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function page(v) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(v.name)}</title>
<link href="https://fonts.googleapis.com/css2?family=Silkscreen:wght@400;700&family=Work+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--hero:${v.hero};--bg:${v.bg};--acc:#ffd23f;
--panel:light-dark(#fff,#1b1a20);--ink:light-dark(#21160f,#f5ece4);--mute:light-dark(#6e5c50,#b9aa9e);--line:light-dark(#eadfd6,#34313b);
--top:light-dark(var(--bg),color-mix(in srgb,var(--hero) 45%,#141317))}
/* color-scheme sits on body, not the root, so the iframe stays transparent whatever the host page uses. */
body{color-scheme:light dark}:root[data-theme=light] body{color-scheme:light}:root[data-theme=dark] body{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html,body{margin:0;background:transparent}
body{color:var(--ink);font:15px/1.45 "Work Sans",system-ui,sans-serif}
.card{background:var(--panel);border:2px solid var(--line);border-radius:14px;overflow:hidden;max-width:560px}
.top{background:var(--top);padding:14px 16px;display:flex;gap:14px;align-items:center}
.top svg{width:56px;height:56px;flex:none;display:block}
.kind{font:400 11px Silkscreen,monospace;letter-spacing:.04em;color:light-dark(var(--hero),#fff);opacity:.9}
h1{font:700 22px/1.1 Silkscreen,monospace;margin:2px 0 4px;overflow-wrap:anywhere;color:light-dark(var(--hero),#fff)}
.sum{margin:0;font-size:14px;color:light-dark(#4a3a30,#e8ddd4)}
.body{padding:14px 16px 16px;display:grid;gap:10px}
.send{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:52px;border:0;border-radius:10px;background:var(--hero);color:#fff;font:700 15px Silkscreen,monospace;cursor:pointer;box-shadow:0 3px 0 color-mix(in srgb,var(--hero) 60%,#000)}
.send:active{transform:translateY(2px);box-shadow:0 1px 0 color-mix(in srgb,var(--hero) 60%,#000)}
.send svg{width:18px;height:18px;flex:none}
.row{display:flex;align-items:center;gap:8px;border:2px solid var(--line);border-radius:10px;padding:6px 6px 6px 10px}
.row code{flex:1;font:13px ui-monospace,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sm{border:0;background:none;color:var(--ink);font:600 13px "Work Sans",system-ui,sans-serif;padding:6px 8px;border-radius:6px;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.sm:hover{background:color-mix(in srgb,var(--hero) 10%,transparent)}
.note{margin:0;font-size:13px;color:var(--mute)}
.host{border-top:2px dashed var(--line);padding-top:10px;display:grid;gap:6px}
.host b{font:400 11px Silkscreen,monospace;letter-spacing:.04em;color:var(--mute)}
.host .row{border-style:dashed}
.foot{display:flex;justify-content:flex-end}
.m-tz .host,.m-grams .host,.m-grams .send,.m-grams #glrow,.m-grams .toast{display:none!important}
.tzl{display:grid;gap:4px}.tzl:empty,.ans:empty{display:none}
.tzl div{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line);padding:6px 2px}
.tzl div:last-child{border-bottom:0}.tzl span{color:var(--mute)}.tzl b{font-weight:600;white-space:nowrap}
.tzl p{margin:0;font-size:14px}.tzl .hrs{display:flex;flex-wrap:wrap;gap:6px;border:0;justify-content:flex-start;padding:0}
.tzl .hrs b{font:400 12px Silkscreen,monospace;background:color-mix(in srgb,var(--hero) 14%,transparent);border-radius:6px;padding:5px 8px}
.ans{font:700 26px/1.2 Silkscreen,monospace;text-align:center;padding:8px 0 2px;color:light-dark(var(--hero),#fff);overflow-wrap:anywhere}
.mk{font:400 10px Silkscreen,monospace;color:var(--mute);opacity:.8;text-decoration:none}
.toast:empty{display:none}.toast{font-size:13px;color:var(--hero);font-weight:600;min-height:1em;margin:0;text-align:center}
:root[data-theme=dark] .toast{color:var(--acc)}
.wait .body>*:not(.waiting){display:none}.waiting{display:none;color:var(--mute);font-size:14px;margin:0}.wait .waiting{display:block}
@media(prefers-reduced-motion:no-preference){.send{transition:transform .05s}}
</style></head>
<body>
<div class="card wait m-${v.mode}" id="card">
  <div class="top">
    <div style="flex:1">
      <div class="kind">${esc(v.kind)}</div>
      <h1 id="title">${esc(v.fallbackTitle)}</h1>
      <p class="sum" id="sum"></p>
    </div>
    ${sprite(v.art)}
  </div>
  <div class="body">
    <p class="waiting" id="waiting">${v.mode === "link" ? "Making the link…" : "Working it out…"}</p>
    <div class="tzl" id="tzl"></div>
    <div class="ans" id="ans"></div>
    <button class="send" id="send" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square" aria-hidden="true"><path d="M4 12l16-8-6 16-3-7z"/></svg>Send to the group</button>
    <p class="toast" id="toast" aria-live="polite"></p>
    <div class="row" id="glrow"><code id="gl"></code><button class="sm" type="button" id="cg">Copy</button><button class="sm" type="button" id="og">Open</button></div>
    <p class="note">${esc(v.note)}</p>
    <div class="host" id="host">
      <b>YOUR HOST LINK, KEEP IT PRIVATE</b>
      <div class="row"><code id="hl"></code><button class="sm" type="button" id="ch">Copy</button><button class="sm" type="button" id="oh">Open</button></div>
      <p class="note">It lets you edit and manage. Don't send this one.</p>
    </div>
    <div class="foot"><a class="mk" href="https://150ct.com" id="mk">150ct.com</a></div>
  </div>
</div>
<script>
(function(){
const $=id=>document.getElementById(id);
const M=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const day=(d,short)=>{const m=/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(d||"");if(!m)return "";const t=new Date(+m[1],+m[2]-1,+m[3]);return (short?"":["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][t.getDay()]+", ")+M[+m[2]-1]+" "+(+m[3])};
const n=(a,one,many)=>Array.isArray(a)&&a.length?a.length+" "+(a.length===1?one:many):"";
const pad=h=>String(h).padStart(2,"0");
const MODE="${v.mode}",TITLE_KEY="${v.titleKey || "title"}";
const clock=s=>{const m=/^(\\d{2}):(\\d{2})$/.exec(s||"");if(!m)return "";const h=+m[1];return (h%12||12)+(m[2]==="00"?"":":"+m[2])+(h<12?" AM":" PM")};
const summary=${v.summary};
let args={},links=null,nid=1;const wait={};
const post=m=>window.parent.postMessage(Object.assign({jsonrpc:"2.0"},m),"*");
const req=(method,params)=>new Promise((ok,no)=>{const id=nid++;wait[id]=[ok,no];post({id,method,params});setTimeout(()=>{if(wait[id]){delete wait[id];no(new Error("timeout"))}},4000)});
const note=(method,params)=>post({method,params});

function theme(c){if(c&&c.theme)document.documentElement.dataset.theme=c.theme}
function showArgs(a){
  if(!a||typeof a!=="object")return;args=a;
  if(a[TITLE_KEY])$("title").textContent=a[TITLE_KEY];
  $("sum").textContent=summary(a).filter(Boolean).join(" · ");
}
function showResult(r){
  if(r&&r.isError){const t=(r.content||[]).map(c=>c.text).filter(Boolean).join(" ");$("waiting").textContent=t||"Something went wrong.";size();return}
  const s=r&&(r.structuredContent||r);if(!s)return;
  if(MODE==="link"){if(!s.guestLink)return;links=s;$("hl").textContent=s.hostLink||""}
  else if(MODE==="tz"){if(!s.link)return;links={guestLink:s.link};$("sum").textContent=[n(args.people,"city","cities"),day(s.date)].filter(Boolean).join(" · ");
    const e=x=>String(x??"").replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
    if(Array.isArray(s.times))$("tzl").innerHTML=s.times.map(t=>"<div><span>"+e(t.name?t.name+" · "+t.city:t.city)+"</span><b>"+e(t.local)+"</b></div>").join("");
    else{const first=(args.people&&args.people[0]&&args.people[0].city)||"";const h=s.goodHours||[];
      $("tzl").innerHTML=h.length?"<p>Hours when everyone is up"+(first?" ("+e(first)+" time)":"")+":</p><div class=hrs>"+h.map(x=>"<b>"+e(x)+"</b>").join("")+"</div>":"<p>No hour works for everyone between 8 AM and 10 PM. Open the link to see the whole day.</p>"}}
  else if(MODE==="grams"){if(s.grams==null)return;$("ans").textContent=s.amount+" "+(s.unit==="cup"&&s.amount!=1?"cups":s.unit)+" "+String(s.ingredient||"").toLowerCase()+" = "+s.grams+" g"}
  if(links)$("gl").textContent=links.guestLink;
  $("card").classList.remove("wait");size();
}
async function copy(t){
  try{await navigator.clipboard.writeText(t);return true}catch(e){}
  const a=document.createElement("textarea");a.value=t;a.setAttribute("readonly","");a.style.cssText="position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(a);a.select();a.setSelectionRange(0,t.length);
  let ok=false;try{ok=document.execCommand("copy")}catch(e){}a.remove();return ok;
}
let tt;function toast(t){$("toast").textContent=t;clearTimeout(tt);tt=setTimeout(()=>$("toast").textContent="",2600)}
async function open(url){
  try{await req("ui/open-link",{url});return}catch(e){}
  if(window.openai&&window.openai.openExternal){try{window.openai.openExternal({href:url});return}catch(e){}}
  window.open(url,"_blank","noopener");
}
const label=()=>(args.title||$("title").textContent);
$("send").onclick=async()=>{
  if(!links)return;
  const d={title:label(),text:label()+": ",url:links.guestLink};
  if(navigator.share){try{await navigator.share(d);return}catch(e){if(e&&e.name==="AbortError")return}}
  toast(await copy(links.guestLink)?"Link copied. Paste it in your group chat.":"Copy the link below and send it to the group.");
};
$("cg").onclick=async()=>links&&toast(await copy(links.guestLink)?"Guest link copied.":"Couldn't copy. Select the link instead.");
$("ch").onclick=async()=>links&&links.hostLink&&toast(await copy(links.hostLink)?"Host link copied. Keep it to yourself.":"Couldn't copy. Select the link instead.");
$("og").onclick=()=>links&&open(links.guestLink);
$("oh").onclick=()=>links&&open(links.hostLink);
$("mk").onclick=e=>{e.preventDefault();open(MODE==="grams"?"https://150ct.com/grams":"https://150ct.com")};

let lastH=0;function size(){const h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h&&h!==lastH){lastH=h;note("ui/notifications/size-changed",{width:Math.ceil(document.documentElement.scrollWidth),height:h})}}
new ResizeObserver(size).observe(document.body);

window.addEventListener("message",e=>{
  const m=e.data;if(!m||m.jsonrpc!=="2.0")return;
  if(m.id!=null&&wait[m.id]&&!m.method){const [ok,no]=wait[m.id];delete wait[m.id];m.error?no(m.error):ok(m.result);return}
  if(m.method==="ui/notifications/tool-input")showArgs(m.params&&m.params.arguments);
  else if(m.method==="ui/notifications/tool-input-partial")showArgs(m.params&&m.params.arguments);
  else if(m.method==="ui/notifications/tool-result")showResult(m.params);
  else if(m.method==="ui/notifications/host-context-changed")theme(m.params);
  else if(m.method==="ui/resource-teardown"&&m.id!=null)post({id:m.id,result:{}});
  else if(m.method==="ping"&&m.id!=null)post({id:m.id,result:{}});
});

// ChatGPT also exposes the call directly on window.openai.
function fromOpenAI(){const o=window.openai;if(!o)return;if(o.theme)theme({theme:o.theme});if(o.toolInput)showArgs(o.toolInput);if(o.toolOutput)showResult(o.toolOutput)}
window.addEventListener("openai:set_globals",fromOpenAI);fromOpenAI();

req("ui/initialize",{protocolVersion:"2026-01-26",appInfo:{name:"150ct",version:"1.2.0"},appCapabilities:{availableDisplayModes:["inline"]}})
  .then(r=>{theme(r&&r.hostContext);note("ui/notifications/initialized",{});size()})
  .catch(()=>{});
})();
</script>
</body></html>`;
}
