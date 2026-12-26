import {useEffect, useRef} from 'react';

// A twisted ribbon of strands and a few stars behind the home page. Drawn here, so no image, video or library is loaded.
const STRANDS=44, STEPS=170, LEVELS=7, FRAME=1000/30, REACH=190;
const MARKED=new Map([[5,0],[20,1],[37,2]]);
const colors={
  dark:{line:'196,208,232',marked:['178,160,255','104,186,255','112,232,196'],strength:.5,star:'214,228,255',stars:1},
  light:{line:'62,84,128',marked:['112,86,214','26,112,214','8,140,112'],strength:.4,star:'52,92,170',stars:.45},
};
// The same scattered places on every visit.
const scatter=(n:number)=>{const v=Math.sin(n*127.1)*43758.5453;return v-Math.floor(v);};
const STARS=Array.from({length:96},(_,i)=>({x:scatter(i+1),y:scatter(i+201),size:.5+scatter(i+401)*.9,pace:.5+scatter(i+601)*1.3,start:scatter(i+801)*7,glint:i%8===0}));
type Pointer={x:number;y:number;force:number};

function draw(ctx:CanvasRenderingContext2D,w:number,h:number,time:number,dark:boolean,pointer:Pointer){
  const {line,marked,strength,star,stars}=colors[dark?'dark':'light'];
  const at=(strand:number,s:number)=>{
    const turn=s*8.8+strand*2.3+time*.17, swell=.66+.34*Math.sin(s*Math.PI*2.1+.4+Math.sin(time*.09)*.3);
    const reach=h*.4*swell;
    let x=w*(s*1.16-.08)+reach*.5*Math.cos(turn+.7), y=h*.47+h*.07*Math.sin(s*5+time*.11)+reach*Math.sin(turn);
    // Strands facing away are fainter, and both ends fade out.
    let light=(.16+.84*(Math.cos(turn)+1)/2)*Math.min(1,s*5,(1-s)*5);
    // Near the pointer the strands part and light up.
    const dx=x-pointer.x, dy=y-pointer.y, far=Math.hypot(dx,dy);
    if(pointer.force>.01&&far<REACH){
      const near=(1-far/REACH)**2*pointer.force;
      x+=dx/(far+20)*near*46;y+=dy/(far+20)*near*46;light=Math.min(1,light+near*.7);
    }
    return {x,y,light};
  };
  ctx.clearRect(0,0,w,h);
  for(const s of STARS){
    const x=(s.x*w+time*s.pace*1.6)%w, y=s.y*h, shine=(.5+.5*Math.sin(time*s.pace+s.start))**3;
    ctx.fillStyle='rgba('+star+','+(.12+.75*shine)*stars+')';
    ctx.beginPath();ctx.arc(x,y,s.size,0,7);ctx.fill();
    if(!s.glint||shine<.25)continue;
    const arm=9*shine;
    ctx.strokeStyle='rgba('+star+','+.7*shine*stars+')';ctx.lineWidth=.8;
    ctx.beginPath();ctx.moveTo(x-arm,y);ctx.lineTo(x+arm,y);ctx.moveTo(x,y-arm);ctx.lineTo(x,y+arm);ctx.stroke();
  }
  const plain=Array.from({length:LEVELS},()=>new Path2D());
  const bright=marked.map(()=>Array.from({length:LEVELS},()=>new Path2D()));
  for(let i=0;i<STRANDS;i++){
    const levels=MARKED.has(i)?bright[MARKED.get(i)!]:plain;
    let from=at(i/(STRANDS-1),0);
    for(let n=1;n<=STEPS;n++){
      const to=at(i/(STRANDS-1),n/STEPS);
      const path=levels[Math.min(LEVELS-1,Math.floor(to.light*LEVELS))];
      path.moveTo(from.x,from.y);path.lineTo(to.x,to.y);
      from=to;
    }
  }
  const stroke=(paths:Path2D[],color:string,width:number,most:number)=>paths.forEach((path,n)=>{
    ctx.lineWidth=width;ctx.strokeStyle='rgba('+color+','+most*(n+.5)/LEVELS+')';ctx.stroke(path);
  });
  stroke(plain,line,1,strength);
  bright.forEach((paths,n)=>stroke(paths,marked[n],1.7,.95));
  // One light runs along each marked strand and drags a tail.
  ctx.lineCap='round';
  for(const [strand,n] of MARKED){
    const head=.04+.92*((time*.045+n*.37)%1), u=strand/(STRANDS-1), p=at(u,head);
    const shown=.35+.65*p.light, ends=Math.min(1,(head-.04)*12,(.96-head)*12);
    let from=at(u,Math.max(0,head-.13));
    for(let k=1;k<=26;k++){
      const to=at(u,Math.max(0,head-.13*(1-k/26)));
      ctx.strokeStyle='rgba('+marked[n]+','+(k/26)**2*shown*ends+')';ctx.lineWidth=1+2.4*k/26;
      ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();
      from=to;
    }
    const size=dark?40:28, glow=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,size);
    glow.addColorStop(0,'rgba('+marked[n]+','+.75*shown*ends+')');glow.addColorStop(1,'rgba('+marked[n]+',0)');
    ctx.fillStyle=glow;ctx.fillRect(p.x-size,p.y-size,size*2,size*2);
    ctx.fillStyle=dark?'rgba(255,255,255,'+shown*ends+')':'rgba('+marked[n]+','+shown*ends+')';
    ctx.beginPath();ctx.arc(p.x,p.y,2.8,0,7);ctx.fill();
  }
  ctx.lineCap='butt';
}

