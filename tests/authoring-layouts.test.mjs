import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {click} from './ui.mjs';
import {operations,snapshot,exportZip,importZip} from './collection-ui.mjs';

const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});
test.after(()=>browser.close());
const examples=await Promise.all(['example','project-update','technical-walkthrough'].map(async name=>JSON.parse(await readFile(`docs/ai/${name}.json`,'utf8'))));
const chartExample=JSON.parse(await readFile('docs/ai/charts.json','utf8'));
await mkdir('test-results',{recursive:true});
await writeFile('test-results/authoring-layouts-fixture.html',(await readFile('dist/presentation-studio.html','utf8')).replace('  projectInit();',`
window.__paTest={build:paBuild,measure:paMeasureFit,validate:paValidate,pack:()=>projectPack(),catalog:paCatalog,
  fields:()=>Object.fromEntries([...componentTypes].map(([key,value])=>[key,value.fields||[]]))};
  projectInit();`));
async function setup(){
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1366,height:900}}),errors=[],requests=[];
  page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));page.on('request',request=>{if(/^https?:/.test(request.url()))requests.push(request.url());});
  await page.goto(('file://'+resolve('test-results/authoring-layouts-fixture.html')) + '?start=present');await page.locator('#open-full-editor').click();
  return{page,errors,requests};
}
async function stage(page,document){
  await click(page,'#lw-open');await page.locator('#lw-tab-create').click();
  await page.locator('#lw-json').fill(JSON.stringify(document));await page.locator('#lw-validate').click();
  await page.waitForFunction(()=>document.querySelector('#lw-panel').getAttribute('aria-busy')==='false');
  assert.equal(await page.locator('#pa-preview-select').count(),1,await page.locator('#lw-message').textContent());
}
async function accept(page){
  await page.locator('#lw-review-open').click();
  if(await page.locator('#hub-switch').evaluate(el=>el.open))await page.locator('#hub-save-switch').click();
  await page.locator('#lw-panel').waitFor({state:'hidden'});
}
const blockID=node=>node.attrs.class.match(/\bblock-[\w-]+/)?.[0];

test('AI chart example imports through native Library operations, edits and reopens offline',async()=>{
  const {page,errors,requests}=await setup();try{
    const before=await snapshot(page);await stage(page,chartExample);
    assert.deepEqual(await page.evaluate(example=>__paTest.measure(__paTest.build(example).pack),chartExample),[[],[],[],[]]);
    assert.equal(await page.locator('.pa-review-viewport .ps-chart svg').count(),1);assert.deepEqual((await snapshot(page)).state,before.state);
    await accept(page);const imported=await snapshot(page);
    assert.deepEqual(imported.state.slides.map(slide=>JSON.parse(slide.tree.find(node=>node.attrs?.['data-studio-chart']).attrs['data-studio-chart']).kind),['column','bar','line','donut']);
    await page.locator('#fe-preview .ps-chart').click();await page.locator('#chart-edit').click();await page.getByLabel('Row 1 series 1',{exact:true}).fill('500');await page.locator('#chart-apply').click();
    const edited=await snapshot(page),slide=edited.state.slides[0],chart=slide.tree.find(node=>node.attrs?.['data-studio-chart']);assert.equal(JSON.parse(chart.attrs['data-studio-chart']).series[0].values[0],500);
    const restored=await importZip(browser,await exportZip(page),edited.projectId);try{assert.deepEqual((await snapshot(restored)).state,edited.state);assert.equal(await restored.locator('#stage .ps-chart svg').count(),4);}finally{await restored.close();}
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  }finally{await page.close();}
});

