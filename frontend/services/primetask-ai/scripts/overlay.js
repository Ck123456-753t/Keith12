const trigger = () => document.querySelector("[data-primetask-ai-open]");
let previousOverflow = "";
let previousFocus = null;
function ensureOverlay() {
  let overlay = document.getElementById("primetask-ai-overlay");
  if (overlay) return overlay;
  overlay = document.createElement("div");
  overlay.id = "primetask-ai-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", "PrimeTask AI workspace");
  overlay.setAttribute("aria-modal", "true");
  overlay.innerHTML = '<main id="ai-root"></main>';
  document.body.append(overlay);
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet"; stylesheet.href = "/services/primetask-ai/styles/tokens.css"; document.head.append(stylesheet);
  for (const name of ["themes","overlay","sidebar","header","dashboard","conversations","components","responsive"]) { const link=document.createElement("link");link.rel="stylesheet";link.href=`/services/primetask-ai/styles/${name}.css`;document.head.append(link); }
  import("./main.js");
  return overlay;
}
function open() {
  const overlay=ensureOverlay();
  previousFocus=document.activeElement;
  previousOverflow=document.body.style.overflow;
  overlay.dataset.open="true";
  document.body.style.overflow="hidden";
  setTimeout(()=>overlay.querySelector("button")?.focus(),0);
}
function close() {
  const overlay=document.getElementById("primetask-ai-overlay"); if(!overlay)return;
  overlay.dataset.open="false";
  document.body.style.overflow=previousOverflow;
  previousFocus?.focus?.();
  trigger()?.focus?.();
}
document.addEventListener("click", event => { if(event.target.closest("[data-primetask-ai-open]")){event.preventDefault();open();} });
document.addEventListener("keydown",event=>{
  const overlay=document.getElementById("primetask-ai-overlay");
  if(overlay?.dataset.open!=="true")return;
  if(event.key==="Escape"){close();return;}
  if(event.key==="Tab"){
    const items=[...overlay.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(item=>item.getClientRects().length);
    if(!items.length)return;
    const first=items[0],last=items.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
});
window.addEventListener("primetask-ai:close",close);