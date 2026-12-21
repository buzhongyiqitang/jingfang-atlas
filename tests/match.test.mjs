import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import {bindSearch, groupSearch, rank, relations, searchIndex, typing} from '../src/match.mjs';
import {createProject} from '../domain/project.mjs';
import {classic as base} from '../scripts/seed.mjs';

const {nodes}=base;
const find=searchIndex(nodes);

test('方名、别名、异写和数字编号按可解释顺序匹配，不截掉后排方剂',()=>{
  assert.equal(rank(base.nodes,'066')[0].n,66);
  assert.equal(rank(base.nodes,'小建中汤')[0].n,66);
  assert(rank(base.nodes,'茯苓').some(r=>r.n===506));
  assert(rank(base.nodes,'外台柴胡茯苓枳朮去人参加甘草汤').some(r=>r.n===596));
  assert.equal(rank(base.nodes,'').length,625);
  assert.equal(rank(base.nodes,'没有这个方名').length,0);
});
test('同名异号均可选，中文组字与删除键不被误当快捷键',()=>{
  assert.equal(rank(base.nodes,'婴孺桂甘寒石芩芍地黄汤').filter(r=>[90,138].includes(r.n)).length,2);
  assert(typing({isComposing:true}));assert(typing({keyCode:229}));assert(!typing({keyCode:13}));
});
test('首字及连续关键词优先，别名和长列表可检索到底',()=>{
  for(const term of ['麻','麻黄','桂枝汤','汤']){
    const hits=find(term), expected=base.nodes.filter(row=>[row.name,...row.aliases||[]].some(n=>n.includes(term)));
    assert.deepEqual(new Set(hits.map(r=>r.n)),new Set(expected.map(r=>r.n)));
  }
  assert.equal(find('麻黄')[0].n,205);assert.equal(find('桂枝汤')[0].n,3);assert.equal(find('００３')[0].n,3);
  assert.equal(searchIndex([{n:101,name:'温病试方',aliases:['温病方']}])('温方')[0].n,101);
});

test('检索可跨字缩写，数字查询按编号而非数组下标定位',()=>{
  for(const [term,n] of [['大青龙汤',162],['麻黄汤',205],['麻杏甘石',329],['０３２９',329]]){
    assert.equal(find(term)[0].n,n,term);
  }
});

test('当前方、重复关系、入图和回环候选不会混淆',()=>{
  const p=createProject({...base,ids:[3,4]}),v=p.view();
  const out=relations(v,base,3,false),up=relations(v,base,3,true);
  assert.equal(out.status(3),'当前方');assert.equal(out.status(66),'已有关系 · 可入图');
  assert.equal(out.status(4),'已连线');assert.equal(up.status(66),'会形成回环');
  assert.equal(up.status(430),'已有关系 · 可入图');
  p.apply({type:'unlink',a:3,b:4});
  assert.equal(relations(p.view(),base,3,false).status(4),'已隐藏 · 可恢复');
});

function field(){
  const input=Object.assign(new EventTarget(),{value:'',form:new EventTarget(),isConnected:true});
  const log=[];
  const live=bindSearch(input,()=>{
    const rows=find(input.value);
    log.push([input.value,rows.length,rows[0]?.n]);
  });
  const send=(type,props={})=>input.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),props));
  const submit=()=>input.form.dispatchEvent(new Event('submit',{cancelable:true}));
  return {input,log,live,send,submit};
}

test('IME 逐字刷新；同值 input、compositionend 与 keyup 不覆盖手选项或草稿',async()=>{
  const {input,log,send}=field();
  send('compositionstart');
  for(const term of ['四','四逆','四逆散']){
    input.value=term;send('input',{isComposing:true});
    assert.equal(log.at(-1)?.[0],term);
  }
  send('compositionend');send('input');send('keyup');await wait(10);
  assert.deepEqual(log,[['四',19,1002],['四逆',14,1002],['四逆散',1,475]]);
});

test('选词回车保留原生按键，但不进入快捷键或隐式提交；同轮的 229 也受保护',async()=>{
  const {input,live,send,submit}=field();
  let shortcuts=0;
  input.addEventListener('keydown',()=>shortcuts++);
  send('compositionstart');
  assert(send('keydown',{key:'Enter',isComposing:true}));assert(!submit());
  send('compositionend');send('keydown',{key:'Enter'});assert(!submit());
  await wait(10);assert(!live.composing);
  send('keydown',{key:'Enter',keyCode:229});assert(!submit());assert.equal(shortcuts,0);
  await wait(10);send('keydown',{key:'Enter'});assert(submit());assert.equal(shortcuts,1);
});

test('漏发 input 时能读到晚写入的值；清空、粘贴、主动同步和重置相互独立',async()=>{
  const {input,log,live,send}=field();
  send('compositionstart');send('compositionupdate');input.value='四';await wait(10);
  send('compositionend');input.value='四逆散';await wait(10);
  input.value='';send('search');
  send('paste');input.value='４７５';await wait(10);
  input.value='没有这个方名';assert(live.sync());assert(!live.sync());
  input.value='';live.reset();send('change');
  assert.deepEqual(log,[['四',19,1002],['四逆散',1,475],['',625,1],['４７５',1,475],['没有这个方名',0,undefined]]);
});

test('仅有 isComposing 的输入也立即匹配，结束后跨任务上屏只补查一次',async()=>{
  const {input,log,send,submit}=field();
  input.value='四';send('input',{isComposing:true});assert(!submit());
  send('compositionend');
  setTimeout(()=>{input.value='四逆散'},1);
  await wait(50);
  assert.deepEqual(log,[['四',19,1002],['四逆散',1,475]]);
});

test('群名保留原顺序；按方名、方号或缩写检索到群内最匹配的成员',()=>{
  const groups=base.collections.map(g=>({...g,root:+g.id.slice(5)}));
  const lookup=groupSearch(nodes);
  assert.deepEqual(lookup(groups,'').map(h=>h.g.id),groups.map(g=>g.id));
  for(const term of ['四逆散','４７５','四逆散改汤'])assert.deepEqual(lookup(groups,term).map(h=>[h.g.id,h.n]),[['root:76',475]]);
  assert.deepEqual(lookup(groups,'28').slice(0,2).map(h=>h.n),[28,28]);
  assert.equal(lookup(groups,'当归四逆汤')[0].n,36);
  assert.equal(lookup(groups,'无此方zz').length,0);
  const reduced=groupSearch([{n:1,name:'温病试方',aliases:['温病方']}]);
  assert.equal(reduced([{label:'自建群',root:1,ids:[1]}],'温方')[0].n,1);
});
