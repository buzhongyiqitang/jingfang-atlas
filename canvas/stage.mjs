import './stage.css';
import { pathFor } from '../layout/layout.mjs';
import { arrowheads, attrs, canReuse, draw, paint, startMotion } from './scene.mjs';
import { motionLayer } from './motion.mjs';

const point = e => ({ x: e.clientX, y: e.clientY });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const modifier = e => e.shiftKey || e.ctrlKey || e.metaKey;
const inside = (box, p, pad = 0) => p.x >= box.x + pad && p.x <= box.x + box.w - pad &&
  p.y >= box.y + pad && p.y <= box.y + box.h - pad;
const rectangle = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

function subject(scene, target) {
  const node = target.closest('.node');
  if (node) return { n: Number(node.dataset.id),portal:!!target.closest('.portal') };
  const zone = target.closest('.zone');
  if (zone) return { zone: zone.dataset.zone, toggle: !!target.closest('.zone-toggle') };
  const region = target.closest('.region-handle[data-region]');
  if (region) return { zone: region.dataset.region, region: true };
  const district = target.closest('.district-head')?.closest('.district');
  if (district) return { district: district.dataset.district };
  const comparison = target.closest('.comparison');
  if (comparison) return { compare: true, a: +comparison.dataset.a, b: +comparison.dataset.b };
  const edge = scene.relations.get(target.closest('.relation'));
  if (edge) {
    if (edge.edges.length > 1) return { zone: edge.from.w ? edge.from.n : edge.to.n, aggregate: true };
    const { a, b } = edge.edges[0];
    return { a, b };
  }
  return {};
}

function selection(scene, box, add) {
  const result = new Set(add ? scene.selected : []);
  for (const [n, { p }] of scene.nodes) if (inside(box, p)) result.add(n);
  for (const { proxy, members } of scene.zones.values()) {
    if (proxy && inside(box, proxy)) for (const n of members) result.add(n);
  }
  return result;
}

