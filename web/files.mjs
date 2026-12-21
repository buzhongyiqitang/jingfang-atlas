import {$, esc} from '../src/ink.mjs';
import {native,saveDocument,draft} from './android.mjs';

const maxBytes = 24 * 1024 * 1024;
// 沿用旧版键，同一标签页刷新升级时才能找回此前的修改。
const key = `jfgraph:1.1.0:${location.pathname}`;
const classicName = '经典经方库', blankName = '未命名图谱';
const guideText = `<p>离线版不需要联网。可新建空白库，也可以打开经典经方库.jfgraph。</p>
  <p><b>旧版工程：</b>未附底本的旧稿，请先用旧版程序另存为附带原底本的 .jfgraph 工程，再用本版打开。标有“旧版底本”的工程和备份仍附带原底本，请勿公开分享。</p>
  <p><b>整理画布：</b>主方和方群各显示为一张整图，主方初始居中。拖动空白处框选多方，拖动选中的方剂可一起移动。按 Ctrl+G 为所选方建立命名区域，不会改变方剂关系。</p>
  <p><b>保存：</b>点击左上角的保存按钮或按 Ctrl+S，下载新的 .jfgraph 工程。每次都是副本，不回写原文件。请在浏览器下载列表里确认完成后再关闭，保留最新一份。</p>
  <p><b>继续编辑：</b>打开此网页，点左上角工程名 → 打开工程或导入备份，选择 .jfgraph 工程或 JSON 备份。桌面版的草稿请先在桌面版另存为工程。</p>
  <p>本标签页只尝试暂存已提交的修改，刷新可能恢复；关页、清理数据或更换浏览器后不能依赖暂存。不要用浏览器的“网页另存为”保存批注。</p>`;

