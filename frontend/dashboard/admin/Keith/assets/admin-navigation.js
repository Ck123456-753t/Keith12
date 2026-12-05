"use strict";

(() => {
  const mount = document.querySelector(".ptw-nav-links, .admin-menu .navs");
  if (mount) {
    if (mount.querySelector('[href*="ai-control"]')) return;
    const link = document.createElement("a");
    link.className = "nav";
    link.href = "/dashboard/admin/Keith/ai-control.html";
    link.textContent = "✦ PrimeTask AI Control";
    mount.append(link);
    return;
  }

  if (document.querySelector(".ptw-nav-trigger")) return;
  const base = "/dashboard/admin/Keith/";
  const items = [
    ["keith.html", "Overview", "⌂"], ["users.html", "Users / Members", "♙"],
    ["memberships.html", "Memberships", "✦"], ["deposits.html", "Deposits", "↙"],
    ["withdrawals.html", "Withdrawals", "↗"], ["transactions.html", "Transactions", "⇄"],
    ["commissions.html", "Commissions", "◇"], ["referral-management.html", "Referrals", "♧"],
    ["platform-revenue.html", "Platform Revenue", "$"], ["audit-logs.html", "Audit Logs", "≡"],
    ["security.html", "Security Center", "⛨"], ["ai-control.html", "PrimeTask AI Control", "✦"],
    ["settings.html", "Settings", "⚙"], ["transcription-overview.html", "Transcription Overview", "▦"],
    ["transcription.html", "Transcription Admin", "▤"], ["transcription-jobs.html", "Transcription Jobs", "▦"],
    ["transcription-document-review.html", "Submission Review", "✓"]
  ];
  const currentFile = location.pathname.split("/").pop() || "keith.html";
  document.body.classList.add("ptw-nav-standardized");
  const trigger = document.createElement("button"); trigger.type="button"; trigger.className="ptw-nav-trigger"; trigger.textContent="☰ Admin navigation"; trigger.setAttribute("aria-expanded","false"); trigger.setAttribute("aria-controls","ptw-admin-navigation");
  const backdrop=document.createElement("div");backdrop.className="ptw-nav-backdrop";
  const panel=document.createElement("nav");panel.id="ptw-admin-navigation";panel.className="ptw-nav-panel";panel.setAttribute("aria-label","PrimeTask administrator pages");
  const heading=document.createElement("div");heading.className="ptw-nav-heading";heading.innerHTML="<strong>PrimeTask Workspace</strong><span>Administration control panel</span>";
  const links=document.createElement("div");links.className="ptw-nav-links";
  for(const [file,label,symbol] of items){const link=document.createElement("a");link.className="ptw-nav-link";link.href=base+file;if(file===currentFile){link.classList.add("is-active");link.setAttribute("aria-current","page");}const icon=document.createElement("span");icon.className="ptw-nav-icon";icon.textContent=symbol;const text=document.createElement("span");text.textContent=label;link.append(icon,text);links.append(link);}
  panel.append(heading,links);document.body.append(trigger,backdrop,panel);
  const setOpen=open=>{panel.classList.toggle("is-open",open);backdrop.classList.toggle("is-open",open);trigger.setAttribute("aria-expanded",String(open));};
  trigger.addEventListener("click",()=>setOpen(trigger.getAttribute("aria-expanded")!=="true"));backdrop.addEventListener("click",()=>setOpen(false));links.addEventListener("click",e=>{if(e.target.closest("a"))setOpen(false);});document.addEventListener("keydown",e=>{if(e.key==="Escape")setOpen(false);});
})();