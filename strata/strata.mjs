import { prepare, paint, tone, trayBounds } from './paint.mjs';
import { arrange, cameraFrame, project } from './projection.mjs';
import {rankTitle,shortLevel} from '../lenses/generation.mjs';
import {bindContext} from '../lenses/viewport.mjs';
import './strata.css';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const angle = { yaw: .12, pitch: .33 };

// 5K 屏可按原生像素绘制，单个 RGBA 缓冲区最多占 64 MiB。
const maxPixels = 4096 * 4096, maxSide = 16384;
function bufferSize(w, h, dpr) {
  const width = Math.max(1, Math.round(w * dpr)), height = Math.max(1, Math.round(h * dpr));
  const k = Math.min(1, maxSide / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  return [Math.max(1, Math.floor(width * k)), Math.max(1, Math.floor(height * k))];
}

export function mountStrata(host, { select, status, context }) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const root = doc.createElement('div');
  root.className = 'strata-root';
  root.innerHTML = `<canvas class="strata-canvas" aria-label="立体星轨，拖动旋转，按住 Shift 拖动平移，滚轮缩放"></canvas>
    <div class="strata-layers" role="group" aria-label="聚焦层级"></div>
    <div class="strata-keys" role="group" aria-label="按方名选择"></div><div class="strata-empty" role="status"></div>`;
  host.replaceChildren(root);
  const [canvas, layers, keys, empty] = root.children;
  const headings=new Map();
  for(const level of [-2,-1]){
    const title=doc.createElement('div');title.className='strata-tray-name';title.hidden=true;
    title.dataset.tray=level;title.textContent=shortLevel(level)+' · 未定层';
    root.append(title);headings.set(level,title);
  }
  const ctx = canvas.getContext('2d');
  const camera = { ...angle, scale: 1, panX: 0, panY: 0 };
  const pointers = new Map(), measures = new Map();
  let scene, model, grid, hover, keyboard, drag, pending, frames = 0, spread = 1, hero = null;
  const nameOf = level => model?.localFamily ? (level===0?'主方':`向外 ${level} 级`) : level < 0 ? shortLevel(level) : `第 ${level+1} 层`;
  const pointTitle = p => `${p.name} · ${model.localFamily ? nameOf(p.level) : rankTitle(p)}`;
  let paused = true, destroyed = false, keyId = '', levelId = '', plan, graphKey;
  function request() {
    if (paused || pending != null) return;
    pending = requestAnimationFrame(() => {
      pending = null;
      const { width: w, height: h } = canvas.getBoundingClientRect();
      if (!w || !h || !scene) return;
      const [bw, bh] = bufferSize(w, h, win.devicePixelRatio || 1);
      if (canvas.width !== bw) canvas.width = bw;
      if (canvas.height !== bh) canvas.height = bh;
      ctx.setTransform(bw / w, 0, 0, bh / h, 0, 0);
      const halfW = layers.offsetWidth / 2, halfH = layers.offsetHeight / 2;
      const occupied = camera.compact ? null : { x: layers.offsetLeft + halfW, y: layers.offsetTop + halfH, w: halfW + 3, h: halfH + 3 };
      grid = paint(ctx, scene, camera, w, h, keyboard ?? hover, occupied, measures);
      const frame=cameraFrame(scene.layers,w,h,camera);
      for(const [level,title] of headings){
        const rect=frame.trays.get(level);
        title.hidden=!rect;
        if(rect){
          const b=trayBounds(frame,rect);
          title.style.width=`${b.w}px`;
          title.style.transform=`translate(${b.x}px,${b.y}px)`;
          title.hidden=b.w<60||b.h<42;
          const text=shortLevel(level,model.star.generic);
          if(title.textContent!==text)title.textContent=text;
        }
      }
      frames++;
    });
  }
  const observer = new ResizeObserver(request);
  observer.observe(root);
  win.addEventListener('resize', request);
  // 跨屏时 CSS 尺寸可能不变。每次变化后改为监听新的分辨率。
  let resolution;
  function watchResolution() {
    resolution?.removeEventListener('change', watchResolution);
    resolution = win.matchMedia(`(resolution: ${win.devicePixelRatio || 1}dppx)`);
    resolution.addEventListener('change', watchResolution);
    measures.clear();
    request();
  }
  watchResolution();

  function fit() {
    Object.assign(camera, { scale: 1, panX: 0, panY: 0 });
    request();
  }
  function zoom(factor, x = 0, y = 0) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const scale = clamp(camera.scale * factor, .2, 10), k = scale / camera.scale;
    camera.panX = x + k * (camera.panX - x);
    camera.panY = y + k * (camera.panY - y);
    camera.scale = scale;
    request();
  }
  function refresh() {
    scene = prepare(model, spread, hero, plan);
    if (hero !== null && !scene.layers.some(l => l.level === hero)) {
      hero = null;
      scene = prepare(model, spread, hero, plan);
    }
    const nextLevels = (model.localFamily?'family:':model.star.generic?'generic:':'')+scene.layers.map(l => `${l.level}:${l.count}:${l.manual}`).join(',');
    if (nextLevels !== levelId) {
      levelId = nextLevels;
      layers.replaceChildren();
      if (scene.layers.length) {
        for (const { level, count, manual } of [{ level: null }, ...scene.layers]) {
          const button = doc.createElement('button');
          button.type = 'button';
          button.dataset.strataLayer = level ?? 'all';
          button.style.setProperty('--plate', level === null ? '#eff3e9' : tone(level));
          button.textContent = level === null ? '全景' : model.localFamily||manual?nameOf(level):shortLevel(level,model.star.generic);
          if(level!==null){const total=doc.createElement('small');total.textContent=count;button.append(total)}
          button.title = level === null ? '返回全景' : `聚焦${nameOf(level)} · ${count} 方${manual?`（手动 ${manual}）`:''}`;
          if(level!==null && level<0)button.className='strata-undated';
          button.setAttribute('aria-label', button.title);
          button.onclick = () => focusLayer(level);
          layers.append(button);
        }
      }
    }
    for (const b of layers.children) {
      b.setAttribute('aria-pressed', String(b.dataset.strataLayer === String(hero ?? 'all')));
      b.classList.toggle('current-plate',b.dataset.strataLayer===String(scene.points.get(model.active)?.level));
    }
    const rows = [...scene.points.values()].filter(p => p.visible);
    const nextKeys = JSON.stringify([model.localFamily,model.star.generic,rows.map(p => [p.n, p.name, p.level, p.manual])]);
    if (nextKeys !== keyId) {
      measures.clear();
      keyId = nextKeys;
      keyboard = undefined;
      const buttons = rows.map(p => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.dataset.strataN = p.n;
        b.dataset.manual = String(!!p.manual);
        b.textContent = pointTitle(p);
        return b;
      });
      keys.replaceChildren(...buttons);
    }
    const old = keys.querySelector('[aria-pressed=true]');
    old?.setAttribute('aria-pressed', 'false');
    keys.querySelector(`[data-strata-n="${model.active}"]`)?.setAttribute('aria-pressed', 'true');
    empty.textContent = rows.length ? '' : '当前范围内没有方剂';
    over(scene.points.get(hover)?.visible ? hover : undefined);
    request();
  }
  function focusLayer(level) {
    if (!scene || (level != null && !scene.layers.some(l => l.level === +level))) return;
    hero = level == null ? null : +level;
    refresh();
    fit();
  }
  function render(data, { fit: resize = false, belt = null } = {}) {
    if (destroyed) return;
    camera.compact = !!belt;
    if (belt && layers.parentNode !== belt) belt.prepend(layers);
    if (!belt && layers.parentNode !== root) root.insertBefore(layers, keys);
    const key = data.edges.map(e => `${e.a}:${e.b}`).join(',');
    if (model?.star !== data.star || key !== graphKey) {
      plan = arrange(data);hero=null;over(undefined);keyboard=undefined;
      graphKey = key;
    }
    model = data;
    setPanMode(data.pan === true);
    paused = false;
    refresh();
    if (resize) fit();
  }
  keys.onclick = e => { if (!paused && e.target.dataset.strataN) select(+e.target.dataset.strataN); };
  keys.onfocusin = e => { keyboard = +e.target.dataset.strataN; request(); };
  keys.onfocusout = () => { keyboard = undefined; request(); };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'click', 'dblclick']) {
    root.addEventListener(type, e => e.stopPropagation());
  }
  if (!context) canvas.oncontextmenu = e => e.preventDefault();
  const hold = bindContext(canvas, context, e => {
    if (paused || !scene) return;
    const n = pointAt(e);
    if (n != null && scene.points.get(n)?.visible) return { n };
  });
  const local = e => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, width: r.width, height: r.height };
  };
  function pointAt(e) {
    const p = local(e);
    return grid?.pick(p.x, p.y, e.pointerType === 'touch' ? 22 : 11);
  }
  function noteAt(e) {
    if (!scene?.notes?.length) return '';
    const { x, y } = local(e);
    ctx.save();
    ctx.resetTransform();
    ctx.lineWidth = 12;
    const hit = scene.notes.find(note => ctx.isPointInStroke(note.path, x, y));
    ctx.restore();
    return hit?.title ?? '';
  }
  function over(n, note = '') {
    const point = scene?.points.get(n);
    if (!point?.visible) n = undefined;
    const title = n == null ? note : pointTitle(point);
    if (canvas.title !== title) canvas.title = title;
    if (n === hover) return;
    hover = n;
    canvas.classList.toggle('has-point', n != null);
    request();
  }
  function setPanMode(on) {
    if (canvas.dataset.pan === String(on)) return;
    canvas.dataset.pan = String(on);
    canvas.setAttribute('aria-label', camera.compact
      ? `立体星轨，单指${on?'平移':'旋转'}，双指平移和缩放，轻触选方，长按菜单` : on
      ? '立体星轨，左键拖动平移，滚轮缩放，退出手形后可旋转和选方'
      : '立体星轨，左键拖动旋转，单击选方，右键或 Shift 加左键拖动平移，滚轮缩放');
    over(undefined);
  }
  canvas.onwheel = e => {
    if (paused) return;
    e.preventDefault();
    const p = local(e);
    zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -280, 280) * .0018), p.x - p.width / 2, p.y - p.height / 2);
  };
  canvas.onpointerdown = e => {
    if (paused || pointers.size >= 2) return;
    canvas.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      const pan = canvas.dataset.pan === 'true' || e.button !== 0 || e.shiftKey;
      const touch = e.pointerType === 'touch';
      drag = { ...p, pan, hit: pan && !touch ? null : pointAt(e), moved: false, slop: touch ? 8 : 5 };
      hold.start(e);
    } else { drag.moved = true; drag.pan = true; }
  };
  canvas.onpointermove = e => {
    if (paused) return;
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      if (!drag && e.pointerType !== 'touch') {
        const n = pointAt(e);
        over(n, n == null ? noteAt(e) : '');
      }
      return;
    }
    const p = local(e);
    if (hold.held(e) || (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) < drag.slop)) return;
    if (!drag.moved) hold.cancel();
    drag.moved = true;
    over(undefined);
    const dx = p.x - prev.x, dy = p.y - prev.y;
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(v => v !== prev);
      const distance = a => Math.hypot(a.x - other.x, a.y - other.y);
      const before = distance(prev), after = distance(p);
      if (before > 2 && after > 2) zoom(after / before, (prev.x + other.x - p.width) / 2, (prev.y + other.y - p.height) / 2);
      camera.panX += dx / 2;
      camera.panY += dy / 2;
    } else if (drag.pan) {
      camera.panX += dx;
      camera.panY += dy;
    } else {
      camera.yaw -= dx * .009;
      camera.pitch = clamp(camera.pitch + dy * .006, .07, Math.PI / 2);
    }
    pointers.set(e.pointerId, p);
    request();
  };
  canvas.onpointerleave = () => over(undefined);
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = e => {
    if (!pointers.delete(e.pointerId) || pointers.size) return;
    const action = drag;
    drag = null;
    const held = hold.held(e);
    hold.cancel();
    if (held || e.type !== 'pointerup' || action.moved || action.hit == null || paused) return;
    const p = local(e);
    if (Math.hypot(p.x - action.x, p.y - action.y) < action.slop) select(action.hit);
  };
  function suspend() {
    paused = true;
    hold.cancel();
    if (layers.parentNode !== root) root.insertBefore(layers, keys);
    if (pending != null) cancelAnimationFrame(pending);
    pending = null;
    const captured = [...pointers.keys()];
    pointers.clear();
    for (const id of captured) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    drag = null;
    keyboard = undefined;
    over(undefined);
  }
  function snapshot() {
    return {
      nodes: [...(scene?.points.values() ?? [])].map(({ n, level, x, y, z, screenX, screenY, visible, label }) =>
        ({ n, level, x, y, z, screenX, screenY, visible, labelShown: !!label })),
      edges: scene?.links.map(({ a, b }) => ({ a, b })) ?? [],
      layers: scene?.layers.map(({ level, count }) => ({ level, count })) ?? [],
      camera: { yaw: camera.yaw, pitch: camera.pitch, scale: camera.scale, panX: camera.panX, panY: camera.panY }, frames,
    };
  }
  return {
    render, fit, zoom, focusLayer, suspend, snapshot, setPanMode,
    setSpread(value) { if (Number.isFinite(+value)) { spread = clamp(+value, .55, 2); if (model) refresh(); } },
    reveal(n) {
      let target=scene?.points.get(n);if(!target?.visible)return;
      if(hero!==null&&target.level!==hero){hero=target.level;refresh();target=scene.points.get(n)}
      const { width: w, height: h } = canvas.getBoundingClientRect();
      Object.assign(camera,{panX:0,panY:0,scale:scene.dense?2.15:1.22});
      const pos=project(target,cameraFrame(scene.layers,w,h,camera));
      camera.panX=w/2-pos.screenX;camera.panY=h/2-pos.screenY;request();
    },
    reset() { Object.assign(camera, angle); hero=null; refresh(); fit(); },
    top() { camera.pitch = Math.PI / 2; fit(); },
    destroy() {
      suspend(); destroyed = true;
      observer.disconnect();
      win.removeEventListener('resize', request);
      resolution.removeEventListener('change', watchResolution);
      root.remove();
    },
  };
}
