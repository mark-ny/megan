'use client';

import {useEffect,useRef} from 'react';
type Scene = 'hero' | 'cine' | 'metrics' | 'tech' | 'footer';
const initialScenes: Record<Scene, number> = {hero: .2, cine: 1.6, metrics: 2.2, tech: 3, footer: 4};

/** Original procedural fallback; load only if the original poster fails. */
export default function MeganLandingFallback({scene, paused, scrub, visible, active}: {
  scene: Scene; paused: boolean; scrub: React.MutableRefObject<number>; visible: boolean; active: boolean;
}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current, context = element?.getContext('2d');
    if (!element || !context || !visible) return;
    let width=0,height=0,animation=0;
    const resize = () => {
      const r=element.getBoundingClientRect(), d=Math.min(window.devicePixelRatio||1,1.5);
      width=element.width=Math.round(r.width*d);height=element.height=Math.round(r.height*d);
      draw(performance.now());
    };
    const project=(x:number,y:number,z:number,t:number)=> {
      const a=t*.13, b=.23+Math.sin(t*.13)*.15;
      const xx=x*Math.cos(a)-z*Math.sin(a), zz=x*Math.sin(a)+z*Math.cos(a);
      const yy=y*Math.cos(b)-zz*Math.sin(b), depth=y*Math.sin(b)+zz*Math.cos(b);
      const p=3.2/(3.2+depth);
      return [width*.5+xx*Math.min(width,height)*.235*p,height*.5+yy*Math.min(width,height)*.235*p,p];
    };
    function draw(now:number) {
      if(!width||!height) return;
      const t=initialScenes[scene]+(paused?0:scene==='hero'?scrub.current:now*.00016);
      context!.fillStyle='#010103';context!.fillRect(0,0,width,height);
      const glow=context!.createRadialGradient(width*.5,height*.46,0,width*.5,height*.5,Math.max(width,height)*.61);
      glow.addColorStop(0,scene==='metrics'?'#17121e':'#21182f');glow.addColorStop(.4,'#070610');glow.addColorStop(1,'#010103');
      context!.fillStyle=glow;context!.fillRect(0,0,width,height);
      const torus=(u:number,v:number)=>{
        const radius=scene==='metrics'?.55:.38;
        const ring=1.05+radius*Math.cos(v);
        const wobble=.085*Math.sin(u*4+v*2+t);
        if(scene==='cine')return project(Math.cos(u)*ring,Math.sin(u)*ring*.9,Math.sin(v)*radius+wobble,t);
        if(scene==='tech')return project(Math.cos(u)*ring*1.24,Math.sin(v)*radius*1.45,Math.sin(u)*ring+wobble,t+.9);
        if(scene==='footer')return project(Math.cos(u)*ring,Math.sin(v)*radius,Math.sin(u)*ring,t+.25);
        return project(Math.cos(u)*ring,Math.sin(u)*ring,Math.sin(v)*radius+wobble,t);
      };
      context!.lineWidth=Math.max(.65,width/1700);
      context!.globalCompositeOperation='screen';
      // Fine filaments converge into a sculpted, dimensional neural ring.
      for(let j=0;j<46;j++){
        const v=j/46*Math.PI*2;
        context!.beginPath();
        for(let i=0;i<=112;i++){
          const [x,y]=torus(i/112*Math.PI*2,v);
          i===0?context!.moveTo(x,y):context!.lineTo(x,y);
        }
        const alpha=.055+.18*Math.pow((Math.sin(v+t)+1)/2,5);
        context!.strokeStyle=`rgba(183,156,228,${alpha})`;context!.stroke();
      }
      for(let j=0;j<74;j++){
        const u=j/74*Math.PI*2;context!.beginPath();
        for(let i=0;i<=24;i++){
          const [x,y]=torus(u,i/24*Math.PI*2);
          i===0?context!.moveTo(x,y):context!.lineTo(x,y);
        }
        context!.strokeStyle=`rgba(136,106,192,${.045+.085*Math.pow((Math.sin(u*3+t)+1)/2,3)})`;context!.stroke();
      }
      for(let i=0;i<380;i++){
        const q=(i*2654435761>>>0)/4294967296;
        const u=q*Math.PI*2+t*.07,v=(i*.61803398875%1)*Math.PI*2;
        const [x,y,p]=torus(u,v);
        const pulse=.25+.75*Math.pow((Math.sin(i*.73+t*3)+1)/2,4);
        context!.fillStyle=`rgba(218,202,250,${pulse*.55})`;
        context!.fillRect(x,y,Math.max(.8,p*1.4),Math.max(.8,p*1.4));
      }
      context!.globalCompositeOperation='source-over';
    }
    function frame(now:number){draw(now);if(active)animation=requestAnimationFrame(frame)}
    const ro=new ResizeObserver(resize);ro.observe(element);resize();if(active)animation=requestAnimationFrame(frame);
    return()=>{cancelAnimationFrame(animation);ro.disconnect()};
  },[scene,paused,scrub,visible,active]);
  return <canvas ref={canvas}/>;
}
