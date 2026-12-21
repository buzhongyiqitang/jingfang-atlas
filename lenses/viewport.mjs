// 不同平台会在按下或松开时触发 contextmenu。等右键松开再决定是否是一次点选。
export function bindContext(surface, context, pick) {
  if (!context) return;
  let press, lastUp = -Infinity;
  function show(e, hit) {
    if (hit) context({ x: e.clientX, y: e.clientY, ...hit });
  }
  surface.addEventListener('pointerdown', e => {
    if (e.button !== 2) { press = null; return; }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, hit: pick(e) };
    surface.setPointerCapture(e.pointerId);
  });
  const moved = e => Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 5;
  surface.addEventListener('pointermove', e => {
    if (press?.id === e.pointerId && moved(e)) press.hit = null;
  });
  surface.addEventListener('pointerup', e => {
    if (press?.id !== e.pointerId) return;
    lastUp = performance.now();
    const hit = !moved(e) && press.hit;
    press = null;
    show(e, hit);
  });
  for (const event of ['pointercancel', 'lostpointercapture']) surface.addEventListener(event, () => { press = null; });
  surface.addEventListener('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();
    if (press || (e.isTrusted && e.button === 2 && performance.now() - lastUp < 450)) return;
    show(e, pick(e));
  });
}

export function mountViewport(surface, world, meter, activate) {
  let x = 0, y = 0, scale = 1, fitted = 1, width = 0, height = 0;
  let scene, pending = false, auto = true;
  let enabled = true;
  let lastNode;
  const pointers = new Map();
  const targets = '[data-id],[data-expand],[data-chain-edge]';
  const events = new AbortController();
  const on = (type, fn, options) => surface.addEventListener(type, fn, { ...options, signal: events.signal });

  function sync() {
    world.setAttribute('transform', `translate(${x} ${y}) scale(${scale})`);
    // Keep generation counts and collapse controls in reach while following a long branch.
    scene?.head?.setAttribute('transform', `translate(0 ${Math.max(0, -y / scale)})`);
    meter.textContent = `${Math.max(1, Math.round(scale * 100))}%`;
  }

  function center(point) {
    x = width / 2 - point.x * scale;
    y = height / 2 - point.y * scale;
    sync();
  }

  function measure(w, h) {
    width = w;
    height = h;
    fitted = Math.max(0.001, Math.min((w - 24) / scene.w, (h - 20) / scene.h, 1.72));
  }

  function resize(reset = false, readable = false, explicitFit = false) {
    if (!scene || !enabled) return;
    const w = surface.clientWidth, h = surface.clientHeight;
    if (!w || !h) { pending = true; return; }
    if (pending) { reset = true; readable = true; pending = false; }
    const oldWidth = width, oldHeight = height;
    measure(w, h);
    if (reset || auto) {
      auto = !explicitFit;
      if (readable && !explicitFit && (w < 640 || scene.head) && scene.center && fitted < .8) {
        scale = .84;
        const middle = w >= scene.w * scale ? scene.w / 2 : scene.center.x;
        center({ x: middle, y: scene.center.y - (scene.head ? 50 : 0) });
      } else {
        scale = fitted;
        center({ x: scene.x + scene.w / 2, y: scene.y + scene.h / 2 });
      }
    } else {
      x += (width - oldWidth) / 2;
      y += (height - oldHeight) / 2;
      sync();
    }
  }

  function zoom(factor, px = width / 2, py = height / 2) {
    if (!scene || !Number.isFinite(factor) || factor <= 0) return;
    const z = Math.min(4, Math.max(Math.min(1, fitted * .68), scale * factor));
    auto = false;
    x = px - (px - x) * z / scale;
    y = py - (py - y) * z / scale;
    scale = z;
    sync();
  }

  function reveal(point) {
    if (!point || !width || !height) return;
    const sx = x + point.x * scale, sy = y + point.y * scale;
    if (sx < 28 || sx > width - 28 || sy < 28 || sy > height - 28) center(point);
  }

  function fit() { resize(true, false, true); }

  function place(bounds, reset, moved) {
    scene = bounds;
    resize(reset, true);
    if (moved && !reset && !auto) reveal(scene.center);
  }

  function actualSize() {
    if (!scene) return;
    zoom(1 / scale);
    if (scene.center) center(scene.center);
  }

  const observer = new ResizeObserver(() => {
    if (width !== surface.clientWidth || height !== surface.clientHeight || pending) resize(false, true);
  });
  observer.observe(surface);

  on('wheel', e => {
    if (!enabled) return;
    e.preventDefault();
    const rect = surface.getBoundingClientRect();
    const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1;
    zoom(Math.exp(-e.deltaY * units * .0015), e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });
  on('pointerdown', e => {
    if (!enabled) return;
    if (e.button > 1 || pointers.size >= 2) return;
    if (e.button === 1) e.preventDefault();
    const hit = e.target.closest(targets);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, hit, moved: e.button === 1 });
    if (pointers.size === 2) for (const p of pointers.values()) p.moved = true;
    surface.setPointerCapture(e.pointerId);
  });
  on('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (!p.moved && Math.hypot(dx, dy) < 5) return;
    p.moved = true;
    auto = false;
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(v => v !== p);
      const old = Math.hypot(other.x - p.x, other.y - p.y);
      const dist = Math.hypot(other.x - e.clientX, other.y - e.clientY);
      const rect = surface.getBoundingClientRect();
      if (old > 2 && dist > 2) zoom(dist / old, (p.x + other.x) / 2 - rect.left, (p.y + other.y) / 2 - rect.top);
    }
    x += dx / pointers.size;
    y += dy / pointers.size;
    p.x = e.clientX;
    p.y = e.clientY;
    sync();
  });
  on('pointerup', e => {
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    lastNode = p && !p.moved ? p.hit : null;
    if (p && !p.moved && (!p.hit || world.contains(p.hit))) activate(p.hit);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) on(type, e => pointers.delete(e.pointerId));
  on('click', e => { if (enabled && !e.detail) activate(e.target.closest(targets)); });
  on('dblclick', e => {
    // 指针捕获会把双击送给画布，保留松开时确认过的命中，不把拖动算作双击。
    const node = e.target.closest('[data-generation]') ?? lastNode;
    if (enabled && node?.hasAttribute('data-generation') && world.contains(node)) activate(node, true);
  });
  on('keydown', e => {
    if (!enabled) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches(targets)) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) activate(e.target);
    }
  });
  on('focusin', e => {
    if (!e.target.matches(targets)) return;
    if (pointers.size && e.target.hasAttribute('data-generation')) return;
    const box = e.target.getBoundingClientRect(), s = surface.getBoundingClientRect();
    if (box.left < s.left || box.top < s.top || box.right > s.right || box.bottom > s.bottom) {
      auto = false;
      x += (s.left + s.right - box.left - box.right) / 2;
      y += (s.top + s.bottom - box.top - box.bottom) / 2;
      sync();
    }
  });
  return {
    place, zoom, actualSize, fit,
    keepCamera() {
      // 方笺展开后仅同步可视尺寸，避免 ResizeObserver 将点读当成窗口缩放。
      const w = surface.clientWidth, h = surface.clientHeight;
      if (scene && w && h && (w !== width || h !== height)) measure(w, h);
    },
    reset() {
      pointers.clear();
      scene = null;
      auto = pending = true;
      x = y = 0;
      scale = fitted = 1;
      sync();
    },
    enabled(value) { enabled = value; if (!value) pointers.clear(); },
    snapshot: () => ({ x, y, scale, fitted, auto }),
    destroy() {
      observer.disconnect();
      events.abort();
      pointers.clear();
      scene = null;
    },
  };
}
