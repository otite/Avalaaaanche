import { clamp, lerp } from '../core/util.js';
import { grainColor } from '../core/constants.js';
import { sectionGeometry } from './snowProbe.js';
import { setup, chartColors as C } from './charts.js';
import { getLang, t } from './i18n.js';

function line(ctx, color, width, ...points) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

function text(ctx, label, x, y, color, align = 'left', max = 1000) {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y, max);
}

// Pas de graduation en mètres, indépendant de la densité de pixels de l'écran.
function tickStep(target) {
  const pow = 10 ** Math.floor(Math.log10(target));
  return [1, 2, 5, 10].find(n => n * pow >= target) * pow;
}

function title(ctx, w, scene, scale, label) {
  ctx.fillStyle = C.panel2;
  ctx.fillRect(0, 0, w, 36);
  ctx.font = '600 13px "Segoe UI", sans-serif';
  const aspect = scene.slope ? scene.aspect + '  ·  ' + scene.slope + '°' : t('FLAT');
  text(ctx, aspect, 14, 18, C.text);
  if (!scene.thickness) return;
  const length = tickStep(Math.min(42,w*.1) / scale);
  const end = w - 15, start = end - length * scale;
  const distance = Number((length * 100).toPrecision(4)).toLocaleString(getLang());
  line(ctx,C.text,1.4,[start,14],[start,21],[end,21],[end,14]);
  text(ctx,distance+' cm',start-8,18,C.text,'right');
  if (w >= 460 && label) text(ctx,label,w*.45,18,C.text,'center',w*.42);
}

function substrate(ctx, span, d) {
  ctx.fillStyle = C.ground;
  ctx.fillRect(-span,d,span*2,span);
  for (let x = -span; x < span; x += 10) {
    line(ctx,'#ffffff38',1,[x,d],[x-10,d+10]);
  }
  line(ctx,C.axis,1.2,[-span,d],[span,d]);
}

// Pas de texture aléatoire : chaque bord dessiné est une limite du profil.
function stratigraphy(ctx, scene, scale, span, selected) {
  for (const l of scene.layers) {
    const y = l.top * scale, h = (l.bottom - l.top) * scale;
    ctx.fillStyle = grainColor(l.type);
    ctx.fillRect(-span,y,span*2,h+.3);
    if (h >= 1.5) line(ctx,'#16395566',.8,[-span,y],[span,y]);
  }
  const layer = scene.layers[selected];
  if (layer) {
    const y = layer.top * scale, bottom = layer.bottom * scale;
    // Marquer la sélection à l'extérieur, sans teinter la couche sondée.
    for (const z of [y-1,bottom+1]) {
      line(ctx,'#10283a',2,[-span,z],[span,z]);
      line(ctx,'#ffffff',.8,[-span,z],[span,z]);
    }
  }
  line(ctx,'#44748d',1.4,[-span,0],[span,0]);
}

function ruler(ctx, scene, g, released) {
  const u = -g.size * .185 / g.scale;
  const step = tickStep(45 / g.scale);
  const fmt = new Intl.NumberFormat(getLang(), { maximumFractionDigits: 1 });
  const a = g.project(u,0), b = g.project(u,scene.thickness);
  line(ctx,'#ffffffbf',3,a,b);
  line(ctx,'#153248',1.3,a,b);
  ctx.font = '600 12px "Segoe UI", sans-serif';
  const placed = [];
  const drawTick = (d, major, color = '#122c40') => {
    const r = (major ? 7 : 3) / g.scale;
    line(ctx,color,major ? 1.7 : 1,g.project(u-r,d),g.project(u+r,d));
    if (!major) return;
    const label = fmt.format(d*100) + ' cm';
    const width = ctx.measureText(label).width + 10;
    const [x,y] = g.project(u,d);
    ctx.fillStyle = color;
    const right = Math.max(width+3,x-10);
    if (placed.some(p => Math.abs(p.y-y)<21 && right>p.left-3 && right-width<p.right+3)) return;
    placed.push({ left:right-width, right, y });
    ctx.fillRect(right-width,y-9,width,18);
    text(ctx,label,right-5,y,'#ffffff','right');
  };
  // En cas de chevauchement, privilégier la cote de l'interface.
  if (scene.depth>0) drawTick(scene.depth,true,released ? '#aa301c' : '#894900');
  drawTick(0,true);
  drawTick(scene.thickness,true);
  for (let i=1; i*step/5 < scene.thickness; i++) {
    const d = i*step/5;
    drawTick(d,i%5 === 0);
  }
}

