// Décor de la coupe, généré une seule fois par format. Les reliefs sont illustratifs.
export function randomSequence(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export function polygon(ctx, fill, points) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}

export function stroke(ctx, color, width, points) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

export function gradient(ctx, top, bottom, colors) {
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  colors.forEach((c, i) => fill.addColorStop(i / (colors.length - 1), c));
  return fill;
}

function pine(ctx, x, y, height, ink, light) {
  ctx.save();
  ctx.translate(x, y); ctx.scale(height, height);
  ctx.fillStyle = ink; ctx.fillRect(-.012, -.88, .024, .91);
  for (let j = 0; j < 8; j++) {
    const tip = -1 + .103 * j, r = .044 + .016 * j;
    for (const side of [-1, 1]) {
      const end = r * side;
      polygon(ctx, ink, [[0,tip],[end*.47,tip+.105],[end,tip+.19],[end*.64,tip+.17],
        [end*.82,tip+.2],[0,tip+.15]]);
      polygon(ctx, light, [[0,tip],[end*.35,tip+.093],[end*.84,tip+.157],[end*.34,tip+.134],[0,tip+.116]]);
    }
  }
  ctx.restore();
}

export function alpineBackdrop(ctx, w, h, night) {
  const rand = randomSequence(302);
  const sky = night ? ['#142c4d','#517ca2','#f9b594','#f6ddbb'] : ['#508eb9','#98cbe0','#ffebc1','#ffdab0'];
  ctx.fillStyle = gradient(ctx, 0, h*.52, sky); ctx.fillRect(0, 0, w, h);
  const sunX = w*.81, sunY = h*.205;
  const glow = ctx.createRadialGradient(sunX,sunY,5,sunX,sunY,h*.43);
  glow.addColorStop(0,'#fff6d2ee'); glow.addColorStop(.24,'#ffb9797a'); glow.addColorStop(1,'#ffab7500');
  ctx.fillStyle = glow; ctx.fillRect(0,0,w,h);
  ctx.fillStyle = '#fff8db'; ctx.beginPath(); ctx.arc(sunX,sunY,h*.045,0,Math.PI*2); ctx.fill();
  if (night) {
    for (let i=0;i<100;i++) {
      const s=rand()*1.5;
      ctx.fillStyle = 'rgba(255,255,255,' + rand()*.8 + ')';
      ctx.fillRect(rand()*w,rand()*h*.21,s,s);
    }
  }
  for (let i=0;i<24;i++) {
    const x=rand()*w, y=(.11+rand()*.19)*h, d=rand()*.18*w;
    polygon(ctx,'#ffdfc52b',[[x,y],[x+d*.4,y-rand()*3],[x+d,y+1],[x+d*.65,y+2]]);
  }
  const ridge = (peaks, base, face, shadow, lit, snow) => {
    const pts=[];
    for (let j=1;j<peaks.length;j++) {
      const [x0,y0]=peaks[j-1], [x1,y1]=peaks[j];
      const n=Math.max(2,Math.round((x1-x0)*w/2));
      for (let i=0;i<n;i++) {
        const x=(x0+(x1-x0)*i/n)*w;
        pts.push([x,(y0+(y1-y0)*i/n)*h + 2.4*Math.sin(x*.18) + 1.3*Math.sin(x*.43) + rand()*3]);
      }
    }
    ctx.save(); polygon(ctx,base,[...pts,[w,h],[0,h]]); ctx.clip();
    for (let i=0;i<pts.length-3;i+=3) {
      const [x,y]=pts[i], right=pts[i+3][1]>y;
      const dx=(right?1:-1)*h*(.05+rand()*.22), dy=h*(.12+rand()*.18);
      polygon(ctx,right?face:shadow,[[x-5,y],[x+10,y-4],[x+dx*.32,y+dy*.42],[x+dx,y+dy],[x-11,y+dy*.48]]);
      const k=.14+rand()*.63;
      polygon(ctx,right?lit:snow,[[x-5,y-7],[x+10,y-8],[x+dx*k*.25,y+dy*k*.35],
        [x+dx*k,y+dy*k],[x-7+dx*k*.28,y+dy*k*.38]]);
    }
    ctx.restore();
  };
  ridge([[0,.24],[.14,.11],[.31,.27],[.42,.19],[.48,.24],[.61,.12],[.78,.32],[.87,.26],[1,.19]],
    '#8199b6','#a5b4cb','#748eae','#ffe7ca','#d6dbe2');
  ridge([[0,.15],[.19,.33],[.30,.26],[.41,.4],[.54,.21],[.59,.23],[.68,.095],[.705,.16],[.73,.15],
    [.81,.345],[.87,.275],[.93,.32],[1,.22]],'#365776','#6e91b0','#365677','#fff2da','#b4cfe4');
  ctx.fillStyle=gradient(ctx,h*.24,h*.51,['#c0d8eb00','#a1bcdafa']); ctx.fillRect(0,h*.24,w,h*.4);
  for (let k=0;k<3;k++) {
    const yAt=x=>h*(.365+.07*k+.055*Math.sin(x/w*6+k*2)+.025*Math.cos(x/w*12+k));
    const ink=['#607e9a','#365973','#163952'][k];
    const points=[];
    for (let x=0;x<w+5;x+=4) points.push([x,yAt(x)]);
    polygon(ctx,ink,[...points,[w,h],[0,h]]);
    for (let i=0;i<w/3;i++) {
      const x=rand()*w, y=yAt(x)+rand()*8;
      if (k===2) pine(ctx,x,y,8+rand()*44,ink,'#779bb4');
      else polygon(ctx,ink,[[x-4,y],[x,y-6-rand()*26],[x+4,y]]);
    }
  }
  for (let i=0;i<14;i++) pine(ctx,w*(.85+rand()*.16),h*(.63+rand()*.05),h*(.11+rand()*.26),'#133146','#97b4ca');
  ctx.fillStyle=gradient(ctx,h*.42,h*.7,['#9acaf100','#afdafa77']); ctx.fillRect(0,h*.42,w,h*.58);
}

