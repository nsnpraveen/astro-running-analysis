// Stand-in for MediaPipe in end-to-end tests: returns a simulated side-view runner (plus a second
// "decoy" person) for each timestamp, so the whole app can be tested without a real video of a person.
// When the app analyses a crop (tap the runner), the test exposes the crop as window.__crop.
const W=1280,H=720,thigh=150,shank=150,L=300,cad=168,step=60/cad,stride=2*step,stance=0.27/stride,ground=640;
function ik(hx,hy,ax,ay){const dx=ax-hx,dy=ay-hy,d=Math.min(Math.hypot(dx,dy),L-0.5);const a=Math.acos((thigh*thigh+d*d-shank*shank)/(2*thigh*d));const k=Math.atan2(dy,dx)-a;return[hx+thigh*Math.cos(k),hy+thigh*Math.sin(k)]}
export const FilesetResolver={forVisionTasks:async()=>({})};
export const PoseLandmarker={createFromOptions:async()=>({detectForVideo(v,ts){
 const tr=ts/1000/8, hx=640, hy=ground-L*1.0+6*Math.cos(2*Math.PI*tr/step);
 const lm=Array.from({length:33},()=>({x:0,y:0,visibility:0.9}));
 const set=(k,x,y,v=0.95)=>lm[k]={x:x/W,y:y/H,visibility:v};
 set(0,hx+50,hy-290);set(11,hx+35,hy-240);set(12,hx+35,hy-240,0.6);set(13,hx+10,hy-150);set(15,hx+70,hy-120);set(14,hx+60,hy-160,.6);set(16,hx+110,hy-200,.6);
 for(const [s,off,vis] of [['L',0,0.95],['R',0.5,0.6]]){const ph=((tr/stride)+off)%1;let ax,ay;
  if(ph<stance){const f=ph/stance;ax=hx+L*0.42-f*L*0.75;ay=ground-25;}else{const f=(ph-stance)/(1-stance);ax=hx-L*0.33+f*L*0.75;ay=ground-25-Math.sin(Math.PI*f)*130;}
  const [kx,ky]=ik(hx,hy,ax,ay);const o=s==='L'?0:1;
  set(23+o,hx,hy,vis);set(25+o,kx,ky,vis);set(27+o,ax,ay,vis);set(29+o,ax-15,ay+22,vis);set(31+o,ax+55,ay+25,vis);}
 const decoy=lm.map(o=>({x:o.x+420/W,y:o.y,visibility:o.visibility*0.6}));
 let out=[lm,decoy];
 if (v instanceof HTMLCanvasElement && window.__crop){const c=window.__crop; out=out.map(L=>L.map(o=>({x:(o.x*W-c.sx)/c.sd,y:(o.y*H-c.sy)/c.sd,visibility:o.visibility})));}
 return {landmarks:out};}})};
