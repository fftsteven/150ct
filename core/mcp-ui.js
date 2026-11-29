// MCP Apps views: small cards that Claude, ChatGPT and other MCP Apps hosts show in the chat
// after a create tool runs (spec: io.modelcontextprotocol/ui, 2026-01-26).
// Purely additive: clients without UI support ignore _meta and keep using the text links.
//
// Each view is one self-contained HTML page served as a ui:// resource. It talks to the host
// over postMessage JSON-RPC (ui/initialize, tool-input, tool-result, open-link, size-changed).
// Leads with "Send to the group" carrying the guest link; the host link sits below, marked private.

export const UI_MIME = "text/html;profile=mcp-app";

const PC = {
  r: "#c62828", p: "#f48fb1", W: "#fffdf8", e: "#d9cbb3", T: "#c8742f", U: "#e6a157", V: "#8f4a1c",
};
const ART = {
  gift: ["................", ".....r...r......", "......r.r.......", ".......r........", "..pppppppppppp..", "..pppppprppppp..", "..pppppprppppp..", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "...ppppprpppp...", "................", "................"],
  roast: ["................", "................", "................", "................", "..W..........W..", ".WW..UUUUUU..WW.", "..TTUUUUUUUUTT..", "...TTTUUUUTTTT..", "..UTTTTTTTTTTTV.", "..TTTTTTTTTTTTV.", "..TTTTTTTTTTTVV.", "...VTTTTTTTTVV..", "..eWVVVVVVVVVWe.", ".eWWWWWWWWWWWWWe", "..eeWWWWWWWWee..", "....eeeeeeee...."],
};
const grid = (rows) => rows.map((r, y) => [...r].map((c, x) => PC[c] ? `<rect x="${x}" y="${y}" width="1" height="1" fill="${PC[c]}"/>` : "").join("")).join("");
const sprite = (k) => `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${grid(ART[k])}</svg>`;

// One entry per tool that gets a card. `summary` runs in the view, on the tool's arguments.
const VIEWS = {
  create_gift_exchange: {
    uri: "ui://150ct/gift-exchange.html",
    name: "Secret Santa card",
    description: "Shows the new Secret Santa link with a Send to the group button and the private host link.",
    kind: "Secret Santa", art: "gift", hero: "#7a1f45", bg: "#f7d6e6",
    fallbackTitle: "Gift exchange",
    note: "Each person taps their own name to see who they're buying for. Nobody else sees the pairs.",
    summary: `a=>[Array.isArray(a.names)&&a.names.length?a.names.length+" people":"",a.budget||"",day(a.date)]`,
  },
  create_potluck: {
    uri: "ui://150ct/potluck.html",
    name: "Potluck card",
    description: "Shows the new potluck sign-up link with a Send to the group button and the private host link.",
    kind: "Potluck", art: "roast", hero: "#b4501e", bg: "#ffd9c2",
    fallbackTitle: "Potluck",
    note: "Guests claim what they'll bring, so nothing doubles up. They can add dishes too.",
    summary: `a=>[[day(a.date),clock(a.time)].filter(Boolean).join(", "),a.where||"",Array.isArray(a.dishes)&&a.dishes.length?a.dishes.length+(a.dishes.length===1?" dish":" dishes")+" listed":""]`,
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
.mk{font:400 10px Silkscreen,monospace;color:var(--mute);opacity:.8;text-decoration:none}
.toast:empty{display:none}.toast{font-size:13px;color:var(--hero);font-weight:600;min-height:1em;margin:0;text-align:center}
:root[data-theme=dark] .toast{color:var(--acc)}
.wait .body>*:not(.waiting){display:none}.waiting{display:none;color:var(--mute);font-size:14px;margin:0}.wait .waiting{display:block}
@media(prefers-reduced-motion:no-preference){.send{transition:transform .05s}}
</style></head>
<body>
<div class="card wait" id="card">
  <div class="top">
    <div style="flex:1">
      <div class="kind">${esc(v.kind)}</div>
      <h1 id="title">${esc(v.fallbackTitle)}</h1>
      <p class="sum" id="sum"></p>
    </div>
    ${sprite(v.art)}
  </div>
  <div class="body">
    <p class="waiting">Making the link…</p>
    <button class="send" id="send" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square" aria-hidden="true"><path d="M4 12l16-8-6 16-3-7z"/></svg>Send to the group</button>
    <p class="toast" id="toast" aria-live="polite"></p>
    <div class="row"><code id="gl"></code><button class="sm" type="button" id="cg">Copy</button><button class="sm" type="button" id="og">Open</button></div>
    <p class="note">${esc(v.note)}</p>
    <div class="host">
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
const day=d=>{const m=/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(d||"");if(!m)return "";const t=new Date(+m[1],+m[2]-1,+m[3]);return ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][t.getDay()]+", "+M[+m[2]-1]+" "+(+m[3])};
const clock=s=>{const m=/^(\\d{2}):(\\d{2})$/.exec(s||"");if(!m)return "";const h=+m[1];return (h%12||12)+(m[2]==="00"?"":":"+m[2])+(h<12?" AM":" PM")};
const summary=${v.summary};
let args={},links=null,nid=1;const wait={};
const post=m=>window.parent.postMessage(Object.assign({jsonrpc:"2.0"},m),"*");
const req=(method,params)=>new Promise((ok,no)=>{const id=nid++;wait[id]=[ok,no];post({id,method,params});setTimeout(()=>{if(wait[id]){delete wait[id];no(new Error("timeout"))}},4000)});
const note=(method,params)=>post({method,params});

function theme(c){if(c&&c.theme)document.documentElement.dataset.theme=c.theme}
function showArgs(a){
  if(!a||typeof a!=="object")return;args=a;
  if(a.title)$("title").textContent=a.title;
  $("sum").textContent=summary(a).filter(Boolean).join(" · ");
}
function showResult(r){
  const s=r&&(r.structuredContent||r);
  if(!s||!s.guestLink)return;
  links=s;$("gl").textContent=s.guestLink;$("hl").textContent=s.hostLink||"";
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
$("cg").onclick=async()=>toast(await copy(links.guestLink)?"Guest link copied.":"Couldn't copy. Select the link instead.");
$("ch").onclick=async()=>toast(await copy(links.hostLink)?"Host link copied. Keep it to yourself.":"Couldn't copy. Select the link instead.");
$("og").onclick=()=>links&&open(links.guestLink);
$("oh").onclick=()=>links&&open(links.hostLink);
$("mk").onclick=e=>{e.preventDefault();open("https://150ct.com")};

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