test('downloaded agent pack covers all registered Library types and validates chart semantics for both authoring versions',async()=>{
  const {page,errors}=await setup();try{
    const catalog=JSON.parse(await readFile('dist/ai-authoring/capabilities.json','utf8')),guide=await readFile('dist/ai-authoring/CAPABILITIES.md','utf8');
    const fields=await page.evaluate(()=>__paTest.fields());
    for(const type of Object.keys(fields))assert(type in catalog.libraryCoverage.native||type in catalog.libraryCoverage.manualOnly,'Unclassified Library item: '+type);
    for(const kind of ['column','bar','line','donut'])assert(kind in catalog.elements.chart.kinds);
    assert.match(guide,/Library items requiring Studio/);assert.match(guide,/charts.json/);
    const background=JSON.parse(await readFile('docs/ai/custom-backgrounds-v2.json','utf8')).backdrop;
    const result=await page.evaluate(({example,background})=>{
      const before=JSON.stringify(__paTest.pack()),failures=[];
      for(const mutate of [block=>block.series[0].values.pop(),block=>block.labels[1]=block.labels[0],block=>block.series[0].values[0]='120',block=>block.series[0].values[0]=Infinity,block=>block.series[0].values[0]=1e12+1,block=>block.colors=['url(evil)'],block=>{block.kind='donut';},block=>{block.kind='donut';block.series=[{name:'Only',values:[0,0,0,0]}];},block=>block.src='https://example.com/data']){
        const invalid=structuredClone(example);mutate(invalid.slides[0].blocks[0]);try{__paTest.validate(invalid);failures.push(null);}catch(error){failures.push(error.message);}
      }
      const v2=__paTest.build({...example,version:2,backdrop:background});
      return{failures,same:before===JSON.stringify(__paTest.pack()),v2:v2.pack.schemaVersion};
    },{example:chartExample,background});
    assert(result.failures.every(message=>message&&message.includes('presentation.slides[0].blocks[0]')),JSON.stringify(result.failures));assert.equal(result.same,true);assert.equal(result.v2,4);
    // The downloadable pack is what agents actually receive, not only loose build output.
    await click(page,'#lw-open');await page.locator('#lw-tab-create').click();const event=page.waitForEvent('download');await page.locator('#lw-pack').click();
    const bytes=await readFile(await(await event).path());
    const contents=await page.evaluate(async bytes=>{const zip=await JSZip.loadAsync(new Uint8Array(bytes));return{names:Object.keys(zip.files),example:JSON.parse(await zip.file('charts.json').async('string')),schema:JSON.parse(await zip.file('presentation.schema.json').async('string'))};},[...bytes]);
    assert.deepEqual(contents.example,chartExample);assert(contents.names.includes('presentation-v2.schema.json'));assert(contents.names.includes('custom-backgrounds-v2.json'));assert(contents.schema.properties.slides.items.properties.blocks.items.oneOf.some(rule=>rule.properties.type.const==='chart'));assert.deepEqual(errors,[]);
  }finally{await page.close();}
});

test('all bundled examples and old v1 use native Library definitions without mutating the active project',async()=>{
  const {page,errors}=await setup();try{
    const result=await page.evaluate(examples=>{
      const before=JSON.stringify(__paTest.pack()),packs=examples.map(document=>__paTest.build(document));
      return{same:JSON.stringify(__paTest.pack())===before,layouts:packs.map(item=>item.report.map(row=>row.selected)),
        fields:__paTest.fields(),catalog:__paTest.catalog(),states:packs.map(item=>item.pack.state),fits:packs.slice(1).map(item=>__paTest.measure(item.pack))};
    },examples);
    assert(result.same);assert.deepEqual(result.layouts[1],['hero','comparison','workflow']);assert.deepEqual(result.layouts[2],['hero','table','code','flexible']);
    for(const type of ['quote','metric','callout','step'])assert.deepEqual(result.fields[type].map(field=>field[2]),result.catalog.elements[type].fields);
    const steps=Object.values(result.states[1].design.slides['authoring-slide-3'].objects).filter(item=>item.annotation?.kind==='step');
    assert.deepEqual(steps.map(item=>item.annotation.number),[1,2,3]);
    assert(result.states[2].slides[1].tree.some(node=>node.attrs.class.includes('db-table')));
    assert.equal(result.states[2].slides[2].commands.language,'Python');assert.deepEqual(errors,[]);
    assert(result.fits.flat().every(messages=>messages.length===0),JSON.stringify(result.fits));
    const shipped=JSON.parse(await readFile('dist/ai-authoring/capabilities.json','utf8'));assert.deepEqual(shipped,result.catalog);
  }finally{await page.close();}
});

