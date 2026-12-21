// A clipped, overscanned raster only while the camera moves. Keep SVG coordinates,
// hit targets and accessible text intact; a normal pan frame changes one matrix.
const colors = {jade:'#237867',red:'#ae422c',blue:'#476f94',gold:'#a66c2d',ink:'#203c36'};
const paper = '#f8f6ef';

function raster(ctx,scene,model,{x,y,s},w,h,dpr) {
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,w*dpr,h*dpr);
  ctx.setTransform(dpr*s,0,0,dpr*s,dpr*x,dpr*y);
  const left=-x/s, right=(w-x)/s, top=-y/s, bottom=(h-y)/s;
  function outside(x,y,rx,ry=rx) {
    return x+rx<left || x-rx>right || y+ry<top || y-ry>bottom;
  }
  for (const {box:b,zone} of scene.zones.values()) {
    ctx.strokeStyle=colors[zone.color]||colors.jade;
    ctx.globalAlpha=.46;
    ctx.lineWidth=1/s;
    ctx.strokeRect(b.x,b.y,b.w,b.h);
  }
  function wire(edge,compare) {
    const {from:a,to:b}=edge;
    // The ordinary overview curves bend at most 370 * .065 world units.
    const pad=compare ? 100 : 28;
    if (Math.max(a.x,b.x)<left-pad || Math.min(a.x,b.x)>right+pad ||
        Math.max(a.y,b.y)<top-pad || Math.min(a.y,b.y)>bottom+pad) return;
    const path=compare?edge.line:edge.wire;
    const strong=!compare && path.classList.contains('strong');
    const far=!compare && path.classList.contains('far');
    ctx.strokeStyle=compare?'#77608c':colors[edge.tone];
    ctx.globalAlpha=strong?.96:far?.16:compare?.42:.6;
    ctx.lineWidth=compare?1.5/s:strong?2.75:far?1.2:1.6;
    if (typeof Path2D==='function') {
      edge.path ??= new Path2D(path.getAttribute('d'));
      ctx.stroke(edge.path);
    } else {
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
    }
  }
  for (const edge of scene.comparisons) wire(edge,true);
  for (const edge of scene.relations.values()) if (!edge.g.style.display) wire(edge,false);
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.lineJoin='round';
  function circle(p,r,fill,stroke,width) {
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);
    if (fill) {ctx.fillStyle=fill;ctx.fill()}
    if (stroke) {ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
  }
  for (const [n,{p,tone,caption,g}] of scene.nodes) {
    const picked=scene.selected.has(n), ink=picked||p.root?colors.red:p.isolated?'#65837b':colors[tone];
    ctx.globalAlpha=model.focus && !picked && g.classList.contains('dim')?.26:1;
    if (!outside(p.x,p.y,p.r+8)) {
      if (picked) circle(p,p.r+5,null,ink,2/s);
      circle(p,p.r,picked&&!p.hub?ink:paper,ink,2);
      if (!p.isolated || picked) circle(p,p.hub?p.r-4:p.r*.52,picked&&!p.hub?paper:ink);
      if (p.hub && !p.root) circle(p,4.7,paper);
    }
    if (!caption || (model.hideNames && !picked)) continue;
    const label=caption.motion(s);
    if (!label) continue;
    const cx=p.x+label.x,cy=p.y+label.y;
    if (outside(cx,cy,label.rx,label.ry)) continue;
    const {lines,portal}=caption;
    const seal=p.root && !label.x && !label.y && p.r*s>24;
    ctx.font=`${picked||p.hub?700:500} ${label.size*s}px sans-serif`;
    ctx.fillStyle=seal?paper:picked||p.root?colors.red:portal?'#165e50':colors.ink;
    ctx.strokeStyle=paper;
    ctx.lineWidth=3;
    // Draw glyphs at screen size; extremely small fit scales can exceed font limits in world units.
    ctx.save();ctx.translate(cx,cy);ctx.scale(1/s,1/s);
    for (let i=0;i<lines.length;i++) {
      const dy=(i-(lines.length-1)/2)*1.15*label.size*s;
      if (!seal) ctx.strokeText(lines[i],0,dy);
      ctx.fillText(lines[i],0,dy);
    }
    ctx.restore();
  }
  ctx.globalAlpha=1;
}

export function motionLayer(host,svg) {
  const canvas=document.createElement('canvas');
  canvas.className='jf-motion';
  canvas.hidden=true;
  canvas.setAttribute('aria-hidden','true');
  const ctx=canvas.getContext('2d');
  if (!ctx) return null;
  host.append(canvas);
  let base;
  function project(scene,model,camera,view) {
    const w=Math.ceil(view.w*1.6), h=Math.ceil(view.h*1.6);
    const scale=base ? camera.s/base.s : 1;
    let dx=camera.x-(base?.x??0)*scale, dy=camera.y-(base?.y??0)*scale;
    let k=scale;
    if (!base || scale>1.6 || dx>0 || dy>0 || dx+w*scale<view.w || dy+h*scale<view.h) {
      const dpr=Math.min(2,window.devicePixelRatio||1,Math.sqrt(2400000/(w*h)));
      const width=Math.ceil(w*dpr),height=Math.ceil(h*dpr);
      if (canvas.width!==width || canvas.height!==height) {
        canvas.width=width;canvas.height=height;
        canvas.style.width=`${w}px`;canvas.style.height=`${h}px`;
      }
      dx=(view.w-w)/2;dy=(view.h-h)/2;k=1;
      base={x:camera.x-dx,y:camera.y-dy,s:camera.s};
      raster(ctx,scene,model,base,w,h,dpr);
    }
    canvas.style.transform=`translate3d(${dx}px,${dy}px,0) scale(${k})`;
    if (canvas.hidden) {
      canvas.hidden=false;
      svg.classList.add('compositing');
    }
  }
  function end() {
    if (!base) return;
    base=null;
    canvas.hidden=true;
    svg.classList.remove('compositing');
  }
  return {project,end,destroy:()=>canvas.remove()};
}