export function Backdrop({active,dark}:{active:boolean;dark:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const el=canvas.current, ctx=el?.getContext('2d');
    // Nothing runs while a tool is open.
    if(!active||!el||!ctx)return;
    const still=matchMedia('(prefers-reduced-motion:reduce)');
    const pointer={x:0,y:0,force:0}, goal={x:0,y:0,force:0};
    let id=0,last=0;
    const paint=()=>draw(ctx,el.clientWidth,el.clientHeight,still.matches?20:20+performance.now()/1000,dark,pointer);
    const size=()=>{
      const scale=Math.min(2,devicePixelRatio);
      el.width=Math.round(el.clientWidth*scale);el.height=Math.round(el.clientHeight*scale);
      ctx.setTransform(scale,0,0,scale,0,0);
      paint();
    };
    const step=(now:number)=>{
      id=requestAnimationFrame(step);
      if(now-last<FRAME-2)return;
      last=now;
      pointer.x+=(goal.x-pointer.x)*.22;pointer.y+=(goal.y-pointer.y)*.22;pointer.force+=(goal.force-pointer.force)*.12;
      paint();
    };
    const start=()=>{cancelAnimationFrame(id);if(still.matches){pointer.force=0;paint();}else id=requestAnimationFrame(step);};
    const move=(e:PointerEvent)=>{
      const box=el.getBoundingClientRect();
      goal.x=e.clientX-box.left;goal.y=e.clientY-box.top;goal.force=goal.y<box.height?1:0;
      if(pointer.force<.02){pointer.x=goal.x;pointer.y=goal.y;}
    };
    const leave=()=>{goal.force=0;};
    const watch=new ResizeObserver(size);
    watch.observe(el);start();
    still.addEventListener('change',start);
    window.addEventListener('pointermove',move,{passive:true});
    document.documentElement.addEventListener('pointerleave',leave);
    return ()=>{
      cancelAnimationFrame(id);watch.disconnect();still.removeEventListener('change',start);
      window.removeEventListener('pointermove',move);document.documentElement.removeEventListener('pointerleave',leave);
    };
  },[active,dark]);
  return <canvas ref={canvas} className="bp-ribbon" aria-hidden="true"/>;
}