function skier(ctx, scene, frame, g, w) {
  // Charge linéique verticale à la profondeur de pénétration utilisée par SK.
  const u = .16*g.size/g.scale;
  const d = scene.skiPenetration;
  const [x,y] = g.project(u,d);
  const top = g.project(u,0);
  const color = '#142e48';
  const half = 13/g.scale;
  ctx.save();
  ctx.setLineDash([3,3]);
  line(ctx,color,1.6,top,[x,y]);
  ctx.restore();
  line(ctx,'#ffffff',6,g.project(u-half,d),g.project(u+half,d));
  line(ctx,color,3,g.project(u-half,d),g.project(u+half,d));
  const tail = Math.max(28,Math.min(top[1]-36,y-58));
  ctx.save();
  ctx.globalAlpha = .4+.6*frame.load;
  line(ctx,'#ffffff',5,[x,tail],[x,y-3]);
  line(ctx,color,2.4,[x,tail],[x,y-3]);
  line(ctx,color,2.4,[x-5,y-12],[x,y-3],[x+5,y-12]);
  ctx.font = '600 13px "Segoe UI", sans-serif';
  const label = scene.skierLoad + ' N/m';
  const width = ctx.measureText(label).width + 14;
  const cx = clamp(x,width/2+6,w-width/2-6);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx-width/2-1,tail-23,width+2,24);
  ctx.fillStyle = color;
  ctx.fillRect(cx-width/2,tail-22,width,22);
  text(ctx,label,cx,tail-11,'white','center');
  ctx.restore();
}

export function prepareSection(canvas, scene) {
  const header = 36;
  canvas.style.height = Math.round(clamp(canvas.clientWidth*.55,346,460))+'px';
  const { ctx,w,h } = setup(canvas);
  const height = h-header, g = sectionGeometry(scene,w,height);
  const span = Math.hypot(w,height)*1.5;
  const seam = (scene.depth ?? 0)*g.scale, crown = g.crown*g.scale;
  const depth = scene.thickness*g.scale;
  const step = tickStep(30/g.scale)*g.scale;
  let current;
  function draw(frame,selected,label) {
    current = frame;
    ctx.save();
    title(ctx,w,scene,g.scale,label);
    ctx.translate(0,header);
    ctx.beginPath(); ctx.rect(0,0,w,height); ctx.clip();
    ctx.fillStyle = C.bg; ctx.fillRect(0,0,w,height);
    for (let x=w/2%step;x<w;x+=step) line(ctx,C.grid,1,[x,0],[x,height]);
    for (let y=height/2%step;y<height;y+=step) line(ctx,C.grid,1,[0,y],[w,y]);
    ctx.save();
    ctx.translate(...g.project(0,0)); ctx.rotate(g.angle);
    substrate(ctx,span,depth);
    if (depth) {
      const released = frame.crack >= 1;
      const slab = scene.event?.kind === 'slab';
      ctx.save();
      if (released) {
        // Coupe locale : translation du bloc selon le déplacement du centre
        // de masse. Hors plaque, seule la zone mobilisée est indiquée.
        const gap = slab ? Math.min(span-crown,frame.travel*g.scale) : span-crown;
        ctx.beginPath();
        ctx.rect(-span,0,2*span,depth);
        ctx.rect(crown,0,gap,seam);
        ctx.clip('evenodd');
      }
      stratigraphy(ctx,scene,g.scale,span,selected);
      ctx.restore();
      if (seam>0 && scene.weak>=0) {
        ctx.save();
        ctx.setLineDash([6,4]);
        line(ctx,'#132738',3.5,[-span,seam],[span,seam]);
        line(ctx,'#ffc252',1.8,[-span,seam],[span,seam]);
        if (released) line(ctx,C.axis,1.2,[crown,0],[span,0]);
        ctx.restore();
        if (frame.crack>0) {
          // L'interface entière est signalée simultanément. La vitesse de
          // propagation d'une fissure n'est pas résolue par ce modèle.
          ctx.save();
          ctx.globalAlpha = frame.crack;
          line(ctx,'#132738',4.5,[crown,seam],[span,seam]);
          line(ctx,'#ff6948',2.5,[crown,seam],[span,seam]);
          if (slab) {
            line(ctx,'#ed5230',2,[crown,0],[crown,seam]);
            const edge = crown+frame.travel*g.scale;
            if (edge>crown && edge<span) line(ctx,'#387898',1.5,[edge,0],[edge,seam]);
          }
          ctx.restore();
        }
      }
    }
    ctx.restore();
    if (depth) {
      ruler(ctx,scene,g,frame.crack>0);
      if (scene.mode === 'skier' && frame.crack < 1) skier(ctx,scene,frame,g,w);
    } else {
      text(ctx,t('emptySlope'),w/2,height*.24,C.text,'center');
    }
    ctx.restore();
  }
  return { draw, layerAt: (x,y) => y<header ? -1 : g.layerAt(x,y-header,current) };
}

