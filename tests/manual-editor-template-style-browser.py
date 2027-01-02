"""Native Canvas 2D preview/export graph proof: original synthetic color cards.
No external sources, music or network. Needs Playwright/Pillow/FFmpeg/Chromium."""
import hashlib,json,os,subprocess,tempfile
from pathlib import Path
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix='megan-style-') as path:
 work=Path(path)
 chart=Image.new('RGB',(320,320),'#215bff')
 draw=ImageDraw.Draw(chart);draw.rectangle((64,0,95,319),fill='#ffff00');draw.rectangle((144,0,176,319),fill='#fa0000');draw.rectangle((224,0,255,319),fill='#00fa00')
 draw.rectangle((0,48,319,63),fill='#ffffff')
 chart.save(work/'source.png')
 src=work/'source.webm'
 subprocess.run(['ffmpeg','-v','error','-y','-loop','1','-i',str(work/'source.png'),'-t','2','-r','24','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','1',str(src)],check=True)
 source_hash=hashlib.sha256(src.read_bytes()).hexdigest()
 entry=work/'entry.ts';entry.write_text('\n'.join('export * from '+json.dumps(str(ROOT/'src/lib/manual-editor'/p))+';' for p in ['timeline.ts','media.ts','export.ts','template-style-render.ts']))
 subprocess.run([str(ROOT/'node_modules/.bin/esbuild'),str(entry),'--bundle','--format=iife','--global-name=MeganStyle','--target=chrome110','--outfile='+str(work/'bundle.js')],check=True)
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  page=browser.new_page();remote=[]
  page.route('http://**/*',lambda route:(remote.append(route.request.url),route.abort()))
  page.route('https://**/*',lambda route:(remote.append(route.request.url),route.abort()))
  page.set_content('<input type=file><video muted playsinline></video><canvas width=360 height=360></canvas><canvas width=720 height=720></canvas>')
  page.add_script_tag(path=str(work/'bundle.js'));page.locator('input').set_input_files(str(src))
  proof=page.evaluate("""async()=>{
   const m=MeganStyle,v=document.querySelector('video'),[a,b]=document.querySelectorAll('canvas');
   const media=await m.inspectMedia(document.querySelector('input').files[0],[]),assets=[media.meta];
   v.src=media.url;await new Promise((resolve,reject)=>{v.onloadeddata=resolve;v.onerror=reject;v.load()});
   const decoded=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Native decoded frame unavailable')),5000);v.requestVideoFrameCallback(()=>{clearTimeout(timer);resolve()})});
   await v.play();await decoded;v.pause();
   const p=m.appendClip(m.createProject('style proof','1:1'),media.meta.id,assets),id=p.clips[0].id;
   const project=m.trimClip(p,id,0,1000,assets),base=m.DEFAULT_TEMPLATE_STYLE;
   const ctx=a.getContext('2d',{alpha:false}),large=b.getContext('2d',{alpha:false});
   const render=(style,t=500,target=ctx)=>m.drawManualFrame(target,v,style?m.updateClipTemplateStyle(project,id,{...base,intensity:1,...style},assets):project,t);
   const pixel=(x,y,target=ctx)=>[...target.getImageData(x,y,1,1).data].slice(0,3);
   const check=(condition,label,evidence)=>{if(!condition)throw Error(label+' '+JSON.stringify(evidence))};
   const near=(a,b,tolerance=3)=>a.every((n,i)=>Math.abs(n-b[i])<=tolerance);
   const blue=c=>c[2]>200&&c[0]<90, red=c=>c[0]>200&&c[1]<80&&c[2]<80, yellow=c=>c[0]>200&&c[1]>200&&c[2]<90;
   const black=c=>c.every(n=>n<4),white=c=>c.every(n=>n>250);
   render(null);const legacy=Array.from(ctx.getImageData(0,0,360,360).data);
   render(base);const disabled=Array.from(ctx.getImageData(0,0,360,360).data);
   check(legacy.every((n,i)=>n===disabled[i]),'Legacy identity',[]);
   render(null);const original=pixel(50,180);
   render({motion:'zoom-in'},0);const zinStart=pixel(50,180);
   render({motion:'zoom-in'},999);const zinEnd=pixel(50,180);
   render({motion:'zoom-out'},0);const zoutStart=pixel(50,180);
   render({motion:'zoom-out'},999);const zoutEnd=pixel(50,180);
   check(blue(original)&&blue(zinStart)&&yellow(zinEnd)&&yellow(zoutStart)&&blue(zoutEnd),'Zoom pixels',{original,zinStart,zinEnd,zoutStart,zoutEnd});
   // Pan shifts a narrow red stripe across the sampling point.
   render({motion:'pan-left'},0);const panLeftStart=pixel(210,180);
   render({motion:'pan-left'},999);const panLeftEnd=pixel(210,180);
   render({motion:'pan-right'},0);const panRightStart=pixel(210,180);
   render({motion:'pan-right'},999);const panRightEnd=pixel(210,180);
   check(red(panLeftStart)&&blue(panLeftEnd)&&blue(panRightStart)&&red(panRightEnd),'Pan pixels',{panLeftStart,panLeftEnd,panRightStart,panRightEnd});
   const getBytes=()=>ctx.getImageData(0,0,360,360).data;
   render({motion:'shake'},190);const shakeA=getBytes();render({motion:'shake'},240);const shakeB=getBytes();render({motion:'shake'},190);const shakeAgain=getBytes();
   const shakeDiff=shakeA.reduce((sum,n,i)=>sum+(n!==shakeB[i]?1:0),0);
   check(shakeDiff>1000&&shakeA.every((n,i)=>n===shakeAgain[i]),'Deterministic shake',shakeDiff);
   const centerAt=(transition,t)=>{render(transition,t);return pixel(180,180)};
   const fadeBlack=[0,200,400].map(t=>centerAt({transitionIn:'fade-black',transitionMs:400},t));
   const fadeWhite=[0,200,400].map(t=>centerAt({transitionIn:'fade-white',transitionMs:400},t));
   const flashWhite=[0,200,400].map(t=>centerAt({transitionIn:'flash-white',transitionMs:400},t));
   const outBlack=[600,800,1000].map(t=>centerAt({transitionOut:'fade-black',transitionMs:400},t));
   const outWhite=[600,800,1000].map(t=>centerAt({transitionOut:'fade-white',transitionMs:400},t));
   check(black(fadeBlack[0])&&fadeBlack[1][0]>110&&fadeBlack[1][0]<140&&red(fadeBlack[2]),'Fade in black',fadeBlack);
   check(white(fadeWhite[0])&&fadeWhite[1][1]>110&&fadeWhite[1][1]<140&&red(fadeWhite[2]),'Fade in white',fadeWhite);
   check(white(flashWhite[0])&&flashWhite[1][1]>20&&flashWhite[1][1]<40&&red(flashWhite[2]),'Flash in white',flashWhite);
   check(red(outBlack[0])&&outBlack[1][0]>110&&outBlack[1][0]<140&&black(outBlack[2]),'Fade out black',outBlack);
   check(red(outWhite[0])&&outWhite[1][1]>110&&outWhite[1][1]<140&&white(outWhite[2]),'Fade out white',outWhite);
   render({transitionIn:'wipe-left',transitionMs:400},200);const wipeLeft=[pixel(90,180),pixel(270,180)];
   render({transitionIn:'wipe-right',transitionMs:400},200);const wipeRight=[pixel(90,180),pixel(270,180)];
   check(black(wipeLeft[0])&&!black(wipeLeft[1])&&!black(wipeRight[0])&&black(wipeRight[1]),'Wipe direction',{wipeLeft,wipeRight});
   // Same graph used by preview/export. For same output timestamp, compare
   // normalized pixel samples at 360 and 720 without rescaling a bitmap.
   const combo={motion:'zoom-in',transitionIn:'fade-black',transitionMs:400};
   render(combo,200,ctx);render(combo,200,large);
   const points=[[30,100],[50,180],[180,180],[260,200],[340,320]],preview=points.map(([x,y])=>pixel(x,y)),exportGraph=points.map(([x,y])=>pixel(x*2,y*2,large));
   check(preview.every((c,i)=>near(c,exportGraph[i])),'Resolution-normalized graph',{preview,exportGraph});
   m.disposeMedia(media);v.removeAttribute('src');v.load();
   return {legacyExact:true,zoomPixels:{original,zinStart,zinEnd,zoutStart,zoutEnd},panPixels:{panLeftStart,panLeftEnd,panRightStart,panRightEnd},shakeDiff,fadeBlack,fadeWhite,flashWhite,outBlack,outWhite,wipeLeft,wipeRight,preview,exportGraph};
  }""")
  assert remote==[],remote;browser.close()
 assert hashlib.sha256(src.read_bytes()).hexdigest()==source_hash
 proof.update(sourceUnchanged=True,externalRequests=remote)
 print(json.dumps(proof,indent=2))
 if os.getenv('MEGAN_TEMPLATE_PROOF_DIR'):
  out=Path(os.environ['MEGAN_TEMPLATE_PROOF_DIR']);out.mkdir(parents=True,exist_ok=True);(out/'template-style-native.json').write_text(json.dumps(proof,indent=2)+'\n')