// Repère tangent à la pente, origine à la semelle. Les articulations suivent la flexion.
export function drawSkier(ctx, x, scale, flex, lean) {
  ctx.save(); ctx.translate(x,-1); ctx.scale(scale,scale);
  ctx.lineJoin='round';ctx.lineCap='round';
  ctx.fillStyle='#6189ab64';ctx.beginPath();ctx.ellipse(-13,2,61,3,0,0,Math.PI*2);ctx.fill();
  const hip=[-8-8*flex,-39+13*flex], shoulder=[hip[0]+10+7*lean,hip[1]-27+6*flex];
  const [hx,hy]=hip, [sx,sy]=shoulder;
  for (const side of [-1,1]) {
    const offset=side*6, y=side*1.6;
    stroke(ctx,'#102534',3,[[-47+offset,y],[44+offset,y],[51+offset,y-2],[54+offset,y-5]]);
    stroke(ctx,'#ffb142',1.4,[[-44+offset,y-1],[43+offset,y-1],[50+offset,y-3]]);
    const ankle=[offset,y-8], knee=[10+offset+6*flex,-23+4*flex];
    stroke(ctx,'#102339',12,[hip,knee,ankle]);
    stroke(ctx,side<0?'#284961':'#37556a',6,[[hx,hy-2],knee,ankle]);
    stroke(ctx,'#112032',7,[[offset,y-10],[offset,y-4],[offset+7,y-4]]);
    stroke(ctx,'#ef6952',2,[[offset-3,y-9],[offset+3,y-9]]);
  }
  const arm=(side,coat)=>{
    const hand=[sx+side*22+5,sy+16-flex*4], end=[hand[0]-27-side*11,-2];
    stroke(ctx,'#172a3d',1.7,[hand,end]);
    stroke(ctx,'#132b44',2.4,[[end[0]-3,end[1]-4],[end[0]+3,end[1]-4]]);
    const elbow=[sx+side*10-5,sy+14];
    stroke(ctx,'#182938',10,[[sx-3,sy+2],elbow,hand]);
    stroke(ctx,coat,8,[[sx-3,sy+1],elbow,hand]);
    stroke(ctx,'#162438',7,[hand,[hand[0]+1,hand[1]-1]]);
  };
  arm(-1,'#ad3923');
  stroke(ctx,'#54273b',24,[[hx,hy-4],[sx-2,sy+3]]);
  stroke(ctx,'#f44927',21,[[hx,hy-5],[sx-2,sy+3]]);
  stroke(ctx,'#ff9451',5,[[hx+7,hy-7],[sx+6,sy+3]]);
  stroke(ctx,'#142d42',12,[[hx-11,hy-8],[sx-13,sy+4]]);
  stroke(ctx,'#355873',6,[[hx-13,hy-10],[sx-15,sy+5]]);
  stroke(ctx,'#17243b',3,[[hx-10,hy],[hx+9,hy+2]]);
  arm(1,'#ff6035');
  ctx.translate(sx+4,sy-10);ctx.rotate(-.16);
  ctx.fillStyle='#17293b';ctx.beginPath();ctx.arc(0,0,10,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#f9fcff';ctx.beginPath();ctx.arc(-.5,-1,9.5,Math.PI*.96,Math.PI*2);ctx.fill();
  stroke(ctx,'#081622',4,[[-8,0],[10,0]]);
  stroke(ctx,'#ffc252',5,[[4,0],[10,0]]);
  stroke(ctx,'#fff7bf',1.3,[[5,-1],[9,-1]]);
  ctx.restore();
}
