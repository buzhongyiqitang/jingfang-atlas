import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFileSync} from 'node:fs';
import {classic} from '../scripts/seed.mjs';

const file=new URL('../dist/index.html',import.meta.url);
const browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'});
const errors=[];
const sizes=[[844,390],[740,360],[640,320],[915,412],[390,844],[360,720]];
const opts={hasTouch:true,isMobile:true,deviceScaleFactor:2,reducedMotion:'reduce'};
const p=await browser.newPage({...opts,offline:true,viewport:{width:844,height:390}});
p.on('pageerror',e=>errors.push(e.message));
p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
p.setDefaultTimeout(7000);
const c=await p.context().newCDPSession(p),q=s=>p.locator(s),tap=s=>q(s).tap();
const frames=()=>p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
const touch=(type,...touchPoints)=>c.send('Input.dispatchTouchEvent',{type,touchPoints});
const resize=async (width,height)=>{await p.setViewportSize({width,height});await frames()};
const photo=async name=>{if(process.env.JF_CAPTURES)await p.screenshot({path:process.env.JF_CAPTURES+'/'+name+'.png'})};
const camera=()=>q('#stage .world').getAttribute('transform');
const point=async locator=>{const r=await q(locator).boundingBox();assert(r,locator);return{x:r.x+r.width/2,y:r.y+r.height/2,id:1}};
const find=async n=>{
  if(!await q('#query').isVisible())await tap('[data-phone=search]');
  await q('#query').fill(String(n));await tap(`#hits [data-hit="${n}"]`);await frames();
};
const bounds=async selector=>{
  const r=await q(selector).boundingBox();assert(r&&r.width>0&&r.height>0,selector);
  const {width,height}=p.viewportSize();
  assert(r.x>=-1&&r.y>=-1&&r.x+r.width<=width+1&&r.y+r.height<=height+1,`${selector} in ${width}x${height} ${JSON.stringify(r)}`);return r;
};
const closeDialog=async()=>{await p.keyboard.press('Escape');await frames()};
const app='https://appassets.androidplatform.net/assets/index.html';
async function checkBridge(){
  const a=await browser.newPage({...opts,viewport:{width:812,height:375}});
  a.setDefaultTimeout(7000);a.on('pageerror',e=>errors.push(e.message));
  const html=readFileSync(file,'utf8');
  await a.route('**/*',r=>r.request().url()===app?r.fulfill({contentType:'text/html; charset=utf-8',body:html}):r.abort());
  // 这里只验证 JS 和文档选择器之间的确认协议，不代替 Android 安装测试。
  await a.addInitScript(()=>{
    window.JingfangAndroid={save(id,name,data){window.saveRequest={id,name,data:JSON.parse(data)}}};
  });
  await a.goto(app);await a.waitForSelector('body[data-ready=true]');
  await a.tap('#readingTools');
  await a.fill('#query','3');await a.tap('#hits [data-hit="3"]');
  await a.tap('#inspector [data-tab="批注"]');await a.tap('#inspector [data-act=note]');
  await a.fill('#aux textarea','手机校订');
  assert.equal(await a.evaluate(()=>jfAndroidBack()),'handled');
  assert(await a.locator('#aux[open]').isVisible(),'返回时不应直接丢弃修改');
  await a.tap('#discardPhone [value=keep]');
  assert.equal(await a.inputValue('#aux textarea'),'手机校订');
  await a.tap('#accept');await a.waitForSelector('.memo');
  await a.tap('.head-save');await a.waitForFunction(()=>window.saveRequest);
  assert.equal(await a.evaluate(()=>saveRequest.data.notes[3]),'手机校订');
  const ack=status=>a.evaluate(status=>{dispatchEvent(new CustomEvent('jf-native-save',{detail:{id:saveRequest.id,status}}));window.saveRequest=null},status);
  await ack('cancel');assert.match(await a.innerText('#docName'),/●/);
  await a.reload();await a.waitForSelector('body[data-ready=true]');await a.tap('#inspector [data-tab="批注"]');
  assert.equal(await a.innerText('.memo'),'手机校订');
  await a.tap('.head-save');await a.waitForFunction(()=>window.saveRequest);await ack('ok');
  await a.waitForFunction(()=>!document.querySelector('#docName').textContent.includes('●'));
  await a.tap('#fileButton');assert.equal(await a.evaluate(()=>jfAndroidBack()),'handled');assert(await a.locator('#menu').isHidden());
  await a.close();console.log('PASS 安卓接口：保存取消、重载恢复、成功确认与返回');
}
try{
  await p.goto(file.href);await q('body[data-ready=true]').waitFor();
  for(const [w,h] of sizes){
    await resize(w,h);
    const board=await bounds('#stage');assert(board.height>=h*.55,'画布高度不足');
    if(w>h){
      assert(await q('.app-head').isHidden(),'横屏首次进入默认隐藏工具栏');
      await bounds('#readingTools');await bounds('#sheetGrip');
      const side=await bounds('#inspector');assert(side.x>=board.x+board.width-1&&side.y<=board.y);
      assert(board.height>=h-1&&board.width>=w*.67&&side.width>=200,'横屏图面应占满高度并优先使用宽度');
      await tap('#readingTools');await bounds('.app-head');await bounds('.modes');await bounds('.app-head [data-phone=sheet]');
      await tap('#readingTools');await frames();
    }else{assert(await q('#inspector').isHidden());assert(board.width>=w-1);await bounds('.modes')}
  }
  console.log('PASS 横屏左图右笺、竖屏整图、六种视口');
  await resize(844,390);await photo('overview');
  const split=async (dx,cancel=false)=>{
    const pt=await point('#sheetGrip');await touch('touchStart',pt);
    for(let i=1;i<=6;i++)await touch('touchMove',{...pt,x:pt.x+dx*i/6});
    await frames();await touch(cancel?'touchCancel':'touchEnd');await frames();
  };
  const initial=await bounds('#stage');await split(-96);
  assert(Math.abs((await bounds('#stage')).width-initial.width+96)<3);
  await split(65,true);assert(Math.abs((await bounds('#stage')).width-initial.width+96)<3);
  await p.reload();await q('body[data-ready=true]').waitFor();await frames();
  assert(Math.abs((await bounds('#stage')).width-initial.width+96)<3,'应保留用户调整的栏宽');
  await split(96);await tap('#sheetGrip');await frames();assert((await bounds('#stage')).width>=843);
  await tap('#sheetGrip');await frames();assert(Math.abs((await bounds('#stage')).width-initial.width)<3);
  await split(155);assert(await q('#inspector').isHidden());await tap('#sheetGrip');await frames();
  console.log('PASS 横屏大图、拖宽、取消、跨重启记忆与整栏收放',initial);
  const at=await point('#stage'),cam0=await camera();
  await touch('touchStart',at);
  for(let i=1;i<=8;i++)await touch('touchMove',{...at,x:at.x+10*i});
  await frames();await touch('touchEnd');await frames();assert.notEqual(await camera(),cam0);
  const cam1=await camera();const pinch=r=>[{...at,x:at.x-r},{...at,x:at.x+r,id:2}];
  await touch('touchStart',...pinch(38));for(const r of [45,60,75,90])await touch('touchMove',...pinch(r));await touch('touchEnd');await frames();
  assert.notEqual(await camera(),cam1);assert.equal(await q('dialog[open]').count(),0);
  await tap('#readingTools');await tap('[data-phone=edit]');assert.equal(await q('.jf-stage').getAttribute('data-touch'),'edit');await tap('[data-phone=finish]');
  assert.equal(await q('.jf-stage').getAttribute('data-touch'),'browse');
  await find(201);
  const card=classic.nodes.find(n=>n.n===201);
  for(const key of ['comp','original','root','eye','force','method','pattern','analysis']){
    const text=await q(`#inspector [data-field="${key}"]`).textContent();
    assert.ok(text.replace(/\s/g,'').includes(card[key].replace(/\s/g,'')),key);
  }
  await find(3);await tap('#inspector [data-tab="方解"]');
  const content=classic.nodes.find(n=>n.n===3).analysis;assert.equal(content.length,1776);assert.equal((await q('.commentary .prose').allTextContents()).join('\n\n'),content);
  assert(await q('#inspector .sheet-content').evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>el.clientHeight&&el.scrollHeight-el.scrollTop-el.clientHeight<2}));
  await q('#inspector .sheet-content').evaluate(el=>el.scrollTop=0);
  await photo('analysis');await tap('[data-act=explain]');await bounds('#formPanel [type=submit]');await closeDialog();
  await tap('#inspector [data-tab="关系"]');await tap('#inspector [data-act=up]');await bounds('#quick');await q('#qFind').fill('四逆散');
  assert.equal(await q('#qCount').textContent(),'1 方');await bounds('#qSave');await photo('quick');await tap('#qCancel');
  await tap('#bar [data-act=families]');await bounds('#families');await q('#families input').fill('泻心');await tap('#families [data-scope="group:250"]');await frames();await photo('group');
  console.log('PASS 单指平移、双指缩放、排图模式、方解编辑与关系检索');
  await find(205);await tap('[data-view=chain]');await frames();const graph=q('.jf-lenses'),matrix=await q('.ln-world').getAttribute('transform');
  assert.equal(await graph.getAttribute('data-locked'),'true');
  await tap('.ln-node[data-id="162"]');await q('#inspector h1').filter({hasText:'大青龙汤'}).waitFor();
  assert.equal(await graph.getAttribute('data-center'),'205');assert.equal(await q('.ln-world').getAttribute('transform'),matrix);
  await tap('#readingTools');await frames();assert((await bounds('.ln-surface')).height>=389);await photo('chain');
  await tap('#readingTools');await tap('[data-view=orbit]');await tap('#lenses [data-act=spatial]');await bounds('.strata-canvas');
  await tap('#readingTools');await frames();assert((await bounds('.strata-canvas')).height>=389);await photo('orbit');await tap('#readingTools');
  await tap('[data-view=map]');await resize(390,844);await find(3);await bounds('#inspector');await tap('#inspector [data-tab="方解"]');await photo('portrait');
  await tap('.app-head [data-phone=sheet]');assert(await q('#inspector').isHidden());
  await resize(740,360);await tap('.openlib');await bounds('#catalogReader');await photo('reader');await closeDialog();
  console.log('PASS 移动演化链锁定点读、立体星轨、竖屏方笺和全库校核');
  await checkBridge();assert.deepEqual(errors,[]);
}catch(e){console.error(errors);await photo('error');throw e}finally{await browser.close()}