function pick() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.jfgraph,.json';
    input.onchange = () => resolve(input.files[0]);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function documents({project, reset, readUI, confirm, alert, toast}) {
  let name = project.generic ? blankName : classicName, dirty = false, busy = false, temporary = true;
  let revision=0;
  const guide = () => native?confirm('保存与打开','<p>点保存，通过系统文件选择器另存工程。打开工程时，选择 .jfgraph 或 JSON 备份。最近提交的内容保留在本机，清除应用数据或卸载会删除本地草稿，请另存至文档目录。</p>'):confirm('离线版 · 保存与打开', guideText);
  function rememberNative(){
    const serial=++revision;
    const saved={name,dirty,data:project.dump(),ui:readUI()};
    draft('write',saved).then(()=>{if(serial===revision)temporary=true},()=>{
      if(serial===revision){temporary=false;mark();toast('本机草稿未保存，请用左上角保存到系统文件夹。')}
    });
  }
  function mark() {
    const status = $('#saveState');
    status.textContent = native ? (dirty?(temporary?'本机有草稿 · 请另存工程':'暂存失败 · 请保存工程'):'工程保留在本机') : dirty ? (temporary ? '仅本页暂存 · Ctrl+S 下载工程' : '暂存失败 · 请立即下载工程') : '离线版 · Ctrl+S 下载工程副本';
    status.classList.toggle('fail', dirty && !temporary);
    status.title = '关闭前请确认下载完成；点击工程名查看离线版保存说明';
    $('#docName').textContent = (dirty ? '● ' : '') + (project.privateCatalog ? '[旧版底本] ' : '') + name;
    document.title = `${dirty ? '* ' : ''}${name} · 方剂图谱 V1.2.0${native?'':' 离线版'}`;
  }
  function changed(edit = true) {
    if (!edit) return;
    dirty = true;
    if(native){rememberNative();mark();return}
    try {
      sessionStorage.setItem(key, JSON.stringify({name, dirty, data: project.dump(), ui: readUI()}));
      temporary = true;
    } catch {
      if (temporary) toast('无法暂存本次修改，请立即下载工程副本。');
      temporary = false;
    }
    mark();
  }
  function clean() {
    dirty = false;
    if(native){rememberNative();mark();return}
    try { sessionStorage.removeItem(key); } catch { /* Storage is optional on file: URLs. */ }
    mark();
  }
  async function init() {
    let text;
    try { text = native?await draft('read'):sessionStorage.getItem(key); } catch { temporary = false; }
    if (text) {
      try {
        const saved = native?text:JSON.parse(text);
        (await project.inspect(saved.data)).commit();
        name = typeof saved.name === 'string' ? saved.name.slice(0, 128) : project.generic ? blankName : classicName;
        dirty = native?!!saved.dirty:true;
        reset(saved.ui || {});
        if(dirty)toast(native?'已恢复本机草稿，请另存工程。':'已恢复本标签页暂存，请下载工程副本。');
      } catch {
        dirty = false;
        reset({});
        toast('暂存未通过校验，请重新打开已下载的工程。');
      }
    } else reset({});
    mark();
  }
  async function download(backup = false) {
    const data = JSON.stringify(project.dump(), null, backup ? 2 : 0);
    const blob = new Blob([data], {type: 'application/json;charset=utf-8'});
    if (blob.size > maxBytes) throw Error('文件超出 24 MB 工程限制，请先精简内容。');
    const a = document.createElement('a');
    const stem = name.replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_').slice(0, 100).replace(/[. ]+$/, '') || '方剂图谱';
    a.download = stem + (backup ? '.json' : '.jfgraph');
    if(native){
      const ok=await saveDocument(a.download,data);
      if(!ok){toast('已取消，当前内容仍保留');return false}
      if(backup){toast('已导出 JSON 备份');return false}
      if(JSON.stringify(project.dump())!==data){toast('文件已写入，此后所做修改尚未导出。');return false}
      clean();toast('工程已保存');return true;
    }
    a.href = URL.createObjectURL(blob);
    try { a.click(); } finally { setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    if (backup) { toast('已请求下载 JSON 备份，请核对下载列表。'); return false; }
    const choice = await confirm('请核对下载列表', `<p>已请求下载 <b>${esc(a.download)}</b>。离线版不会回写原文件，无法自动获知下载是否成功。</p><p>请先检查下载是否完成。若取消或失败，请点“取消”保留当前修改，之后重新下载。</p>`, '已确认下载完成');
    if (choice !== 1 || JSON.stringify(project.dump()) !== data) return false;
    clean();
    return true;
  }
  async function keep() {
    if (!dirty) return true;
    const choice = await confirm('保留当前修改？', `<p>切换将替换「${esc(name)}」的修改和暂存。请先保存要保留的工程。</p>`, native?'先保存工程':'先下载工程', '放弃修改');
    return choice === 2 || (choice === 1 && await download());
  }
  async function open() {
    const file = await pick();
    if (!file) return;
    if (file.size > maxBytes) throw Error('文件超过 24 MB，未替换工程。');
    let raw;
    try { raw = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer())); }
    catch { throw Error('请打开有效的 UTF-8 工程或 JSON 备份。当前工程未更改。'); }
    const preview = await project.inspect(raw);
    const {data, legacy, changes} = preview;
    const imported = !!legacy || !/\.jfgraph$/i.test(file.name);
    const label = file.name.replace(/\.(jfgraph|json)$/i, '').slice(0, 128);
    if (imported && !await confirm('导入备份', `<p>${esc(label)} · ${data.workspace.ids.length} 方。将作为独立工程打开，不能撤销切换。</p>${changes.map(change => `<p>${esc(change)}</p>`).join('')}`, '确认导入')) return;
    if (!await keep()) return;
    preview.commit();
    name = label;
    reset({scope: 'all'});
    if (imported) changed(); else clean();
    toast(imported ? '已导入，请另存新工程。' : '工程已打开。后续保存可另存副本。');
  }
  async function start(classic) {
    if (classic && !project.hasClassic) return open();
    if (!await keep()) return;
    (classic ? project.classic() : project.fresh()).commit();
    name = classic ? classicName : blankName;
    reset({});
    clean();
  }
  const run = action => async () => {
    if (busy) return;
    busy = true;
    try { return await action(); }
    catch (error) { await alert('文件操作未完成', error.message); }
    finally { busy = false; }
  };
  const save = run(download), openFile = run(open);
  window.addEventListener('beforeunload', event => {
    if (!dirty && !document.querySelector('dialog[open] :is(textarea,input[name]),#groupEditor[open][data-dirty="true"]')) return;
    event.preventDefault();
    event.returnValue = true;
  });
  window.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing || event.keyCode === 229) return;
    const key = event.key.toLowerCase();
    if (key !== 's' && key !== 'o') return;
    event.preventDefault();
    if (document.querySelector('dialog[open]')) return toast('请先完成或取消当前操作。');
    if (!event.repeat) (key === 's' ? save : openFile)();
  }, true);
  return {init, changed, guide, save, get dirty(){return dirty},get busy(){return busy},open: openFile, fresh: run(() => start(false)), classic: run(() => start(true)), export: run(() => download(true)),
    renamed(value) { name = value; changed(); }, get name() { return name; }};
}
