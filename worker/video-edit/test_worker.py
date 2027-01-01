import base64
import hashlib
import hmac
import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import unittest

import server

SECRET = "test-session-only-" + "s"*40
ORIGIN = "http://localhost:3000"
HERE = Path(__file__).resolve().parent


def cmd(*args):
    return subprocess.run([str(a) for a in args],check=True,capture_output=True).stdout


def token(owner="1"*64, expired=False, origin=ORIGIN):
    t = int(time.time())
    claims = {"aud":"megan-video-edit","sub":owner,"iat":t-(901 if expired else 1),"exp":t+(-1 if expired else 600),"origin":origin}
    first = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    sig = base64.urlsafe_b64encode(hmac.digest(SECRET.encode(),first.encode(),"sha256")).decode().rstrip("=")
    return first+"."+sig


class GuardTests(unittest.TestCase):
    def test_media_network_syscalls_denied(self):
        result,_=server.run_media([sys.executable,"-c",
            "import socket,errno;\ntry: socket.socket(); raise AssertionError('network socket opened')\nexcept PermissionError as e: assert e.errno == errno.EPERM; print('blocked')"],timeout=10)
        self.assertEqual(result.strip(),b"blocked")

    def test_hmac_origin_and_duplicate_json(self):
        self.assertEqual(server.owner_from_token(token(),SECRET,ORIGIN),"1"*64)
        for bad in [token(origin="https://example.invalid"),token(expired=True),token()+"A","", "bad.bad"]:
            with self.assertRaises(server.PublicError):
                server.owner_from_token(bad,SECRET,ORIGIN)
        with self.assertRaises(ValueError):
            server.strict_json(b'{"mode":"preview","mode":"final"}')
        with self.assertRaises(ValueError):
            server.strict_json(b'{"rate":NaN}')

    def test_actual_webm_probe(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            source=root/"source.webm"
            cmd("ffmpeg","-v","error","-y","-f","lavfi","-i","color=yellow:s=160x120:r=24:d=1",
                "-c:v","libvpx-vp9","-threads","2",source)
            meta,_=server.probe(source,"matroska")
            self.assertEqual(meta["durationMs"],1000)
            disguised=root/"disguised.webm"
            cmd("ffmpeg","-v","error","-y","-i",source,"-c","copy","-f","matroska",disguised)
            with self.assertRaises(server.PublicError):
                server.probe(disguised,"matroska")


class WorkerHTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.directory = Path(cls.temp.name)
        cls.root = cls.directory/"private"
        cls.source = cls.directory/"source.mp4"
        cls.reference = cls.directory/"reference.mp4"
        # Source: blue second half, red first half, audio starts after 0.4s.
        # Reference: green only and no audio. No third-party material.
        cmd("ffmpeg","-v","error","-y","-f","lavfi","-i","color=red:s=320x240:r=24:d=2",
            "-f","lavfi","-i","color=blue:s=320x240:r=24:d=2",
            "-f","lavfi","-i","sine=frequency=480:sample_rate=48000:duration=3.6",
            "-filter_complex","[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]adelay=400:all=1[a]",
            "-map","[v]","-map","[a]","-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac",cls.source)
        cmd("ffmpeg","-v","error","-y","-f","lavfi","-i","color=green:s=320x240:r=24:d=2",
            "-c:v","libx264","-pix_fmt","yuv420p",cls.reference)
        with socket.socket() as s:
            s.bind(("127.0.0.1",0))
            cls.port=s.getsockname()[1]
        cls.launch()

    @classmethod
    def launch(cls):
        cls.proc=subprocess.Popen([sys.executable,HERE/"server.py","--port",str(cls.port)],
            env={**os.environ,"MEGAN_VIDEO_EDIT_ORIGIN":ORIGIN,"MEGAN_VIDEO_EDIT_WORKER_SECRET":SECRET,
                 "MEGAN_VIDEO_EDIT_DATA_DIR":str(cls.root)},stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        if not cls.proc.stdout.readline().startswith(b"Megan local"):
            raise RuntimeError("Worker did not start")
        cls.auth=token()

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.communicate(timeout=10)
        cls.temp.cleanup()

    @classmethod
    def req(cls, method,path,body=None,headers=None,bearer=None):
        conn=http.client.HTTPConnection("127.0.0.1",cls.port,timeout=180)
        headers={"Origin":ORIGIN,"Authorization":"Bearer "+(bearer or cls.auth),**(headers or {})}
        if isinstance(body,dict):
            body=json.dumps(body).encode()
            headers["Content-Type"]="application/json"
        conn.request(method,path,body,headers)
        response=conn.getresponse()
        data=response.read()
        status=response.status
        response_headers=dict(response.getheaders())
        conn.close()
        if response_headers.get("Content-Type")=="application/json":
            data=json.loads(data)
        return status,data,response_headers

    def upload(self,role,fixture):
        status,data,_=self.req("POST","/v1/assets?role="+role,fixture.read_bytes(),{"Content-Type":"video/mp4"})
        self.assertEqual(status,201,data)
        return data["asset"]

    def wait_job(self,id_):
        for _ in range(240):
            code,res,_=self.req("GET","/v1/jobs/"+id_)
            self.assertEqual(code,200)
            job=res["job"]
            if job["status"] not in {"queued","running"}:
                return job
            time.sleep(.25)
        self.fail("Job did not finish")

    def test_full_http_workflow(self):
        # Origin and auth failure: no successful cross-origin requests.
        self.assertEqual(self.req("GET","/v1/jobs/"+"0"*32,bearer=token(expired=True))[0],401)
        self.assertEqual(self.req("GET","/v1/jobs/"+"0"*32,bearer=token()+"A")[0],401)
        self.assertEqual(self.req("GET","/v1/jobs/"+"0"*32,headers={"Origin":"https://evil.invalid"})[0],403)
        code,_,hdr=self.req("OPTIONS","/v1/jobs",headers={"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization,content-type"})
        self.assertEqual(code,204)
        self.assertEqual(hdr["Access-Control-Allow-Origin"],ORIGIN)
        self.assertEqual(self.req("POST","/v1/assets?role=source",b"#EXTM3U\nhttps://example.invalid/a.ts",{"Content-Type":"video/mp4"})[0],400)
        source=self.upload("source",self.source)
        ref=self.upload("reference",self.reference)
        self.assertEqual(source["durationMs"],4000)
        self.assertTrue(any(abs(t-2000)<100 for t in source["shotsMs"]),source)
        self.assertTrue(any(abs(t-400)<=100 for t in source["beatsMs"]),source)
        self.assertEqual(ref["shotsMs"],[0])
        self.assertFalse(ref["hasAudio"])
        for a in (source,ref):
            code,jpeg,_=self.req("GET","/v1/assets/"+a["id"]+"/contact-sheet")
            self.assertEqual(code,200)
            self.assertTrue(jpeg.startswith(b"\xff\xd8"))
            self.assertLess(len(jpeg),256*1024)
            self.assertEqual(self.req("GET","/v1/assets/"+a["id"]+"/contact-sheet",bearer=token("2"*64))[0],404)
        self.assertEqual(self.req("POST","/v1/assets?role=source",self.source.read_bytes(),{"Content-Type":"video/mp4"})[0],409)
        plan={"version":1,"sourceId":source["id"],"aspect":"9:16","segments":[
            {"startMs":200,"endMs":1400,"speed":1.5,"grade":"warm","transition":"cut"},
            {"startMs":2200,"endMs":3500,"speed":0.75,"grade":"mono","transition":"fade"}],"rationale":"Synthetic cut and retime proof"}
        for bad in ({**plan,"sourceId":ref["id"]},{**plan,"segments":[{**plan["segments"][0],"endMs":5000}]},
                    {**plan,"segments":[{**plan["segments"][0],"grade":"movie=/etc/passwd"}]}):
            self.assertEqual(self.req("POST","/v1/jobs",{"plan":bad,"mode":"preview"})[0],400)
        self.assertEqual(self.req("POST","/v1/jobs",{"plan":plan,"mode":"preview"},bearer=token("2"*64))[0],404)
        code,result,_=self.req("POST","/v1/jobs",{"plan":plan,"mode":"preview"})
        self.assertEqual(code,202,result)
        jobid=result["job"]["id"]
        # Running dependencies are private and cannot be partially downloaded.
        self.assertEqual(self.req("DELETE","/v1/assets/"+source["id"])[0],409)
        self.assertEqual(self.req("GET","/v1/jobs/"+jobid+"/media",bearer=token("2"*64))[0],404)
        self.assertEqual(self.req("POST","/v1/jobs",{"plan":plan,"mode":"final"})[0],409)
        preview=self.wait_job(jobid)
        self.assertEqual(preview["status"],"completed",preview)
        self.assertEqual(preview["engine"],"ffmpeg-cpu+concat-mcp" if os.environ.get("MEGAN_VIDEO_EDIT_CONCAT_BIN") else "ffmpeg-cpu")
        self.assertEqual((preview["output"]["width"],preview["output"]["height"]),(360,640))
        self.assertEqual(preview["output"]["durationMs"],2542)
        self.assertTrue(preview["output"]["hasAudio"])
        try:
            import opentimelineio as otio
        except ImportError:
            otio = None
        if otio and otio.__version__ == "0.18.1":
            code,timeline,_=self.req("GET","/v1/jobs/"+jobid+"/timeline")
            self.assertEqual(code,200)
            parsed=otio.adapters.read_from_string(json.dumps(timeline),adapter_name="otio_json")
            self.assertEqual(round(parsed.duration().rescaled_to(24).value),61)
            self.assertEqual(len(parsed.tracks),2)
            self.assertEqual(len(parsed.tracks[0]),2)
            self.assertEqual(parsed.tracks[0][0].effects[0].time_scalar,1.5)
            self.assertEqual(parsed.tracks[0][0].media_reference.target_url,"source-"+source["id"]+".mp4")
            self.assertEqual(self.req("GET","/v1/jobs/"+jobid+"/timeline",bearer=token("2"*64))[0],404)

        code,data,_=self.req("GET","/v1/jobs/"+jobid+"/media")
        self.assertEqual(code,200)
        output=self.directory/"preview.mp4"
        output.write_bytes(data)
        # Verify decoded image colors (red warm first segment, mono second).
        for timestamp in ("0.3","1.8"):
            pixel=cmd("ffmpeg","-v","error","-ss",timestamp,"-i",output,"-frames:v","1","-vf","scale=1:1","-f","rawvideo","-pix_fmt","rgb24","-")
            self.assertEqual(len(pixel),3)
            r,g,b=pixel
            if timestamp=="0.3":
                self.assertGreater(r,g+90)
            else:
                self.assertLess(max(pixel)-min(pixel),5)
        samples=cmd("ffmpeg","-v","error","-i",output,"-vn","-f","s16le","-")
        self.assertGreater(len(set(samples)),100,"Expected actual retimed audio")
        code,result,_=self.req("POST","/v1/jobs",{"plan":plan,"mode":"final"})
        self.assertEqual(code,202,result)
        final=self.wait_job(result["job"]["id"])
        self.assertEqual(final["status"],"completed",final)
        self.assertEqual(final["engine"],preview["engine"])
        self.assertEqual((final["output"]["width"],final["output"]["height"]),(720,1280))
        code,data,_=self.req("GET","/v1/jobs/"+final["id"]+"/contact-sheet")
        self.assertEqual(code,200)
        self.assertTrue(data.startswith(b"\xff\xd8"))
        # Crash/restart retains verified results and fails interrupted jobs.
        self.proc.terminate(); self.proc.communicate(timeout=10)
        crashid="a"*32
        interrupted=self.root/("1"*64)/"jobs"/crashid
        interrupted.mkdir()
        (interrupted/"state.json").write_text(json.dumps({"job":{"id":crashid,"status":"running","mode":"final"},"sourceId":source["id"],"updated":int(time.time())}))
        (interrupted/"media.mp4").write_bytes(b"unfinished")
        self.__class__.launch()
        self.assertEqual(self.req("GET","/v1/jobs/"+jobid)[1]["job"]["status"],"completed")
        self.assertEqual(self.req("GET","/v1/jobs/"+crashid)[1]["job"]["status"],"failed")
        self.assertFalse((interrupted/"media.mp4").exists())
        code,result,_=self.req("POST","/v1/jobs",{"plan":plan,"mode":"final"})
        self.assertEqual(code,202,result)
        cid=result["job"]["id"]
        self.assertEqual(self.req("DELETE","/v1/jobs/"+cid)[0],200)
        self.assertEqual(self.wait_job(cid)["status"],"cancelled")
        time.sleep(.5)
        self.assertEqual(self.req("GET","/v1/jobs/"+cid+"/media")[0],409)
        for id_ in (cid,crashid,jobid,final["id"]):
            self.assertEqual(self.req("DELETE","/v1/jobs/"+id_)[0],200)
        self.assertEqual(self.req("DELETE","/v1/assets/"+source["id"])[0],200)
        self.assertEqual(self.req("DELETE","/v1/assets/"+ref["id"])[0],200)
        self.assertEqual(self.req("GET","/v1/jobs/"+jobid)[0],404)


if __name__=="__main__":
    unittest.main(verbosity=2)
