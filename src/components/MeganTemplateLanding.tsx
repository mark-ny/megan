'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import './MeganTemplateLanding.css';
import BrandIcon from './BrandIcon';

type Scene = 'hero' | 'cine' | 'metrics' | 'tech' | 'footer';
const initialScenes: Record<Scene, number> = {hero: .2, cine: 1.6, metrics: 2.2, tech: 3, footer: 4};
// Direct transcodes of the five original, verified silent template clips.
// Same frame count, timing and composition; smaller files served from Megan.
const sources:Record<Scene,string>={
 hero:'/megan-template/optimized/v1/hero.mp4',
 cine:'/megan-template/optimized/v1/cine.mp4',
 metrics:'/megan-template/optimized/v1/metrics.mp4',
 tech:'/megan-template/optimized/v1/tech.mp4',
 footer:'/megan-template/optimized/v1/footer.mp4',
};
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+~|}{[]:;?><';

/** Silent original procedural visualization; not a stock or copied movie. */
function Visual({scene, paused, scrub}: {scene: Scene; paused:boolean; scrub: React.MutableRefObject<number>}) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [loaded,setLoaded]=useState(false);
  const [failed,setFailed]=useState(false);
  const [posterFailed,setPosterFailed]=useState(false);
  const [visible,setVisible]=useState(false);
  const [pageVisible,setPageVisible]=useState(true);
  const [started,setStarted]=useState(false);
  const [mobile,setMobile]=useState(false);
  const active=visible&&pageVisible&&!paused;
  useEffect(()=>{
    const host=container.current;if(!host)return;
    setMobile(window.matchMedia('(max-width: 767px)').matches);
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting&&entry.intersectionRatio>.015),{threshold:[0,.015]});
    observer.observe(host);
    const visibility=()=>setPageVisible(!document.hidden);
    visibility();document.addEventListener('visibilitychange',visibility);
    return()=>{observer.disconnect();document.removeEventListener('visibilitychange',visibility)};
  },[]);
  useEffect(()=>{if(active)setStarted(true)},[active]);
  useEffect(()=>{
    const v=video.current;if(!v)return;
    if(!active||scene==='hero') v.pause();
    else void v.play().catch(()=>{/* an offscreen pause may interrupt play; actual media errors use onError */});
    if(!active||scene!=='hero')return;
    let raf=0;
    const frame=()=>{
      if(Number.isFinite(v.duration)&&v.duration>0&&!v.seeking){
        const target=Math.min(v.duration-.04,Math.max(0,scrub.current*v.duration/12));
        if(Math.abs(v.currentTime-target)>.025)v.currentTime=target;
      }
      raf=requestAnimationFrame(frame);
    };
    raf=requestAnimationFrame(frame);
    return()=>cancelAnimationFrame(raf);
  },[scene,active,loaded,scrub,started]);
  useEffect(() => {
    const element = canvas.current, context = element?.getContext('2d');
    if (!element || !context || loaded || !posterFailed || !visible) return;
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
  },[scene,paused,scrub,loaded,posterFailed,visible,active]);
  return <div ref={container} className="visual" data-scene={scene} data-active={active} aria-hidden="true">
    {posterFailed&&!loaded&&<canvas ref={canvas}/>}
    {!loaded&&!posterFailed&&<img className="vid fallback-poster" alt="" src={`/megan-template/${scene}.jpg`} loading={scene==='hero'?'eager':'lazy'} fetchPriority={scene==='hero'?'high':'low'} decoding="async" onError={()=>setPosterFailed(true)}/>}
    {started&&!failed&&<video ref={video} className="vid source-video" muted playsInline loop={scene!=='hero'} preload="auto" src={scene==='hero'&&mobile?'/megan-template/optimized/v1/hero-mobile.mp4':sources[scene]} style={{opacity:loaded?1:0}} onLoadedData={()=>setLoaded(true)} onError={()=>{setLoaded(false);setFailed(true)}}/>}
  </div>;
}

