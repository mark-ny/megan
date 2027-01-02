import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import ManualProjectLibrary from '../src/app/video/ManualProjectLibrary';
import {createProject,type Project} from '../src/lib/manual-editor/timeline';
import type {LocalAsset} from '../src/lib/manual-editor/media';
import {getLocalRecovery,listLocalProjects,loadLocalProject,saveLocalRecovery} from '../src/lib/manual-editor/storage';
function fixture(name:string,value=7):{project:Project;assets:LocalAsset[]}{
 const blob=new Blob([Uint8Array.of(value,2,3,4)],{type:'video/webm'}),id='fixture-source';
 return {project:{...createProject(name),clips:[{id:'fixture-cut',assetId:id,inMs:0,outMs:1000,speed:1,volume:1}]},assets:[{meta:{id,name:'fixture.webm',durationMs:1000,width:320,height:180,mime:'video/webm',size:blob.size},blob,url:'blob:fixture-local'}]};
}
function Harness({scope,name,startGallery}:{scope:string;name:string;startGallery:boolean}){
 const [state,setState]=useState(()=>startGallery?{project:createProject(),assets:[] as LocalAsset[]}:fixture(name)),[gallery,setGallery]=useState(startGallery),[busy,setBusy]=useState(false),[auto,setAuto]=useState(false);
 return <><p id="scope">{scope}</p><p id="auto">{auto?'automatic recovery in progress':'automatic recovery idle'}</p><ManualProjectLibrary accountId={scope} project={state.project} assets={state.assets} disabled={busy} active={!gallery} gallery={gallery} onRestore={s=>{setState({project:s.project,assets:s.assets.map(a=>({...a,url:'blob:fixture-local'}))});setGallery(false)}} onNew={()=>{setState(fixture(name));setGallery(false)}} onClose={()=>{setGallery(true);setState({project:createProject(),assets:[]})}} onBusy={setBusy} onAutoBusy={setAuto}/></>;
}
const root=createRoot(document.getElementById('fixture')!);
const nativeDigest=crypto.subtle.digest.bind(crypto.subtle);
type Gate={started:boolean;promise:Promise<void>;release:()=>void};
let gate:Gate|null=null;
Object.defineProperty(crypto.subtle,'digest',{configurable:true,value:async (...args:Parameters<SubtleCrypto['digest']>)=>{
 const current=gate;if(current&&!current.started){current.started=true;await current.promise}
 return nativeDigest(...args);
}});
const api={
 mount(scope:string,name:string,gallery=false){root.render(<Harness key={scope} scope={scope} name={name} startGallery={gallery}/>)},
 gate(){let release!:()=>void;const promise=new Promise<void>(r=>{release=r});gate={started:false,promise,release}},
 gateStarted(){return !!gate?.started},
 release(){gate?.release()},
 async otherDraft(scope:string){const x=fixture('Protected other draft',9);return saveLocalRecovery(scope,x.project,x.assets,null)},
 async inspect(scope:string){const slots=await listLocalProjects(scope),recovery=await getLocalRecovery(scope);const records=await Promise.all(slots.map(async s=>{const v=await loadLocalProject(scope,s.id);return {name:v?.project.name,bytes:v?Array.from(new Uint8Array(await v.assets[0].blob.arrayBuffer())):null,revision:s.revision}}));return {records,recovery:recovery?.name??null}},
};
Object.assign(window,{GalleryRaceFixture:api});