// Deux graphiques synchronisés. Les axes du profil sont gradués séparément.
// Aucun front ni volume de neige n'est extrapolé à partir du centre de masse.
export function drawRunout(canvas, scene, frame) {
  const {path,flow} = scene;
  if (!path) return;
  const stacked = flow && canvas.clientWidth < 680;
  canvas.style.height = (stacked ? 350 : 188)+'px';
  const {ctx,w,h} = setup(canvas);
  const height = stacked ? h/2 : h;
  const split = flow && !stacked ? Math.floor(w*.56) : w;
  const end = path.pts.at(-1);
  const origin = path.Lr/2;
  const axes = (left,right,top,title,xMax,yMax,xUnit,yUnit) => {
    const x0 = left+53, x1 = right-27, y0 = top+height-29, y1 = top+40;
    const pos = (x,y) => [lerp(x0,x1,x/xMax),lerp(y0,y1,y/yMax)];
    ctx.font = '600 13px "Segoe UI", sans-serif';
    text(ctx,title,left+10,top+15,C.text,'left',right-left-20);
    ctx.font = '12px "Segoe UI", sans-serif';
    const ticks = x1-x0>320 ? 4 : 2;
    for (let i=0;i<=ticks;i++) {
      const x = lerp(x0,x1,i/ticks);
      line(ctx,C.grid,1,[x,y0],[x,y1]);
      const value = Number((xMax*i/ticks).toFixed(xMax<10 ? 1 : 0));
      text(ctx,value+(i===ticks ? ' '+xUnit : ''),x,y0+15,C.axis,'center');
    }
    for (let i=0;i<=2;i++) {
      const y = lerp(y0,y1,i/2);
      line(ctx,C.grid,1,[x0,y],[x1,y]);
      const value = yMax*i/2;
      text(ctx,(Math.abs(yMax)<10 ? +value.toFixed(1) : Math.round(value))+(i===2 ? ' '+yUnit : ''),x0-6,y,C.axis,'right');
    }
    line(ctx,C.axis,1,[x0,y1],[x0,y0],[x1,y0]);
    return pos;
  };
  const dot = ([x,y]) => {
    ctx.fillStyle = C.hs; ctx.strokeStyle = C.bg; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x,y,5,0,Math.PI*2); ctx.fill(); ctx.stroke();
  };
  const heightLoss = Math.max(1,-end.z);
  const profile = axes(0,split,0,t('slopeProfile'),Math.max(1,end.x),heightLoss,'m','m');
  const point = p => profile(p.x,p.z+heightLoss);
  const along = s => {
    const i = clamp(s/path.ds,0,path.pts.length-1);
    const a=point(path.pts[Math.floor(i)]), b=point(path.pts[Math.ceil(i)]);
    return [lerp(a[0],b[0],i%1),lerp(a[1],b[1],i%1)];
  };
  line(ctx,C.axis,1.8,...path.pts.map(point));
  line(ctx,C.bra,3,point(path.pts[0]),along(path.Lr));
  if (!flow) return;
  const segment = path.pts.filter(p => p.s>origin && p.s<frame.s);
  line(ctx,C.hs,2.4,along(origin),...segment.map(point),along(frame.s));
  dot(along(frame.s));

  const speed = axes(stacked ? 0 : split,w,stacked ? height : 0,t('speedGraph'),
    flow.duration,Math.max(1,Math.ceil(flow.vmax)),'s','m/s');
  const curve = flow.traj.map(p=>speed(p.t,p.v));
  line(ctx,C.axis,1.5,speed(0,0),...curve);
  const cursor = speed(frame.seconds,frame.v);
  const n = flow.traj.findIndex(p=>p.t>=frame.seconds);
  line(ctx,C.hs,2,speed(0,0),...curve.slice(0,n<0 ? curve.length : n),cursor);
  ctx.save(); ctx.setLineDash([3,3]);
  line(ctx,C.hs,1,cursor,speed(frame.seconds,0));
  ctx.restore();
  dot(cursor);
}
