const canvasCorners = ["Upper left", "Upper right", "Lower left", "Lower right"];
const canvasEdges = { w:"top", a:"left", s:"bottom", d:"right" };
const canvasDirections = { ArrowUp:[0,-1], ArrowLeft:[-1,0], ArrowDown:[0,1], ArrowRight:[1,0] };
let canvasMoveSession = null;

function canvasTemplateItem(element, entry, path = String(projectModel()?.tree.indexOf(entry?.node) ?? -1)) {
  if (!element || element.closest("table,.terminal,.mg-grid") || !entry?.node || dbID(entry.node) || spProtected(entry) || path === "-1") return null;
  const node = projectAt(projectModel(), path);
  if (!node?.tag || icContains(node, (item) => ["table","td","th","figure","pre","code"].includes(item.tag) ||
      mgHas(item,"terminal") || mgHas(item,"mg-grid"))) return null;
  const measurement = tpMeasure(element, path);
  const {x,y,w,h} = measurement.placement;
  if (w < .005 || h < .005 || w > 1 || h > 1 || x < -.001 || y < -.001 || x+w > 1.001 || y+h > 1.001) return null;
  return measurement;
}
function canvasMovementSelection() {
  const keys = spActiveKeys(), all = spEntries();
  const groups = new Set(all.filter((entry) => keys.includes(entry.key) && entry.meta.group).map((entry) => entry.meta.group));
  const entries = all.filter((entry) => keys.includes(entry.key) || groups.has(entry.meta.group));
  if (!entries.length || !projectPreviewNode) return { reason:"Select an object on the canvas." };
  if (ceLocked() || entries.some(spProtected)) return { reason:"Unlock the selected objects before moving them." };
  const slide = projectPreviewNode.querySelector(".slide");
  if (!slide) return { reason:"Select an object on the canvas." };
  const selected = vbSelected?.el;
  const selectedPath = selected?.isConnected && gsEntryAt(selected)?.key === entries[0]?.key ? vbSelected.path : undefined;
  const template = entries.length === 1 && canvasTemplateItem(selectedPath ? selected : spElement(slide,entries[0]), entries[0], selectedPath);
  if (template) return { template, rect:template.placement, keys };
  const media = entries.length === 1 && entries[0].media && !entries[0].media.canvas?.placement && entries[0].kind === "media" && entries[0];
  const figure = media && spElement(slide,media);
  if (figure) return { media, rect:ceDefaultRect(figure), keys };
  try {
    const rectangles = entries.map(componentRect);
    const x = Math.min(...rectangles.map((rect) => rect.x)), y = Math.min(...rectangles.map((rect) => rect.y));
    return { keys, entries, rect:{x,y,w:Math.max(...rectangles.map((rect)=>rect.x+rect.w))-x,h:Math.max(...rectangles.map((rect)=>rect.y+rect.h))-y} };
  } catch {
    return { reason:"Move template items individually. Use the Content controls for tables, code, and grids." };
  }
}
function canvasDest(rect, x, y) {
  const clamp = (value, length) => Math.max(0, Math.min(Math.max(0,1-length), value));
  return { ...rect, x:clamp(x,rect.w), y:clamp(y,rect.h) };
}
function canvasCommitMove(selection, rect) {
  if (Math.abs(rect.x-selection.rect.x)<1e-8 && Math.abs(rect.y-selection.rect.y)<1e-8) return;
  if (selection.template) return tpMove(selection.template, rect);
  if (selection.media) return componentRun({type:"media.place", objectId:selection.media.object, placement:rect});
  return componentRun({type:"component.arrange",action:"move",keys:selection.keys,dx:rect.x-selection.rect.x,dy:rect.y-selection.rect.y});
}
function canvasTargetRect(rect, action) {
  const x = action.includes("left") ? .04 : action.includes("right") ? .96-rect.w : rect.x;
  const y = action.includes("top") ? .04 : action.includes("bottom") ? .96-rect.h : rect.y;
  return canvasDest(rect,x,y);
}
function canvasShortcutAlign(action) {
  const selection = canvasMovementSelection();
  if (selection.reason) return canvasShortcutStatus(selection.reason);
  const alignTo = $("canvas-align-to")?.value || "slide";
  if (selection.entries) return componentRun({type:"component.arrange",keys:selection.keys,action,alignTo,inset:true});
  if (alignTo === "selection") return canvasShortcutStatus("Choose Slide alignment to align one object.");
  return canvasCommitMove(selection,canvasTargetRect(selection.rect,action));
}
function canvasShortcutStatus(message) {
  if ($("canvas-key-status")) $("canvas-key-status").textContent = message;
}
function canvasGuide(rect) {
  const slide = projectPreviewNode?.querySelector(".slide");
  if (!slide) return;
  const guide = slide.querySelector(".canvas-corner-preview") || document.createElement("div");
  guide.className = "canvas-corner-preview";
  guide.setAttribute("aria-hidden","true");
  Object.assign(guide.style,{left:rect.x*100+"%",top:rect.y*100+"%",width:rect.w*100+"%",height:rect.h*100+"%"});
  if (!guide.isConnected) slide.append(guide);
}
function canvasClearGuide() { projectPreviewNode?.querySelector(".canvas-corner-preview")?.remove(); }
function canvasCornerRect(selection,index) {
  return canvasTargetRect(selection.rect, (index<2?"top":"bottom")+"-"+(index%2?"right":"left"));
}
function canvasApplyCorner(index) {
  const selection = canvasMovementSelection();
  if (selection.reason) return canvasShortcutStatus(selection.reason);
  canvasCommitMove(selection,canvasCornerRect(selection,index));
}
function canvasActionRow(pattern) {
  return cmPlaced().find((row) => pattern.test(row.label) && !row.disabled && row.action);
}
function canvasBeginMove() {
  const selection=canvasMovementSelection();
  if(selection.reason)return canvasShortcutStatus(selection.reason);
  $("fe-preview").focus({preventScroll:true});
  canvasMoveSession={selection,rect:selection.rect,slide:projectSelected,project:projectMeta.id};
  canvasGuide(selection.rect);
  canvasShortcutStatus("Move mode. Arrow keys move, Enter applies, Escape cancels.");
}
function canvasShortcutRead() {
  try { return JSON.parse(localStorage.getItem("studio-canvas-key-settings")) || {}; }
  catch { return {}; }
}
function canvasMountShortcuts() {
  const viewport = $("fe-preview");
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label","Slide canvas");
  const status = document.createElement("p");
  status.id = "canvas-key-status";
  status.setAttribute("role","status");
  viewport.parentElement.append(status);

  const picker = document.createElement("dialog");
  picker.id = "canvas-corners";
  picker.setAttribute("aria-label","Move to corner");
  picker.innerHTML = '<h2>Move to corner</h2><div class="canvas-corner-targets"></div><button id="canvas-corner-close">Cancel</button>';
  $("full-editor").append(picker);
  const close = () => picker.close();
  $("canvas-corner-close").onclick = close;
  picker.addEventListener("close",canvasClearGuide);
  picker.addEventListener("cancel",event=>event.stopPropagation());
  picker.addEventListener("keydown",event=>event.stopPropagation());
  canvasCorners.forEach((label,index)=>{
    const button = componentButton(label + " · Shift+" + (index+1),()=>{close();canvasApplyCorner(index);});
    const preview = () => {
      const selection = canvasMovementSelection();
      if (!selection.reason) canvasGuide(canvasCornerRect(selection,index));
    };
    button.onfocus = button.onpointerenter = preview;
    picker.querySelector(".canvas-corner-targets").append(button);
  });

  const help = $("em-help-dialog");
  const settings = canvasShortcutRead();
  const panel = document.createElement("section");
  panel.innerHTML = '<h3>Canvas shortcuts</h3><p>Focus the slide canvas and select an object. Arrows nudge, and Shift+Arrow nudges farther. Shift+W/A/S/D aligns edges. Shift+1–4 moves to a corner.</p><p>In playback, Shift+N advances to the next section.</p><label><input type="checkbox" id="canvas-letter-keys"> Enable single-letter canvas shortcuts</label><div id="canvas-letter-settings"></div>';
  help.insertBefore(panel,$("em-help-close"));
  const fields = {};
  for (const [command,label,initial] of [["move","Move mode","m"],["lock","Lock or unlock","l"],["edit","Edit content","e"]]) {
    const row = document.createElement("label"), field = document.createElement("input");
    row.textContent = label + " ";field.maxLength=1;field.size=2;field.value=settings[command]||initial;
    row.append(field);$("canvas-letter-settings").append(row);fields[command]=field;
  }
  const enabled = $("canvas-letter-keys");
  enabled.checked = settings.enabled !== false;
  function store() {
    const keys = Object.values(fields).map((field)=>field.value.toLowerCase());
    for (const field of Object.values(fields)) {
      const key = field.value.toLowerCase();
      field.setCustomValidity(!/^[a-z]$/.test(key)||keys.filter((value)=>value===key).length>1?"Enter a different single letter for each command.":"");
    }
    if (Object.values(fields).some((field)=>!field.reportValidity())) return;
    Object.assign(settings,{enabled:enabled.checked,...Object.fromEntries(Object.entries(fields).map(([command,field])=>[command,field.value.toLowerCase()]))});
    try { localStorage.setItem("studio-canvas-key-settings",JSON.stringify(settings)); } catch {}
  }
  enabled.onchange=store;
  for (const field of Object.values(fields)) field.onchange=store;

  let drag = null;
  viewport.addEventListener("pointerdown",(event)=>{
    if (!weEditing() || vbMode!=="edit" || event.button!==0 || event.shiftKey || weSpace || vbSession || ceLocked() ||
      event.target.closest("a,button,input,select,textarea,[contenteditable],.media-box,.db-block")) return;
    const entry = gsEntryAt(event.target);
    const text = event.target.closest('[data-vb-kind="text"][data-vb-path],[data-vb-kind="card"][data-vb-path]');
    const element = text || (entry && spElement(viewport.querySelector(".slide"),entry));
    const template = canvasTemplateItem(element,entry,text?.dataset.vbPath);
    if (!template) return;
    const bounds = element.closest(".slide").getBoundingClientRect();
    drag = {pointer:event.pointerId,x:event.clientX,y:event.clientY,bounds,template,slide:projectSelected,project:projectMeta.id};
  },true);
  window.addEventListener("pointermove",(event)=>{
    if (!drag || drag.pointer!==event.pointerId) return;
    if (drag.slide!==projectSelected || drag.project!==projectMeta.id || !weEditing()) { drag=null;canvasClearGuide();return; }
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if (!drag.rect && Math.hypot(dx,dy)<=5) return;
    event.preventDefault();
    const rect=drag.template.placement;
    drag.rect=canvasDest(rect,rect.x+dx/drag.bounds.width,rect.y+dy/drag.bounds.height);
    canvasGuide(drag.rect);
  }, {capture:true,passive:false});
  window.addEventListener("pointerup",(event)=>{
    if (!drag || drag.pointer!==event.pointerId) return;
    const result=drag;drag=null;canvasClearGuide();
    if (!result.rect) return;
    event.preventDefault();event.stopImmediatePropagation();gsSuppressClick=true;
    tpMove(result.template,result.rect);
  },true);
  const cancelDrag=()=>{if(drag){drag=null;canvasClearGuide();}};
  window.addEventListener("pointercancel",cancelDrag,true);
  window.addEventListener("blur",cancelDrag);

  window.addEventListener("keydown",(event)=>{
    if (event.key==="Escape" && drag?.rect){cancelDrag();event.preventDefault();event.stopImmediatePropagation();return;}
    const target=event.target;
    if (!weEditing() || vbMode!=="edit" || !viewport.contains(target) || target.closest("input,textarea,select,[contenteditable=true],button") ||
      vbSession || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const key=event.key.toLowerCase(), direction=canvasDirections[event.key];
    if (canvasMoveSession && (canvasMoveSession.slide!==projectSelected || canvasMoveSession.project!==projectMeta.id)) {canvasMoveSession=null;canvasClearGuide();}
    const session=canvasMoveSession;
    let action;
    if (session && ["Enter","Escape"].includes(event.key)) action=()=>{
      canvasMoveSession=null;canvasClearGuide();
      if(event.key==="Enter")canvasCommitMove(session.selection,session.rect);
      canvasShortcutStatus(event.key==="Enter"?"Move applied.":"Move cancelled.");
    };
    else if (key==="delete" && !session && !event.repeat && connectorSelected()) action=()=>{
      const entry=connectorSelected();
      if (!ceLocked() && !spProtected(entry)) dbRun({type:"block.remove",blockId:entry.key});
    };
    else if (direction) action=()=>{
      const selection=session?.selection||canvasMovementSelection();
      if(selection.reason)return canvasShortcutStatus(selection.reason);
      const old=session?.rect||selection.rect, step=event.shiftKey?.01:.002;
      const next=canvasDest(old,old.x+direction[0]*step,old.y+direction[1]*step);
      if(session){session.rect=next;canvasGuide(next);}else canvasCommitMove(selection,next);
    };
    else if (event.shiftKey && !session && canvasEdges[key]) action=()=>canvasShortcutAlign(canvasEdges[key]);
    else if (event.shiftKey && !session && /^Digit[1-4]$/.test(event.code)) action=()=>canvasApplyCorner(Number(event.code.at(-1))-1);
    else if (!event.shiftKey && !session && settings.enabled!==false && !event.repeat) {
      if (key===(settings.lock||"l")) action=()=>canvasActionRow(/^(Unlock|Lock)/)?.action();
      if (key===(settings.edit||"e")) action=()=>{
        if (vbSelected?.kind==="text" && vbSelected.el.isConnected) vbStart(vbSelected);
        else canvasActionRow(/^(Edit text|Edit table|Edit code|Configure widget|Replace media)/)?.action();
      };
      if (key===(settings.move||"m")) action=canvasBeginMove;
    }
    if (action && spActiveKeys().length) {
      event.preventDefault();event.stopImmediatePropagation();action();
      if (!document.activeElement?.isConnected || document.activeElement === document.body) viewport.focus({preventScroll:true});
    }
  },true);
  viewport.addEventListener("focusout",(event)=>{if(canvasMoveSession&&!viewport.contains(event.relatedTarget)){canvasMoveSession=null;canvasClearGuide();canvasShortcutStatus("Move cancelled.");}});
}
const canvasShortcutRows = emRows;
emRows = function(name) {
  const rows = canvasShortcutRows(name);
  if (name!=="Arrange" && name!=="Format") return rows;
  const settings=canvasShortcutRead();
  const shortcut = (command, fallback) => settings.enabled===false ? undefined : (settings[command]||fallback).toUpperCase();
  if (name==="Format") {
    const edit=rows.find((row)=>row?.label==="Edit selected content…");
    if (edit) edit.shortcut=shortcut("edit","e");
    return rows;
  }
  const lock=rows.find((row)=>/^(Lock|Unlock)/.test(row?.label||""));
  if(lock)lock.shortcut=shortcut("lock","l");
  const reason=canvasMovementSelection().reason;
  const align = rows.find((row)=>row?.label==="Align");
  if (align) for (const row of align.children) {
    const key=Object.keys(canvasEdges).find((key)=>canvasEdges[key]===row.label.toLowerCase());
    if (!key) continue;
    const edge=canvasEdges[key];
    row.shortcut = "Shift+" + key.toUpperCase();
    row.disabled=!!reason || $("canvas-align-to")?.value==="selection" && canvasArrangeUnits().length<2;
    row.action=()=>canvasShortcutAlign(edge);
  }
  rows.splice(rows.indexOf(align)+1,0,
    {label:"Move to corner…",disabled:!!reason,reason,action:()=>$("canvas-corners").showModal()},
    {label:"Move with keyboard",shortcut:shortcut("move","m"),disabled:!!reason,reason,action:canvasBeginMove});

  return rows;
};
const canvasShortcutInit = projectInit;
projectInit = function(...args) {
  const result=canvasShortcutInit(...args);
  if ($("em-help-dialog")) canvasMountShortcuts();
  return result;
};
