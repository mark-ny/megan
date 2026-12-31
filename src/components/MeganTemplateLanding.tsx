'use client';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import './MeganTemplateLanding.css';
import BrandIcon from './BrandIcon';

type Scene = 'hero' | 'cine' | 'metrics' | 'tech' | 'footer';
const LandingFallback=lazy(()=>import('./MeganLandingFallback'));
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
function Visual({scene, paused, scrub, onScrub, motionRequested=true}: {scene: Scene; paused:boolean; scrub: React.MutableRefObject<number>; onScrub?: React.MutableRefObject<(() => void) | null>; motionRequested?:boolean}) {
  const container = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const poster = useRef<HTMLImageElement>(null);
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
  // An eagerly fetched poster can fail before React hydrates its onError.
  // Check the actual loaded image as well, including when it is remounted.
  useEffect(()=>{
    const image=poster.current;
    if(image?.complete&&!image.naturalWidth)setPosterFailed(true);
  },[loaded]);
  // The hero is a paused pointer-scrub scene, not an autoplaying video.
  // Its matching first-frame poster is the initial visual; warm the decoder
  // only after the user actually interacts (other scenes still autoplay on entry).
  useEffect(()=>{if(active&&motionRequested)setStarted(true)},[active,motionRequested]);
  useEffect(()=>{
    const v=video.current;if(!v)return;
    if(!active||scene==='hero') v.pause();
    else void v.play().catch(()=>{/* an offscreen pause may interrupt play; actual media errors use onError */});
    if(!active||scene!=='hero')return;
    // Coalesce input events into one seek per animation frame. While the
    // decoder is busy, keep the latest pointer target and retry on seeked.
    // A stationary pointer requires neither polling nor new seeks.
    let raf=0;
    const frame=()=>{
      raf=0;
      if(Number.isFinite(v.duration)&&v.duration>0&&!v.seeking){
        const target=Math.min(v.duration-.04,Math.max(0,scrub.current*v.duration/12));
        if(Math.abs(v.currentTime-target)>.025)v.currentTime=target;
      }
    };
    const schedule=()=>{if(!raf)raf=requestAnimationFrame(frame)};
    if(onScrub)onScrub.current=schedule;
    v.addEventListener('loadedmetadata',schedule);
    v.addEventListener('seeked',schedule);
    schedule();
    return()=>{
      if(onScrub?.current===schedule)onScrub.current=null;
      v.removeEventListener('loadedmetadata',schedule);
      v.removeEventListener('seeked',schedule);
      cancelAnimationFrame(raf);
    };
  },[scene,active,loaded,scrub,started,onScrub]);
  return <div ref={container} className="visual" data-scene={scene} data-active={active} aria-hidden="true">
    {posterFailed&&!loaded&&<Suspense fallback={null}><LandingFallback scene={scene} paused={paused} scrub={scrub} visible={visible} active={active}/></Suspense>}
    {!loaded&&!posterFailed&&<img ref={poster} className="vid fallback-poster" alt="" src={`/megan-template/${scene}.jpg`} loading={scene==='hero'?'eager':'lazy'} fetchPriority={scene==='hero'?'high':'low'} decoding="async" onError={()=>setPosterFailed(true)}/>}
    {started&&!failed&&<video ref={video} className="vid source-video" muted playsInline loop={scene!=='hero'} preload="auto" src={scene==='hero'&&mobile?'/megan-template/optimized/v1/hero-mobile.mp4':sources[scene]} style={{opacity:loaded?1:0}} onLoadedData={()=>setLoaded(true)} onError={()=>{setLoaded(false);setFailed(true)}}/>}
  </div>;
}

