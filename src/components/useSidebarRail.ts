'use client';

import {useCallback,useEffect,useState} from 'react';

/** Store only a device-local layout choice. Never persist account/chat data here. */
const KEY='megan:workspace-sidebar:v1';
export function useSidebarRail(){
  const [collapsed,setCollapsed]=useState(false);
  useEffect(()=>{
    try{setCollapsed(window.localStorage.getItem(KEY)==='collapsed')}catch{/* storage disabled */}
    const onStorage=(event:StorageEvent)=>{
      if(event.key===KEY)setCollapsed(event.newValue==='collapsed');
    };
    window.addEventListener('storage',onStorage);
    return()=>window.removeEventListener('storage',onStorage);
  },[]);
  const choose=useCallback((value:boolean)=>{
    setCollapsed(value);
    try{window.localStorage.setItem(KEY,value?'collapsed':'expanded')}catch{/* session preference still works */}
  },[]);
  return {collapsed,choose};
}