function motionOffset(drag, e, scale, snap) {
  let dx = (e.clientX - drag.start.x) / scale, dy = (e.clientY - drag.start.y) / scale;
  const axis = e.shiftKey ? drag.axis ?? (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y') : null;
  // 起手几像素常有偏移，预览先贴轴，方向明确后再锁住。
  if (!e.shiftKey || Math.hypot(dx, dy) * scale >= 8) drag.axis = axis;
  if (axis === 'x') dy = 0;
  if (axis === 'y') dx = 0;
  const { anchor, stationary } = drag.motion;
  let guides = '';
  if (snap && !e.altKey) {
    const x = anchor.x + dx, y = anchor.y + dy;
    const threshold = 6 / scale;
    let vertical, horizontal;
    for (const p of stationary) {
      if (axis !== 'y' && Math.abs(x - p.x) < (vertical ? Math.abs(x - vertical.x) : threshold)) vertical = p;
      if (axis !== 'x' && Math.abs(y - p.y) < (horizontal ? Math.abs(y - horizontal.y) : threshold)) horizontal = p;
    }
    if (vertical) {
      dx = vertical.x - anchor.x;
      guides += `M${vertical.x} ${Math.min(vertical.y, y) - 28}V${Math.max(vertical.y, y) + 28}`;
    }
    if (horizontal) {
      dy = horizontal.y - anchor.y;
      guides += `M${Math.min(horizontal.x, x) - 28} ${horizontal.y}H${Math.max(horizontal.x, x) + 28}`;
    }
  }
  return { dx, dy, guides };
}

function destination(scene, drag, scale) {
  const { ids, hit, motion } = drag;
  const p = scene.all.get(hit.n), prior = scene.owners.get(hit.n);
  let target;
  for (const z of scene.zones.values()) {
    if (z === prior || !inside(z.box, p, 4)) continue;
    if (inside(z.box, motion.anchor, 4) && (!prior || inside(prior.box, p))) continue;
    if (!target || z.box.w * z.box.h < target.box.w * target.box.h) target = z;
  }
  if (target) return { ids, zoneId: target.zone.id };
  // 整区移动和轻微越界都保留归属。多选拖出只在同区成员全部越界时解组。
  if (prior && ids.length < prior.members.length && ids.every(n => scene.owners.get(n) === prior &&
    !inside(prior.box, scene.all.get(n), -14 / scale))) return { ids, zoneId: null };
}

export function mountStage(host, handlers) {
  const svg = draw(host, 'svg', {
    class: 'jf-stage', role: 'group', 'aria-label': '经方关系图。点选方名查看关系；滚轮缩放、空格平移。',
    tabindex: -1, width: '100%', height: '100%',
  });
  const marker = arrowheads(svg);
  const world = draw(svg, 'g', { class: 'world' });
  const overlay = draw(svg, 'g', { 'pointer-events': 'none' });
  const guides = draw(overlay, 'path', { class: 'guides' });
  const box = draw(overlay, 'rect', { class: 'marquee' });
  const thread = draw(overlay, 'path', { class: 'thread', 'marker-end': marker('red') });
  const empty = draw(svg, 'text', { class: 'empty', x: '50%', y: '50%', 'text-anchor': 'middle' }, '当前范围没有方剂');
  const events = new AbortController();
  const listen = (target, event, callback, options) => target.addEventListener(event, callback, { ...options, signal: events.signal });
  let model, scene, drag, lastClick, linkStart, linkTarget, space = false;
  let camera = { x: 0, y: 0, s: 1 }, size, fitRequest = null, frame = 0;
  let pendingEvent, lastRight = 0, hold, wheelEnd, motion, cameraStart;
  const touches = new Map();
  const local = p => {
    const bounds = svg.getBoundingClientRect();
    return { x: p.x - bounds.left, y: p.y - bounds.top };
  };
  const toWorld = p => ({ x: (p.x - camera.x) / camera.s, y: (p.y - camera.y) / camera.s });
  const worldAt = p => toWorld(local(p));
  const dimensions = () => ({ w: svg.clientWidth, h: svg.clientHeight });
  const clampScale = s => Math.min(5, Math.max(.00001, s));
  const upright = () => !!model?.atlas && !model.districts && svg.clientHeight > svg.clientWidth * 1.2;
  const stored = p => scene.portrait ? { x: p.y, y: -p.x } : p;

  function project(next, manual = true, transient = false) {
    if (![next.x, next.y, next.s].every(Number.isFinite) || next.s <= 0) return;
    if (model?.phone && transient) cameraStart ??= { camera, fitRequest };
    else if (cameraStart) {
      clearTimeout(wheelEnd);
      wheelEnd=null;
      motion?.end();
      cameraStart=null;
    }
    if (manual) fitRequest = null;
    const previous = camera.s;
    camera = { x: next.x, y: next.y, s: clampScale(next.s) };
    if (previous !== camera.s) handlers.zoom?.(camera.s);
    if (cameraStart && model.atlas && !model.districts && scene.nodes.size>52) {
      if (motion===undefined) motion=motionLayer(host,svg);
      if (motion) {
        motion.project(scene,model,camera,size??dimensions());
        return;
      }
    }
    const transform = `translate(${camera.x} ${camera.y}) scale(${camera.s})`;
    world.setAttribute('transform', transform);
    overlay.setAttribute('transform', transform);
    const step = 24 * 2 ** (Math.log2(camera.s) % 1);
    svg.style.backgroundSize = `${step}px ${step}px`;
    svg.style.backgroundPosition = `${camera.x % step}px ${camera.y % step}px`;
    if (!cameraStart) scene?.label?.(camera, size ?? dimensions());
  }

  function settle(rollback=false) {
    if (!cameraStart) return;
    if (rollback) fitRequest=cameraStart.fitRequest;
    project(rollback ? cameraStart.camera : camera,false);
  }

  function fit(ids) {
    fitRequest = ids == null ? [] : [...ids];
    if (!scene) return;
    const { w, h } = dimensions();
    if (w < 2 || h < 2) return;
    size = { w, h };
    if (scene.portrait !== upright()) scene = paint(world, model, marker, upright());
    const boxes = [];
    if (fitRequest.length) {
      for (const n of fitRequest) {
        const b = scene.nodes.get(n)?.box ?? scene.owners.get(n)?.fitBox;
        if (b) boxes.push(b);
      }
    }
    if (!boxes.length) {
      for (const d of scene.districts.values()) boxes.push(d.box);
      for (const z of scene.zones.values()) boxes.push(z.fitBox);
      for (const node of scene.nodes.values()) boxes.push(node.box);
    }
    if (!boxes.length) {
      project({ x: w / 2, y: h / 2, s: 1 }, false);
      return;
    }
    const pins=[];
    if(model.labelPins){
      const requested=fitRequest.length?new Set(fitRequest):null;
      for (const [n,node] of scene.nodes) {
        const pin=model.labelPins[`${model.mode??'A'}-${n}`];
        if(!pin||requested&&!requested.has(n))continue;
        const x=node.p.x+pin[0],y=node.p.y+pin[1];
        boxes.push({x,y,w:0,h:0});pins.push({node,x,y});
      }
    }
    function applyFit(cx, cy, s) {
      // 方名和标题按屏幕可读字号排版。始终从原始几何开始，避免多次适应逐次缩放。
      const centred = () => ({ x:w/2-cx*s, y:h/2-cy*s, s });
      const includeZones=!fitRequest.length && model.freeBoard && scene.zones.size;
      if (pins.length || includeZones) {
        for (let pass=0; pass<5; pass++) {
          scene.label?.(centred(), size);
          let ratio = 1;
          for(const {node,x,y} of pins){
            if(!node.label)continue;
            const {rx,ry}=node.label;
            ratio=Math.min(ratio,(w/2-6)/((Math.abs(x-cx)+rx)*s),(h/2-6)/((Math.abs(y-cy)+ry)*s));
          }
          if(includeZones)for (const {box:b} of scene.zones.values()) {
            const rx = Math.max(cx-b.x,b.x+b.w-cx) * s, ry = Math.max(cy-b.y,b.y+b.h-cy) * s;
            ratio = Math.min(ratio, (w/2-6)/rx, (h/2-6)/ry);
          }
          if (ratio >= 1) break;
          s = clampScale(s * ratio * .98);
        }
      }
      project(centred(), false);
    }
    const root = model.atlas && scene.endpoint(model.familyRoot);
    if (root && !fitRequest.length) {
      // 深枝常只在一侧伸出，沿主方两侧取对称的半径，不移动主方以补白。
      const rx = Math.max(...boxes.map(b => Math.abs(b.x + b.w / 2 - root.x) + b.w / 2));
      const ry = Math.max(...boxes.map(b => Math.abs(b.y + b.h / 2 - root.y) + b.h / 2));
      const margin = scene.districts.size?Math.min(14,w*.024):Math.min(52, w * .09, h * .09);
      const s = clampScale(Math.min(1.48, (w / 2 - margin) / rx, (h / 2 - margin) / ry));
      applyFit(root.x, root.y, s);
      return;
    }
    const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
    const width = Math.max(...boxes.map(b => b.x + b.w)) - x, height = Math.max(...boxes.map(b => b.y + b.h)) - y;
    const small = model.atlas && scene.all.size <= 52;
    const margin = scene.districts.size ? Math.min(14,w/36,h/24) : Math.min(small?58:16,w/8,h/8);
    const s = clampScale(Math.min(1.65, (w - margin * 2) / width, (h - margin * 2) / height));
    applyFit(x + width / 2, y + height / 2, s);
  }

  function center(n, minScale=.9) {
    const p = scene?.endpoint(n);
    if (!p) return;
    const { w, h } = dimensions();
    const s = Math.max(minScale, camera.s);
    project({ x: w / 2 - p.x * s, y: h / 2 - p.y * s, s });
  }

  function zoom(factor, origin = { x: svg.clientWidth / 2, y: svg.clientHeight / 2 }, transient = false) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const p = toWorld(origin);
    const s = Math.max(Math.min(camera.s, .06), clampScale(camera.s * factor));
    project({ x: origin.x - p.x * s, y: origin.y - p.y * s, s },true,transient);
  }

  const resize = new ResizeObserver(() => {
    const current = dimensions();
    if (!current.w || !current.h) {
      cancel();
      return;
    }
    if (size && size.w === current.w && size.h === current.h) return;
    if (model?.phone && drag) cancel();
    const previous = size;
    size = current;
    if (fitRequest) fit(fitRequest);
    else if (previous) project({ ...camera, x: camera.x + (current.w - previous.w) / 2, y: camera.y + (current.h - previous.h) / 2 });
  });
  resize.observe(svg);

  function cursor() {
    svg.dataset.tool = space ? 'hand' : model?.tool || 'select';
    if (model?.phone) {
      svg.dataset.touch = model.touchEdit && !model.readOnly ? 'edit' : 'browse';
      svg.setAttribute('aria-label',svg.dataset.touch==='edit'
        ? '经方关系图。拖动圆点移方，拖动外侧方名移字，空白框选，双指移动缩放。'
        : '经方关系图。轻触点读，长按菜单，单指平移，双指缩放。');
    } else delete svg.dataset.touch;
  }

  function render(next, options = {}) {
    const first = !scene;
    const libraryChanged = model?.libraryId !== next.libraryId;
    if (drag || libraryChanged) cancel();
    settle();
    if (libraryChanged) { lastClick = null; lastRight = 0; }
    if (model?.tool !== next.tool || model?.mode !== next.mode || next.readOnly || !next.visible.includes(linkStart)) clearLink();
    const switched = libraryChanged || !!model?.atlas !== !!next.atlas || (next.atlas &&
      (model?.scope !== next.scope || model?.familyRoot !== next.familyRoot ||
        (next.familyLevels instanceof Map && model?.nodes.length !== next.nodes.length)));
    const reuse = !switched && !options.fit && canReuse(model,next);
    model = next;
    if (reuse) {
      const dirty = scene.reselect(model);
      scene.label?.(camera,size??dimensions(),dirty);
      cursor();
      return scene.shown;
    }
    svg.setAttribute('aria-label', model.readOnly
      ? '经方关系图。点选方名查看关系；滚轮缩放、空格平移。'
      : '经方关系图。拖动方名移动，右键拖动连线，双击空白新增方剂。');
    empty.textContent = model.readOnly ? '当前范围没有方剂' : '双击空白处添加方剂';
    svg.classList.toggle('phone', !!model.phone);
    svg.classList.toggle('atlas', !!model.atlas);
    svg.classList.toggle('group-map', !!model.atlas && !!model.familyRoot && !model.districts);
    svg.classList.toggle('framed', !!model.districts);
    svg.classList.toggle('overview', !!model.atlas && model.nodes.length > 52);
    svg.classList.toggle('reading-only', !!model.readOnly);
    scene = paint(world, model, marker, options.fit || first || switched ? upright() : scene.portrait);
    empty.setAttribute('display', scene.visible.size ? 'none' : 'block');
    if (linkStart != null && !scene.nodes.has(linkStart)) clearLink();
    scene.nodes.get(linkStart)?.g.classList.add('linking');
    cursor();
    if (options.fit || first || switched) fit();
    else scene.label?.(camera, size ?? dimensions());
    return scene.shown;
  }

  function markLink(n, on) {
    scene?.nodes.get(n)?.g.classList.toggle('linking', on);
  }

  function clearLink() {
    markLink(linkStart, false);
    markLink(linkTarget, false);
    thread.removeAttribute('d');
    linkStart = linkTarget = null;
  }

  function previewLink(n, pos) {
    const a = scene.points.get(n);
    if (!a) return;
    const el = document.elementFromPoint(pos.x, pos.y);
    const target = el && svg.contains(el) ? subject(scene, el).n : null;
    if (target !== linkTarget) markLink(linkTarget, false);
    linkTarget = target === n ? null : target;
    markLink(n, true);
    markLink(linkTarget, true);
    const b = scene.points.get(linkTarget) ?? { ...worldAt(pos), n: '', r: 0 };
    thread.setAttribute('d', distance(a, b) > a.r + b.r + 6 ? pathFor(a, b, scene.points, true) : '');
  }

  function linkClick(n) {
    const first = linkStart;
    clearLink();
    if (first == null) {
      linkStart = n;
      markLink(n, true);
      handlers.status?.(`从${scene.names.get(n)}连出，点选目标方剂。按 Esc 取消`);
    } else if (first !== n) handlers.link(first, n);
    else handlers.status?.('已取消连线');
  }

  function pick(n, add) {
    const ids = add ? new Set(scene.selected) : new Set();
    if (ids.has(n)) ids.delete(n);
    else ids.add(n);
    const result = [...ids];
    handlers.select(result, ids.has(n) ? n : result.at(-1) ?? null);
  }

  function menu(hit, pos) {
    const { n, a, b, zone } = hit;
    if (hit.compare) return handlers.compare?.(a, b);
    const target = n != null ? { n } : a != null ? { a, b } : zone ? { zone } : {};
    handlers.context({ ...pos, ...target, world: model.districts ? null : stored(worldAt(pos)) });
  }

  function activate(hit, pos, add, double = false) {
    const { n, a, b, zone, district, toggle, aggregate } = hit;
    if (hit.compare) {
      if (!double) handlers.compare?.(a, b);
    } else if(hit.portal&&!add&&!double&&model.tool==='select'){
      handlers.district?.('root:'+n);
    }else if (district) {
      const frame=scene.districts.get(district)?.box;
      if (!double && frame) {
        if(frame.scope) handlers.district?.(frame.scope);
        else {handlers.beforeFit?.();fit(frame.members)}
      }
    } else if (model.readOnly) {
      if (n != null && double) handlers.edit(n);
      else if (n != null && !double) pick(n, add);
      else if (a != null && !double) handlers.edge(a, b);
      else if (!double && !add && scene.selected.size) handlers.select([], null);
    } else if (zone) {
      if (aggregate || toggle) {
        if (!double) handlers.zone(zone, 'toggle');
      } else handlers.zone(zone, double ? 'rename' : 'select');
    } else if (a != null) {
      if (!double) handlers.edge(a, b);
    } else if (n != null) {
      if (model.tool === 'link') linkClick(n);
      else if (double) handlers.edit(n);
      else pick(n, add);
    } else if (model.tool === 'link') clearLink();
    else if (double) handlers.create(model.districts ? null : stored(worldAt(pos)));
    else if (!add && scene.selected.size) handlers.select([], null);
  }

  function tap(d, pos) {
    const { hit, add } = d;
    if (d.button === 2) {
      lastClick = null;
      clearLink();
      menu(hit, pos);
      return;
    }
    if (d.kind === 'pan') return;
    // 单击后外壳可同步替换所有图元，浏览器的 dblclick 目标会退回到根 SVG。
    const key = JSON.stringify(hit), now = performance.now();
    const double = (!model.phone || model.touchEdit) && !add && lastClick?.key === key && now - lastClick.time < 430 && distance(lastClick.pos, pos) < 6;
    lastClick = double || add || hit.toggle || model.tool === 'link' ? null : { key, time: now, pos };
    activate(hit, pos, add, double);
    if (!model.atlas && d.touch && hit.n != null && !double && model.tool === 'select' && camera.s < .6) center(hit.n);
  }

  function pinch() {
    const [a,b]=touches.values();
    const bounds=svg.getBoundingClientRect();
    const center={x:(a.x+b.x)/2-bounds.left,y:(a.y+b.y)/2-bounds.top};
    drag={kind:'pinch',s:camera.s,span:Math.max(1,distance(a,b)),anchor:toWorld(center),bounds};
    if (!model.phone) svg.dataset.drag='pan';
  }

  function startTouch(e) {
    touches.set(e.pointerId, point(e));
    if (touches.size < 2) return false;
    if (touches.size === 2) {
      if (drag?.motion) drag.motion.shift(0, 0, false);
      if (drag?.kind==='label') restoreLabel(drag);
      resetPreview();
      clearLink();
      lastClick=null;
      pinch();
    }
    return true;
  }

  function touchHit(hit, p) {
    if (hit.n!=null || hit.zone || hit.district || camera.s>=1) return hit;
    // Dense overviews often have a 2px dot on a 6px wire. Resolve near misses
    // once on pointerdown rather than adding hundreds of overlapping hit circles.
    let nearest=hit, best=hit.a==null ? 10 : 6;
    for (const [n,{p:q}] of scene.nodes) {
      const d=distance(p,q)*camera.s;
      if (d<best) {nearest={n};best=d}
    }
    return nearest;
  }

  function down(e) {
    if (!scene || e.button > 2 || (drag && e.pointerType !== 'touch')) return;
    if (wheelEnd) settle();
    e.preventDefault();
    svg.focus({ preventScroll: true });
    if (e.isTrusted) svg.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch' && startTouch(e)) return;
    const phone = model.phone && e.button===0;
    const start = point(e), startWorld=worldAt(start), raw=subject(scene,e.target);
    const hit=phone && e.pointerType==='touch' ? touchHit(raw,startWorld) : raw;
    // 小比例时主方印内的文字也可能采用外侧字色。以实际命中点区分移动圆点和移动方名。
    const item=scene.nodes.get(hit.n);
    if (phone && item && (model.touchEdit || distance(startWorld,item.p)<=item.p.r)) hit.portal=false;
    const text = item&&(e.altKey||phone&&model.touchEdit)&&e.button===0&&model.tool==='select'&&handlers.labelPin&&
      distance(startWorld,item.p)>item.p.r&&e.target.closest('text.name');
    const browse=phone && (model.readOnly || !model.touchEdit && model.tool!=='link');
    const pan = browse || e.button === 1 || (e.button === 0 && (space || model.tool === 'hand'));
    let kind;
    if (pan) kind = 'pan';
    else if(text)kind='label';
    else if (hit.district || hit.portal&&model.tool==='select'&&e.button===0&&!modifier(e) || model.readOnly && e.button!==2 && (hit.n != null || hit.zone)) kind = 'click';
    else if (hit.n != null && (e.button === 2 || model.tool === 'link')) kind = 'link';
    else if (e.button === 2 || hit.toggle || hit.aggregate || hit.compare) kind = 'click';
    else if (hit.zone) kind = 'zone';
    else if (hit.n != null) kind = model.districts ? 'click' : 'move';
    else if (phone && model.tool==='link' || !phone && e.pointerType === 'touch' && hit.a == null) kind = 'pan';
    else kind = 'box';
    const add = modifier(e);
    drag = { id: e.pointerId, kind, hit, add, start, button: e.button, camera, startWorld, touch: phone || e.pointerType === 'touch' };
    if (phone) {
      const pressed=drag;
      hold=setTimeout(()=>{
        if (drag!==pressed || pressed.moved) return;
        // Keep capture until pointerup. Releasing it over the new menu would
        // let the same finger activate whichever button appeared under it.
        resetPreview();
        clearLink();
        touches.delete(pressed.id);
        drag=lastClick=null;
        lastRight=performance.now();
        menu(hit,start);
      },500);
    }
    if(kind==='label'){
      const node=scene.nodes.get(hit.n),rect=text.getBoundingClientRect();
      const center=worldAt({x:rect.left+rect.width/2,y:rect.top+rect.height/2});
      drag.label={text,old:text.getAttribute('transform'),x:node.label?.x??center.x-node.p.x,y:node.label?.y??center.y-node.p.y};
    }
  }

  function restoreLabel(d){
    const {text,old}=d.label;
    if(old==null)text.removeAttribute('transform');else text.setAttribute('transform',old);
  }

  function beginDrag(d) {
    clearTimeout(hold);
    d.moved = true;
    lastClick = null;
    // The desktop [data-drag] .world * rule invalidates every SVG child.
    // Pointer capture already keeps touch events on the stage.
    if (!model.phone || d.kind==='link') svg.dataset.drag = d.kind;
    if (d.kind === 'zone') {
      const zone = d.hit.region ? model.regions?.find(z => z.id === d.hit.zone) : scene.zones.get(d.hit.zone)?.zone;
      d.ids = zone?.members.filter(n => scene.all.has(n)) ?? [];
      if (!d.ids.length) { d.kind = 'click'; return; }
      d.motion = startMotion(scene, d.ids, d.hit.region ? undefined : d.hit.zone);
    } else if (d.kind === 'move') {
      const n = d.hit.n;
      d.ids = [n];
      if (scene.selected.has(n)) {
        for (const other of scene.selected) if (other !== n && scene.nodes.has(other)) d.ids.push(other);
      }
      d.motion = startMotion(scene, d.ids);
    } else if (d.kind === 'link') {
      if (d.button === 2) clearLink();
      linkStart ??= d.hit.n;
    }
  }

  function updateMove(d, e) {
    const { dx, dy, guides: path } = motionOffset(d, e, camera.s, model.snap);
    d.dx = dx;
    d.dy = dy;
    d.motion.shift(dx, dy);
    guides.setAttribute('d', path);
    // 整图上的命名区是标注；只有成员编辑器能改变归属。
    if (model.freeBoard || d.kind !== 'move' || !model.showZones) return;
    const drop = destination(scene, d, camera.s);
    if (drop?.zoneId !== d.drop?.zoneId) {
      scene.zones.get(d.drop?.zoneId)?.g.classList.remove('drop');
      scene.zones.get(drop?.zoneId)?.g.classList.add('drop');
    }
    d.drop = drop;
  }

  function advance(e) {
    const d = drag, pos = point(e);
    if (d.kind === 'pinch') {
      const [a, b] = touches.values();
      if (!a || !b) return;
      const center = { x: (a.x + b.x) / 2-d.bounds.left, y: (a.y + b.y) / 2-d.bounds.top };
      const s = clampScale(d.s * distance(a, b) / d.span);
      project({ x: center.x - d.anchor.x * s, y: center.y - d.anchor.y * s, s },true,true);
      return;
    }
    if (!d.moved) {
      if (distance(d.start, pos) < (d.touch ? 6 : 3)) return;
      beginDrag(d);
    }
    if (d.kind === 'pan') {
      project({ ...d.camera, x: d.camera.x + pos.x - d.start.x, y: d.camera.y + pos.y - d.start.y },true,true);
    } else if(d.kind==='label'){
      const dx=(pos.x-d.start.x)/d.camera.s,dy=(pos.y-d.start.y)/d.camera.s;
      const {text,old,x,y}=d.label;
      text.setAttribute('transform',`translate(${dx} ${dy}) ${old||''}`);
      d.pin=[x+dx,y+dy].map(value=>Math.round(value*100)/100);
    } else if (d.kind === 'move' || d.kind === 'zone') updateMove(d, e);
    else if (d.kind === 'box') {
      const rect = rectangle(d.startWorld, worldAt(pos));
      attrs(box, { x: rect.x, y: rect.y, width: rect.w, height: rect.h });
      const chosen = selection(scene, rect, d.add);
      for (const n of d.chosen??[]) if (!chosen.has(n)) scene.nodes.get(n)?.g.classList.remove('preview');
      for (const n of chosen) if (!d.chosen?.has(n)) scene.nodes.get(n)?.g.classList.add('preview');
      d.chosen=chosen;
    } else if (d.kind === 'link') previewLink(linkStart, pos);
  }

  function move(e) {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, point(e));
    if (drag && drag.kind !== 'pinch' && drag.id !== e.pointerId) return;
    if (!drag && linkStart == null) return;
    if (hold && drag?.start && distance(drag.start,point(e))>=6) clearTimeout(hold);
    pendingEvent = e;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      if (drag) advance(pendingEvent);
      else if (linkStart != null) previewLink(linkStart, point(pendingEvent));
    });
  }

  function resetPreview() {
    clearTimeout(hold);
    hold=null;
    cancelAnimationFrame(frame);
    frame = 0;
    delete svg.dataset.drag;
    guides.removeAttribute('d');
    box.removeAttribute('width');
    if (drag?.chosen) for (const n of drag.chosen) scene.nodes.get(n)?.g.classList.remove('preview');
    scene?.zones.get(drag?.drop?.zoneId)?.g.classList.remove('drop');
  }

  function commitMove(d) {
    const coords = {};
    for (const [n, p] of d.motion.original) {
      const { x, y } = stored({ x: p.x + d.dx, y: p.y + d.dy });
      coords[n] = [x, y];
    }
    d.motion.shift(0, 0, false);
    if (!d.dx && !d.dy && !d.drop) return;
    if (model.freeBoard) fitRequest = null;
    if (d.kind === 'move' && !scene.selected.has(d.hit.n)) {
      const chosen = d.add ? [...new Set([...scene.selected, ...d.ids])] : d.ids;
      handlers.select(chosen, d.hit.n);
    }
    handlers.move(coords, d.drop);
  }

  function up(e) {
    const d = drag;
    if (!d) { touches.delete(e.pointerId);return; }
    if (d.kind === 'pinch') {
      if (!touches.has(e.pointerId)) return;
      // Never let a queued two-pointer frame run as a one-pointer pan.
      cancelAnimationFrame(frame);
      frame=0;
      touches.set(e.pointerId,point(e));
      advance(e);
      touches.delete(e.pointerId);
      if (touches.size>=2) pinch();
      else if (model.phone && touches.size===1) {
        const [[id,start]]=touches;
        drag={kind:'pan',id,start,camera,moved:true,touch:true};
      } else {
        resetPreview();
        drag = null;
        settle();
      }
      return;
    }
    touches.delete(e.pointerId);
    if (d.id !== e.pointerId) return;
    if (d.button === 2) lastRight = performance.now();
    advance(e);
    resetPreview();
    drag = null;
    settle();
    if (!d.moved) {
      if (d.touch && d.kind === 'pan' && model.tool !== 'hand') d.kind = 'box';
      tap(d, point(e));
    } else if(d.kind==='label'){
      restoreLabel(d);handlers.labelPin(d.hit.n,d.pin);
    } else if (d.motion) commitMove(d);
    else if (d.kind === 'box') {
      const ids = [...d.chosen];
      handlers.select(ids, ids.at(-1) ?? null);
    } else if (d.kind === 'link') {
      const from = linkStart, to = linkTarget;
      clearLink();
      if (to != null && to !== from) handlers.link(from, to);
      else if(d.button===2&&handlers.linkNew&&svg.contains(document.elementFromPoint(e.clientX,e.clientY))&&!document.elementFromPoint(e.clientX,e.clientY)?.closest('.node,.relation,.comparison,.zone-head,.region-handle,.district-head'))handlers.linkNew(from,stored(worldAt(point(e))));
      else handlers.status?.('未连接。请拖至另一方的圆点或方名');
    }
  }

  function cancel() {
    const d = drag, active = !!d || linkStart != null;
    if (d?.motion) d.motion.shift(0, 0, false);
    if (d?.kind==='label') restoreLabel(d);
    if (cameraStart) settle(!!d);
    else if (d?.kind === 'pan' && d.moved) project(d.camera);
    resetPreview();
    clearLink();
    drag = lastClick = null;
    if (d?.id != null && svg.hasPointerCapture(d.id)) svg.releasePointerCapture(d.id);
    for (const id of touches.keys()) if (svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
    touches.clear();
    space = false;
    cursor();
    return active;
  }

  listen(svg, 'pointerdown', down);
  listen(svg, 'pointermove', move);
  listen(svg, 'pointerup', up);
  // WebView can synthesize a click on a new menu button after releasing
  // capture. Pointerup already handled the tap, including opening the sheet.
  listen(svg, 'touchend', e=>{ if (model?.phone && e.cancelable) e.preventDefault(); }, {passive:false});
  listen(svg, 'pointercancel', cancel);
  listen(svg, 'lostpointercapture', e => { if (drag?.id === e.pointerId || touches.has(e.pointerId)) cancel(); });
  listen(svg, 'contextmenu', e => {
    e.preventDefault();
    if (!scene || drag || (model.phone && e.pointerType==='touch') || (e.isTrusted && lastRight && performance.now() - lastRight < 450)) return;
    menu(subject(scene, e.target), point(e));
  });
  listen(svg, 'auxclick', e => e.preventDefault());
  listen(svg, 'wheel', e => {
    e.preventDefault();
    if (drag || !e.deltaY) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? svg.clientHeight : 1;
    const amount = Math.max(-320, Math.min(320, e.deltaY * unit));
    const transient=model?.phone && linkStart==null;
    zoom(Math.exp(-amount * (e.ctrlKey ? .004 : .0016)), local(point(e)),transient);
    if (transient) {
      clearTimeout(wheelEnd);
      wheelEnd=setTimeout(()=>settle(),100);
    }
    if (linkStart != null) previewLink(linkStart, point(e));
  }, { passive: false });
  listen(svg, 'pointerleave', () => {
    if (!drag) {
      thread.removeAttribute('d');
      markLink(linkTarget, false);
      linkTarget = null;
    }
  });
  for (const type of ['click', 'dblclick']) listen(svg, type, e => {
    if (!scene || e.button !== 0 || (e.isTrusted && (e.detail || type === 'dblclick'))) return;
    activate(subject(scene, e.target), point(e), modifier(e), type === 'dblclick');
  });
  listen(svg, 'keydown', e => {
    if (!scene || e.key !== 'Enter' || e.target === svg || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    activate(subject(scene, e.target), { x: 0, y: 0 }, modifier(e));
  });
  listen(window, 'keydown', e => {
    if (e.defaultPrevented || e.isComposing || !svg.clientWidth || !svg.clientHeight ||
        e.target.closest?.('input, textarea, select, [contenteditable=true], dialog, [role=dialog]')) return;
    if (e.key === '0' && (e.ctrlKey || e.metaKey) && !e.altKey && !drag && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      fit();
    } else if (e.key === 'Escape' && (drag || linkStart != null)) {
      e.preventDefault();
      cancel();
    } else if (e.code === 'Space' && !modifier(e) && !e.altKey && (svg.matches(':hover') || svg.contains(e.target))) {
      e.preventDefault();
      space = true;
      cursor();
    }
  });
  listen(window, 'keyup', e => { if (e.code === 'Space') { space = false; cursor(); } });
  listen(window, 'blur', cancel);
  function destroy() {
    cancel();
    resize.disconnect();
    events.abort();
    motion?.destroy();
    svg.remove();
  }
  return { render, fit, zoom, center, camera: () => ({ ...camera }), setCamera: project, cancel, destroy };
}
