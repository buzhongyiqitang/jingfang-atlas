// 视觉避让、标签拾取和点拾取共用同一个屏幕格网。单位始终为 CSS px。
export function screenGrid(width, height) {
  const size = 32, cols = Math.ceil(width / size) + 4, cells = [];
  const key = (x, y) => (y + 2) * cols + x + 2;
  function query(x, y, w, h, add) {
    const x1 = Math.floor((x + w) / size), y1 = Math.floor((y + h) / size);
    for (let j = Math.floor((y - h) / size); j <= y1; j++) {
      for (let i = Math.floor((x - w) / size); i <= x1; i++) {
        const index = key(i, j);
        if (add) (cells[index] ??= []).push(add);
        else if (cells[index]) {
          for (const b of cells[index]) if (Math.abs(x - b.x) < w + b.w && Math.abs(y - b.y) < h + b.h) return true;
        }
      }
    }
    return false;
  }
  function add(x, y, w, h, point, label = false) {
    query(x, y, w, h, { x, y, w, h, point, label });
  }
  function pick(x, y, reach) {
    let best, score = Infinity;
    const i = Math.floor(x / size), j = Math.floor(y / size);
    for (let row = j - 1; row <= j + 1; row++) {
      for (let col = i - 1; col <= i + 1; col++) {
        const batch = cells[key(col, row)];
        if (!batch) continue;
        for (const b of batch) {
          if (!b.point) continue;
          const dx = x - b.x, dy = y - b.y;
          if (b.label) {
            if (Math.abs(dx) <= b.w && Math.abs(dy) <= b.h) return b.point.n;
          } else {
            const d = dx * dx + dy * dy;
            if (d <= Math.max(reach, b.w) ** 2 && d <= score) { best = b.point.n; score = d; }
          }
        }
      }
    }
    return best;
  }
  function place(point, textWidth, textHeight, priority) {
    const w = textWidth / 2 + 4, h = textHeight / 2 + 3;
    const { screenX: x, screenY: y, dot } = point;
    const sign = x > width / 2 ? 1 : -1;
    const dx = dot + w + 5, dy = dot + h + 5;
    const options = [[0, -dy], [0, dy], [dx * sign, 0], [-dx * sign, 0],
      [w * sign * .72, -dy], [w * sign * .72, dy], [-w * sign * .72, -dy], [-w * sign * .72, dy]];
    if (priority) {
      for (let i = 1; i <= 5; i++) {
        const offset = dy + 12 * i;
        options.push([0, -offset], [0, offset], [dx * sign, -offset], [dx * sign, offset], [-dx * sign, -offset], [-dx * sign, offset]);
      }
    }
    for (const [u, v] of options) {
      const cx = Math.max(4 + w, Math.min(width - 4 - w, x + u)), cy = y + v;
      if (cx + w > width || cy - h < 3 || cy + h > height - 3 || query(cx, cy, w, h)) continue;
      add(cx, cy, w, h, point, true);
      return { x: cx, y: cy, w, h };
    }
    if (priority) {
      // 密集区从当前方往外寻找最近的留白。直接退到屏幕边缘会把名字放进无关侧区。
      for(let r=30;r<Math.min(440,Math.hypot(width,height));r+=10){
        for(let i=0;i<24;i++){
          const a=i*Math.PI/12, cx=x+r*Math.sin(a), cy=y-r*Math.cos(a);
          if(cx-w<5||cx+w>width-5||cy-h<4||cy+h>height-4||query(cx,cy,w,h))continue;
          add(cx,cy,w,h,point,true);return {x:cx,y:cy,w,h};
        }
      }
      for (let step = 1; step * 16 < height; step++) {
        for (const sign of [-1, 1]) {
          const cy = y + sign * step * 16;
          for (const cx of [w + 10, width - w - 10]) {
            if (cy - h < 3 || cy + h > height - 3 || query(cx, cy, w, h)) continue;
            add(cx, cy, w, h, point, true);
            return { x: cx, y: cy, w, h };
          }
        }
      }
    }
    return null;
  }
  return { add, pick, place };
}
