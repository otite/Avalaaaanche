import { clamp, lerp, rad } from '../core/util.js';
import { setup, chartColors as C } from './charts.js';
import { alpineBackdrop, drawSkier, gradient, polygon, randomSequence, stroke } from './alpine.js';

const ice = {
  PP: '#eefaff', DF: '#c4e6f4', RG: '#97c2dd', FC: '#84ced8', DH: '#6295bf',
  SH: '#d8b8ec', MF: '#9ab9de', IF: '#3c90b7', MFcr: '#7b8fb5', RGwp: '#acc6e6',
};
export const grainColor = layer => ice[layer.grain] ?? '#bedbec';
const progress = x => clamp(x, 0, 1);
const smooth = x => progress(x) ** 2 * (3 - 2 * progress(x));

function texture(ctx, scene, width, scale) {
  const rand = randomSequence(733);
  for (const [j, l] of scene.layers.entries()) {
    const y = l.top * scale, h = (l.bottom - l.top) * scale;
    ctx.fillStyle = grainColor(l); ctx.fillRect(0,y,width,h+.6);
    ctx.fillStyle = 'rgba(27,65,112,' + clamp((l.rho-80)/1250 + (j%2)*.07,0,.4) + ')';
    ctx.fillRect(0,y,width,h);
    if (h > 1.4) {
      ctx.fillStyle = '#294f744d'; ctx.fillRect(0,y,width,.8);
      ctx.fillStyle = '#ffffff6b'; ctx.fillRect(0,y+.8,width,.65);
    }
    if (h < 2) continue;
    for (let k=0;k<width*h/30;k++) {
      const x = rand()*width, z = y+rand()*(h-2), size = .55+rand()*1.25;
      ctx.fillStyle = rand()>.45 ? '#ffffff7d' : '#1f46652e';
      if (l.grain === 'MFcr' || l.grain === 'IF') ctx.fillRect(x,z,size*6,.7);
      else if (['DH','SH','FC'].includes(l.grain)) {
        stroke(ctx,ctx.fillStyle,.8,[[x-size,z],[x,z+size],[x+size,z]]);
      } else ctx.fillRect(x,z,size,size*.8);
    }
  }
  const d = scene.thickness * scale;
  ctx.fillStyle = gradient(ctx,0,d,['#ffffff3d','#3983ae00','#14457350']);
  ctx.fillRect(0,0,width,d);
  ctx.fillStyle = '#faffff'; ctx.fillRect(0,0,width,Math.min(d,3));
}

function bedrock(ctx, w, h, start) {
  const rand = randomSequence(388);
  ctx.fillStyle = gradient(ctx,start,start+h*.3,['#455165','#19293b','#0c1926']);
  ctx.fillRect(-10,start,w+30,h);
  for (let x=-50;x<w;x+=15) {
    const r = 24+rand()*42;
    polygon(ctx,rand()>.5?'#16253666':'#7b869833',[[x,start],[x+r*.75,start],
      [x+r*.3,start+r*.26],[x-8,start+r*.77],[x-7,start+r*.34]]);
  }
  stroke(ctx,'#273b50',2,[[0,start],[w,start]]);
}

function canvasLayer(width, height, paint) {
  const cv=document.createElement('canvas'), dpr=window.devicePixelRatio || 1;
  cv.width=Math.ceil(width*dpr); cv.height=Math.ceil(height*dpr);
  const ctx=cv.getContext('2d'); ctx.scale(dpr,dpr); paint(ctx);
  return cv;
}

// Conserver un seul paysage en mémoire pendant la navigation heure par heure.
let landscape;
function mountains(w, h, dark) {
  const key = [w, h, dark, window.devicePixelRatio].join('/');
  if (landscape?.key !== key) {
    landscape = { key, canvas: canvasLayer(w,h,c => alpineBackdrop(c,w,h,dark)) };
  }
  return landscape.canvas;
}

