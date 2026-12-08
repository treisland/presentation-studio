// Connectors keep a legacy arrow projection for older playback runtimes.
const connectorEdges = { top: [.5, 0], right: [1, .5], bottom: [.5, 1], left: [0, .5] };
const connectorEnds = ['none', 'arrow', 'open', 'dot'];
const connectorDefaults = {
  start: {x:.3,y:.5}, end: {x:.6,y:.5}, path:'straight',
  startMark:'none', endMark:'arrow', line:'solid', weight:4,
};
function connectorClean(raw) {
  const point = value => {
    if (!value || ![value.x,value.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))
      editingFail('INVALID','Connector endpoints must be on the slide.');
    const {x,y,target,edge}=value;
    if (target !== undefined && (typeof target!=='string' || !/^(?:block-[\w-]+|media-(?:primary|object-[\w-]+))$/.test(target) || !Object.hasOwn(connectorEdges,edge)))
      editingFail('INVALID','Choose an object and an anchor edge.');
    return target === undefined ? {x,y} : {x,y,target,edge};
  };
  if (!raw || !['straight','elbow'].includes(raw.path) || !['solid','dashed','dotted'].includes(raw.line) ||
      !connectorEnds.includes(raw.startMark) || !connectorEnds.includes(raw.endMark) ||
      !Number.isInteger(raw.weight) || raw.weight<1 || raw.weight>24)
    editingFail('INVALID','Choose a supported connector style.');
  return {start:point(raw.start),end:point(raw.end),path:raw.path,line:raw.line,
    startMark:raw.startMark,endMark:raw.endMark,weight:raw.weight};
}
function connectorTarget(entry) {
  return entry && entry.meta.annotation?.kind!=='arrow' &&
    (entry.kind==='block' || entry.kind==='media' && entry.media.kind==='image' &&
      !!entry.media.canvas?.placement);
}
function connectorPoint(endpoint, entries) {
  const entry=entries.get(endpoint.target);
  if (!connectorTarget(entry)) return {x:endpoint.x,y:endpoint.y};
  const rect=entry.connectorRect||componentRect(entry),[u,v]=connectorEdges[endpoint.edge];
  const angle=(entry.meta.rotation||0)*Math.PI/180;
  const x=(u-.5)*rect.w*1920,y=(v-.5)*rect.h*1080;
  return {
    x:rect.x+rect.w/2+(x*Math.cos(angle)-y*Math.sin(angle))/1920,
    y:rect.y+rect.h/2+(x*Math.sin(angle)+y*Math.cos(angle))/1080,
  };
}
const connectorClamp = n => Math.min(1,Math.max(0,n));
function connectorFallback(entry, entries) {
  const data=entry.meta.connector, arrow=entry.meta.annotation;
  const points=[data.start,data.end].map(point=>connectorPoint(point,entries));
  const [start,end]=points.map(p=>({x:connectorClamp(p.x),y:connectorClamp(p.y)}));
  const w=Math.max(.05,Math.abs(start.x-end.x)),h=Math.max(.05,Math.abs(start.y-end.y));
  const x=Math.min(start.x,end.x,1-w),y=Math.min(start.y,end.y,1-h);
  dbPlace(entry.node,{x,y,w,h});
  arrow.start={x:(start.x-x)/w,y:(start.y-y)/h};
  arrow.end={x:(end.x-x)/w,y:(end.y-y)/h};
  arrow.stroke=data.weight;
  arrow.heads=data.startMark==='none'?(data.endMark==='none'?'none':'end'):(data.endMark==='none'?'start':'both');
  anRefresh(entry.node,arrow);
}
const connectorValidate=projectValidateState;
projectValidateState=function(raw,...args) {
  const state=connectorValidate(raw,...args);
  for (const [id,design] of Object.entries(raw.design?.slides||{})) {
    const objects=state.design?.slides[id]?.objects;
    if (!objects) continue;
    for (const [key,meta] of Object.entries(design.objects||{})) {
      if (meta.connector && objects[key]?.annotation?.kind==='arrow') objects[key].connector=connectorClean(meta.connector);
    }
  }
  return state;
};
const connectorCreate=editingOperations.get('block.create');
editingOperations.set('block.create',(state,op,created)=>{
  if (op.kind!=='connector') return connectorCreate(state,op,created);
  connectorCreate(state,{...op,kind:'arrow'},created);
  const slide=editingSlide(state,op.slideId),key=created.at(-1);
  const entries=new Map(spEntries(slide,state).map(entry=>[entry.key,entry])),entry=entries.get(key);
  entry.node.attrs.class+=' db-connector';
  entry.meta.connector=connectorClean({...connectorDefaults,...op.connector});
  connectorCheckEndpoints(entry.meta.connector,entries);
  connectorFallback(entry,entries);
});
editingRegisterOperation('connector.update',(state,op)=>{
  const slide=editingSlide(state,op.slideId);
  const [entry]=componentTargets(state,slide,[op.key],false);
  if (!entry.meta.connector) editingFail('INVALID','Select a connector.');
  const entries=new Map(spEntries(slide,state).map(item=>[item.key,item]));
  const connector=connectorClean({...entry.meta.connector,...op.changes});
  connectorCheckEndpoints(connector,entries);
  entry.meta.connector=connector;
  connectorFallback(entry,entries);
});
function connectorCheckEndpoints(data, entries) {
  for (const endpoint of [data.start,data.end]) {
    if (endpoint.target && !connectorTarget(entries.get(endpoint.target)))
      editingFail('INVALID','Choose a floating image or free block.');
  }
}
function connectorCopyEndpoints(data, entries, keys, dx=0, dy=0) {
  if (!data) return;
  for (const side of ['start','end']) {
    const endpoint=data[side],point=connectorPoint(endpoint,entries),target=keys.get(endpoint.target);
    const copy={x:connectorClamp(point.x+dx),y:connectorClamp(point.y+dy)};
    data[side]=target?{...copy,target,edge:endpoint.edge}:copy;
  }
}
const connectorAfterOperation=editingAfterOperation;
editingAfterOperation=function(state,op,created) {
  connectorAfterOperation(state,op,created);
  if (op.type!=='block.duplicate'||created.length!==1) return;
  const slide=state.slides.find(item=>item.id===op.slideId);
  if (!slide) return;
  const entries=new Map(spEntries(slide,state).map(entry=>[entry.key,entry]));
  const source=entries.get(op.blockId),copy=entries.get(created[0]);
  if (!source || !copy?.meta.connector) return;
  const a=dbRect(source.node),b=dbRect(copy.node);
  connectorCopyEndpoints(copy.meta.connector,entries,new Map(),b.x-a.x,b.y-a.y);
  connectorFallback(copy,entries);
};
function connectorTransformFree(data,before,rectangle) {
  for (const side of ['start','end']) {
    const endpoint=data[side];
    if (endpoint.target) continue;
    endpoint.x=connectorClamp(rectangle.x+(endpoint.x-before.x)*rectangle.w/before.w);
    endpoint.y=connectorClamp(rectangle.y+(endpoint.y-before.y)*rectangle.h/before.h);
  }
}
const connectorPlace=componentPlace;
componentPlace=function(entry,rectangle) {
  const data=entry.meta.connector;
  const before=data&&dbRect(entry.node);
  connectorPlace(entry,rectangle);
  if (data) connectorTransformFree(data,before,dbRect(entry.node));
};
const connectorBlockPlace=editingOperations.get('block.place');
editingOperations.set('block.place',(state,op,created)=>{
  const slide=editingSlide(state,op.slideId);
  const entry=spEntries(slide,state).find(item=>item.key===op.blockId);
  const data=entry?.meta.connector,independent=data&&!entry.meta.group;
  const before=independent&&dbRect(entry.node);
  connectorBlockPlace(state,op,created);
  if (independent) connectorTransformFree(data,before,dbRect(entry.node));
});
// Keep a usable free endpoint when an edit removes or replaces its target.
const connectorPush=projectPush;
projectPush=function(before) {
  for (const slide of projectState.slides) {
    const records=spData(projectState,slide.id).objects;
    if (!Object.values(records).some(meta=>meta.connector)) continue;
    const entries=new Map(spEntries(slide).map(entry=>[entry.key,entry]));
    const oldSlide=before.slides.find(item=>item.id===slide.id);
    const old=new Map((oldSlide?spEntries(oldSlide,before):[]).map(entry=>[entry.key,entry]));
    for (const entry of entries.values()) {
      const data=entry.meta.connector;
      if (!data) continue;
      for (const side of ['start','end']) {
        const endpoint=data[side];
        if (!endpoint.target || connectorTarget(entries.get(endpoint.target))) continue;
        const point=connectorPoint(endpoint,old);
        data[side]={x:connectorClamp(point.x),y:connectorClamp(point.y)};
      }
    }
  }
  connectorPush(before);
};
const connectorPack=projectPack;
projectPack=function(playback=false) {
  const pack=connectorPack(playback);
  for (const slide of pack.state.slides) {
    if (!Object.values(spData(pack.state,slide.id).objects).some(meta=>meta.connector)) continue;
    const entries=new Map(spEntries(slide,pack.state).map(entry=>[entry.key,entry]));
    const sourceSlide=playback&&projectModel(slide.id);
    const source=sourceSlide&&new Map(spEntries(sourceSlide).map(entry=>[entry.key,entry]));
    for (const entry of entries.values()) {
      const data=entry.meta.connector;
      if (!data) continue;
      if (source) for (const side of ['start','end']) {
        const endpoint=data[side];
        if (!endpoint.target || connectorTarget(entries.get(endpoint.target))) continue;
        const point=connectorPoint(endpoint,source);
        data[side]={...endpoint,x:connectorClamp(point.x),y:connectorClamp(point.y)};
      }
      connectorFallback(entry,entries);
    }
  }
  return pack;
};
// Self-contained for offline Booth. The SVG is a rendering of validated data.
function connectorDraw(root, data, rect, start, end) {
  const previous=root.querySelector(':scope > .connector-path');
  const geometry=JSON.stringify([rect,start,end,data.path,data.line,data.weight,data.startMark,data.endMark,data.start.edge,data.end.edge]);
  if (previous?.dataset.geometry===geometry) return;
  previous?.remove();
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('class','connector-path');
  svg.dataset.geometry=geometry;
  svg.setAttribute('viewBox',[rect.x*1920,rect.y*1080,rect.w*1920,rect.h*1080].join(' '));
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  const a=[start.x*1920,start.y*1080],b=[end.x*1920,end.y*1080];
  const vectors={top:[0,-1],right:[1,0],bottom:[0,1],left:[-1,0]};
  const lead=(point,edge)=>{
    const vector=vectors[edge]||[0,0];
    return [point[0]+vector[0]*24,point[1]+vector[1]*24];
  };
  const startLead=lead(a,data.start.edge),endLead=lead(b,data.end.edge);
  const startHorizontal=!['top','bottom'].includes(data.start.edge);
  const endHorizontal=!['top','bottom'].includes(data.end.edge);
  let bends;
  if (startHorizontal!==endHorizontal && data.start.edge && data.end.edge) {
    bends=[startHorizontal?[endLead[0],startLead[1]]:[startLead[0],endLead[1]]];
  } else {
    const horizontal = data.start.edge ? startHorizontal : endHorizontal;
    const axis=horizontal?0:1,middle=(startLead[axis]+endLead[axis])/2;
    bends=horizontal?[[middle,startLead[1]],[middle,endLead[1]]]:[[startLead[0],middle],[endLead[0],middle]];
  }
  const points=(data.path==='elbow'?[a,startLead,...bends,endLead,b]:[a,b])
    .filter((point,i,all)=>!i||point.some((value,j)=>value!==all[i-1][j]));
  const make=(tag,attrs)=>{
    const element=document.createElementNS(svg.namespaceURI,tag);
    for (const [name,value] of Object.entries(attrs)) element.setAttribute(name,value);
    svg.append(element);
  };
  const path=points.map((point,i)=>(i?'L':'M')+point.join(' ')).join(' ');
  make('path',{class:'connector-hit',d:path,fill:'none',stroke:'transparent','stroke-width':Math.max(16,data.weight)});
  make('path',{d:path,fill:'none',stroke:'currentColor','stroke-width':data.weight,'stroke-linecap':'round',
    'stroke-linejoin':'round','stroke-dasharray':data.line==='dashed'?'12 9':data.line==='dotted'?'1 10':'none'});
  for (const [mark,tip,previous] of [[data.startMark,points[0],points[1]],[data.endMark,points.at(-1),points.at(-2)]]) {
    if (mark==='none'||!previous) continue;
    const [x,y]=tip,size=8+data.weight*2;
    if (mark==='dot') make('circle',{cx:x,cy:y,r:size/3,fill:'currentColor'});
    else {
      const angle=Math.atan2(y-previous[1],x-previous[0]),dx=Math.cos(angle)*size,dy=Math.sin(angle)*size;
      const points=[[x-dx+dy*.46,y-dy-dx*.46],[x,y],[x-dx-dy*.46,y-dy+dx*.46]].map(point=>point.join(',')).join(' ');
      make(mark==='arrow'?'polygon':'polyline',{points,fill:mark==='arrow'?'currentColor':'none',
        stroke:'currentColor','stroke-width':data.weight,'stroke-linejoin':'round'});
    }
  }
  root.classList.add('connector-rendered');
  root.style.rotate='none';
  root.append(svg);
}
function connectorRender(slide,state,live=false) {
  const model=slide.studioPreviewModel||state.slides.find(item=>item.id===slide.dataset.mediaId);
  const objects=spData(state,model?.id||'').objects;
  if (!model || !Object.values(objects).some(meta=>meta.connector)) return;
  const entries=new Map(spEntries(model,state).map(entry=>[entry.key,entry]));
  if (live) for (const entry of entries.values()) {
    if (!connectorTarget(entry)&&!entry.meta.connector) continue;
    const style=spElement(slide,entry)?.style;
    const coordinates=style&&[style.left,style.top,style.width,style.height];
    if (coordinates?.every(value=>value.endsWith('%'))) {
      const [x,y,w,h]=coordinates.map(value=>parseFloat(value)/100);
      entry.connectorRect={x,y,w,h};
    }
  }
  for (const entry of entries.values()) {
    const data=entry.meta.connector,root=data&&spElement(slide,entry);
    if (!root) continue;
    const original=dbRect(entry.node),rect=entry.connectorRect||original;
    const renderData=entry.connectorRect?projectCopy(data):data;
    if (entry.connectorRect) connectorTransformFree(renderData,original,rect);
    connectorDraw(root,renderData,rect,connectorPoint(renderData.start,entries),connectorPoint(renderData.end,entries));
  }
}
const connectorApply=spApply;
spApply=function(slide,palette,state=projectState) {
  const result=connectorApply(slide,palette,state);
  if (state) connectorRender(slide,state);
  return result;
};
componentRegister('connector',{name:'Connector',category:'Shapes',description:'Draw a line or arrow that follows attached objects.'});
let connectorTool=false, connectorToolSlide=null, connectorDrag=null;
const connectorSelection=icSelection;
icSelection=function(...args) {
  const context=connectorSelection(...args);
  if (context.selected.length!==1 || !context.selected[0].meta.connector) return context;
  return {...context,kind:'connector',title:'Connector',detail:'Edit endpoints and line style',path:''};
};
function connectorSelected() {
  const context=icSelection();
  return context.kind==='connector'?context.selected[0]:null;
}
function connectorEditSlide() {
  if (!weEditing() || vbMode!=='edit' || ceLocked()) return null;
  return projectPreviewNode?.querySelector('.slide');
}
function connectorPosition(el,point) {
  el.style.left=point.x*100+'%';
  el.style.top=point.y*100+'%';
}
function connectorOverlay(slide) {
  let overlay=slide.querySelector(':scope > .connector-overlay');
  if (!overlay) {
    overlay=document.createElement('div');
    overlay.className='connector-overlay';
    slide.append(overlay);
  }
  return overlay;
}
function connectorHandles() {
  const slide=connectorEditSlide(),entry=connectorSelected();
  if (!slide) return;
  const overlay=connectorOverlay(slide);
  overlay.querySelectorAll('.connector-handle').forEach(node=>node.remove());
  if (!entry || connectorTool || connectorDrag) return;
  const entries=new Map(spEntries().map(entry=>[entry.key,entry]));
  for (const side of ['start','end']) {
    const endpoint=entry.meta.connector[side],handle=document.createElement('button');
    handle.type='button';
    handle.className='connector-handle';
    handle.dataset.connectorSide=side;
    handle.dataset.attached=String(!!endpoint.target);
    handle.setAttribute('aria-label','Move connector '+side+' endpoint');
    handle.disabled=spProtected(entry);
    connectorPosition(handle,connectorPoint(endpoint,entries));
    overlay.append(handle);
  }
}
function connectorInspector() {
  const panel=$('connector-panel');
  if (!panel) return;
  $('connector-tool').disabled=!connectorEditSlide();
  const entry=connectorSelected();
  panel.hidden=$('connector-style').hidden=!entry;
  icVisible('sp-style',!entry);
  const picker=$('connector-color');
  if (!entry) { delete picker.dataset.source;return; }
  const data=entry.meta.connector,disabled=!connectorEditSlide()||spProtected(entry);
  const color=entry.meta.style?.text, palette=studioPalette(projectState.brand);
  const saved=color?.hex||palette[color?.role]||palette.accent;
  const source=JSON.stringify([projectMeta.id,projectSelected,entry.key,color,saved]);
  if (picker.dataset.source!==source) {
    picker.dataset.source=source;
    picker.value=saved;
  }
  $('connector-theme').value=color?.role||(color?'custom':'');
  picker.disabled=$('connector-apply-color').disabled=$('connector-theme').disabled=disabled;
  const entries=spEntries().filter(connectorTarget);
  for (const side of ['start','end']) {
    const endpoint=data[side],target=$('connector-'+side+'-target'),edge=$('connector-'+side+'-edge');
    const signature=JSON.stringify(entries.map(item=>[item.key,enLabel(item)]));
    if (target.dataset.signature!==signature) {
      target.dataset.signature=signature;
      target.replaceChildren(new Option('Free point',''),...entries.map(item=>new Option(enLabel(item),item.key)));
    }
    target.value=endpoint.target||'';
    edge.value=endpoint.edge||'right';
    target.disabled=disabled;
    edge.disabled=disabled||!target.value;
    for (const axis of ['x','y']) {
      const input=$('connector-'+side+'-'+axis);
      input.value=Math.round(endpoint[axis]*10000)/100;
      input.disabled=disabled||!!target.value;
    }
  }
  for (const field of ['path','line','startMark','endMark','weight']) {
    const control=$('connector-'+field);
    control.value=data[field];
    control.disabled=disabled;
  }
}
function connectorSetTool(active) {
  connectorTool=active;
  connectorToolSlide=active?projectSelected:null;
  const trigger=$('connector-tool');
  trigger.setAttribute('aria-pressed',String(active));
  $('connector-tool-hint').hidden=!active;
  const slide=projectPreviewNode?.querySelector('.slide');
  slide?.classList.toggle('connector-drawing',active);
  if (!active) slide?.querySelectorAll('.connector-port').forEach(node=>node.remove());
  connectorHandles();
}
function connectorAnchors() {
  const entries=new Map(spEntries().map(entry=>[entry.key,entry]));
  const candidates=[...entries.values()].filter(entry=>connectorTarget(entry)&&!visibilityEntryHidden(projectState,projectSelected,entry));
  const ports=candidates.flatMap(entry=>Object.keys(connectorEdges).map(edge=>{
    const address={target:entry.key,edge};
    return {address,anchor:connectorPoint(address,entries)};
  }));
  return {entries,candidates,ports};
}
function connectorPick(event,slide,{candidates,ports},paint=true) {
  const bounds=slide.getBoundingClientRect();
  const point={x:connectorClamp((event.clientX-bounds.left)/bounds.width),y:connectorClamp((event.clientY-bounds.top)/bounds.height)};
  let closest=null,distance=16;
  if (!event.altKey) for (const port of ports) {
    const next=Math.hypot((point.x-port.anchor.x)*bounds.width,(point.y-port.anchor.y)*bounds.height);
    if (next<=distance && (!closest||next<distance)) { closest=port;distance=next; }
  }
  const endpoint=closest ? {...closest.address,x:connectorClamp(closest.anchor.x),y:connectorClamp(closest.anchor.y)} : point;
  if (!paint) return endpoint;
  const over=closest?null:document.elementFromPoint(event.clientX,event.clientY);
  const hovered=over&&candidates.find(entry=>spElement(slide,entry)?.contains(over));
  const overlay=connectorOverlay(slide);
  overlay.querySelectorAll('.connector-port').forEach(node=>node.remove());
  const owner=closest?.address.target||hovered?.key;
  for (const port of ports.filter(port=>port.address.target===owner)) {
    const dot=document.createElement('span');
    dot.className='connector-port';
    dot.dataset.snap=String(port===closest);
    connectorPosition(dot,port.anchor);
    overlay.append(dot);
  }
  return endpoint;
}
function connectorCancel() {
  const drag=connectorDrag;
  connectorDrag=null;
  if (drag?.slide.hasPointerCapture(drag.pointer)) drag.slide.releasePointerCapture(drag.pointer);
  projectPreviewNode?.querySelectorAll('.connector-port,.connector-ghost').forEach(node=>node.remove());
}
function connectorMove(event) {
  const drag=connectorDrag,slide=connectorEditSlide();
  if (!slide || (drag && (drag.pointer!==event.pointerId || drag.slide!==slide)) || (!drag&&!connectorTool)) return;
  if (!drag && !slide.contains(event.target)) return;
  const anchors=drag?.anchors||connectorAnchors();
  const point=connectorPick(event,slide,anchors);
  if (!drag) return;
  drag.moved ||= Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>4;
  if (!drag.moved) return;
  let ghost=slide.querySelector('.connector-ghost');
  if (!ghost) {
    ghost=document.createElement('div');
    ghost.className='connector-ghost';
    connectorOverlay(slide).append(ghost);
  }
  const data=drag.entry?.meta.connector||connectorDefaults;
  const {entries}=anchors;
  const start=drag.entry?data.start:drag.start,end=drag.entry?data.end:point;
  connectorDraw(ghost,data,{x:0,y:0,w:1,h:1},
    connectorPoint(drag.side==='start'?point:start,entries),connectorPoint(drag.side==='end'?point:end,entries));
}
const connectorPaint=icPaint;
icPaint=function(...args) {
  const result=connectorPaint(...args);
  connectorInspector();
  connectorHandles();
  return result;
};
const connectorPreview=projectPreview;
projectPreview=function(...args) {
  connectorCancel();
  const result=connectorPreview(...args),slide=projectPreviewNode?.querySelector('.slide');
  if (slide) connectorRender(slide,projectState);
  if ($('connector-tool')) {
    $('connector-tool').disabled=!connectorEditSlide();
    if (!connectorEditSlide() || connectorTool && connectorToolSlide!==projectSelected) connectorSetTool(false);
    else slide?.classList.toggle('connector-drawing',connectorTool);
    connectorHandles();
  }
  return result;
};
const connectorInit=projectInit;
projectInit=function(...args) {
  const result=connectorInit(...args);
  if (projectPlayback || $('connector-tool')) return result;
  const button=componentButton('Connector',()=>connectorSetTool(!connectorTool));
  button.id='connector-tool';
  button.setAttribute('aria-pressed','false');
  $('component-open').after(button);
  const hint=document.createElement('p');
  hint.id='connector-tool-hint';
  hint.textContent='Drag between anchors or free points. Hold Alt to skip attachment. Escape cancels.';
  hint.hidden=true;
  hint.setAttribute('role','status');
  $('fe-preview').before(hint);
  const panel=document.createElement('section');
  panel.id='connector-panel';
  panel.dataset.wpPart='content';
  const options=(items)=>items.map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('');
  const select=(id,label,items)=>'<label>'+label+'<select id="connector-'+id+'">'+options(items)+'</select></label>';
  const markers=connectorEnds.map(mark=>[mark,{none:'None',arrow:'Arrow',open:'Open arrow',dot:'Dot'}[mark]]);
  const style=document.createElement('section');
  style.id='connector-style';
  style.dataset.wpPart='style';
  style.innerHTML='<h3>Line appearance</h3><label>Custom line color <input id="connector-color" type="color"></label><button id="connector-apply-color" type="button">Apply color</button>'+
    select('theme','Line color source',[['','Theme default'],['custom','Custom color'],...[
      ['ink','Text'],['muted','Muted text'],['accent','Accent'],['accentInk','Accent text'],
      ['background','Background'],['surface','Surface'],['border','Border']
    ]])+select('path','Path',[['straight','Straight'],['elbow','Elbow']])+
    select('line','Line style',[['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']])+
    '<label>Weight (px) <input id="connector-weight" type="number" min="1" max="24" step="1"></label>'+
    select('startMark','Start ending',markers)+select('endMark','End ending',markers);
  panel.innerHTML='<h3>Endpoints</h3>'+
    ['start','end'].map(side=>'<fieldset><legend>'+ (side==='start'?'Start':'End') +'</legend>'+
      select(side+'-target','Attach to',[])+select(side+'-edge','Anchor',Object.keys(connectorEdges).map(e=>[e,e]))+
      ['x','y'].map(axis=>'<label>'+axis.toUpperCase()+
      ' (%) <input id="connector-'+side+'-'+axis+'" type="number" min="0" max="100" step="0.1"></label>').join('')+
      '</fieldset>').join('');
  $('wp-fields').prepend(panel,style);
  $('connector-theme').options[1].disabled=true;
  const appearance=$('component-colors-trigger'), openAppearance=appearance.onclick;
  appearance.onclick=event=>connectorSelected()
    ? emSection('style','connector-color') : openAppearance(event);
  const setColor=text=>{
    const entry=connectorSelected();
    if (entry) componentRun({type:'design.appearance',keys:[entry.key],style:{text}});
  };
  $('connector-apply-color').onclick=()=>setColor({hex:$('connector-color').value});
  $('connector-theme').onchange=event=>setColor(event.target.value?{role:event.target.value}:null);
  const update=changes=>{
    const entry=connectorSelected();
    if (entry) componentRun({type:'connector.update',key:entry.key,changes,keys:[entry.key]});
  };
  for (const field of ['path','line','startMark','endMark','weight']) $('connector-'+field).onchange=event=>
    update({[field]:field==='weight'?event.target.valueAsNumber:event.target.value});
  for (const side of ['start','end']) {
    const target=$('connector-'+side+'-target'),edge=$('connector-'+side+'-edge');
    for (const axis of ['x','y']) $('connector-'+side+'-'+axis).onchange=event=>{
      const endpoint=connectorSelected()?.meta.connector[side];
      if (endpoint&&!endpoint.target) update({[side]:{...endpoint,[axis]:event.target.valueAsNumber/100}});
    };
    target.onchange=edge.onchange=()=>{
      const entry=connectorSelected();
      if (!entry) return;
      const current=connectorPoint(entry.meta.connector[side],new Map(spEntries().map(item=>[item.key,item])));
      const point={x:connectorClamp(current.x),y:connectorClamp(current.y)};
      update({[side]:target.value?{...point,target:target.value,edge:edge.value}:point});
    };
  }
  window.addEventListener('pointerdown',event=>{
    const slide=connectorEditSlide();
    if (!slide?.contains(event.target) || event.button!==0) return;
    const handle=event.target.closest('[data-connector-side]');
    const entry=handle&&connectorSelected();
    if (handle&&(!entry||spProtected(entry))) return;
    if (!connectorTool&&!handle) {
      const hit=event.target.closest('.connector-hit'),root=hit?.closest('.db-connector');
      if (!root) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      gsSelect([root.dataset.spKey]);
      $('fe-preview').focus({preventScroll:true});
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    vbEnd(false);projectFlush();
    const active=connectorEditSlide();
    if (!active) return;
    const anchors=connectorAnchors(),start=connectorPick(event,active,anchors);
    connectorDrag={pointer:event.pointerId,slide:active,entry,side:handle?.dataset.connectorSide,
      start,anchors,x:event.clientX,y:event.clientY,revision:editingRevision(),moved:false};
    active.setPointerCapture(event.pointerId);
  },true);
  let motionFrame=0;
  window.addEventListener('pointermove',event=>{
    connectorMove(event);
    const slide=connectorEditSlide();
    if (!slide || motionFrame || !(dbDrag||ceDrag||gsGesture)) return;
    motionFrame=requestAnimationFrame(()=>{
      motionFrame=0;
      if (slide.isConnected) connectorRender(slide,projectState,true);
    });
  });
  window.addEventListener('pointerup',event=>{
    const drag=connectorDrag;
    if (!drag || drag.pointer!==event.pointerId) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const moved=drag.moved||Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>4;
    const end=moved?connectorPick(event,drag.slide,drag.anchors,false):null;
    connectorCancel();
    if (!end || editingRevision()!==drag.revision) { connectorHandles();return; }
    if (drag.entry) componentRun({type:'connector.update',key:drag.entry.key,changes:{[drag.side]:end},keys:[drag.entry.key]});
    else {
      connectorSetTool(false);
      const created=componentRun({type:'block.create',kind:'connector',connector:{start:drag.start,end}});
      if (created.ok) {
        $('fe-preview').focus({preventScroll:true});
      }
    }
  },true);
  window.addEventListener('pointercancel',event=>{if(connectorDrag?.pointer===event.pointerId)connectorCancel();},true);
  window.addEventListener('lostpointercapture',event=>{if(connectorDrag?.pointer===event.pointerId)connectorCancel();},true);
  window.addEventListener('blur',connectorCancel);
  $('fe-preview').addEventListener('pointerleave',()=>{
    if (!connectorDrag) projectPreviewNode?.querySelectorAll('.connector-port').forEach(node=>node.remove());
  });
  window.addEventListener('keydown',event=>{
    if (event.key!=='Escape'||!connectorTool&&!connectorDrag) return;
    connectorCancel();connectorSetTool(false);
    event.preventDefault();event.stopImmediatePropagation();
  },true);
  $('full-editor').addEventListener('close',()=>{connectorCancel();connectorSetTool(false);});
  connectorInspector();
  return result;
};
