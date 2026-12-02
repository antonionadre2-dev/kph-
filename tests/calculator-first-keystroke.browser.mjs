// node --test tests/calculator-first-keystroke.browser.mjs
// Optional: CHROME_BIN, KRAKEN_CALCULATOR_EVIDENCE_DIR. Baseline reproducer:
// KRAKEN_CALCULATOR_BASELINE=1 node --test tests/calculator-first-keystroke.browser.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startChrome} from './helpers/chrome-cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const evidence = process.env.KRAKEN_CALCULATOR_EVIDENCE_DIR;
const baseline = process.env.KRAKEN_CALCULATOR_BASELINE === '1';
const results = [];
const bundle = await build({
  stdin:{resolveDir:root, loader:'tsx', contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {I18nProvider} from './i18n.ts';
    import ServiceCalculatorPage from './components/ServiceCalculatorPage.tsx';
    import {writeCalculatorDraft} from './src/booking/calculatorDraft.ts';
    import {defaultSelection} from './src/booking/pricing.ts';
    const params=new URLSearchParams(location.search),language=params.get('lang')||'de';
    const choice=params.get('choice')||'endOfTenancy',schedule=params.get('fixture')==='schedule';
    let selection=choice==='deep'?{...defaultSelection('regular'),cleaningKind:'deep',frequency:'once',hours:3}:defaultSelection(choice);
    if(params.get('variant')==='hourly')selection={...selection,mode:'hourly'};
    if(params.get('variant')==='combo')selection={...selection,mode:'fixed',sameAddress:true,cleaning:{...defaultSelection('endOfTenancy')}};
    localStorage.clear(); sessionStorage.clear();
    writeCalculatorDraft({choice,selection,wizardStep:schedule?1:0,customer:{name:'',email:'',phone:'',address:'',postalCode:'',city:''},requestedDate:'',requestedTime:'09:00'});
    window.__testRequests=[];
    window.fetch=async (input,options={})=>{
      const url=new URL(typeof input==='string'?input:input.url,location.href);
      window.__testRequests.push({method:options.method||'GET',path:url.pathname});
      if((options.method||'GET')!=='GET')throw Error('TEST fixture prohibits submissions');
      return new Response(JSON.stringify(url.pathname==='/api/booking/config'?{available:false,paymentReady:false,emailReady:false,invoicesReady:false,mode:'test'}:{available:false}),{status:200,headers:{'Content-Type':'application/json'}});
    };
    createRoot(document.getElementById('root')).render(<I18nProvider initialLanguage={language}><ServiceCalculatorPage onNavigate={()=>{}}/></I18nProvider>);
  `},
  bundle:true, platform:'browser', format:'iife', outfile:'fixture.js', write:false, minify:false,
  define:{'process.env.NODE_ENV':'"development"'}, logLevel:'silent',
  plugins:[{name:'local-browser-fixture',setup(builder){
    builder.onResolve({filter:/^\//},args=>args.kind==='url-token'?{path:args.path,external:true}:null);
    if(baseline) builder.onLoad({filter:/ServiceCalculatorPage\.tsx$/},async args=>({
      contents:(await readFile(args.path,'utf8')).replace('<form onChange={event => { const id = (event.target as HTMLElement).id;', '<form onInputCapture={event => { const id = (event.target as HTMLElement).id;'),loader:'tsx',
    }));
  }}],
});
const js=bundle.outputFiles.find(file=>file.path.endsWith('.js')).contents;
const css=bundle.outputFiles.find(file=>file.path.endsWith('.css'))?.contents||Buffer.from('');
let rejectedHttpMutations=0;
const server=createServer(async(req,res)=>{
  if(req.method!=='GET'){rejectedHttpMutations++;res.writeHead(405);res.end('TEST fixture: GET only');return;}
  const pathname=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'");
  if(pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(js);return;}
  if(pathname==='/fixture.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
  if(pathname==='/offerte'||pathname==='/es/offerte'){
    res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;font-family:Arial,sans-serif"><div id="root"></div><script src="/fixture.js"></script></body></html>');return;
  }
  const file=path.resolve(root,'public','.'+decodeURIComponent(pathname));
  if(!file.startsWith(path.join(root,'public')+path.sep)){res.writeHead(404);res.end();return;}
  try{res.setHeader('Content-Type',({'.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;
let browser;
const expressionId=id=>`document.getElementById(${JSON.stringify(id)})`;
async function frame(){await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');}
async function focus(id){await browser.evaluate(`${expressionId(id)}.scrollIntoView({block:'center'});${expressionId(id)}.focus()`);await frame();}
async function click(selector){await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await frame();}
async function selectAll(){await browser.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:4,commands:['selectAll']});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:4});}
async function clear(id){await focus(id);await selectAll();await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});await frame();}
async function state(id){return browser.evaluate(`({value:${expressionId(id)}.value,invalid:${expressionId(id)}.getAttribute('aria-invalid'),nativeInvalid:!${expressionId(id)}.validity.valid,inlineErrorPresent:!!document.getElementById(${JSON.stringify(id+'-error')}),focused:document.activeElement===${expressionId(id)}})`);}
async function shot(label,id,stage,record){
  if(!evidence)return;
  await focus(id);
  const filename=`${label}-${id}-${stage}.png`;
  await writeFile(path.join(evidence,filename),await browser.screenshot());
  (record.screenshots ||= []).push(filename);
}
async function typeEach(label,id,value,record,capture=true){
  await focus(id); const before=await state(id);
  if(capture)assert.equal(before.invalid,'true',`${label}:${id} must start with a displayed error`);
  else assert.equal(before.nativeInvalid,true,`${label}:${id} must start invalid after the attempted next step`);
  if(capture)await shot(label,id,'before',record);
  let expected='';
  const characters=[];
  const field={id,before,expected:value,characters,after:before};record.fields.push(field);
  for(const character of value){
    await browser.send('Input.insertText',{text:character});await frame();expected+=character;
    const actual=await state(id);characters.push({typed:character,expected,actual:actual.value});
    field.after=actual;
    if(capture&&expected.length===1)await shot(label,id,'first-key',record);
    assert.equal(actual.value,expected,`${label}:${id} must retain every character after ${JSON.stringify(expected)}`);
    if(capture)assert.equal(actual.invalid,null,`${label}:${id} error must clear without discarding its value`);
    else assert.equal(actual.inlineErrorPresent,false,`${label}:${id} submitted-field error must clear (a partial number may still violate a pricing minimum)`);
  }
  if(capture)await shot(label,id,'complete',record);
  field.after=await state(id);
}
async function nativeValue(id,value){
  await browser.evaluate(`(()=>{const element=${expressionId(id)};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(element,${JSON.stringify(value)});element.dispatchEvent(new Event('input',{bubbles:true}));})()`);await frame();
}
async function boot(language,width,height,fixture,choice='endOfTenancy',variant=''){
  await browser.viewport(width,height);
  const alias={endOfTenancy:'end',regular:'regular',deep:'deep',windows:'windows',moving:'moving',construction:'construction'}[choice];
  await browser.send('Page.navigate',{url:`${origin}${language==='es'?'/es':''}/offerte?lang=${language}&service=${alias}&choice=${choice}&fixture=${fixture}&variant=${variant}`});
  await browser.waitFor(`document.querySelector('.kr-calc-step-panel')?.dataset.step==='${fixture==='schedule'?1:0}'`);
  await frame();
}

test('calculator retains each first and subsequent keystroke after inline validation, DE/ES mobile/desktop',async()=>{
  if(evidence)await mkdir(evidence,{recursive:true});
  browser=await startChrome();
  let passed=false;
  try{
    for(const language of ['de','es'])for(const [width,height] of [[390,844],[1440,900]]){
      const label=`${language}-${width}x${height}`;
      const record={label,fields:[],atomicControls:[]};results.push(record);
      await boot(language,width,height,'schedule');
      await nativeValue('kr-calc-time','');
      await click('.kr-calc-footer-next');
      for(const [id,value] of [
        ['kr-calc-address','Weg 1 TEST'],['kr-calc-postal','8004'],['kr-calc-city','Zürich TEST'],
        ['kr-calc-name','Anna Muster TEST'],['kr-calc-email','anna.test@example.invalid'],['kr-calc-phone','+41790000000'],
      ])await typeEach(label,id,value,record);
      const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
      // Native date/time controls publish a complete value, not partial calendar text.
      for(const [id,value] of [['kr-calc-date',date],['kr-calc-time','10:15']]){
        assert.equal((await state(id)).invalid,'true',`${label}:${id} must start in error`);
        await nativeValue(id,value);const after=await state(id);
        assert.equal(after.value,value);assert.equal(after.invalid,null);
        record.atomicControls.push({id,expected:value,after});
      }
      // Invalid optional notes use the same form error path; replace their selected content.
      await browser.evaluate(`(()=>{const element=document.getElementById('kr-calc-notes');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(element,'\u0001');element.dispatchEvent(new Event('input',{bubbles:true}));})()`);await frame();
      await click('.kr-calc-footer-next');
      await focus('kr-calc-notes');await selectAll();
      await typeEach(label,'kr-calc-notes','TEST note',record);
      assert.ok((await browser.evaluate('window.__testRequests')).every(request=>request.method==='GET'),'fixture must never submit a booking');
    }
    for(const [choice,variant] of [['endOfTenancy',''],['endOfTenancy','hourly'],['regular',''],['deep',''],['windows',''],['moving',''],['moving','combo'],['construction',''],['construction','hourly']]){
      const label=`required-numbers-${choice}${variant?'-'+variant:''}`,record={label,fields:[]};results.push(record);
      await boot('de',1440,900,'numbers',choice,variant);
      await browser.evaluate(`document.querySelectorAll('#kr-calc-configuration details').forEach(element=>{element.open=true;})`);await frame();
      const controls=await browser.evaluate(`Array.from(document.querySelectorAll('#kr-calc-configuration input[type="number"][required]')).map(element=>({id:element.id,min:Number(element.min||0),max:Number(element.max||1000)}))`);
      assert.ok(controls.length,`${choice} should expose its required numeric controls`);
      for(const control of controls)await clear(control.id);
      await click('.kr-calc-footer-next');
      for(const control of controls){
        const candidate=control.max>=12&&control.min<=12?'12':String(Math.max(1,Math.ceil(control.min)));
        await typeEach(label,control.id,candidate,record,false);
      }
    }
    assert.equal(rejectedHttpMutations,0,'no HTTP mutation is allowed in this isolated browser fixture');
    passed=true;
  }finally{
    if(evidence)await writeFile(path.join(evidence,baseline?'baseline-keystrokes.json':'fixed-keystrokes.json'),JSON.stringify({baseline,passed,origin:'isolated-loopback-fixture',outboundCustomerMutations:0,rejectedHttpMutations,dateTimeInput:'Native controls tested with complete input values; text and numeric controls use real per-character Chrome input.',results},null,2)+'\n');
    await browser?.close();await new Promise(resolve=>server.close(resolve));
  }
});