// Coupe agrandie dans un repère incliné. Seul l'angle dessiné est comprimé pour
// cadrer la scène. Les limites des couches suivent leurs profondeurs relatives.
export function prepareSection(canvas, scene) {
  const w = canvas.clientWidth || 800;
  const h = Math.round(clamp(w*.54,335,452));
  canvas.style.height = h+'px';
  const { ctx } = setup(canvas);
  const tilt = Math.atan(Math.min(.42*h/w,Math.tan(rad(scene.slope))));
  const cos=Math.cos(tilt), sin=Math.sin(tilt), origin=h*.255;
  const breadth = w/cos+h*sin+24;
  const depth = scene.thickness ? h*cos*clamp(.24+scene.thickness*.115,.24,.335) : 0;
  const scale = depth / (scene.thickness || 1);
  const seam = clamp((scene.depth ?? 0)*scale,0,depth);
  const lip = w*.265/cos, shoulder = w*.43/cos;
  const dark=document.documentElement.dataset.theme==='dark';
  const backdrop = canvasLayer(w,h,c => {
    c.drawImage(mountains(w,h,dark),0,0,w,h);
    c.translate(0,origin); c.rotate(tilt);
    bedrock(c,breadth,h,depth);
  });
  const pack = depth && canvasLayer(breadth,depth,c => texture(c,scene,breadth,scale));
  let detached = false;
  const layerAt = (x,y) => {
    if (!scale) return -1;
    if (detached && x*cos + (y-origin)*sin >= lip && (y-origin)*cos-x*sin < seam) return -1;
    const d = ((y-origin)*cos-x*sin)/scale;
    return scene.layers.findIndex(l=>d>=l.top && d<l.bottom);
  };
  const length = w / cos;
  const skierScale = Math.min(h/360,w/365);
  function draw(frame, highlight, label, depthLabel) {
    ctx.drawImage(backdrop,0,0,w,h);
    if (!depth) return;
    ctx.save(); ctx.translate(0,origin); ctx.rotate(tilt);
    ctx.drawImage(pack,0,0,breadth,depth);
    if (highlight >= 0 && scene.layers[highlight]) {
      const l = scene.layers[highlight];
      ctx.fillStyle = '#fff6aa8a';
      ctx.fillRect(0,l.top*scale,breadth,Math.max(1.6,(l.bottom-l.top)*scale));
    }
    const slab = scene.event?.kind === 'slab';
    const broke = frame.crack >= 1 && seam > 0;
    detached = broke;
    const slip = frame.travel * length / 18;
    if (broke) {
      // Dégager l'espace au-dessus du lit de glissement et déplacer uniquement
      // les couches situées au-dessus de l'interface, en conservant leur texture.
      ctx.save();
      ctx.beginPath(); ctx.rect(lip,-2,breadth,seam+2); ctx.clip();
      ctx.rotate(-tilt); ctx.translate(0,-origin); ctx.drawImage(backdrop,0,0,w,h);
      ctx.restore();
      if (slab) {
        const pieces=10, size=(breadth-lip)/pieces;
        const crumble = smooth(frame.travel/6);
        for (let k=0;k<pieces;k++) {
          const x=lip+size*k, move=slip*(1+.018*k);
          if (x+move>breadth+size) break;
          ctx.save();
          ctx.translate(x+move+size/2,seam);
          ctx.rotate(Math.sin(5.2*k)*crumble*.12);
          ctx.scale(1,1-crumble*.15*(.6+.4*Math.cos(k*11)));
          ctx.translate(-x-size/2,-seam);
          ctx.beginPath(); ctx.rect(x,0,size+.6,seam); ctx.clip();
          ctx.drawImage(pack,0,0,breadth,depth);
          ctx.restore();
        }
        stroke(ctx,'#fcffff',2.2,[[lip,0],[lip,seam]]);
      } else {
        // Neige humide ou sans cohésion : la masse s'étale sans blocs rigides.
        const wet = scene.event.kind === 'wet';
        const spread = smooth(frame.travel/4);
        const edge = lip + slip * .72;
        const crest = [];
        for (let x=edge; x<=breadth+6; x+=6) {
          const ripple = .09*Math.sin(x*.12-slip*.17) + .05*Math.sin(x*.32-slip*.36);
          const height = smooth((x-edge)/60) * ((wet ? .65 : .82) + ripple);
          crest.push([x, seam*spread*(1-height)]);
        }
        if (crest.length) {
          polygon(ctx,gradient(ctx,0,seam,wet ? ['#dff1f7','#6a99b6'] : ['#fff','#b7d7ed']),
            [[edge,seam], ...crest, [breadth,seam]]);
          stroke(ctx,'#f3fcff',2,crest);
        }
      }
      stroke(ctx,'#fcffff',2.2,[[lip,seam],[breadth,seam]]);
      if (frame.travel>0 && frame.travel<24) {
        const rand=randomSequence(42);
        const wet=scene.event.kind==='wet';
        ctx.save();ctx.globalAlpha=smooth(frame.travel/2)*(1-smooth((frame.travel-13)/11));
        for (let i=0;i<195;i++) {
          const x=lip+slip*(.63+rand()*.63)+length*rand()*.78;
          const y=seam-(.4+rand()*.8)*seam-rand()*Math.min(1,frame.travel/5)*h*(wet ? .05 : .18);
          const r=rand()**3*(wet?6:23)+.7;
          if (r > 6) {
            const mist=ctx.createRadialGradient(x,y,0,x,y,r);
            mist.addColorStop(0,'#edf9ff88'); mist.addColorStop(1,'#edf9ff00');
            ctx.fillStyle=mist;
          } else ctx.fillStyle='#f0fcffbb';
          ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
        }
        ctx.restore();
      }
    }
    if (scene.weak >= 0 && seam>0) {
      const warm=scene.triggered && frame.crack>0;
      ctx.save(); ctx.setLineDash([6,5]);
      stroke(ctx,warm?'#a52c23':'#7b441d',2,[[0,seam],[breadth,seam]]);
      ctx.restore();
      if (warm) {
        const a = slab ? Math.max(lip,shoulder-frame.crack*length*.7) : lip;
        const b = slab ? Math.min(breadth,shoulder+frame.crack*length*.9) : lerp(lip,breadth,frame.crack);
        ctx.save(); ctx.shadowColor='#ff6938';ctx.shadowBlur=8;
        stroke(ctx,'#fa562d',3.3,[[a,seam],[b,seam]]);
        if (slab && frame.crack>.55) {
          const sy=seam*(1-progress((frame.crack-.55)/.45));
          stroke(ctx,'#fff6b0',2.4,[[lip,seam],[lip-3,seam*.85+sy*.15],[lip,sy]]);
        }
        ctx.restore();
      }
      bracket(ctx,scene,frame,w,tilt,seam,depth,depthLabel);
    }
    if (scene.mode==='skier' || (scene.mode==='inspect' && !scene.natural && scene.slope)) {
      const load=scene.mode==='inspect'?0:frame.load;
      const ride=scene.mode==='inspect'?0:progress(frame.time/2.4);
      const x=scene.mode==='inspect'?shoulder:shoulder-length*.21*(1-load)+
        (scene.triggered ? slip : ride*ride*length*.43);
      if (x<length+90) {
        const flex=scene.mode === 'inspect' ? .12 : Math.exp(-((frame.time-1.08)**2)/.085);
        const radius=Math.min(seam || depth,depth);
        if (flex>.2 && scene.mode==='skier') {
          ctx.save();ctx.globalAlpha=flex*.55;
          polygon(ctx,'#ffc55480',[[x-15,0],[x+15,0],[x+radius*.85,radius],[x-radius*.85,radius]]);
          ctx.restore();
        }
        drawSkier(ctx,x,skierScale,flex,.4+flex*.6);
      }
    }
    ctx.restore();
    const active = scene.layers[highlight];
    if (active && label && w >= 280) {
      // Garder le repère sur la partie immobile, même après le décrochement.
      const d = (active.top + active.bottom) * scale / 2;
      const x = lip * .88 * cos - d * sin, y = origin + lip * .88 * sin + d * cos;
      ctx.save();
      const cap = Math.min(345, w - 42);
      if (w >= 570) {
        const line = [[x,y],[x,h-62],[26,h-62],[26,h-49]];
        stroke(ctx,'#10283abd',3,line);
        stroke(ctx,'#ffd685',1.25,line);
        ctx.beginPath(); ctx.arc(x,y,4,0,Math.PI*2);
        ctx.fillStyle='#ffd685'; ctx.fill(); ctx.strokeStyle='#182a3a'; ctx.stroke();
      }
      ctx.textAlign='left'; ctx.textBaseline='middle';
      ctx.font='bold 14px "Segoe UI",sans-serif';
      ctx.fillStyle='#ffd685'; ctx.fillText(active.grain,20,h-35);
      ctx.fillStyle='#f1f8ff'; ctx.fillText(label,20,h-16,cap);
      ctx.restore();
    }
  }
  return { draw, layerAt };
}