test('imported slide layouts remain editable after retiring the post-import reflow command',async()=>{
  const {page,errors}=await setup();try{
    await stage(page,examples[1]);await accept(page);const before=await snapshot(page),slide=before.state.slides[0];
    assert.match(slide.classes,/pa-layout-hero/);
    assert.equal(await page.locator('#pa-reflow,#pa-reflow-open').count(),0);
    const rejected=await operations(page,[{type:'authoring.layout',slideId:slide.id,layout:'comparison'}]);
    assert.equal(rejected.ok,false);
    assert.deepEqual((await snapshot(page)).state,before.state);
    const edited=await operations(page,[{type:'slide.update',slideId:slide.id,changes:{title:'Edited title'}}]);
    assert.equal(edited.ok,true);
    const after=(await snapshot(page)).state.slides[0];
    assert.equal(after.classes,slide.classes);
    assert.deepEqual(after.tree.map(blockID),slide.tree.map(blockID));
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
});

test('preview is inert and isolated; explicit overrides and incompatible layouts are explained without dropping content',async()=>{
  const {page,errors,requests}=await setup();try{
    const before=await snapshot(page),document=structuredClone(examples[1]);document.slides[0].layout='workflow';
    document.slides[0].sources=[{label:'Unverified demonstration source',url:'https://example.com/source'}];
    await stage(page,document);
    assert.match(await page.locator('#pa-review-warnings').innerText(),/incompatible.*Flexible/);
    assert.equal(await page.locator('.pa-review-viewport>.pa-review-stage').evaluate(el=>el.inert),true);
    assert.deepEqual((await snapshot(page)).state,before.state);assert.equal((await snapshot(page)).projectId,before.projectId);
    await page.locator('#pa-layout-override').selectOption('comparison');
    await page.waitForFunction(()=>document.querySelector('#pa-preview-description').textContent.includes('Comparison'));
    assert.equal(await page.locator('.pa-review-viewport .pa-layout-comparison').count(),1);
    assert.equal(await page.locator('.pa-review-viewport .component-callout').count(),1);
    assert.deepEqual((await snapshot(page)).state,before.state);
    await page.screenshot({path:'test-results/authoring-preview.png',fullPage:true});
    await page.setViewportSize({width:540,height:800});
    assert.equal(await page.locator('#lw-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);
    await page.screenshot({path:'test-results/authoring-preview-small.png',fullPage:true});
    await page.setViewportSize({width:1366,height:900});
    await accept(page);assert.equal((await snapshot(page)).state.slides[0].classes.includes('pa-layout-comparison'),true);
    assert.equal((await snapshot(page)).state.slides[0].notes,document.slides[0].notes);
    const citation=page.locator('#fe-preview .pa-sources.nav-text-link');
    await citation.locator('p').click();
    await page.getByRole('button',{name:'Interaction',exact:true}).click();
    assert.equal(await page.locator('#nav-url').inputValue(),'https://example.com/source');
    await page.locator('#nav-url').fill('https://example.com/updated');
    await page.locator('#nav-url').press('Enter');
    const revised=await snapshot(page);
    const key=blockID(revised.state.slides[0].tree.find(node=>node.attrs.class.includes('pa-sources')));
    assert.equal(revised.state.design.slides[revised.state.slides[0].id].objects[key].action.url,'https://example.com/updated');
    const restored=await importZip(browser,await exportZip(page),revised.projectId);
    try {
      assert.deepEqual((await snapshot(restored)).state.design,revised.state.design);
      await restored.locator('#fe-preview .pa-sources p').click();
      await restored.getByRole('button',{name:'Interaction',exact:true}).click();
      assert.equal(await restored.locator('#nav-url').inputValue(),'https://example.com/updated');
      await restored.locator('#vb-preview-mode').click();
      const request=restored.context().waitForEvent('request',{predicate:item=>item.url()==='https://example.com/updated'});
      const opened=restored.waitForEvent('popup');
      await restored.locator('#fe-preview .pa-sources').click();
      await request;
      const popup=await opened;
      try { assert.equal(await popup.evaluate(()=>window.opener),null); }
      finally { await popup.close(); }
    } finally { await restored.close(); }
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  }finally{await page.close();}
});

test('existing inline hyperlinks can be edited or removed without changing nearby content',async()=>{
  const {page,errors}=await setup();
  try {
    const source={format:'presentation-studio-authoring',version:1,title:'Legacy links',slides:[
      {title:'Legacy links',blocks:[{type:'paragraph',text:'Citation'}]}]};
    const pack=await page.evaluate(source=>__paTest.build(source).pack,source);
    const paragraph=pack.state.slides[0].tree.find(node=>node.attrs.class.includes('pa-paragraph')).children[0];
    paragraph.children=[{text:'Read '},{tag:'a',attrs:{href:'https://example.com/reference'},children:[{tag:'strong',attrs:{},children:[{text:'the source'}]}]},{text:' for details.'}];
    await page.locator('#fe-import-file').setInputFiles({
      name:'legacy-links.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pack)),
    });
    await page.waitForFunction(id=>window.presentationStudioEditing.read().projectId===id,pack.meta.id);
    await page.locator('#fe-preview .pa-paragraph p').click();
    await page.getByRole('button',{name:'Edit hyperlink',exact:true}).click();
    const url=page.getByRole('textbox',{name:'Link URL',exact:true});
    assert.equal(await url.inputValue(),'https://example.com/reference');
    await url.fill('javascript:alert(1)');
    await page.getByRole('button',{name:'Save link URL',exact:true}).click();
    assert.equal(await url.getAttribute('aria-invalid'),'true');
    await url.fill('https://example.com/revised');
    await page.getByRole('button',{name:'Save link URL',exact:true}).click();
    const link=page.locator('#fe-preview .pa-paragraph a');
    assert.equal(await link.getAttribute('href'),'https://example.com/revised');
    assert.equal(await link.locator('strong').textContent(),'the source');
    assert.match(await page.locator('#fe-preview .pa-paragraph p').textContent(),/Read the source for details/);
    await page.locator('#fe-preview .pa-paragraph p').click();
    await page.getByRole('button',{name:'Edit hyperlink',exact:true}).click();
    await page.getByRole('button',{name:'Remove hyperlink',exact:true}).click();
    assert.equal(await link.getAttribute('href'),null);
    assert.equal(await link.locator('strong').textContent(),'the source');
    assert.deepEqual(errors,[]);
  } finally{await page.close();}
});

test('imported widgets edit, move, resize, rename, lock, remove and Undo through native operations, then reopen offline',async()=>{
  const {page,errors}=await setup();try{
    await stage(page,examples[1]);await accept(page);
    let current=await snapshot(page);const id=current.state.slides[1].id;
    const metric=current.state.slides[1].tree.find(node=>node.attrs.class.includes('component-metric')),key=blockID(metric);
    const result=await operations(page,[{type:'component.field',slideId:id,blockId:key,index:0,text:'4'},
      {type:'block.place',slideId:id,blockId:key,placement:{x:.1,y:.3,w:.35,h:.4}},
      {type:'element.rename',slideId:id,keys:[key],name:'Planning result'}]);assert.equal(result.ok,true,JSON.stringify(result));
    current=await snapshot(page);assert.equal(current.state.slides[1].tree.find(node=>blockID(node)===key).children[0].children[0].text,'4');
    assert.equal(current.state.design.slides[id].objects[key].name,'Planning result');
    assert.equal((await operations(page,[{type:'design.meta',slideId:id,keys:[key],changes:{locked:true}}])).ok,true);
    assert.equal((await operations(page,[{type:'block.remove',slideId:id,blockId:key}])).ok,false);
    assert.equal((await operations(page,[{type:'design.meta',slideId:id,keys:[key],changes:{locked:false}}])).ok,true);
    const before=await snapshot(page);assert.equal((await operations(page,[{type:'block.remove',slideId:id,blockId:key}])).ok,true);
    await page.locator('#fe-undo').click();assert.deepEqual((await snapshot(page)).state,before.state);
    const restored=await importZip(browser,await exportZip(page),before.projectId);
    try{assert.deepEqual((await snapshot(restored)).state,before.state);}finally{await restored.close();}
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
});

test('readable default fonts, long-title/overflow warnings, code substitutions and image placeholders preserve all text',async()=>{
  const {page,errors}=await setup();try{
    const document={format:'presentation-studio-authoring',version:1,title:'Fit review',slides:[{
      title:'A long title '.repeat(15),layout:'flexible',blocks:[
        {type:'paragraph',text:'A substantial explanation '.repeat(120)},
        {type:'code',language:'text',text:'first snippet'},
        {type:'code',language:'text',text:'second snippet'},
        {type:'image-placeholder',text:'Add an original diagram'}],
      sources:[{label:'Source for review',url:'https://example.com/source'}]}]};
    await stage(page,document);
    const warnings=await page.locator('#pa-review-warnings').innerText();assert.match(warnings,/Content does not fit/);assert.match(warnings,/Additional code snippet/);assert.match(warnings,/Image placeholder/);
    assert.equal(await page.locator('.pa-fit-host').count(),0);
    await accept(page);
    assert.equal(await page.locator('#fe-preview .pa-title h1').textContent(),document.slides[0].title);
    assert.equal(await page.locator('#fe-preview .pa-paragraph > p').first().textContent(),document.slides[0].blocks[0].text);
    const fonts=await page.evaluate(()=>['.pa-title h1','.pa-paragraph p','.pa-sources p'].map(selector=>parseFloat(getComputedStyle(document.querySelector('#fe-preview '+selector)).fontSize)));
    assert.deepEqual(fonts,[64,36,24]);assert.equal(await page.locator('#fe-preview .terminal').count(),1);
    assert.match(await page.locator('#fe-preview .pa-code').last().textContent(),/second snippet/);assert.deepEqual(errors,[]);
  }finally{await page.close();}
});

test('repair aggregates field errors, rejects invented capabilities and explains truncated JSON',async()=>{
  const {page,errors}=await setup();try{
    await click(page,'#lw-open');await page.locator('#lw-json').fill('{"format":');await page.locator('#lw-validate').click();
    await page.waitForFunction(()=>document.querySelector('#lw-repair').value.includes('Could not parse JSON'));
    assert.match(await page.locator('#lw-repair').inputValue(),/complete JSON|complete JSON document|complete document/);
    const document=structuredClone(examples[1]);document.slides[0].layout='invented';document.slides[1].blocks[0].type='personal-component';document.slides[2].blocks[0].number=0;
    await page.locator('#lw-json').fill(JSON.stringify(document));await page.locator('#lw-validate').click();
    await page.waitForFunction(()=>document.querySelector('#lw-repair').value.includes('unsupported block type'));
    const message=await page.locator('#lw-repair').inputValue();assert.match(message,/slides\[0\].layout/);assert.match(message,/slides\[1\].blocks\[0\]/);assert.match(message,/slides\[2\].blocks\[0\].number/);
    assert.equal(await page.locator('#lw-review-open').isDisabled(),true);assert.deepEqual(errors,[]);
  }finally{await page.close();}
});
