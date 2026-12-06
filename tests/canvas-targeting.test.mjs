import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {openExample,snapshot,operations} from './collection-ui.mjs';
import {blockKinds,libraryBlock} from './canvas-library-fixture.mjs';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});test.after(()=>browser.close());
test('all block families select their own padding without entering text editing',async()=>{
 const {page,errors}=await openExample(browser,'portfolio-demo');try{
  for(const kind of blockKinds){const {key}=await libraryBlock(page,kind);const before=await snapshot(page);
   const box=await page.locator('#fe-preview .'+key).boundingBox();await page.locator('#fe-preview .'+key).click({position:{x:kind==='circle'?box.width/2:8,y:8}});
   assert.equal(await page.locator('#fe-preview .'+key).getAttribute('data-sp-selected'),'true',kind);
   assert.equal(await page.locator('#fe-preview [contenteditable=true]').count(),0,kind);
   assert.deepEqual((await snapshot(page)).state,before.state);
  }assert.deepEqual(errors,[]);
 }finally{await page.close();}
});
test('overlap chooser previews and selects an underlying object without changing geometry',async()=>{
 const {page,errors}=await openExample(browser,'portfolio-demo');try{
  const {slideId,key}=await libraryBlock(page,'rectangle');const made=await operations(page,[{type:'block.create',slideId,kind:'text',placement:{x:.2,y:.3,w:.3,h:.3}}]);
  const top=made.created[0],before=await snapshot(page);await page.locator('#fe-preview .'+top).click({button:'right',position:{x:10,y:10}});
  await page.getByRole('menuitem',{name:'Select underneath',exact:false}).click();
  const choice=page.locator('#cm-menu [role=menuitem]').filter({hasText:/Rectangle/});await choice.focus();
  assert.equal(await page.locator('#fe-preview .'+key).evaluate(el=>el.classList.contains('canvas-hover')),true);
  await choice.press('Enter');assert.equal(await page.locator('#fe-preview .'+key).getAttribute('data-sp-selected'),'true');
  assert.deepEqual((await snapshot(page)).state,before.state);assert.deepEqual(errors,[]);
 }finally{await page.close();}
});


test('selection alignment uses shared bounds, preserves group spacing, and rejects a single unit',async()=>{
 const {page,errors}=await openExample(browser,'portfolio-demo');try{
  const {slideId,key}=await libraryBlock(page,'rectangle');
  const made=await operations(page,[{type:'block.create',slideId,kind:'text',placement:{x:.6,y:.5,w:.2,h:.2}},{type:'block.create',slideId,kind:'text',placement:{x:.3,y:.4,w:.1,h:.1}}]);const [other,member]=made.created;
  assert.equal((await operations(page,[{type:'component.group',slideId,keys:[key,member]}])).ok,true);
  const before=await snapshot(page);
  const rejected=await operations(page,[{type:'component.arrange',slideId,keys:[key],action:'left',alignTo:'selection'}]);assert.equal(rejected.ok,false);assert.deepEqual((await snapshot(page)).state,before.state);
  const result=await operations(page,[{type:'component.arrange',slideId,keys:[key,other],action:'left',alignTo:'selection'}]);assert.equal(result.ok,true,result.message);
  const left=await page.locator('#fe-preview .'+other).evaluate(el=>parseFloat(el.style.left));assert.equal(left,20);
  assert.equal(await page.locator('#fe-preview .'+member).evaluate(el=>parseFloat(el.style.left)),30);
  await page.locator('#fe-undo').click();assert.deepEqual((await snapshot(page)).state,before.state);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
});


test('template text remains a real pointer target above floating media',async()=>{
 const {page,errors}=await openExample(browser,'template');try{
  await page.locator('#ce-zone').selectOption('floating',{force:true});await page.locator('#ce-file').setInputFiles({name:'neutral.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#286875"/></svg>')});
  const text=page.locator('#fe-preview .media-original [data-vb-kind=text]').first();await text.click();assert.equal(await text.getAttribute('contenteditable'),null);await text.dblclick();assert.equal(await text.getAttribute('contenteditable'),'true');assert.deepEqual(errors,[]);
 }finally{await page.close();}
});


test('Layers checkboxes retarget Inspector even when starting from slide settings',async()=>{
 const {page,errors}=await openExample(browser,'portfolio-demo');try{
  const {slideId,key}=await libraryBlock(page,'rectangle');const result=await operations(page,[{type:'block.create',slideId,kind:'text'}]);
  await page.locator('#ld-reveal-layers').click();for(const id of [key,result.created[0]])await page.locator('.sp-layer-row[data-key="'+id+'"] input[type=checkbox]').check();
  assert.match(await page.locator('#wp-selection-title').textContent(),/Multiple objects/);assert.deepEqual(errors,[]);
 }finally{await page.close();}
});

