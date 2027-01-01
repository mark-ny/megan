"""Version 2 native proof: original geometric motion + nonmusical PCM pulses.

Run each profile separately; optional same one-core duty-cycle approximation
as test_profiles.py. Synthetic proof media is saved only to an explicit path.
"""
from __future__ import annotations
from array import array
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import time
import unittest
import wave
from PIL import Image, ImageDraw
from test_profiles import Constrained, PROFILE_NAME, TEST_PROFILE, cmd

PULSES=(.6,1.4,2.2,3.1,4.3,5.5)
HERE=Path(__file__).resolve().parent


def make_motion(path, width, height, duration):
    wav=path.with_suffix(".wav")
    audio=array("h")
    for i in range(round(duration*48000)):
        t=i/48000
        phase=next((t-p for p in PULSES if 0<=t-p<.10),None)
        v=0 if phase is None else int(11000*math.sin(2*math.pi*480*phase)*min(1,phase/.005,(.10-phase)/.005))
        audio.append(v)
    with wave.open(str(wav),"wb") as f:
        f.setparams((1,2,48000,len(audio),"NONE","not compressed"))
        f.writeframes(audio.tobytes())
    # Authored original dark-violet/navy geometric motion, not a copied work.
    # No source text near the overlay ROI; moving subject lives above captions.
    base=Image.new("RGB",(width,height))
    d=ImageDraw.Draw(base)
    for y in range(height):
        frac=y/height
        d.line((0,y,width,y),fill=(int(10+12*frac),int(13+9*frac),int(28+24*frac)))
    for x in range(0,width,max(20,width//10)):
        d.line((x,0,x,height),fill=(22,26,44),width=1)
    for y in range(0,height,max(30,height//10)):
        d.line((0,y,width,y),fill=(22,26,44),width=1)
    ff=subprocess.Popen(["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24",
        "-s",f"{width}x{height}","-r","24","-i","-","-i",str(wav),"-map","0:v:0","-map","1:a:0",
        "-c:v","libx264","-preset","veryfast","-crf","23","-threads","1","-pix_fmt","yuv420p",
        "-c:a","aac","-shortest",str(path)],stdin=subprocess.PIPE,stderr=subprocess.PIPE)
    try:
        for i in range(round(duration*24)):
            t=i/24
            f=base.copy();draw=ImageDraw.Draw(f)
            x=width*(.5+.23*math.sin(t*1.5))
            y=height*(.36+.07*math.sin(t*2.0+.4))
            radius=width*(.17+.025*math.sin(t*2.6))
            color=(255,120,65) if t<2.5 else (128,170,250)
            for extra in (1.4,1.2,1.05):
                r=radius*extra
                draw.ellipse((x-r,y-r,x+r,y+r),outline=(65,79,112),width=max(2,width//200))
            draw.ellipse((x-radius,y-radius,x+radius,y+radius),fill=color)
            draw.ellipse((x-radius*.6,y-radius*.6,x+radius*.6,y+radius*.6),fill=(30,39,65))
            r=radius*.25
            bx=x+radius*.6*math.cos(t*3);by=y+radius*.6*math.sin(t*3)
            draw.ellipse((bx-r,by-r,bx+r,by+r),fill=(235,231,210))
            # A small moving arc/meter, away from text safe zone.
            draw.line((width*.18,height*.55,width*.82,height*.55),fill=(80,92,126),width=max(2,width//180))
            draw.line((width*.18,height*.55,width*(.18+.64*t/duration),height*.55),fill=color,width=max(2,width//180))
            ff.stdin.write(f.tobytes())
        ff.stdin.close()
        if ff.wait(timeout=60):
            raise RuntimeError(ff.stderr.read().decode())
    finally:
        if ff.poll() is None:
            ff.kill();ff.wait()
    wav.unlink()


def rgb(path, sec):
    raw=cmd("ffmpeg","-v","error","-ss",str(sec),"-i",path,"-frames:v","1","-f","image2pipe","-vcodec","png","-")
    import io
    return Image.open(io.BytesIO(raw)).convert("RGB")


def bright_roi(image, threshold=165):
    w,h=image.size
    y0=int(h*.65);y1=int(h*.80);x0=int(w*.07);x1=int(w*.93)
    points=[]
    for y in range(y0,y1):
        for x in range(x0,x1):
            r,g,b=image.getpixel((x,y))
            if min(r,g)>threshold and b>threshold//2:
                points.append((x,y))
    return len(points), (sum(y for x,y in points)/len(points) if points else 0)


def energy_at(path,times):
    pcm=cmd("ffmpeg","-v","error","-i",path,"-vn","-ar","8000","-ac","1","-f","s16le","-")
    a=array("h");a.frombytes(pcm)
    results=[]
    for t in times:
        begin=max(0,round((t-.13)*8000));end=min(len(a),round((t+.18)*8000))
        values=a[begin:end]
        results.append(max([abs(x) for x in values] or [0]))
    return results


class ProfessionalProof(Constrained):
    def test_profile(self):
        self.assertEqual(self.req("GET","/healthz",auth=False),(200,{"ready":True}))
        c,result=self.req("GET","/v1/capabilities")
        self.assertEqual(c,200)
        self.assertEqual(result["limits"],TEST_PROFILE.capabilities())
        quick=PROFILE_NAME=="render-free-light"
        self.assertEqual(result["features"],{"editPlanVersions":[1,2],"captions":True,"speedRamps":not quick,"beatHints":True})
        w,h=(360,640) if quick else (720,1280)
        duration=3 if quick else 6
        make_motion(self.source,w,h,duration)
        self.assertLess(self.source.stat().st_size,TEST_PROFILE.max_asset_bytes)
        source=self.upload(self.source,"source")
        ref=self.upload(self.reference,"reference")
        for p in PULSES:
            if p<duration-.1:
                self.assertTrue(any(abs(p*1000-c)<=75 for c in source["beatsMs"]),source)
        print("observed source cue candidates",source["beatsMs"],flush=True)
        if quick:
            plan={"version":2,"sourceId":source["id"],"aspect":"9:16","segments":[
                {"startMs":0,"endMs":900,"speed":1,"grade":"neutral","transition":"cut"},
                {"startMs":1000,"endMs":2700,"speed":1.25,"grade":"neutral","transition":"fade"}],
                "captions":[{"startMs":150,"endMs":850,"text":"MOVE WITH INTENT","style":"clean"},
                            {"startMs":1050,"endMs":2000,"text":"PACE MATTERS","style":"kinetic"}],
                "rationale":"Original synthetic motion proof"}
            times=[0,.4,.9,1.15,1.5,2.13]
            middle=[.4,1.5];off=[0,.9,2.13];audio_times=[.6, .9167+(.4/1.25)]
            expected_frames=55 # round(21.6)+round(32.64)=55
        else:
            plan={"version":2,"sourceId":source["id"],"aspect":"9:16","segments":[
                {"startMs":0,"endMs":900,"speed":1,"grade":"neutral","transition":"cut"},
                {"startMs":1000,"endMs":4600,"speed":1,"grade":"neutral","transition":"cut","speedRamp":[.75,1,1.5]},
                {"startMs":4800,"endMs":6000,"speed":1.25,"grade":"neutral","transition":"fade"}],
                "captions":[{"startMs":200,"endMs":1300,"text":"MOVE WITH INTENT","style":"clean"},
                            {"startMs":1600,"endMs":3100,"text":"PACE BUILDS","style":"kinetic"},
                            {"startMs":3500,"endMs":5000,"text":"CUT WITH PRECISION","style":"clean"}],
                "rationale":"Original synthetic motion proof"}
            times=[0,.5,1.1,1.4,1.68,2.3,3.25,4.15,5.15]
            middle=[.5,1.1,2.3,4.15];off=[0,1.4,3.25,5.15]
            audio_times=[.6,.9167+.4/.75,.9167+38/24+.9]
            expected_frames=131
        # Strict independent validation, including model-injected file/filter text.
        def rejected(p):
            self.assertEqual(self.req("POST","/v1/jobs",body={"plan":p,"mode":"preview"})[0],400,p)
        rejected({**plan,"sourceId":ref["id"]})
        for text in ("a%{eif:evil}","../../secret","a\nb","abc;movie=foo","😀","漢字", " "*36):
            rejected({**plan,"captions":[{**plan["captions"][0],"text":text}]})
        rejected({**plan,"captions":[{**plan["captions"][0],"endMs":99999}]})
        rejected({**plan,"captions":[plan["captions"][0],plan["captions"][0]]})
        rejected({**plan,"captions":[{**plan["captions"][0],"style":"movie"}]})
        first={**plan["segments"][0],"endMs":1200,"speedRamp":[.5,1,2]}
        if quick:
            rejected({**plan,"segments":[first]})
        else:
            for ramp in ([1,1,1],[1.5,.75,2],[1,2],[.5,1,2,1.25,2]):
                rejected({**plan,"segments":[{**first,"speedRamp":ramp}]})
            rejected({**plan,"segments":[{**first,"endMs":800}]})
            rejected({**plan,"segments":[first,first]})
        rejected({**plan,"segments":[{**plan["segments"][0],"endMs":source["durationMs"],"speed":.5}]*3})
        outputs={}
        for mode in ("preview","final"):
            c,res=self.req("POST","/v1/jobs",body={"plan":plan,"mode":mode})
            self.assertEqual(c,202,res)
            job=self.wait_job(res["job"]["id"])
            self.assertEqual(job["status"],"completed",job)
            self.assertEqual(job["engine"],"ffmpeg-cpu")
            self.assertTrue(job["output"]["hasAudio"])
            self.assertEqual(job["output"]["durationMs"],round(expected_frames/24*1000))
            path=self.path/(mode+".mp4");path.write_bytes(self.req("GET","/v1/jobs/"+job["id"]+"/media")[1])
            output_dims=(360,640) if mode=="preview" or quick else (720,1280)
            self.assertEqual((job["output"]["width"],job["output"]["height"]),output_dims)
            # Frame count and actual encoded stream clocks.
            meta=json.loads(cmd("ffprobe","-v","error","-show_streams","-show_format","-of","json",path))
            v=next(x for x in meta["streams"] if x["codec_type"]=="video")
            a=next(x for x in meta["streams"] if x["codec_type"]=="audio")
            self.assertEqual(int(v["nb_frames"]),expected_frames)
            self.assertEqual(a["codec_name"],"aac")
            self.assertLess(abs(float(a["duration"])-expected_frames/24),.05)
            for t in middle:
                image=rgb(path,t)
                count,_=bright_roi(image)
                self.assertGreater(count,70,(mode,t,count))
            for t in off:
                image=rgb(path,t)
                count,_=bright_roi(image)
                self.assertLess(count,10,(mode,t,count))
            # Real source-preserved technical audio pulses after retime.
            powers=energy_at(path,audio_times)
            self.assertTrue(all(x>1000 for x in powers),powers)
            # Kinetic entrance uses actual opacity+position changes. Compare
            # pixels across the first visible and settled caption frames.
            early,late=(1.15,1.5) if quick else (1.68,2.3)
            first=bright_roi(rgb(path,early),threshold=125)
            settled=bright_roi(rgb(path,late),threshold=125)
            # Early motion and alpha differ from fully settled caption.
            self.assertGreater(first[0],20,first)
            self.assertGreater(settled[0],20,settled)
            self.assertTrue(abs(first[1]-settled[1])>=1 or first[0]!=settled[0],(first,settled))
            outputs[mode]=path
            print(mode,"verified",expected_frames,"frames",job["output"]["durationMs"],"ms audio peaks",powers,flush=True)
        proof_dir=os.environ.get("MEGAN_TEST_PROOF_DIR")
        if proof_dir:
            p=Path(proof_dir);p.mkdir(parents=True,exist_ok=True)
            for mode,path in outputs.items():
                shutil.copyfile(path,p/(PROFILE_NAME+"-"+mode+".mp4"))
            # Grid of actual decoded source-result frames, unaltered pixels
            # except resize for review. No mock preview or overlay added.
            final=outputs["final"];thumbw=216;thumbh=384
            cols=3;rows=math.ceil(len(times)/cols)
            sheet=Image.new("RGB",(thumbw*cols,thumbh*rows),(8,8,8))
            for i,t in enumerate(times):
                im=rgb(final,t)
                im.thumbnail((thumbw,thumbh))
                sheet.paste(im,(i%cols*thumbw,i//cols*thumbh))
                if i in (1,4):
                    rgb(final,t).save(p/(PROFILE_NAME+f"-frame-{i}.png"))
            sheet.save(p/(PROFILE_NAME+"-contact.jpg"),quality=94)
        if self.peak_rss:self.assertLess(self.peak_rss,400*2**20,"Worker RSS headroom exceeded")


if __name__=="__main__":
    suite=unittest.TestSuite([ProfessionalProof("test_profile")])
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    raise SystemExit(0 if result.wasSuccessful() else 1)