export default function MeganTemplateLanding(){
  const root=useRef<HTMLDivElement>(null),scrub=useRef(0),onScrub=useRef<(() => void) | null>(null);
  const [deskOpen,setDeskOpen]=useState(false),[mobileOpen,setMobileOpen]=useState(false);
  const [paused,setPaused]=useState(false);
  const [heroRequested,setHeroRequested]=useState(false);
  const heroRequestOnce=useRef(false);
  const requestHero=useCallback(()=>{if(!heroRequestOnce.current){heroRequestOnce.current=true;setHeroRequested(true)}},[]);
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
    const move=(x:number,target:EventTarget|null)=>{
      // Hovering navigation (or scrolling another section) must not start
      // an otherwise unused hero download when leaving the landing page.
      if(!heroRequestOnce.current&&target instanceof Element&&target.closest('#hero')&&!target.closest('a,button'))requestHero();
      if(lastX!==null){
        const next=Math.max(0,Math.min(12,scrub.current+(x-lastX)/window.innerWidth*9.6));
        if(next!==scrub.current){scrub.current=next;onScrub.current?.()}
      }
      lastX=x
    };
    const mouse=(e:MouseEvent)=>move(e.clientX,e.target),touch=(e:TouchEvent)=>{if(e.touches[0])move(e.touches[0].clientX,e.target)},end=()=>{lastX=null};
    window.addEventListener('mousemove',mouse);window.addEventListener('touchmove',touch,{passive:true});window.addEventListener('touchend',end);
    let af=0,cur=0,vel=0,target=0,cineVisible=false,needsMeasure=false,lastFrame=0;
    function progress(){if(!cine)return 0;const r=cine.getBoundingClientRect(),h=window.innerHeight;return Math.min(1,Math.max(0,(h-r.top)/(h+r.height)))}
    function paint(){
      if(ct){
        ct.style.transform=`rotateX(24deg) translateY(${60-180*cur}px) translateZ(15px)`;
        ct.style.opacity=String(Math.min(1,Math.max(0,(cur-.3)/.2)));
      }
    }
    // The same spring constants as the template, but measure geometry only
    // after scrolling/resizing and stop the spring at sub-pixel convergence.
    function frame(now:number){
      af=0;
      if(!cineVisible||document.hidden)return;
      if(needsMeasure){target=progress();needsMeasure=false;}
      // Keep the original spring at 60Hz; advance bounded substeps for
      // frame drops so its real-time settling doesn't depend on refresh rate.
      let elapsed=lastFrame?Math.min(.1,(now-lastFrame)/1000):1/60;
      lastFrame=now;
      while(elapsed>0){
        const step=Math.min(elapsed,1/60);
        const a=(15*(target-cur)-32*vel)/1.8;vel+=a*step;cur+=vel*step;
        elapsed-=step;
      }
      if(Math.abs(target-cur)<.002&&Math.abs(vel)<.002){cur=target;vel=0;lastFrame=0;paint();return;}
      paint();af=requestAnimationFrame(frame);
    }
    const invalidate=()=>{if(cineVisible&&!document.hidden){needsMeasure=true;if(!af)af=requestAnimationFrame(frame)}};
    const animateCine=()=>{
      cancelAnimationFrame(af);af=0;lastFrame=0;
      if(cineVisible&&!document.hidden){cur=target=progress();vel=0;needsMeasure=false;paint();}
    };
    const cineObserver=new IntersectionObserver(([entry])=>{cineVisible=entry.isIntersecting;animateCine()});
    if(cine)cineObserver.observe(cine);
    window.addEventListener('scroll',invalidate,{passive:true});
    window.addEventListener('resize',invalidate,{passive:true});
    document.addEventListener('visibilitychange',animateCine);
    return()=>{timers.forEach(clearTimeout);intervals.forEach(clearInterval);cleanups.forEach(fn=>fn());io.disconnect();cineObserver.disconnect();document.removeEventListener('visibilitychange',animateCine);cancelAnimationFrame(af);window.removeEventListener('scroll',invalidate);window.removeEventListener('resize',invalidate);window.removeEventListener('mousemove',mouse);window.removeEventListener('touchmove',touch);window.removeEventListener('touchend',end)};
  },[paused,requestHero]);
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
      <Link prefetch={false} className="dl desk" href="/workspace" data-t="Workspace" aria-label="Open Workspace"><ArrowUpRight size={17}/><span>Workspace</span></Link>
      <div className={`mnav mob ${mobileOpen?'menu-open':''}`}>
        <div className="grp">{menu(true,mobileOpen,setMobileOpen)}</div>
        <Link prefetch={false} className="dl" href="/workspace" aria-label="Open Workspace"><ArrowUpRight size={14}/><span>Workspace</span></Link>
      </div>
    </nav>
    <main>
      <section id="hero" className="screen">
        <Visual scene="hero" paused={paused} scrub={scrub} onScrub={onScrub} motionRequested={heroRequested}/>
        <div className="dots"/><div className="mark" aria-hidden="true">INTELLIGENCE</div>
        <button className="motion-control" onClick={()=>{if(paused)requestHero();setPaused(p=>!p)}} aria-pressed={paused}>{paused?'Resume motion':'Pause motion'}</button>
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
    <footer><div className="fv"><Visual scene="footer" paused={paused} scrub={scrub}/></div><div className="fr"><div><div className="fb"><BrandIcon/>Megan</div><p className="fp">A flexible workspace for human ideas and AI-powered work. Built for curious minds, independent creators, and people who want to build better.</p></div><p className="cp">© 2026 Megan. All rights reserved. <Link prefetch={false} className="sign-in-link" href="/workspace?signin=1">Sign in</Link> · <Link prefetch={false} className="sign-in-link" href="/privacy">Privacy</Link></p></div></footer>
  </div>;
}
