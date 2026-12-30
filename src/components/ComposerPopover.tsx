'use client';
import {useEffect,useLayoutEffect,useRef,type ReactNode,type RefObject} from 'react';
import {X} from 'lucide-react';
/** Nonmodal popover anchored to the composer; Escape restores its trigger, outside clicks don't steal focus. */
export default function ComposerPopover({open,id,label,trigger,onClose,children,keepMounted=false}:{open:boolean;id:string;label:string;trigger:RefObject<HTMLButtonElement|null>;onClose:()=>void;children:ReactNode;keepMounted?:boolean}){
 const panel=useRef<HTMLDivElement>(null),close=useRef(onClose);close.current=onClose;
 // The containing chat pane clips overflow. Compute real room above the anchor
 // (including notices, staged context and the mobile keyboard), not a guessed height.
 useLayoutEffect(()=>{if(!open)return;const box=panel.current,composer=box?.closest('.compact-composer'),layout=box?.closest('.workspace-chat-layout');if(!box||!composer||!layout)return;const measure=()=>{const above=composer.getBoundingClientRect().top-layout.getBoundingClientRect().top-15;box.style.setProperty('--composer-room',Math.max(52,Math.floor(above))+'px');};measure();const observer=new ResizeObserver(measure);observer.observe(composer);observer.observe(layout);window.addEventListener('resize',measure);window.visualViewport?.addEventListener('resize',measure);return()=>{observer.disconnect();window.removeEventListener('resize',measure);window.visualViewport?.removeEventListener('resize',measure);};},[open]);
 useEffect(()=>{if(!open)return;const box=panel.current;if(!box)return;
  const frame=requestAnimationFrame(()=>{box.querySelector<HTMLElement>('[data-popover-close]')?.focus({preventScroll:true});});
  function outside(e:PointerEvent){if(id==='composer-voice-popover'&&e.target instanceof HTMLElement&&e.target.closest('.composer-main-row>textarea'))return;if(!box?.contains(e.target as Node)&&!trigger.current?.contains(e.target as Node))close.current();}
  function escape(e:KeyboardEvent){if(e.key!=='Escape')return;e.preventDefault();e.stopPropagation();close.current();requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));}
  document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape,true);
  return()=>{cancelAnimationFrame(frame);document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true);};
 },[open,trigger,id]);
 if(!open&&!keepMounted)return null;
 return <div ref={panel} id={id} className="composer-popover" role="dialog" aria-label={label} hidden={!open} inert={!open}><header className="composer-popover-header"><strong>{label}</strong><button type="button" className="composer-icon" data-popover-close aria-label={'Close '+label.toLowerCase()} onClick={()=>{onClose();requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));}}><X size={18}/></button></header><div className="composer-popover-content">{children}</div></div>;
}