test('dragging template text preserves its slot and corner shortcuts move the selection',async()=>{
 const {page,errors}=await openExample(browser,'template');
 try {
  const title=page.locator('#fe-preview h1[data-vb-path]').first();
  const before=(await snapshot(page)).state;
  await title.click();
  assert.equal(await title.getAttribute('contenteditable'),null);
  await page.keyboard.press('e');
  assert.equal(await title.getAttribute('contenteditable'),'true');
  await page.keyboard.press('Escape');
  await title.click();
  assert.equal(await title.getAttribute('contenteditable'),null);
  const box=await title.boundingBox();
  await page.mouse.move(box.x+box.width*.45,box.y+box.height*.5);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*.45+30,box.y+box.height*.5+20,{steps:6});
  await page.mouse.up();
  const element=page.locator('#fe-preview h1.db-template');
  assert.equal(await element.count(),1);
  assert.equal(await page.locator('#fe-preview .tp-placeholder').count(),1);
  await page.locator('#fe-preview').focus();
  await page.keyboard.press('Shift+Digit2');
  assert.equal(await element.evaluate(node=>Number.parseFloat(node.style.top)),4);
  await page.locator('#fe-undo').click();
  await page.locator('#fe-undo').click();
  assert.deepEqual((await snapshot(page)).state,before);
  assert.deepEqual(errors,[]);
 } finally {await page.close();}
});

test('canvas move mode cancels or commits once and lock prevents nudging',async()=>{
 const {page,errors}=await openExample(browser,'portfolio-demo');
 try {
  const {key}=await libraryBlock(page,'rectangle');
  const block=page.locator('#fe-preview .'+key);
  await block.click({position:{x:8,y:8}});
  const canvas=page.locator('#fe-preview');
  await canvas.focus();
  const read=async()=> (await snapshot(page)).state;
  const before=await read();
  await page.keyboard.press('m');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  assert.deepEqual(await read(),before);
  await page.keyboard.press('m');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  assert.notDeepEqual(await read(),before);
  await page.locator('#fe-undo').click();
  assert.deepEqual(await read(),before);
  await block.click({position:{x:8,y:8}});
  await canvas.focus();
  await page.keyboard.press('l');
  const locked=await read();
  assert.equal(locked.design.slides[locked.slides[0].id].objects[key].locked,true);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await read(),locked);
  await page.keyboard.press('l');
  const unlocked=await read();
  assert.equal(!!unlocked.design.slides[unlocked.slides[0].id].objects[key].locked,false);
  assert.deepEqual(errors,[]);
 } finally {await page.close();}
});

test('template heading and a free shape group and drag together from the object body',async()=>{
 const {page,errors}=await openExample(browser,'template');
 try {
  const original=await snapshot(page);
  const result=await operations(page,[{type:'block.create',slideId:original.state.slides[0].id,kind:'rectangle',placement:{x:.65,y:.66,w:.14,h:.12}}]);
  assert.equal(result.ok,true);
  const key=result.created[0];
  const title=page.locator('#fe-preview h1[data-vb-path]').first();
  await page.locator('#fe-preview .'+key).click({position:{x:8,y:8}});
  await title.click({modifiers:['Shift']});
  await page.locator('#gs-group').click();
  const grouped=await snapshot(page);
  const items=Object.entries(grouped.state.design.slides[grouped.state.slides[0].id].objects);
  const heading=items.find(([,meta])=>meta.templatePosition && meta.group);
  assert(heading);
  assert.equal(items.find(([id])=>id===key)[1].group,heading[1].group);
  const body=await page.locator('#fe-preview .'+key).boundingBox();
  await page.mouse.move(body.x+body.width/2,body.y+body.height/2);
  await page.mouse.down();
  await page.mouse.move(body.x+body.width/2+25,body.y+body.height/2+25,{steps:6});
  await page.mouse.up();
  assert.notDeepEqual((await snapshot(page)).state,grouped.state);
  await page.locator('#fe-undo').click();
  assert.deepEqual((await snapshot(page)).state,grouped.state);
  const placedTitle=page.locator('#fe-preview h1.db-template');
  await placedTitle.dblclick();
  assert.equal(await placedTitle.getAttribute('contenteditable'),'true');
  await page.keyboard.press('Escape');
  await placedTitle.dblclick();
  await page.locator('#gs-remove-member').click();
  const separated=(await snapshot(page)).state.design.slides[grouped.state.slides[0].id].objects;
  assert.equal(separated[key].group,undefined);
  assert.equal(separated[heading[0]].group,undefined);
  assert(separated[heading[0]].templatePosition);
  await page.locator('#fe-undo').click();
  const extra=await operations(page,[{type:'block.create',slideId:grouped.state.slides[0].id,kind:'circle',placement:{x:.82,y:.66,w:.10,h:.10}}]);
  assert.equal(extra.ok,true,extra.message);
  const beforeAdd=await snapshot(page);
  await page.locator('#fe-preview .'+key).click();
  await page.locator('#fe-preview .'+extra.created[0]).click({modifiers:['Shift']});
  const add=page.getByRole('button',{name:'Add to group',exact:true});
  await add.click();
  const added=(await snapshot(page)).state.design.slides[grouped.state.slides[0].id].objects;
  assert.equal(added[extra.created[0]].group,heading[1].group);
  await page.locator('#fe-undo').click();
  assert.deepEqual((await snapshot(page)).state,beforeAdd.state);
  assert.deepEqual(errors,[]);

 }finally{await page.close();}
});
