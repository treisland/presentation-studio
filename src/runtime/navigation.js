// Optional actions live with existing per-object design metadata, never executable HTML.
function navAction(raw) {
  if (!raw || typeof raw !== 'object' || !['slide','next','previous','url'].includes(raw.type)) editingFail('INVALID','Choose a supported link action.');
  if (raw.type === 'slide') {
    if (typeof raw.slideId !== 'string' || !/^[\w-]{1,200}$/.test(raw.slideId)) editingFail('INVALID','Choose a destination slide.');
    return {type:'slide',slideId:raw.slideId};
  }
  if (raw.type === 'url') {
    let url; try { url = new URL(raw.url); } catch { editingFail('INVALID','Enter a complete http:// or https:// URL.'); }
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.href.length > 4000) editingFail('INVALID','Use an HTTP(S) URL without embedded credentials.');
    return {type:'url',url:url.href};
  }
  return {type:raw.type};
}
editingRegisterOperation('navigation.set',(state,operation)=>{
  const slide=editingSlide(state,operation.slideId),targets=componentTargets(state,slide,operation.keys,false),action=operation.action?navAction(operation.action):null;
  if (action?.type==='slide' && !state.slides.some(item=>item.id===action.slideId)) editingFail('NOT_FOUND','The destination slide no longer exists.');
  for (const entry of targets) {
    const meta=spData(state,slide.id,true).objects[entry.key]??={};
    if(action)meta.action=action;else delete meta.action;
  }
});
function navInlineLinks(model, context) {
  const entry = context.selected.length === 1 && context.selected[0];
  const root = entry?.node;
  if (!root) return [];
  const rootPath = String(model.tree.indexOf(root));
  const path = context.path && context.path.startsWith(rootPath + '.') ? context.path : rootPath;
  const node = projectAt(model, path);
  return node ? projectFind({tree:[node]}, item => item.tag === 'a' && !!item.attrs?.href)
    .map(link => ({node:link.node,path:path + link.path.slice(1)})) : [];
}
editingRegisterOperation('navigation.inline',(state,operation)=>{
  const slide = editingSlide(state,operation.slideId);
  const [entry] = componentTargets(state,slide,operation.keys,false);
  const node = projectAt(slide,operation.path);
  if (!node?.attrs?.href || node.tag !== 'a' ||
      slide.tree[Number(operation.path.split('.')[0])] !== entry.node)
    editingFail('NOT_FOUND','Select the hyperlink again.');
  if (operation.url) node.attrs.href = navAction({type:'url',url:operation.url}).url;
  else delete node.attrs.href;
});
for (const [type,name,label] of [['button','Button','Continue'],['outline-button','Outline button','Learn more'],['text-link','Text link','Open resource'],['navigation-arrow','Navigation arrow','Next →']]) componentRegister(type,{name,category:'Shapes',description:'Editable label with optional slide or external link',buttonLabel:label});
const navCreate=editingOperations.get('block.create');
editingOperations.set('block.create',(state,operation,created)=>{
  const definition=componentTypes.get(operation.kind);
  if(!definition?.buttonLabel)return navCreate(state,operation,created);
  navCreate(state,{...operation,kind:'text',placement:operation.placement||{x:.55,y:.35,w:.26,h:.12}},created);
  const node=editingSlide(state,operation.slideId).tree.find(item=>dbID(item)===created.at(-1));
  node.attrs.class+=' nav-button nav-'+operation.kind;
  node.children=[projectNode('p','',[operation.label||definition.buttonLabel])];
});

