'use client';
import {useCallback,useEffect,type RefObject} from 'react';
/** Measure native text wrapping; keep single-line input compact and cap growth. */
export function useComposerLayout(ref:RefObject<HTMLTextAreaElement|null>,value:string,visible:boolean){
 const measure=useCallback(()=>{const el=ref.current;if(!el||!visible||!el.getClientRects().length)return;el.style.height='0px';const full=el.scrollHeight;el.style.height=Math.max(44,Math.min(full,144))+'px';el.style.overflowY=full>144?'auto':'hidden';},[ref,visible]);
 useEffect(()=>{measure();},[measure,value]);
 useEffect(()=>{if(!visible)return;const el=ref.current;if(!el)return;let width=el.getBoundingClientRect().width;const resize=()=>{const next=el.getBoundingClientRect().width;if(Math.abs(next-width)>0.5){width=next;measure();}};const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(resize):null;observer?.observe(el);window.addEventListener('resize',resize);return()=>{observer?.disconnect();window.removeEventListener('resize',resize);};},[measure,ref,visible]);
 // Mobile soft keyboards often resize the visual rather than layout viewport.
 // Fit the existing shell to that viewport without scrolling the page or forcing input focus.
 useEffect(()=>{const viewport=window.visualViewport;if(!viewport)return;const mq=window.matchMedia('(max-width:760px)');let frame=0;function update(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(mq.matches&&viewport&&Math.abs(viewport.scale-1)<0.01&&viewport.height<window.innerHeight-80)document.documentElement.style.setProperty('--megan-visible-height',Math.floor(viewport.height)+'px');else document.documentElement.style.removeProperty('--megan-visible-height');});}update();viewport.addEventListener('resize',update);viewport.addEventListener('scroll',update);window.addEventListener('resize',update);return()=>{cancelAnimationFrame(frame);viewport.removeEventListener('resize',update);viewport.removeEventListener('scroll',update);window.removeEventListener('resize',update);document.documentElement.style.removeProperty('--megan-visible-height');};},[]);
}
