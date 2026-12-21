import {$,btn,flag,icon} from './ink.mjs';
import {readingSpace} from './readingSpace.mjs';

// 安卓宿主和移动浏览器共用读图手势与工具栏。桌面上的窄窗口仍保留鼠标操作。
export function phoneShell(host){
  const root=document.documentElement, query=$('#query'), finder=query.form;
  const native=location.origin==='https://appassets.androidplatform.net'&&typeof window.JingfangAndroid?.save==='function';
  const enabled=native||matchMedia('(pointer:coarse)').matches||/Android|iPhone|iPad/i.test(navigator.userAgent);
  if(!enabled)return {enabled,native,editing:false,sync(){},controls(){},inspect(){},dismissSearch(){},returnToGraph(){}};
  root.classList.add('phone');root.classList.toggle('apk',native);
  const work=$('#work'),head=$('.app-head'),side=$('#inspector');
  const more=(el)=>host.menu([
    ['新建方剂',()=>host.action('create'),'add'],
    ['编辑与连线',anchor=>host.action('editTools',anchor),'edit'],
    ['管理区域',anchor=>host.action('zones',anchor),'zone'],
    ['整理方群',()=>host.action('organize'),'group'],
    ['全库校核',()=>host.action('catalog'),'book'],
    ['图面选项',anchor=>host.action('more',anchor),'more'],
    ['触控与阅读',guide,'help']
  ],el);
  function guide(){
    host.help(`<div class="touch-guide"><h3>松墨画布</h3><p>单指平移，双指缩放。点方名查看方笺，长按圆点打开操作菜单。用右上角「方笺」收起或展开详情。</p><h3>排图</h3><p>点「排图」后拖动方点移动位置，拖动外侧文字调整方名，拖动空白框选多方。完成后点「完成」恢复浏览。</p><h3>演化链与星轨</h3><p>演化链锁定时，轻点只查看邻方，双击切换中心。立体星轨可单指旋转、双指平移及缩放。</p><h3>工程</h3><p>点左上角方印可新建、打开或导出。${native?'应用内暂存不能替代备份，请用保存按钮将工程写入系统文件夹。':'关闭网页前请先下载工程，确认浏览器下载完成。'}</p></div>`);
  }
  const phoneBtn=(id,key,text,label)=>`<button type="button" data-phone="${id}" aria-label="${label}">${icon(key)}${text?`<span>${text}</span>`:''}</button>`;
  const file=$('#fileButton');file.prepend($('.logo span'));file.setAttribute('aria-label','方库与工程');
  $('.head-save').setAttribute('aria-label',native?'保存工程':'下载工程');
  head.insertAdjacentHTML('beforeend',phoneBtn('search','search','','查找方剂')+phoneBtn('sheet','side','方笺','方笺与方解'));
  finder.insertAdjacentHTML('afterend',phoneBtn('cancelSearch','cross','','退出搜索'));
  work.insertAdjacentHTML('beforeend','<button type="button" class="sheet-shade" aria-label="回到图谱" data-phone="sheet"></button>');
  const toggleButton=head.querySelector('[data-phone=sheet]');
  const space=readingSpace(work,head,side,host);
  let editing=false,visible=false,narrow,ime=false,baseHeight=0,oldWidth=0;
  function size(){
    const width=innerWidth,h=Math.round(Math.min(innerHeight,window.visualViewport?.height||innerHeight));
    const focused=document.activeElement?.matches('textarea,input:not([type=checkbox]):not([type=radio]),[contenteditable=true]');
    if(!baseHeight||Math.abs(oldWidth-width)>40)baseHeight=h;
    oldWidth=width;
    baseHeight=Math.max(baseHeight,h);
    ime=!!focused&&h<baseHeight-88;
    root.style.setProperty('--app-height',h+'px');root.classList.toggle('ime',ime);
    const next=width<625 || (width<760 && width<baseHeight);
    if(narrow!==next){
      const rotated=narrow!==undefined;narrow=next;visible=false;
      root.classList.toggle('p-narrow',narrow);
      space.rotate(narrow);
      if(rotated&&document.body.dataset.ready==='true'){
        host.get().side=true;sync();
        requestAnimationFrame(()=>host.render(true));
      }
    }else space.sync();
    if(ime&&document.activeElement?.closest('dialog'))requestAnimationFrame(()=>document.activeElement?.scrollIntoView({block:'nearest',inline:'nearest'}));
  }
  size();addEventListener('resize',size);window.visualViewport?.addEventListener('resize',size);
  function sync(){
    space.sync();
    const s=host.get();
    const open=narrow?visible:s.side;
    toggleButton.setAttribute('aria-pressed',String(open));
    work.classList.toggle('reading-sheet',narrow&&open);
    root.classList.toggle('editing-map',editing);
    side.inert=!!(narrow&&!open);
    if(native)$('#fileButton').title='方库与工程';
  }
  function toggle(){
    const s=host.get();
    if(narrow){s.side=true;side.hidden=false;visible=!visible;sync();return}
    space.flip();sync();
    $('#unfold').hidden=true;
  }
  function inspect(){if(narrow)visible=true;else space.reveal();host.get().side=true;sync()}
  function dismissSearch(){root.classList.remove('searching')}
  function returnToGraph(){visible=false;editing=false;dismissSearch();sync()}
  function controls(){
    const s=host.get(),tools=$('#extraTools'),foot=$('#foot');
    if(s.tool!=='select'&&!editing)editing=true;
    if(editing){
      space.openTools();
      tools.insertAdjacentHTML('beforeend',phoneBtn('finish','check','完成','完成排图'));
    }else{
      tools.insertAdjacentHTML('beforeend',phoneBtn('edit','edit','排图','进入排图模式'));
    }
    tools.insertAdjacentHTML('beforeend',phoneBtn('menu','more','','更多画布操作'));
    foot.insertAdjacentHTML('afterbegin',`<div class="phone-actions">${btn('fit','fit','','全图')}${btn('focus','focus',s.focus?'取消高亮':'源流','高亮源流',flag(s.focus)+(s.active==null?' disabled':''))}${btn('zones','zone','区域')}${phoneBtn('lines','map','连线','连线显示范围')}</div>`);
    sync();
  }
  function setEdit(mode){
    host.cancel();editing=mode;host.get().tool='select';visible=false;
    host.render(false);
    if(editing)host.toast('拖点移位，拖动空白框选，双指平移缩放');
  }
  function lineMenu(button){
    const picker=$('#bar [data-wiring]');
    const options=picker?[...picker.options].map(o=>[(o.selected?'✓ ':'')+o.text,()=>{picker.value=o.value;picker.dispatchEvent(new Event('change',{bubbles:true}))},'map']):[];
    for(const b of document.querySelectorAll('#foot [data-kind]'))options.push([(b.ariaPressed==='true'?'隐藏':'显示')+b.textContent.trim(),()=>b.click(),'eye']);
    if(!options.length)options.push(['图面选项',a=>host.action('more',a),'more']);
    host.menu(options,button);
  }
  document.addEventListener('click',event=>{
    const el=event.target.closest('[data-phone]');if(!el)return;
    const k=el.dataset.phone;
    if(k==='search'){root.classList.add('searching');query.focus();query.select()}
    if(k==='cancelSearch'){host.closeSearch();dismissSearch()}
    if(k==='sheet')toggle();
    if(k==='edit'||k==='finish')setEdit(k==='edit');
    if(k==='menu')more(el);
    if(k==='lines')lineMenu(el);
  });
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('.finder,[data-phone=search],[data-phone=cancelSearch]')&&root.classList.contains('searching')){query.blur();dismissSearch()}
  },true);
  query.addEventListener('focus',()=>{if(narrow)root.classList.add('searching')});
  const changed=new WeakSet();
  function trackChange(e){
    const box=e.target.closest('dialog[open]');
    if(box?.matches('#formPanel,#quick,#aux')&&!e.target.matches('input[type=search]'))changed.add(box);
  }
  function closeBox(box){
    if(box.requestClose)box.requestClose();
    else if(box.dispatchEvent(new Event('cancel',{cancelable:true})))box.close();
  }
  function confirmDiscard(box){
    const dialog=document.createElement('dialog');dialog.id='discardPhone';
    dialog.setAttribute('aria-label','确认放弃修改');
    dialog.innerHTML='<h2>放弃尚未保存的修改？</h2><p>返回会丢弃本次填写的内容。</p><div><button value="keep" class="primary">继续编辑</button><button value="discard">放弃修改</button></div>';
    dialog.onclick=e=>{const b=e.target.closest('button');if(b)dialog.close(b.value)};
    dialog.onclose=()=>{dialog.remove();if(dialog.returnValue==='discard'&&box.open)closeBox(box)};
    document.body.append(dialog);dialog.showModal();
  }
  if(native){
    document.addEventListener('input',trackChange,true);document.addEventListener('change',trackChange,true);
    document.addEventListener('close',e=>{if(!e.target.open)changed.delete(e.target)},true);
  }
  if(native)window.jfAndroidBack=()=>{
    const modal=document.activeElement?.closest('dialog[open]')||[...document.querySelectorAll('dialog[open]')].at(-1);
    if(modal){
      if(changed.has(modal)||modal.dataset.dirty==='true')confirmDiscard(modal);
      else closeBox(modal);
      return 'handled';
    }
    if(!$('#menu').hidden){$('#menu').hidden=true;return 'handled'}
    if(!$('#hits').hidden||document.activeElement===query||root.classList.contains('searching')){host.closeSearch();dismissSearch();return 'handled'}
    if(narrow&&visible){toggle();return 'handled'}
    if(editing){setEdit(false);return 'handled'}
    if(space.collapse())return 'handled';
    if(host.busy())return 'handled';
    if(!$('#goBack').disabled||host.get().view!=='map'){host.back();return 'handled'}
    return host.edited()?'dirty':'exit';
  };
  return {native,enabled,get editing(){return editing},guide,toggle,sync,controls,inspect,returnToGraph,dismissSearch};
}