// Also serialized into standalone booth exports. Callbacks own navigation context.
function navigationWire(element,action,activate,enabled=true) {
  if(!element)return;
  element.classList.add('nav-linked');
  let target=element;
  if(element.classList.contains('media-box')) {
    target=element.querySelector(':scope > .nav-media-link');
    if(!target){target=document.createElement('button');target.type='button';target.className='nav-media-link';target.textContent='Open link ↗';element.append(target);}
  }
  if(enabled)target.tabIndex=0;
  if(target.classList.contains('nav-media-link')){target.hidden=!enabled;target.tabIndex=enabled?0:-1;}
  element.dataset.navAction=action.type;
  if(!['A','BUTTON'].includes(target.tagName)){if(enabled)target.setAttribute('role','link');else if(target.getAttribute('role')==='link')target.removeAttribute('role');}
  if(!target.getAttribute('aria-label'))target.setAttribute('aria-label',(target.textContent.trim()||element.querySelector('img')?.alt||'Media')+' — '+(action.type==='url'?'opens in new tab':'slide navigation'));
  if(target.navigationClick)target.removeEventListener('click',target.navigationClick,true);
  target.navigationClick=event=>{
    if(!enabled){if(event.target.closest('a'))event.preventDefault();return;}
    if(event.target.closest('.mf-expand,video,input,select,.db-handle,.ce-placement-handle'))return;
    event.preventDefault();event.stopImmediatePropagation();if(enabled)run();
  };
  target.addEventListener('click',target.navigationClick,true);
  target.onkeydown=event=>{if(enabled&&event.target===target&&['Enter',' '].includes(event.key)){event.preventDefault();event.stopPropagation();run();}};
  function run(){const message=activate(action);if(typeof message!=='string')return;let status=element.querySelector(':scope > .nav-status');if(!status){status=document.createElement('span');status.className='nav-status';status.setAttribute('role','status');element.append(status);}status.textContent=message;}
}
function navActivate(action,slideId) {
  if(boothActive&&!(action.type==='url'?boothOptions().links:boothOptions().navigation))return;
  if(action.type==='url'){window.open(navAction(action).url,'_blank','noopener,noreferrer');return;}
  const target=action.type==='slide'?action.slideId:projectState.slides[projectState.slides.findIndex(item=>item.id===slideId)+(action.type==='next'?1:-1)]?.id;
  if(!target||!projectState.slides.some(item=>item.id===target))return 'Link destination unavailable.';
  if(weEditing()) {projectSelected=target;projectBlockPath='';projectTablePath='';projectList();projectForm();projectPreview();return;}
  const destination=slides.findIndex(item=>item.dataset.mediaId===target);
  if(destination<0)return 'Link destination is outside the current playback loop.';
  show(destination);
}
const navApply=spApply;
spApply=function(slide,...args){
  const result=navApply(slide,...args),model=projectReady&&projectModel(slide.dataset.mediaId);
  if(model)for(const entry of spEntries(model))if(entry.meta.action)navigationWire(spElement(slide,entry),entry.meta.action,action=>navActivate(action,model.id),!weEditing()||vbMode!=='edit');
  return result;
};
// Preview assembly copies markup from an inert miniature; bind the final DOM.
const navigationPreview=projectPreview;
projectPreview=function(...args){const result=navigationPreview(...args);const slide=projectPreviewNode?.querySelector('.slide');if(slide)spApply(slide);return result;};
let navigationReady=false,navIdentity='',navTarget=null;
function navigationStatus(message,pending=false){$('nav-warning').textContent=message;$('nav-panel').dataset.pending=String(pending);}
function navigationCommit(){
  const context=icSelection(),entry=context.selected[0];
  if(!navTarget||context.locked||context.selected.length!==1||navTarget.project!==projectMeta.id||navTarget.slide!==projectSelected||navTarget.key!==entry.key){navIdentity='';navPaint();return;}
  const type=$('nav-type').value;
  if(type==='slide'&&!$('nav-slide').value){navigationStatus('Not active yet — choose a destination slide.',true);return;}
  let action=null;
  try{if(type)action=navAction({type,slideId:$('nav-slide').value,url:$('nav-url').value});}
  catch(error){$('nav-url').setAttribute('aria-invalid','true');navigationStatus('Not active yet — '+error.message,true);return;}
  $('nav-url').removeAttribute('aria-invalid');
  const result=spRun({type:'navigation.set',keys:[navTarget.key],action});
  if(result.ok){navIdentity='';navPaint();}else navigationStatus('Change not active — '+result.message,true);
}
function navInlineSelect(links) {
  const choice = $('nav-inline-choice');
  const path = choice.value;
  choice.replaceChildren(...links.map(({node,path}) => new Option(projectText(node).trim().slice(0,100) || node.attrs.href,path)));
  if (links.some(link => link.path === path)) choice.value = path;
  $('nav-inline-url').value = links.find(link => link.path === choice.value)?.node.attrs.href || '';
  $('nav-inline-url').removeAttribute('aria-invalid');
  $('nav-inline-status').textContent = '';
}
function navInlineCommit(remove) {
  const context = icSelection(), model = projectModel();
  const link = navInlineLinks(model,context).find(item => item.path === $('nav-inline-choice').value);
  if (!link || context.locked) return;
  const field = $('nav-inline-url');
  const url = remove ? null : field.value.trim();
  try {
    if (!remove) navAction({type:'url',url});
  } catch (error) {
    field.setAttribute('aria-invalid','true');
    $('nav-inline-status').textContent=error.message;
    return;
  }
  const result = spRun({type:'navigation.inline',keys:[context.selected[0].key],path:link.path,url});
  $('nav-inline-status').textContent = result.ok ? 'Link updated. Changes can be undone.' : result.message;
}
function navPaint(){
  if(!navigationReady||!projectReady)return;
  if(boothActive||projectPlayback||projectDraftPending){$('nav-panel').hidden=true;return;}
  const context=icSelection(),panel=$('nav-panel'),entries=context.selected;
  panel.hidden=entries.length!==1;panel.dataset.icVisible=String(!panel.hidden);
  if(panel.hidden)return;
  const entry=entries[0],action=entry.meta.action;
  const links=navInlineLinks(projectModel(),context);
  $('nav-inline').hidden=!links.length;
  const signature=JSON.stringify([context.identity,action,links.map(({path,node})=>[path,node.attrs.href]),editingRevision(),projectState.slides.map(item=>[item.id,item.title])]);
  if(signature!==navIdentity){navIdentity=signature;
    navInlineSelect(links);
    navTarget={project:projectMeta.id,slide:projectSelected,key:entry.key};
    $('nav-heading').textContent=entry.node?.attrs?.class?.includes('nav-button')?'Button action':'On click';
    $('nav-type').value=action?.type||'';$('nav-url').value=action?.url||'';
    $('nav-slide').replaceChildren(new Option('Choose slide…',''),...projectState.slides.map((item,index)=>new Option((index+1)+'. '+item.title,item.id)));
    if(action?.type==='slide'&&!projectState.slides.some(item=>item.id===action.slideId))$('nav-slide').add(new Option('Missing destination',action.slideId));
    $('nav-slide').value=action?.slideId||'';
    $('nav-url').removeAttribute('aria-invalid');
    navigationStatus(action?'Action active. Changes can be undone.':'No action assigned.');
  }
  for(const input of panel.querySelectorAll('input,select,button'))input.disabled=context.locked;
  $('nav-url-field').hidden=$('nav-type').value!=='url';$('nav-slide-field').hidden=$('nav-type').value!=='slide';
  const destination=projectModel($('nav-slide').value),preview=$('nav-destination-preview');preview.hidden=$('nav-type').value!=='slide'||!destination;
  if(!preview.hidden&&preview.dataset.signature!==destination.id+editingRevision()){preview.dataset.signature=destination.id+editingRevision();studioPreviewModel(destination,preview);}
  if(action?.type==='slide'&&!projectState.slides.some(item=>item.id===action.slideId))navigationStatus('Destination deleted. Choose another slide.');
}
const navPaintInspector=icPaint;
icPaint=function(...args){const result=navPaintInspector(...args);navPaint();return result;};
const navigationInit=projectInit;
projectInit=function(...args){
  const result=navigationInit(...args);if(navigationReady)return result;
  const panel=document.createElement('section');panel.id='nav-panel';panel.dataset.wpPart='content';
  panel.innerHTML='<h3 id="nav-heading">Button action</h3><div id="nav-inline" hidden><label>Hyperlink <select id="nav-inline-choice"></select></label><label>Link URL <input id="nav-inline-url" type="url"></label><button type="button" id="nav-inline-save">Save link URL</button> <button type="button" id="nav-inline-remove">Remove hyperlink</button><p id="nav-inline-status" role="status"></p></div><label>Action<select id="nav-type"><option value="">None</option><option value="slide">Go to slide</option><option value="next">Next slide</option><option value="previous">Previous slide</option><option value="url">Open URL in new tab</option></select></label><label id="nav-slide-field">Destination<select id="nav-slide"></select></label><label id="nav-url-field">External URL<input id="nav-url" type="url" placeholder="https://example.com"></label><p id="nav-warning" role="status" aria-live="polite"></p>';
  const preview=document.createElement('div');preview.id='nav-destination-preview';preview.className='nav-destination-preview';preview.setAttribute('aria-label','Destination slide preview');panel.append(preview);
  $('wp-fields').prepend(panel);
  $('nav-inline-choice').onchange=()=>navInlineSelect(navInlineLinks(projectModel(),icSelection()));
  $('nav-inline-save').onclick=()=>navInlineCommit(false);
  $('nav-inline-remove').onclick=()=>navInlineCommit(true);
  $('nav-inline-url').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();navInlineCommit(false);}};
  $('nav-type').onchange=()=>{navPaint();navigationCommit();};$('nav-slide').onchange=()=>{navPaint();navigationCommit();};
  $('nav-url').oninput=()=>{navigationStatus('URL edited — not active yet. Press Enter or leave the field to save.',true);$('nav-url').removeAttribute('aria-invalid');};
  $('nav-url').onchange=navigationCommit;
  $('nav-url').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();navigationCommit();}if(event.key==='Escape'){event.preventDefault();event.stopPropagation();navIdentity='';navPaint();}};
  navigationReady=true;navPaint();return result;
};