export default function MeganTemplateLanding(){
  const root=useRef<HTMLDivElement>(null),scrub=useRef(0);
  const [deskOpen,setDeskOpen]=useState(false),[mobileOpen,setMobileOpen]=useState(false);
  const [paused,setPaused]=useState(false);
  useEffect(()=>{
    const query=window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync=()=>setPaused(query.matches);
    sync();query.addEventListener('change',sync);
    return()=>query.removeEventListener('change',sync);
  },[]);
  useEffect(()=>{
    const el=root.current;if(!el)return;
    const timers:Set<ReturnType<typeof setTimeout>>=new Set();
    const intervals:Set<ReturnType<typeof setInterval>>=new Set();
    const cleanups:(()=>void)[]=[];
    const random=()=>alphabet[Math.floor(Math.random()*alphabet.length)];
    const schedule=(fn:()=>void,delay:number)=>{const id=setTimeout(()=>{timers.delete(id);fn()},delay);timers.add(id)};
    const nav=el.querySelector('nav'),hc=el.querySelector('.hero-content'),cine=el.querySelector('#cine'),ct=el.querySelector<HTMLElement>('.cine-t');
    const reveal=()=>{nav?.classList.add('on');hc?.classList.add('on')};
    function scramble(target:HTMLElement,word:string,delay:number){
      schedule(()=>{
        let p=0;
        const iv=setInterval(()=>{
          p+=1.5;const r=Math.floor(p);
          target.dataset.scrambleEffect=Array.from(word,(c,i)=>c===' '?' ':i<r?c:i<r+3?random():' ').join('');
          if(r>=word.length){clearInterval(iv);intervals.delete(iv);delete target.dataset.scrambleEffect;}
        },20);intervals.add(iv)
      },Math.min(180,delay*.15));
      cleanups.push(()=>{delete target.dataset.scrambleEffect;});
    }
    if(paused){reveal();el.querySelectorAll('.rv,.layers').forEach(n=>n.classList.add('in'));return}
    reveal();el.querySelectorAll<HTMLElement>('[data-sc]').forEach(n=>scramble(n,n.textContent||'',Number(n.dataset.sc)));
    el.querySelectorAll<HTMLElement>('[data-t]').forEach(n=>{
      const target=n.querySelector<HTMLElement>('span')||n,word=n.dataset.t||'';
      let iv:ReturnType<typeof setInterval>|undefined;
      const stop=()=>{if(iv){clearInterval(iv);intervals.delete(iv);iv=undefined}target.textContent=word};
      const start=()=>{stop();let f=0;iv=setInterval(()=>{const r=Math.floor(++f/4);target.textContent=Array.from(word,(c,i)=>c===' '?' ':i<r?c:random()).join('');if(r>=word.length)stop()},25);intervals.add(iv)};
      n.addEventListener('mouseenter',start);n.addEventListener('mouseleave',stop);
      cleanups.push(()=>{stop();n.removeEventListener('mouseenter',start);n.removeEventListener('mouseleave',stop)});
    });
    const io=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.25});
    el.querySelectorAll('.rv,.layers').forEach(n=>io.observe(n));
    let lastX:number|null=null;
    const move=(x:number)=>{if(lastX!==null)scrub.current=Math.max(0,Math.min(12,scrub.current+(x-lastX)/window.innerWidth*9.6));lastX=x};
    const mouse=(e:MouseEvent)=>move(e.clientX),touch=(e:TouchEvent)=>{if(e.touches[0])move(e.touches[0].clientX)},end=()=>{lastX=null};
    window.addEventListener('mousemove',mouse);window.addEventListener('touchmove',touch,{passive:true});window.addEventListener('touchend',end);
    let af=0,cur=0,vel=0,cineVisible=false;
    function progress(){if(!cine)return 0;const r=cine.getBoundingClientRect(),h=window.innerHeight;return Math.min(1,Math.max(0,(h-r.top)/(h+r.height)))}
    cur=progress();
    function frame(){const a=(15*(progress()-cur)-32*vel)/1.8;vel+=a/60;cur+=vel/60;if(ct){ct.style.transform=`rotateX(24deg) translateY(${60-180*cur}px) translateZ(15px)`;ct.style.opacity=String(Math.min(1,Math.max(0,(cur-.3)/.2)))}af=cineVisible&&!document.hidden?requestAnimationFrame(frame):0}
    const animateCine=()=>{if(cineVisible&&!document.hidden&&!af){cur=progress();af=requestAnimationFrame(frame)}else if((!cineVisible||document.hidden)&&af){cancelAnimationFrame(af);af=0}};
    const cineObserver=new IntersectionObserver(([entry])=>{cineVisible=entry.isIntersecting;animateCine()});
    if(cine)cineObserver.observe(cine);
    document.addEventListener('visibilitychange',animateCine);
    return()=>{timers.forEach(clearTimeout);intervals.forEach(clearInterval);cleanups.forEach(fn=>fn());io.disconnect();cineObserver.disconnect();document.removeEventListener('visibilitychange',animateCine);cancelAnimationFrame(af);window.removeEventListener('mousemove',mouse);window.removeEventListener('touchmove',touch);window.removeEventListener('touchend',end)};
  },[paused]);
  const jump=(id:string,close:()=>void)=>{root.current?.querySelector(id)?.scrollIntoView({behavior:paused?'auto':'smooth'});close()};
  const menu=(mobile:boolean,open:boolean,setOpen:(v:boolean)=>void)=> <>
    <a className={`pill logo-pill ${mobile&&open?'hide':''}`} style={!mobile&&open?{display:undefined}:undefined} href="#hero" aria-label="Megan home"><BrandIcon/>Megan</a>
    <div className={`pill menu-pill ${open?'open':''}`}>
      <button type="button" className="burger" aria-label={open?'Close menu':'Open menu'} aria-expanded={open} onClick={()=>setOpen(!open)}><span className="bars"><i/><i/><i/></span></button>
      <div className="links" aria-hidden={!open}><button type="button" tabIndex={open?0:-1} onClick={()=>jump('#cine',()=>setOpen(false))} data-t="About">About</button><button type="button" tabIndex={open?0:-1} onClick={()=>jump('#metrics',()=>setOpen(false))} data-t="Capabilities">Capabilities</button></div>
    </div>
  </>;
  return <div className="megan-template" ref={root} data-motion={paused?'paused':'active'}>
    <nav className="on" aria-label="Main navigation">
      <div className="grp desk" style={{display:'flex',flex:'none'}}>{menu(false,deskOpen,setDeskOpen)}</div>
      <a className="dl desk" href="/workspace" data-t="Workspace" aria-label="Open Workspace"><ArrowUpRight size={17}/><span>Workspace</span></a>
      <div className={`mnav mob ${mobileOpen?'menu-open':''}`}>
        <div className="grp">{menu(true,mobileOpen,setMobileOpen)}</div>
        <a className="dl" href="/workspace" aria-label="Open Workspace"><ArrowUpRight size={14}/><span>Workspace</span></a>
      </div>
    </nav>
    <main>
      <section id="hero" className="screen">
        <Visual scene="hero" paused={paused} scrub={scrub}/>
        <div className="dots"/><div className="mark" aria-hidden="true">INTELLIGENCE</div>
        <button className="motion-control" onClick={()=>setPaused(p=>!p)} aria-pressed={paused}>{paused?'Resume motion':'Pause motion'}</button>
        <div className="hero-content on"><div className="spacer"/><div className="bottom">
          <div className="col"><h1 className="big"><span className="scramble" data-sc="200">Think</span><br/><span className="scramble" data-sc="500">And Build</span></h1>
          <p className="hero-p">Built at the intersection of human curiosity and artificial intelligence. Megan brings conversations, model choices, knowledge, and creative workflows into a single adaptable workspace.</p></div>
          <h1 className="big r"><span className="scramble" data-sc="700">One</span><br/><span className="scramble" data-sc="1000">Workspace</span></h1>
        </div></div>
      </section>
      <section id="cine" className="screen">
        <Visual scene="cine" paused={paused} scrub={scrub}/><div className="topfade"/>
        <div className="persp"><p className="cine-t">An AI workspace built for the way you think. Megan brings your ideas, connected models, and knowledge into one place. Explore questions, compare approaches, create with reusable skills, and turn conversations into structured work.</p></div>
      </section>
      <section id="metrics">
        <Visual scene="metrics" paused={paused} scrub={scrub}/>
        <div className="wrap6"><p className="sub rv" style={{transitionDuration:'1.2s'}}>Workspace Capabilities</p>
          <div className="grid3">
            <div className="rv"><div className="val">3</div><div className="lab">Connected AI providers</div></div>
            <div className="rv" style={{transitionDelay:'.15s'}}><div className="val">1</div><div className="lab">Unified workspace</div></div>
            <div className="rv" style={{transitionDelay:'.3s'}}><div className="val">BYOK</div><div className="lab">Bring your own API keys</div></div>
          </div>
        </div>
      </section>
      <section id="tech" className="screen">
        <Visual scene="tech" paused={paused} scrub={scrub}/>
        <div className="top4"><h2 className="h2 rv" style={{transitionDuration:'1s'}}>Adaptive<br/>Intelligence</h2>
          <p className="tp rv" style={{transitionDuration:'1s',transitionDelay:'.2s'}}>Choose a model for the task, compare its response, and organize instructions and knowledge around how you work.</p></div>
        <div className="spacer"/>
        <div className="grid4">
          {[
            ['Model Choice','Choose OpenRouter or Google AI Studio chat and reasoning models, or connect Cloudflare for image generation.'],
            ['Knowledge','Bring reference materials and reusable instructions into your work.'],
            ['Agents & Skills','Organize specialized agents and discover reusable Macro Skills.'],
            ['Compare & Create','Compare responses, generate images or launch video jobs with explicit cost controls.']
          ].map(([title,copy],i)=><div className="rv" key={title} style={{transitionDelay:`${i*.1}s`}}><h3>{title}</h3><p>{copy}</p></div>)}
        </div>
      </section>
      <section id="arch">
        <div className="arch-in"><div className="rv" style={{transitionDuration:'1s'}}><p className="sub">Architecture</p><h2 className="h3">Three layers. One workflow.</h2><p className="ad">Bring your prompts, instructions, and references into the workspace. Choose the AI model to process your request. Work with the response, compare options, and continue refining your ideas.</p></div>
          <div className="layers"><div className="card"><span>Layer 1</span><b>Input</b></div><div className="card"><span>Layer 2</span><b>Process</b></div><div className="card"><span>Layer 3</span><b>Workspace</b></div></div>
        </div>
      </section>
    </main>
    <footer><div className="fv"><Visual scene="footer" paused={paused} scrub={scrub}/></div><div className="fr"><div><div className="fb"><BrandIcon/>Megan</div><p className="fp">A flexible workspace for human ideas and AI-powered work. Built for curious minds, independent creators, and people who want to build better.</p></div><p className="cp">© 2026 Megan. All rights reserved. <a className="sign-in-link" href="/workspace?signin=1">Sign in</a> · <a className="sign-in-link" href="/privacy">Privacy</a></p></div></footer>
  </div>;
}
