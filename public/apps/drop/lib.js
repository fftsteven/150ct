/* Video drop: art, helpers and a tiny zip writer. Plain script, sets window.D. */
(function(){
const PC={k:"#3a3633",n:"#2b59c3",N:"#1d3f94",r:"#ff4d4d",W:"#fffdf8",l:"#a9c7d8"};
// A camcorder. The record light blinks.
const CAM=["................","................","................","................","..kkkk..........",".kkkkkkkkkkk...k",".knnnnnnnnnk..kk",".knrrnnnnnnk.klk",".knrrnnnnnnkkllk",".knnnnnnnnnkkllk",".knnnnnnnnnk.klk",".kNNNNNNNNNk..kk",".kkkkkkkkkkk...k","..kk.....kk.....","................","................"];
const grid=rows=>rows.map((r,y)=>[...r].map((c,x)=>PC[c]?`<rect x="${x}" y="${y}" width="1" height="1" fill="${PC[c]}"/>`:"").join("")).join("");
const cam=()=>`<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${grid(CAM.map(s=>s.replace(/r/g,"n")))}<g class="blink">${grid(CAM.map(s=>s.replace(/[^r]/g,".")))}</g></svg>`;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function copyText(t){
  try{await navigator.clipboard.writeText(t);return true}catch(e){}
  const a=document.createElement("textarea");a.value=t;a.setAttribute("readonly","");a.style.cssText="position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(a);a.select();a.setSelectionRange(0,t.length);
  let ok=false;try{ok=document.execCommand("copy")}catch(e){}
  a.remove();return ok;
}
const fmtDay=s=>new Date(s+"T12:00:00").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"});
const ago=t=>{const m=Math.round((Date.now()-t)/6e4);return m<1?"just now":m<60?m+" min ago":m<1440?Math.round(m/60)+" hr ago":new Date(t).toLocaleDateString("en-US",{month:"short",day:"numeric"})};
const mb=n=>n<1048576?Math.max(1,Math.round(n/1024))+" KB":(n/1048576).toFixed(n<10485760?1:0)+" MB";
// The best format this browser can record. Safari: mp4. Chrome: mp4 if it can, else webm.
function recType(){
  if(typeof MediaRecorder==="undefined")return null;
  for(const t of ["video/mp4;codecs=avc1,mp4a.40.2","video/mp4","video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"])
    try{if(MediaRecorder.isTypeSupported(t))return t}catch(e){}
  return "";
}
// Some phones hand over files with no type; guess from the name.
const EXT={mp4:"video/mp4",m4v:"video/mp4",mov:"video/quicktime",webm:"video/webm",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",heic:"image/heic",heif:"image/heif",webp:"image/webp",gif:"image/gif"};
const typeOf=f=>(f.type||"").split(";")[0]||EXT[(f.name||"").split(".").pop().toLowerCase()]||"";

// Zip (stored, no compression: videos are already compressed). files: [{name, blob}] -> Blob
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(u8){let c=0xffffffff;for(let i=0;i<u8.length;i++)c=CRC[(c^u8[i])&255]^(c>>>8);return (c^0xffffffff)>>>0}
async function zip(files){
  const enc=new TextEncoder(),parts=[],central=[];let off=0;
  const d=new Date(),dt=((d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1))&0xffff,dd=(((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate())&0xffff;
  for(const f of files){
    const name=enc.encode(f.name),data=new Uint8Array(await f.blob.arrayBuffer()),crc=crc32(data),n=data.length;
    const h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,0,true);
    h.setUint16(10,dt,true);h.setUint16(12,dd,true);h.setUint32(14,crc,true);h.setUint32(18,n,true);h.setUint32(22,n,true);
    h.setUint16(26,name.length,true);h.setUint16(28,0,true);
    parts.push(h,name,data);
    const c=new DataView(new ArrayBuffer(46));
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(10,0,true);
    c.setUint16(12,dt,true);c.setUint16(14,dd,true);c.setUint32(16,crc,true);c.setUint32(20,n,true);c.setUint32(24,n,true);
    c.setUint16(28,name.length,true);c.setUint32(42,off,true);
    central.push(c,name);
    off+=30+name.length+n;
  }
  const size=central.reduce((s,p)=>s+p.byteLength,0);
  const e=new DataView(new ArrayBuffer(22));
  e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,size,true);e.setUint32(16,off,true);
  return new Blob([...parts,...central,e],{type:"application/zip"});
}
window.D={cam,esc,copyText,fmtDay,ago,mb,recType,typeOf,zip,crc32,CAM};
})();
