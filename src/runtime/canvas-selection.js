// Multi-selection and group editing are session state, not project mutations.
const gsTemplatePaths=new Map();
let gsReady=false, gsPainting=false, gsEditing='', gsScene='', gsGesture=null, gsSuppressClick=false;
const gsPreviousBusy=editingGestureBusy;
editingGestureBusy=()=>gsPreviousBusy()||!!gsGesture;
const gsOriginalKeys=spActiveKeys;
spActiveKeys=function(){
  if(gsEditing)return componentPreviousKeys();
  return gsOriginalKeys();
};
function gsEntries(){return spEntries().filter(entry=>!visibilityEntryHidden(projectState,projectSelected,entry)&&!spProtected(entry));}
function gsFree(entry){return entry.kind==='block'||entry.kind==='media'&&!!entry.media.canvas?.placement;}
function gsGroup(){const entries=spEntries().filter(entry=>spActiveKeys().includes(entry.key)),group=entries[0]?.meta.group;return group&&entries.every(entry=>entry.meta.group===group)?group:'';}
function gsSelect(keys){
  vbEnd(false);projectFlush();vbSelected=null;icMember='';icDestination='';
  const first=keys[0];
  if(first)spSelect(first);else {dbSelected='';wpKind='slide';}
  spSelected=[...keys];vbSelected=null;spPaint();componentPaint();icPaint();gsPaint();
}
function gsToggle(key){
  const entry=gsEntries().find(item=>item.key===key);if(!entry)return;
  const unit=entry.meta.group&&!gsEditing?spEntries().filter(item=>item.meta.group===entry.meta.group).map(item=>item.key):[key];
  const current=spActiveKeys(),remove=unit.every(id=>current.includes(id));
  gsSelect(remove?current.filter(id=>!unit.includes(id)):[...new Set([...current,...unit])]);
}
function gsGroupPosition(entry) {
  const slide=projectPreviewNode?.querySelector(".slide");
  if (!slide) return null;
  if (gsFree(entry)) return {key:entry.key};
  const root=spElement(slide,entry);
  if (entry.kind==="media" && root && entry.object!=="primary") {
    const placement=ceDefaultRect(root);
    return {key:entry.key,placement};
  }
  const path=gsTemplatePaths.get(entry.key);
  const child=path && [...(root?.querySelectorAll("[data-vb-path]")||[])].find((node)=>node.dataset.vbPath===path);
  const template=canvasTemplateItem(child||root,entry,child?.dataset.vbPath);
  return template && {key:entry.key,template};
}
function gsGroupingReason(entries) {
  if (entries.length<2) return "Select at least two items.";
  const locked=entries.find(spProtected);
  if (locked) return "Unlock "+enLabel(locked)+" before grouping.";
  const groups=new Set(entries.map((entry)=>entry.meta.group).filter(Boolean));
  if (groups.size>1 || groups.size && entries.every((entry)=>entry.meta.group))
    return "Select one group and the objects to add.";
  const unsupported=entries.find((entry)=>!gsGroupPosition(entry));
  return unsupported ? enLabel(unsupported)+" uses layout controls and cannot join this group." : "";
}
function gsAction(action){
  let keys=spActiveKeys();if(!keys.length)return;
  if(action==='ungroup'){
    const groups=spEntries().filter(entry=>keys.includes(entry.key)).map(entry=>entry.meta.group).filter(Boolean);
    keys=spEntries().filter(entry=>keys.includes(entry.key)||groups.includes(entry.meta.group)).map(entry=>entry.key);
  }
  const entries=spEntries().filter((entry)=>keys.includes(entry.key));
  const reason=action==='group' && gsGroupingReason(entries);
  if(reason){projectMessage(reason);return;}
  const positions=action==='group' ? entries.map(gsGroupPosition) : undefined;
  const result=componentRun({type:'component.'+action,keys,positions});
  if(result.ok){gsEditing='';gsTemplatePaths.clear();gsSelect(action==='group' ? result.created : keys);$('gs-'+(action==='group'?'ungroup':'group'))?.focus({preventScroll:true});}
  return result;
}
function gsRemoveMember(){
  const keys=componentPreviousKeys();
  const result=componentRun({type:"component.member.remove",keys});
  if(result.ok){gsEditing='';gsSelect(keys);}
}
editingRegisterOperation("component.member.remove",(state,operation)=>{
  const slide=editingSlide(state,operation.slideId);
  const members=componentTargets(state,slide,operation.keys,false);
  if(members.length!==1||!members[0].meta.group)editingFail("INVALID","Select one group member.");
  const entry=members[0],group=entry.meta.group;
  const peers=componentTargets(state,slide,[entry.key]);
  const objects=spData(state,slide.id,true).objects;
  for(const item of peers.length===2?peers:[entry]){
    if(state.visibility?.groups?.[slide.id]?.[group])objects[item.key].hidden=true;
    delete objects[item.key].group;
  }
});
const gsUngroup=editingOperations.get('component.ungroup');
editingOperations.set('component.ungroup',(state,operation)=>{
  const slide=editingSlide(state,operation.slideId),members=componentTargets(state,slide,operation.keys),data=spData(state,slide.id,true);
  // A hidden parent ceases to exist after ungrouping; keep its members hidden.
  for(const entry of members)if(state.visibility?.groups?.[slide.id]?.[entry.meta.group])
    (data.objects[entry.key]??={}).hidden=true;
  gsUngroup(state,operation);
});
function gsEnter(group=gsGroup()){
  const members=spEntries().filter(entry=>entry.meta.group===group);if(!group||members.some(spProtected))return;
  gsEditing=group;gsSelect([members[0].key]);
}
function gsExit(){const members=spEntries().filter(entry=>entry.meta.group===gsEditing);gsEditing='';gsSelect(members.map(entry=>entry.key));}
// Explicit single-member placement preserves normal whole-group operations.
editingRegisterOperation('component.member.place',(state,operation)=>{
  const slide=editingSlide(state,operation.slideId),entry=componentTargets(state,slide,[operation.key],false)[0];
  if(!entry.meta.group)editingFail('INVALID','Choose a group member.');
  componentTargets(state,slide,[entry.key]); // Every member must be unlocked.
  componentPlace(entry,operation.placement);
});
const gsBlockRun=dbRun;
dbRun=function(operation,...args){
  if(gsEditing&&operation.type==='block.place'&&spMeta(operation.blockId).group===gsEditing){
    return componentRun({type:'component.member.place',key:operation.blockId,placement:operation.placement});
  }
  return gsBlockRun(operation,...args);
};
function gsBounds(entries){
  const rectangles=entries.map(componentRect),x=Math.min(...rectangles.map(p=>p.x)),y=Math.min(...rectangles.map(p=>p.y));
  return{x,y,w:Math.max(...rectangles.map(p=>p.x+p.w))-x,h:Math.max(...rectangles.map(p=>p.y+p.h))-y};
}
function gsPaint(){
  if(!gsReady||gsPainting||!projectReady)return;gsPainting=true;
  try{
    const scene=projectMeta.id+':'+projectSelected;if(gsScene!==scene){gsScene=scene;gsEditing='';gsTemplatePaths.clear();}
    const rawKeys=componentPreviousKeys();
    if(gsEditing&&(!rawKeys.length||rawKeys.some(key=>spMeta(key).group!==gsEditing)))gsEditing='';
    const entries=spEntries(),keys=spActiveKeys(),selected=entries.filter(entry=>keys.includes(entry.key)),group=gsGroup();
    if(gsEditing&&!entries.some(entry=>entry.meta.group===gsEditing))gsEditing='';
    const editable=weEditing()&&vbMode==='edit'&&!ceLocked(),locked=!editable||selected.some(spProtected);
    const protectedItem=selected.find(spProtected);
    const reason=protectedItem?'Unlock '+enLabel(protectedItem)+' before moving or grouping.':locked?'Unlock the slide or presentation before grouping.':gsGroupingReason(selected);
    const addToGroup=!group&&selected.some(entry=>entry.meta.group);
    $('gs-actions').hidden=(!group&&!gsEditing&&selected.length<2)||!editable;
    $('gs-status').textContent=gsEditing?'Editing '+enGroupLabel(projectState,projectSelected,gsEditing):group?enGroupLabel(projectState,projectSelected,group)+' · '+selected.length+' items':selected.length+' items selected';
    const groupLabel=addToGroup?'Add to group':'Group';
    $('gs-group').textContent=groupLabel;$('gs-group').setAttribute('aria-label',groupLabel);
    $('component-group').disabled=!!reason;
    $('gs-group').hidden=!!group||!!gsEditing;$('gs-group').disabled=!!reason;$('gs-group').title=reason||'Group selected items (Ctrl/Cmd+G)';
    $('gs-ungroup').hidden=!group;$('gs-ungroup').disabled=locked;
    $('gs-edit').hidden=!group||!!gsEditing;$('gs-edit').disabled=locked;
    $('gs-exit').hidden=!gsEditing;
    $('gs-remove-member').hidden=!gsEditing;
    $('gs-remove-member').disabled=locked;$('gs-reason').textContent=selected.length>1&&(!group||locked)?reason:'';
    for(const el of projectPreviewNode?.querySelectorAll('.gs-bounds')||[])el.remove();
    const slide=projectPreviewNode?.querySelector('.slide');
    if(slide){
      slide.classList.toggle('gs-multiple',selected.length>1&&!gsEditing);
      for(const entry of entries){const el=spElement(slide,entry);if(el)el.classList.toggle('gs-selected',editable&&keys.includes(entry.key));}
    }
    if(slide&&editable&&selected.length>1&&selected.every(gsFree)&&!selected.some(entry=>visibilityEntryHidden(projectState,projectSelected,entry))){
      const rect=gsBounds(selected),box=document.createElement('div');box.className='gs-bounds';box.setAttribute('role','group');box.setAttribute('aria-label',group?'Selected group':'Selected objects');
      Object.assign(box.style,{left:rect.x*100+'%',top:rect.y*100+'%',width:rect.w*100+'%',height:rect.h*100+'%'});
      const move=spButton('⠿',()=>{});move.className='gs-handle gs-move';move.dataset.gsGesture='move';move.setAttribute('aria-label','Move selected objects');move.title=(group?enGroupLabel(projectState,projectSelected,group):selected.length+' items')+' · Move selected objects';move.disabled=locked;box.append(move);
      const resize=spButton('',()=>{},'Resize selected objects');resize.className='gs-handle gs-resize';resize.dataset.gsGesture='resize';resize.disabled=locked;box.append(resize);slide.append(box);
    }
    // The selected group has one obvious row and its actual members stay visible.
    const list=$('sp-layers');list?.querySelectorAll('.gs-layer-group').forEach(node=>node.remove());
    for(const groupID of new Set(entries.map(entry=>entry.meta.group).filter(Boolean))){
      const members=entries.filter(entry=>entry.meta.group===groupID),rows=[...list.querySelectorAll('.sp-layer-row')].filter(row=>members.some(entry=>entry.key===row.dataset.key));
      const row=document.createElement('div');row.className='gs-layer-group';
      const choose=spButton('▾ '+enGroupLabel(projectState,projectSelected,groupID),()=>{gsEditing='';gsSelect(members.map(entry=>entry.key));},'Select '+enGroupLabel(projectState,projectSelected,groupID));choose.setAttribute('aria-pressed',String(groupID===group&&!gsEditing));row.append(choose);
      if(rows[0])rows[0].parentElement.before(row);
      for(const item of rows){item.dataset.gsGroup=groupID;item.classList.add('gs-layer-member');}
    }
  }finally{gsPainting=false;}
}
function gsEntryAt(target){
  const slide=projectPreviewNode?.querySelector('.slide');if(!slide?.contains(target))return null;
  const owner=target.closest('.db-block,.media-box');
  const entries=spEntries();
  if(owner){const exact=entries.find(entry=>spElement(slide,entry)===owner);if(exact)return exact;}
  return entries.filter(entry=>{const element=spElement(slide,entry);return element===target||element?.contains(target);}).sort((a,b)=>{const first=spElement(slide,a),second=spElement(slide,b);return first.contains(second)?1:second.contains(first)?-1:0;})[0];
}
function gsFinish(cancel=false){
  spMoveEnd();spClearGuides();
  const gesture=gsGesture;if(!gesture)return;gsGesture=null;
  projectPreviewNode?.querySelectorAll('.gs-candidate').forEach(element=>element.classList.remove('gs-candidate'));
  gesture.marquee?.remove();try{gesture.capture.releasePointerCapture(gesture.pointer);}catch{}
  const valid=projectSelected===gesture.slide&&projectMeta.id===gesture.snapshot.projectId&&weEditing()&&vbMode==='edit'&&!ceLocked();
  if(gesture.type==='marquee'){
    if(!cancel&&valid&&gesture.moved&&editingRevision()===gesture.snapshot.revision)gsSelect(gesture.keys||[]);
    if(gesture.moved)gsSuppressClick=true;
    return;
  }
  for(const [element,style]of gesture.styles)if(element.isConnected)element.style.cssText=style;
  if(!cancel&&valid&&gesture.moved){
    const {next,rect,mode}=gesture;
    const operation={type:'component.arrange',slideId:gesture.slide,keys:gesture.keys,action:mode==='resize'?'resize':'move',dx:next.x-rect.x,dy:next.y-rect.y,...(mode==='resize'?{scale:next.w/rect.w}:{})};
    const result=studioEditing.apply({apiVersion:1,projectId:gesture.snapshot.projectId,expectedRevision:gesture.snapshot.revision,operations:[operation]});if(!result.ok)projectMessage(result.message);else gsSelect(gesture.keys);
  }
  gsPaint();gsSuppressClick=true;
}
const gsPaintPrevious=spPaint;
spPaint=function(...args){const result=gsPaintPrevious(...args);gsPaint();return result;};
const gsComponentPaint=componentPaint;
componentPaint=function(...args){const result=gsComponentPaint(...args);gsPaint();return result;};
const gsPreview=projectPreview;
projectPreview=function(...args){const result=gsPreview(...args);if(gsReady)gsPaint();return result;};
const gsInit=projectInit;
projectInit=function(...args){
  const result=gsInit(...args);if(gsReady)return result;
  const actions=document.createElement('section');actions.id='gs-actions';actions.hidden=true;actions.setAttribute('aria-label','Selection actions');
  const status=document.createElement('strong');status.id='gs-status';status.setAttribute('role','status');actions.append(status);
  for(const [id,label,action]of [['group','Group',()=>gsAction('group')],['ungroup','Ungroup',()=>gsAction('ungroup')],['edit','Edit group',()=>gsEnter()],['exit','Finish group editing',gsExit],['remove-member','Remove from group',gsRemoveMember]]){const button=spButton(label,action);button.id='gs-'+id;actions.append(button);}
  const reason=document.createElement('small');reason.id='gs-reason';actions.append(reason);$('selection-action-dock').append(actions);
  // Existing toolbar affordances delegate to the same guarded actions.
  $('component-group').onclick=()=>gsAction('group');$('component-ungroup').onclick=()=>gsAction('ungroup');
  const preview=$('fe-preview');
  window.addEventListener('pointerdown',event=>{
    if (connectorTool || event.target.closest?.('[data-connector-side],.connector-hit')) return;
    if(event.button===0&&preview.contains(event.target))gsSuppressClick=false;
    if(!weEditing()||vbMode!=='edit'||ceLocked()||event.button!==0||weSpace||ceDrag||ceRelocate||dbDrag||!preview.contains(event.target))return;
    const handle=event.target.closest('[data-gs-gesture]'),entry=gsEntryAt(event.target);
    if(event.target.closest('[contenteditable=true]')&&vbSession)return;
    if(gsEditing&&entry&&entry.meta.group!==gsEditing)gsEditing='';
    const explicitHandle=event.target.closest('.db-handle,.ce-handle,[data-gs-gesture]');
    if(entry && !gsEntries().some(item=>item.key===entry.key) && event.shiftKey&&!explicitHandle){event.preventDefault();event.stopImmediatePropagation();gsSuppressClick=true;return;}
    if(event.shiftKey&&entry&&!explicitHandle){
      const field=event.target.closest('[data-vb-kind="text"][data-vb-path]');
      if(field && !gsFree(entry) && !spActiveKeys().includes(entry.key))gsTemplatePaths.set(entry.key,field.dataset.vbPath);
      else gsTemplatePaths.delete(entry.key);
      event.preventDefault();event.stopImmediatePropagation();gsToggle(entry.key);gsSuppressClick=true;return;
    }
    const groupedBody=entry?.meta.group && !gsEditing && !explicitHandle &&
      !event.target.closest('button,input,select,textarea,a,[contenteditable=true]');
    const slide=preview.querySelector('.slide');if(!slide)return;
    if(!handle&&!groupedBody&&(entry||event.target.closest('button,input,select,textarea,a,[data-vb-path],header,footer')))return;
    event.preventDefault();event.stopImmediatePropagation();vbEnd(false);projectFlush();
    const snapshot=studioEditing.read(),bounds=slide.getBoundingClientRect();
    const gesture={pointer:event.pointerId,slide:projectSelected,x:event.clientX,y:event.clientY,bounds,snapshot,capture:preview,moved:false};
    if(handle||groupedBody){
      const selected=spEntries().filter(item=>groupedBody ? item.meta.group===entry.meta.group : spActiveKeys().includes(item.key));
      if(groupedBody)gsSelect(selected.map(item=>item.key));
      if(selected.some(spProtected)||!selected.every(gsFree)||selected.some(item=>visibilityEntryHidden(projectState,projectSelected,item)))return;
      gesture.type='transform';gesture.mode=handle?.dataset.gsGesture||'move';gesture.keys=selected.map(item=>item.key);gesture.rect=gsBounds(selected);gesture.next={...gesture.rect};gesture.entries=selected;
      gesture.overlay=handle?.closest('.gs-bounds')||slide.querySelector('.gs-bounds');
      gesture.styles=selected.map(item=>{const element=spElement(slide,item);return[element,element.style.cssText];});
    }else{
      gesture.type='marquee';gesture.initial=event.shiftKey?spActiveKeys():[];gesture.marquee=document.createElement('div');gesture.marquee.className='gs-marquee';slide.append(gesture.marquee);gsEditing='';
    }
    gsGesture=gesture;
    if(!groupedBody)preview.setPointerCapture(event.pointerId);
  },true);
  function move(event){
    const d=gsGesture;if(!d||event.pointerId!==d.pointer)return;event.preventDefault();
    if(projectSelected!==d.slide||projectMeta.id!==d.snapshot.projectId){gsFinish(true);return;}
    const dx=(event.clientX-d.x)/d.bounds.width,dy=(event.clientY-d.y)/d.bounds.height;d.moved ||= Math.hypot(event.clientX-d.x,event.clientY-d.y)>4;
    if(d.type==='marquee'){
      const x=Math.min(d.x,event.clientX),y=Math.min(d.y,event.clientY),right=Math.max(d.x,event.clientX),bottom=Math.max(d.y,event.clientY);
      Object.assign(d.marquee.style,{left:(x-d.bounds.left)/d.bounds.width*100+'%',top:(y-d.bounds.top)/d.bounds.height*100+'%',width:(right-x)/d.bounds.width*100+'%',height:(bottom-y)/d.bounds.height*100+'%'});
      const slide=preview.querySelector('.slide'),available=gsEntries(),enclosed=available.filter(entry=>{const box=spElement(slide,entry)?.getBoundingClientRect();return box&&box.width>0&&box.height>0&&box.left>=x&&box.top>=y&&box.right<=right&&box.bottom<=bottom;});
      d.keys=[...new Set([...d.initial,...enclosed.filter(entry=>!entry.meta.group||spEntries().filter(item=>item.meta.group===entry.meta.group).every(item=>enclosed.some(candidate=>candidate.key===item.key))).map(entry=>entry.key)])];
      for(const entry of spEntries()){const element=spElement(slide,entry);element?.classList.toggle('gs-candidate',d.keys.includes(entry.key));}
    }else{
      if(!d.moved)return;
      const p=d.rect,minScale=Math.max(...d.entries.map(entry=>{const rect=componentRect(entry),min=mgHas(entry.node,'db-template')?.005:.05;return Math.max(min/rect.w,min/rect.h);}));
      const scale=d.mode==='resize'?Math.min((1-p.x)/p.w,(1-p.y)/p.h,Math.max(minScale,Math.min((p.w+dx)/p.w,(p.h+dy)/p.h))):1;
      d.next={x:d.mode==='move'?Math.max(0,Math.min(1-p.w,p.x+dx)):p.x,y:d.mode==='move'?Math.max(0,Math.min(1-p.h,p.y+dy)):p.y,w:p.w*scale,h:p.h*scale};
      if(d.mode==='move'){const snapped=spMove(d,p,dx,dy,event,preview.querySelector('.slide'),d.keys);if(!snapped)return;d.next={...p,x:snapped.x,y:snapped.y};}
      if(d.overlay)Object.assign(d.overlay.style,{left:d.next.x*100+'%',top:d.next.y*100+'%',width:d.next.w*100+'%',height:d.next.h*100+'%'});
      for(const entry of d.entries){const rect=componentRect(entry),element=spElement(preview.querySelector('.slide'),entry);if(element)Object.assign(element.style,{left:(d.next.x+(rect.x-p.x)*scale)*100+'%',top:(d.next.y+(rect.y-p.y)*scale)*100+'%',width:rect.w*scale*100+'%',height:rect.h*scale*100+'%'});}
    }
  }
  window.addEventListener('pointermove',move,true);
  window.addEventListener('pointerup',event=>{if(gsGesture?.pointer===event.pointerId){move(event);gsFinish();}},true);
  window.addEventListener('pointercancel',()=>gsFinish(true),true);
  preview.addEventListener('lostpointercapture',event=>{if(gsGesture?.pointer===event.pointerId)gsFinish(true);});window.addEventListener('blur',()=>gsFinish(true));
  window.addEventListener('click',event=>{if(gsSuppressClick&&preview.contains(event.target)){gsSuppressClick=false;event.preventDefault();event.stopImmediatePropagation();}},true);
  preview.addEventListener('dblclick',event=>{
    const entry=gsEntryAt(event.target);if(!entry?.meta.group||spProtected(entry)||vbMode!=='edit')return;
    event.preventDefault();event.stopImmediatePropagation();gsEnter(entry.meta.group);spSelect(entry.key);
    const text=event.target.closest('[data-vb-path]');if(text?.dataset.vbKind==='text')vbStart({el:text,path:text.dataset.vbPath,kind:'text',slideID:projectSelected});
  },true);
  window.addEventListener('keydown',event=>{
    if(event.target.closest('#cm-menu'))return;
    if(event.key==='Escape'&&gsGesture){event.preventDefault();event.stopImmediatePropagation();gsFinish(true);return;}
    if(!weEditing()||vbMode!=='edit'||event.isComposing||event.target.closest('input,textarea,select,[contenteditable=true]'))return;
    if(event.key==='Escape'&&gsEditing&&!dbDrag&&!ceDrag){event.preventDefault();event.stopImmediatePropagation();gsExit();return;}
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==='g'){
      event.preventDefault();event.stopImmediatePropagation();gsAction(event.shiftKey?'ungroup':'group');
    }
    const handle=event.target.closest('[data-gs-gesture]');
    if(handle&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){
      event.preventDefault();event.stopImmediatePropagation();const delta=event.shiftKey?.01:.002;
      const result=componentRun({type:'component.arrange',keys:spActiveKeys(),action:handle.dataset.gsGesture==='resize'?'resize':'move',dx:handle.dataset.gsGesture==='move'?(event.key==='ArrowLeft'?-delta:event.key==='ArrowRight'?delta:0):0,dy:handle.dataset.gsGesture==='move'?(event.key==='ArrowUp'?-delta:event.key==='ArrowDown'?delta:0):0,...(handle.dataset.gsGesture==='resize'?{scale:['ArrowLeft','ArrowUp'].includes(event.key)?.98:1.02}:{})});gsPaint();if(result?.ok&&result.changed!==false)sgAnnounceMove(handle.dataset.gsGesture==='resize'?'Resized':'Moved');preview.querySelector('[data-gs-gesture="'+handle.dataset.gsGesture+'"]')?.focus();
    }
  },true);
  $('full-editor').addEventListener('close',()=>gsFinish(true));
  gsReady=true;gsPaint();return result;
};
