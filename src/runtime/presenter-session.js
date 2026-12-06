function pvNonce(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');}
// Session state and notes remain in the opener's closure, never in the playback HTML.
let pvSession=null,pvOutput=false;
const pvOrigin=location.protocol==='file:'?'null':location.origin;
function pvFreeze(value){if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))pvFreeze(child);Object.freeze(value);}return value;}
function pvTarget(origin){return origin==='null'?'*':origin;}
function pvPlain(value,keys){return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k));}
function pvHTML(session,kind,nonce){
  const config=JSON.stringify({nonce,project:session.project,origin:pvOrigin,kind,first:session.live,loop:session.loop,viewer:{...session.viewer,holdingScreen:undefined},blackout:kind==='audience'&&!!session.blackout,holding:kind==='audience'&&!!session.holding,holdingHTML:kind==='audience'&&session.holding?session.holdingHTML:''}).replace(/</g,'\\u003c');
  const script='window.__studioAudienceBootstrap='+config+';window.__studioAudienceBootstrap.parent=window.opener||window.parent;if(window.opener)window.opener=null;';
  return projectDocumentHTML(session.pack).replace(/<head\b[^>]*>/i,head=>head+'<script>'+script+'<'+ '/script>');
}
function pvReceiveAudience(start){
  const bootstrap=window.__studioAudienceBootstrap;delete window.__studioAudienceBootstrap;pvOutput=true;
  document.body.classList.add('pv-output');if(bootstrap.kind!=='audience')document.body.classList.add('pv-static');
  let port=null,lastSeq=0,started=false,blackout=false,holding=false,resumePlaying=false,lastAudioLease=Date.now();
  const audioLeaseTimer=setInterval(()=>{if(bootstrap.kind==='audience'&&started&&Date.now()-lastAudioLease>20000){auAudienceAlive=false;setPlaying(false);auLive.dispose();send('disconnected');port?.close();clearInterval(audioLeaseTimer);}},1000);
  addEventListener('beforeunload',()=>clearInterval(audioLeaseTimer));
  const project=bootstrap.project,nonce=bootstrap.nonce,parent=bootstrap.parent;
  function send(type,seq=lastSeq){port?.postMessage({type,nonce,project,seq,live:slides[index]?.dataset.mediaId||bootstrap.first,playing,blackout,holding,loop:deck,audio:!projectState.audio?'unavailable':auLive.snapshot().failed?'failed':auLive.snapshot().enabled?'enabled':'activation'});}
  function present(id){const model=projectState.slides.find(s=>s.id===id);if(!model||model.hidden)return false;setPlaying(false);if(!slides.some(s=>s.dataset.mediaId===id))switchDeck(model.group,false);const target=slides.findIndex(s=>s.dataset.mediaId===id);if(target<0)return false;show(target);setPlaying(false);return true;}
  function output(mode,html=''){
    const masked=blackout||holding;if(mode!=='live'&&!masked){resumePlaying=playing;setPlaying(false);mediaPauseAll();}
    blackout=mode==='blackout';holding=mode==='holding';document.body.classList.toggle('pv-blackout',blackout);document.body.classList.toggle('pv-holding',holding);
    phAudience(holding?html:null);if(mode==='live'&&masked)setPlaying(projectState.audio?false:resumePlaying);
  }
  function connect(event){
    const data=event.data;if(started||event.source!==parent||event.origin!==bootstrap.origin||!pvPlain(data,['type','nonce','project','assets'])||data.type!=='ps-presenter-connect'||data.nonce!==nonce||data.project!==project||event.ports.length!==1||!Array.isArray(data.assets)||data.assets.length>1000)return;
    let size=0;const seen=new Set();for(const asset of data.assets){if(!pvPlain(asset,['path','blob'])||typeof asset.path!=='string'||!mediaSafePath(asset.path)||seen.has(asset.path)||!(asset.blob instanceof Blob))return;seen.add(asset.path);size+=asset.blob.size;if(size>200*1024*1024)return;}
    started=true;lastAudioLease=Date.now();removeEventListener('message',connect);port=event.ports[0];
    try{vcOutputSettings=vcClean(bootstrap.viewer);for(const asset of data.assets)mediaRemember(asset.path,asset.blob);start();setPlaying(false);if(typeof bootstrap.loop==='string'&&decks[bootstrap.loop]?.length)switchDeck(bootstrap.loop,false);present(bootstrap.first);if(bootstrap.kind==='audience'&&(bootstrap.blackout||bootstrap.holding))output(bootstrap.blackout?'blackout':'holding',bootstrap.holdingHTML||'');const outputRender=render;render=function(...args){const result=outputRender(...args);if(bootstrap.kind==='audience')send('live');return result;};if(bootstrap.kind!=='audience'){document.body.classList.add('nx-no-motion');for(const video of document.querySelectorAll('video,audio')){video.pause();video.muted=true;video.removeAttribute('autoplay');}}
      port.onmessage=async message=>{
        const m=message.data;
        if(!pvPlain(m,['type','nonce','project','seq','id','enabled','delta','style','html'])||m.nonce!==nonce||m.project!==project||!Number.isSafeInteger(m.seq)||m.seq<=lastSeq||m.seq>2147483647||!['present','ping','end','thumbnail','play','step','next-section','blackout','footer','holding','restore'].includes(m.type))return;
        if(['present','thumbnail'].includes(m.type)&&(typeof m.id!=='string'||!projectState.slides.some(s=>s.id===m.id&&!s.hidden)))return;
        if(m.type==='thumbnail'&&!['catalog','holding'].includes(bootstrap.kind))return;
        if(['play','step','next-section','blackout','holding','restore'].includes(m.type)&&bootstrap.kind!=='audience')return;
        if(['play','blackout','holding'].includes(m.type)&&typeof m.enabled!=='boolean')return;
        if(m.type==='step'&&![1,-1].includes(m.delta))return;
        if(m.type==='holding'&&m.enabled&&(typeof m.html!=='string'||!m.html.length||m.html.length>8000000))return;
        if(['play','step','next-section','present'].includes(m.type)&&bootstrap.kind==='audience'&&(blackout||holding))return;
        if(m.type==='footer'&&(['catalog','holding'].includes(bootstrap.kind)||!['modern','classic','hidden'].includes(m.style)))return;
        lastSeq=m.seq;lastAudioLease=Date.now();
        if(m.type==='footer'){vcOutputSettings=vcClean({...vcOutputSettings,footerStyle:m.style});vcSync();}
        if(m.type==='play')setPlaying(m.enabled);
        if(m.type==='step'){if(m.delta>0)advanceSlide();else show(index-1);}
        if(m.type==='next-section')advanceSection();
        if(m.type==='blackout')output(m.enabled?'blackout':'live');
        if(m.type==='holding')output(m.enabled?'holding':'live',m.html||'');
        if(m.type==='restore')output('live');
        if(m.type==='thumbnail'){try{if(!present(m.id))return;const html=await pvSlideDocument(bootstrap.kind==='holding');port.postMessage({type:'thumbnail',nonce,project,seq:m.seq,live:m.id,playing:false,html});}catch{port.postMessage({type:'thumbnail',nonce,project,seq:m.seq,live:m.id,playing:false,html:'<!doctype html><p>Preview unavailable. Choose another slide.</p>'});}return;}
        if(m.type==='end'){setPlaying(false);mediaPauseAll();port.close();if(bootstrap.kind==='audience')window.close();return;}
        if(m.type==='present'&&!present(m.id))return;
        send(m.type==='ping'?'pong':'live');
      };port.start();send('connected',0);
    }catch{send('failed',0);port.close();}
  }
  addEventListener('message',connect);parent.postMessage({type:'ps-presenter-ready',nonce,project},pvTarget(bootstrap.origin));
  addEventListener('beforeunload',()=>send('disconnected'));
  document.addEventListener('keydown',event=>{event.stopImmediatePropagation();if(event.key==='Escape')return;if(event.key.toLowerCase()==='f'&&bootstrap.kind==='audience'){event.preventDefault();fullscreen();}else if([' ','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End'].includes(event.key))event.preventDefault();},true);
}
function pvSend(node,type,id,extra={}){if(!node?.port||!node.connected)return;const seq=++node.seq;node.port.postMessage({type,nonce:node.nonce,project:pvSession.project,seq,...id?{id}:{},...extra});}
function pvStatus(text){if($('pv-status')&&$('pv-status').textContent!==text)$('pv-status').textContent=text;}
function pvReady(event){
  const session=pvSession;if(!session)return;const node=session.nodes.find(n=>n.window===event.source),m=event.data;
  if(!node||node.port||event.origin!==node.origin||!pvPlain(m,['type','nonce','project'])||m.type!=='ps-presenter-ready'||m.nonce!==node.nonce||m.project!==session.project)return;
  const channel=new MessageChannel();node.port=channel.port1;node.port.onmessage=event=>{
    const data=event.data;if(pvSession!==session||!session.nodes.includes(node)||!pvPlain(data,['type','nonce','project','seq','live','playing','html','blackout','holding','loop','audio'])||data.nonce!==node.nonce||data.project!==session.project||!['connected','live','pong','failed','disconnected','thumbnail'].includes(data.type)||!Number.isSafeInteger(data.seq)||data.seq<node.ack||data.seq>node.seq||!session.ids.has(data.live)||typeof data.playing!=='boolean'||(data.blackout!==undefined&&typeof data.blackout!=='boolean')||(data.holding!==undefined&&typeof data.holding!=='boolean'))return;
    if(data.loop!==undefined&&(typeof data.loop!=='string'||!session.deckIds.has(data.loop)))return;if(data.audio!==undefined&&!['unavailable','failed','enabled','activation'].includes(data.audio))return;if(node.kind==='audience')session.audioStatus=data.audio;node.ack=data.seq;node.lastSeen=Date.now();if(data.type==='thumbnail'){if(['catalog','holding'].includes(node.kind)&&typeof data.html==='string'&&data.html.length<=(node.kind==='holding'?8000000:2000000))node.onThumbnail?.(data);return;}if(Object.hasOwn(data,'html'))return;if(['failed','disconnected'].includes(data.type)){node.connected=false;if(node.kind==='audience')pvStatus('Audience disconnected. Reopen the audience window to continue.');return;}node.connected=true;
    if(node.kind==='audience'){session.live=data.live;if(data.loop)session.loop=data.loop;session.playing=data.playing;session.blackout=!!data.blackout;session.holding=!!data.holding;if(session.pendingResume===data.live){session.detour=null;session.pendingResume=null;}if(session.followLive&&session.preview!==data.live)pvPick(data.live);pvStatus('Audience connected · browsing stays private; live controls change the audience.');for(const live of session.nodes.filter(n=>n.kind==='live'))pvSend(live,'present',session.live);pvPaint();}
    else if(data.type==='connected'){pvSend(node,'present',node.kind==='preview'?session.preview:session.live);node.onConnected?.();}
  };node.port.onmessageerror=()=>{node.connected=false;if(node.kind==='audience')pvStatus('Audience connection failed. Reopen it explicitly.');};node.port.start();
  node.window.postMessage({type:'ps-presenter-connect',nonce:node.nonce,project:session.project,assets:session.assets},pvTarget(node.origin),[channel.port2]);
}
addEventListener('message',pvReady);
function pvNode(session,kind,target){
  const node={kind,window:target,nonce:pvNonce(),origin:kind==='audience'?pvOrigin:'null',port:null,connected:false,seq:0,ack:0,lastSeen:Date.now()};session.nodes.push(node);return node;
}
function pvFrame(session,kind,parent){const frame=document.createElement('iframe');frame.title=kind==='live'?'Silent live slide preview':'Private slide preview';frame.setAttribute('sandbox','allow-scripts');frame.inert=true;frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');parent.replaceChildren(frame);const node=pvNode(session,kind,frame.contentWindow);frame.srcdoc=pvHTML(session,kind,node.nonce);return node;}
function pvWriteAudience(session,target){const node=pvNode(session,'audience',target);try{target.document.open();target.document.write(pvHTML(session,'audience',node.nonce));target.document.close();}catch{node.connected=false;pvStatus('Could not initialize the audience window. Allow popups or use the ordinary playback export.');}return node;}
function pvEnd(message='Presentation session ended.'){
  const session=pvSession;if(!session)return;for(const node of session.nodes){pvSend(node,'end');node.port?.close();if(node.kind==='audience')try{node.window.close();}catch{}}
  clearInterval(session.timer);pvSession=null;$('pv-live-frame')?.replaceChildren();$('pv-preview-frame')?.replaceChildren();$('pv-panel')?.close();pvStatus(message);
}
function pvPick(id){const session=pvSession;if(!session||!session.ids.has(id))return;session.preview=id;for(const node of session.nodes.filter(n=>n.kind==='preview'))pvSend(node,'present',id);pvPaint();}
function pvStepPreview(delta){const s=pvSession;if(!s||![1,-1].includes(delta))return;const at=s.pack.state.slides.findIndex(n=>n.id===s.preview),next=s.pack.state.slides[at+delta];if(next)pvPick(next.id);}
function pvPresent(){const session=pvSession,audience=session?.nodes.find(n=>n.kind==='audience');if(session?.blackout||session?.holding){pvStatus('Restore audience before presenting a different live slide.');return;}if(!audience?.connected){pvStatus('Audience is not connected. Reopen the audience window first.');return;}pvSend(audience,'present',session.preview);}
function pvPaint(){const s=pvSession;if(!s)return;if($('pv-audio-status'))$('pv-audio-status').textContent=s.audioStatus==='activation'?'Audio needs Enable audio and play in the audience window.':s.audioStatus==='failed'?'Audience audio failed or was blocked. Use its Retry audio or Continue without audio control.':s.audioStatus==='enabled'?'Audio enabled in the audience window.':'';$('pv-live-title').textContent=s.pack.state.slides.find(n=>n.id===s.live)?.title||'';$('pv-preview-title').textContent=s.pack.state.slides.find(n=>n.id===s.preview)?.title||'';$('pv-select').value=s.preview;const previewIndex=s.pack.state.slides.findIndex(n=>n.id===s.preview);$('pv-preview-prev').disabled=previewIndex<=0;$('pv-preview-next').disabled=previewIndex>=s.pack.state.slides.length-1;const notes=s.notes.get(s.workspace?.notes==='live'?s.live:s.preview)||'No speaker notes for this slide.';if($('pv-notes').textContent!==notes)$('pv-notes').textContent=notes;$('pv-present').disabled=s.blackout||s.holding||!s.nodes.some(n=>n.kind==='audience'&&n.connected);if(projectMeta.id!==s.project){pvEnd('Session ended because the active project changed.');return;}if(editingRevision()!==s.revision)$('pv-snapshot').textContent='The source presentation changed. Restart Presenter View to include edits; the audience remains on the original session snapshot.';}
function pvOpenAudience(){const s=pvSession;if(!s||s.project!==projectMeta.id)return;const existing=s.nodes.find(n=>n.kind==='audience');if(existing&&!existing.window.closed){try{existing.window.focus();}catch{}if(existing.connected)return;try{existing.window.close();}catch{}}if(existing){existing.port?.close();s.nodes=s.nodes.filter(n=>n!==existing);}const target=window.open('about:blank','ps-audience-'+pvNonce(),'popup,width=1280,height=800');if(!target){pvStatus('Popup blocked. Allow popups, then choose Reopen audience.');return;}pvWriteAudience(s,target);pvStatus('Connecting audience window…');}
function pvLaunch(){
  if(pvSession){$('pv-panel').showModal();pvPaint();return;}
  const target=window.open('about:blank','ps-audience-'+pvNonce(),'popup,width=1280,height=800');
  try{vbEnd(false);projectFlush();setPlaying(false);const pack=pvFreeze(projectCopy(projectPack(true)));if(!pack.state.slides.length)throw Error('The presentation has no visible slides.');const refs=[...projectReferenced(pack)],missing=refs.filter(path=>!mediaBlobs.has(path));if(missing.length)throw Error('Open the complete editable ZIP before presenting: '+missing.length+' media assets are missing.');let bytes=0;const assets=refs.map(path=>{const blob=mediaBlobs.get(path);bytes+=blob.size;return{path,blob:blob.slice(0,blob.size,blob.type)};});if(assets.length>1000||bytes>200*1024*1024)throw Error('This presenter session exceeds the 200 MB media budget. Use the playback export for this deck.');
    const ids=new Set(pack.state.slides.map(s=>s.id)),live=ids.has(slides[index]?.dataset.mediaId)?slides[index].dataset.mediaId:pack.state.slides[0].id;
    const session=pvSession={project:pack.meta.id,pack,assets,ids,notes:new Map(projectState.slides.filter(s=>ids.has(s.id)).map(s=>[s.id,s.notes||''])),live,preview:live,viewer:vcClean(vcSettings()),loop:deck,deckIds:new Set([...Object.keys(pack.state.loops||{}),...pack.state.slides.map(n=>n.group)]),followLive:true,playing:false,blackout:false,holding:false,holdingHTML:'',detour:null,pendingResume:null,startedAt:Date.now(),revision:editingRevision(),nodes:[],timer:null};
    $('pv-select').replaceChildren(...pack.state.slides.map((s,index)=>new Option((index+1)+'. '+s.title,s.id)));$('pv-snapshot').textContent='Immutable session snapshot. Restart Presenter View to include later edits. Browsing and speaker notes remain private.';$('pv-panel').showModal();pvFrame(session,'live',$('pv-live-frame'));pvFrame(session,'preview',$('pv-preview-frame'));if(target){pvWriteAudience(session,target);pvStatus('Connecting audience window…');}else pvStatus('Popup blocked. Allow popups, then choose Reopen audience.');pvPaint();
    session.timer=setInterval(()=>{if(pvSession!==session)return;const audience=session.nodes.find(n=>n.kind==='audience');if(audience?.window.closed||audience?.connected&&Date.now()-audience.lastSeen>30000){audience.connected=false;pvStatus('Audience disconnected. Reopen to resume at the last live slide.');}else if(audience?.connected)pvSend(audience,'ping');else if(audience&&Date.now()-audience.lastSeen>10000)pvStatus('Audience did not connect. Check popup permissions, then reopen it.');pvPaint();},5000);
  }catch(error){try{target?.close();}catch{}if(pvSession)pvEnd();projectMessage(error.message);}
}
function pvMount(){if(pvOutput)return;const dialog=document.createElement('dialog');dialog.id='pv-panel';dialog.innerHTML='<header><h2>Presenter View</h2><p id="pv-status" role="status"></p></header><p id="pv-snapshot"></p><p id="pv-audio-status" role="status"></p><div class="pv-views"><section><h3>LIVE · Audience sees this</h3><p id="pv-live-title"></p><div id="pv-live-frame" class="pv-frame"></div></section><section><h3>PRIVATE PREVIEW · Only you</h3><label>Browse slides<select id="pv-select"></select></label><p id="pv-preview-title"></p><nav class="pv-preview-navigation" aria-label="Private preview navigation"><button id="pv-preview-prev">Previous slide</button><button id="pv-preview-next">Next slide</button></nav><p>Preview navigation stays private. Double-click the preview to present it, or use Present this slide.</p><div id="pv-preview-frame" class="pv-frame"></div></section></div><div class="pv-actions"><button id="pv-present">Present this slide</button><button id="pv-return">Return preview to live</button><button id="pv-reopen">Reopen audience</button><button id="pv-close">Close panel</button><button id="pv-end">End presentation</button></div><section><h3>Private speaker notes</h3><p id="pv-notes"></p></section><p>Move the audience window to your display manually. Press F in that window for fullscreen; browser popup/autoplay restrictions may require a gesture.</p>';document.body.append(dialog);$('pv-select').onchange=()=>pvPick($('pv-select').value);$('pv-present').onclick=pvPresent;$('pv-preview-prev').onclick=()=>pvStepPreview(-1);$('pv-preview-next').onclick=()=>pvStepPreview(1);$('pv-preview-frame').ondblclick=pvPresent;$('pv-return').onclick=()=>pvPick(pvSession.live);$('pv-reopen').onclick=pvOpenAudience;$('pv-close').onclick=()=>dialog.close();$('pv-end').onclick=()=>pvEnd();dialog.addEventListener('keydown',event=>event.stopPropagation());const button=componentButton('Presenter View…',pvLaunch);button.id='pv-launch';($('vc-presenter-tools')||$('hub-player-more').querySelector('.hub-menu-items')).append(button);}
const pvInit=projectInit;projectInit=function(...args){const result=pvInit(...args);pvMount();return result;};
const pvRender=render;render=function(...args){const result=pvRender(...args);if(pvSession)pvPaint();return result;};
const pvAccept=projectAcceptPack;projectAcceptPack=function(pack,...args){if(pvSession&&pack.meta.id!==pvSession.project)pvEnd('Project changed.');return pvAccept(pack,...args);};
