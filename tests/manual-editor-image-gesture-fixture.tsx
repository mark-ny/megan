import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import ManualTrackRows from '../src/app/video/ManualTrackRows';
import {ImageTrackInspector,type TrackSelection} from '../src/app/video/ManualTrackInspector';
import {createProject,appendClip,upsertImageOverlay,updateImageOverlayVisual,DEFAULT_CLIP_VISUAL,type AssetMetadata,type Project} from '../src/lib/manual-editor/timeline';
import styles from '../src/app/video/manual-editor.module.css';
const assets:AssetMetadata[]=[
 {id:'v',name:'base.webm',mime:'video/webm',width:320,height:180,durationMs:6000,size:1000},
 {id:'i',name:'blue.png',mime:'image/png',width:100,height:120,durationMs:60000,size:1000},
 {id:'i2',name:'green.png',mime:'image/png',width:100,height:120,durationMs:60000,size:1000}];
const first={id:'first',assetId:'i',startMs:1000,endMs:2000,visual:{...DEFAULT_CLIP_VISUAL,rotation:45,x:.25,opacity:.4,brightness:1.25}};
const second={id:'second',assetId:'i2',startMs:1500,endMs:3000};
const initial=upsertImageOverlay(upsertImageOverlay(appendClip(createProject(),'v',assets),first,assets),second,assets);
function Harness(){
 const [p,setP]=useState(initial),[history,setHistory]=useState<Project[]>([]),[selected,setSelected]=useState<TrackSelection|null>(null),[error,setError]=useState('');
 const commit=(n:Project)=>{setHistory(h=>[...h,p]);setP(n)};
 const overlay=p.overlays?.find(o=>o.id===selected?.id);
 const chosen=assets.find(a=>a.id===overlay?.assetId);
 return <main className={styles.editor} style={{padding:'24px'}}><div style={{margin:'0 20px'}}><ManualTrackRows project={p} assets={assets} duration={6000} selected={selected} disabled={false} mode="stretch" onSelect={s=>setSelected(s)} onSelectAudio={id=>setSelected({kind:'audio',id})} onCommit={commit} onError={e=>setError(String(e))}/></div><div className={styles.panel+' '+styles.inspector}>{overlay&&chosen&&<ImageTrackInspector key={overlay.id} overlay={overlay} asset={chosen} duration={6000} disabled={false} colorSupported onApply={n=>commit(upsertImageOverlay(p,n,assets))} onVisual={patch=>commit(updateImageOverlayVisual(p,overlay.id,patch,assets))} onRemove={()=>{}} onError={e=>setError(String(e))}/>}</div><button onClick={()=>{if(history.length){setP(history[history.length-1]);setHistory(h=>h.slice(0,-1))}}}>Undo</button><output id="model">{JSON.stringify(p)}</output><output id="history">{history.length}</output><output id="error">{error}</output></main>
}
createRoot(document.getElementById('fixture')!).render(<Harness/>);