function bracket(ctx,scene,frame,w,tilt,seam,depth,label) {
  const x = w*.13+depth*Math.sin(tilt)*.62;
  const color = scene.triggered && frame.crack ? '#ff7755' : '#ffd685';
  ctx.save();
  const pts=[[x,0],[x,seam]];
  stroke(ctx,'#1a354c',3.5,pts); stroke(ctx,color,1.5,pts);
  for (const y of [0,seam]) stroke(ctx,'#163049',2.6,[[x-6,y],[x+6,y]]);
  ctx.translate(x,seam/2);ctx.rotate(-tilt);
  ctx.font='bold 14px "Segoe UI",sans-serif';
  const wide=ctx.measureText(label).width+18;
  const room = x*Math.cos(tilt) - seam/2*Math.sin(tilt);
  const beside = room >= wide + 16;
  const center = beside ? -wide/2-9 : Math.max(0, wide/2+6-room);
  const y = beside ? 0 : seam/2+24;
  ctx.fillStyle='#10283a';ctx.beginPath();ctx.roundRect(center-wide/2,y-14,wide,28,6);ctx.fill();
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(label,center,y);
  ctx.restore();
}

// Vue du couloir complet, distincte du grossissement de la coupe.
export function drawRunout(canvas, scene, frame, labels) {
  const {ctx,w,h}=setup(canvas), path=scene.path;
  if (!path) return;
  const {pts,ds}=path, end=pts.at(-1), pad=20;
  const at=s=>{
    const index=clamp(s/ds,0,pts.length-1), a=pts[Math.floor(index)], b=pts[Math.ceil(index)];
    const f=index%1;
    return [pad+(w-2*pad)*lerp(a.x,b.x,f)/Math.max(1,end.x),
      26+(h-59)*lerp(a.z,b.z,f)/Math.min(-1,end.z)];
  };
  const ground=pts.map(p=>at(p.s));
  polygon(ctx,gradient(ctx,24,h,[C.hs+'45',C.hs+'08']),[...ground,[w-pad,h-14],[pad,h-14]]);
  stroke(ctx,C.axis,1.5,ground);
  const start=at(path.Lr);
  stroke(ctx,C.bra,3,[ground[0],start]);
  ctx.fillStyle=C.text; ctx.textAlign='left';ctx.fillText(labels.start,pad,14);
  ctx.textAlign='right';ctx.fillText(Math.round(end.s)+' m',w-pad,h-2);
  if (!scene.flow) return;
  const [x,y]=at(frame.s), stop=at(scene.flow.runout);
  ctx.save();ctx.setLineDash([4,4]);
  stroke(ctx,C.bra,1.1,[ground[0],stop]);
  ctx.restore();
  ctx.fillStyle=C.bra;ctx.textAlign='right';
  ctx.fillText(labels.end+' · '+Math.round(scene.flow.runout)+' m',w-pad,33);
  ctx.fillText('α '+scene.flow.alpha.toFixed(1)+'°',w-pad,50);
  stroke(ctx,C.bra,2,[[stop[0],stop[1]-8],[stop[0],stop[1]+8]]);
  const tail=Math.max(0,frame.s-path.Lr*(.5+frame.v/70));
  const front=frame.s+path.Lr*.5;
  const trail=Array.from({length:32},(_,i)=>at(lerp(tail,front,i/31)));
  ctx.lineCap='round';
  stroke(ctx,C.hs+'66',12,trail);stroke(ctx,C.hs,5,trail);
  ctx.fillStyle=C.cursor;ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
}
