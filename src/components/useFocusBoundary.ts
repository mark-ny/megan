'use client';
import {useEffect,useRef,useState,type RefObject} from 'react';

export function useMobileDrawer() {
  const [mobile,setMobile]=useState(false);
  useEffect(()=>{
    const mq=window.matchMedia('(max-width: 760px)');
    const update=()=>setMobile(mq.matches);
    update();mq.addEventListener('change',update);
    return()=>mq.removeEventListener('change',update);
  },[]);
  return mobile;
}

const focusables='a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]';
const isVisible=(element:HTMLElement)=>element.getClientRects().length>0&&getComputedStyle(element).visibility==='visible'&&!element.closest('[inert]');
type Options={root:RefObject<HTMLElement|null>;active:boolean;close:()=>void;restore?:()=>HTMLElement|null;initial?:string;dialogWithin?:boolean};

/** Accessible keyboard boundary for the existing overlay, without altering
 * its visual design. Inert siblings are supplied by the shell. */
export function useFocusBoundary({root,active,close,restore,initial,dialogWithin}:Options){
  const closeRef=useRef(close),restoreRef=useRef(restore);
  closeRef.current=close;restoreRef.current=restore;
  useEffect(()=>{
    if(!active||!root.current)return;
    const host=root.current;
    const previous=restoreRef.current?.()??(document.activeElement instanceof HTMLElement?document.activeElement:null);
    const surface=()=>dialogWithin?(host.querySelector<HTMLElement>('[role="dialog"]')??host):host;
    const list=()=>[...surface().querySelectorAll<HTMLElement>(focusables)].filter(el=>el.tabIndex>=0&&isVisible(el));
    const focusStart=()=>{
      const box=surface();
      const preferred=initial?box.querySelector<HTMLElement>(initial):null;
      const next=preferred&&isVisible(preferred)&&preferred.tabIndex>=0?preferred:list()[0]??box;
      if(next===box&&!box.hasAttribute('tabindex'))box.tabIndex=-1;
      next.focus({preventScroll:true});
    };
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeRef.current();return;}
      if(event.key!=='Tab')return;
      const items=list(),first=items[0],last=items.at(-1),focused=document.activeElement;
      if(!first){event.preventDefault();focusStart();return;}
      if(!items.includes(focused as HTMLElement)){
        event.preventDefault();(event.shiftKey?last!:first).focus({preventScroll:true});return;
      }
      if((event.shiftKey&&focused===first)||(!event.shiftKey&&focused===last)){
        event.preventDefault();(event.shiftKey?last!:first).focus({preventScroll:true});
      }
    };
    const onFocus=(event:FocusEvent)=>{if(!surface().contains(event.target as Node))focusStart();};
    document.addEventListener('keydown',onKey,true);
    document.addEventListener('focusin',onFocus,true);
    // Account modal is lazy-loaded; focus moves from the loading holder to
    // the actual dialog as soon as it is mounted.
    const observer=dialogWithin?new MutationObserver(()=>{if(!surface().contains(document.activeElement))focusStart();}):null;
    observer?.observe(host,{childList:true,subtree:true});
    const frame=requestAnimationFrame(focusStart);
    return()=>{
      cancelAnimationFrame(frame);observer?.disconnect();
      document.removeEventListener('keydown',onKey,true);document.removeEventListener('focusin',onFocus,true);
      requestAnimationFrame(()=>{
        const openDialog=document.querySelector('[role="dialog"][aria-modal="true"]');
        if(openDialog&&!openDialog.contains(previous))return;
        if(previous?.isConnected&&isVisible(previous))previous.focus({preventScroll:true});
      });
    };
  },[active,root,initial,dialogWithin]);
}
