"""Actual loopback API tests for constrained worker; optional .1 core throttle.
No third-party media, paid providers or external networking.
"""
import base64, json, hmac, http.client, math, os, pathlib, signal, socket, subprocess, sys, tempfile, threading, time
import unittest
from profiles import PROFILES

HERE=pathlib.Path(__file__).resolve().parent
SECRET="synthetic-only-"+("x"*40)
ORIGIN="http://localhost:3000"
PROFILE_NAME=os.environ.get("MEGAN_TEST_PROFILE","railway-free")
TEST_PROFILE=PROFILES[PROFILE_NAME]

def cmd(*args):
    return subprocess.run(list(map(str,args)),check=True,capture_output=True).stdout

def bearer(owner):
    n=int(time.time())
    obj=dict(aud="megan-video-edit",sub=owner*64,iat=n-1,exp=n+600,origin=ORIGIN)
    p=base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")
    return p+"."+base64.urlsafe_b64encode(hmac.digest(SECRET.encode(),p.encode(),"sha256")).decode().rstrip("=")

class Constrained(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.path=pathlib.Path(self.temp.name)
        self.root=self.path/"private"
        self.source=self.path/"source.mp4"
        self.reference=self.path/"reference.mp4"
        size="1280x720" if PROFILE_NAME=="railway-free" else "640x360"
        duration=5 if PROFILE_NAME=="railway-free" else 3
        # Actual source has two distinguishable shots and benign tone; green-only reference.
        cmd("ffmpeg","-v","error","-y","-f","lavfi","-i",f"color=red:s={size}:r=24:d={duration/2}",
            "-f","lavfi","-i",f"color=blue:s={size}:r=24:d={duration/2}",
            "-f","lavfi","-i",f"sine=frequency=480:sample_rate=48000:duration={duration}",
            "-filter_complex","[0:v][1:v]concat=n=2:v=1:a=0[v]",
            "-map","[v]","-map","2:a","-c:v","libx264","-threads","1","-pix_fmt","yuv420p","-c:a","aac",self.source)
        cmd("ffmpeg","-v","error","-y","-f","lavfi","-i",f"color=green:s={size}:r=24:d=1",
            "-c:v","libx264","-threads","1","-pix_fmt","yuv420p",self.reference)
        with socket.socket() as s:
            s.bind(("127.0.0.1",0));self.port=s.getsockname()[1]
        self.peak_rss=0
        self.peak_uss=0
        self.cpu={}
        self.stop=threading.Event()
        self.start_server()

    def start_server(self):
        cpu=min(os.sched_getaffinity(0))
        self.proc=subprocess.Popen(["taskset","-c",str(cpu),sys.executable,HERE/"server.py","--port",str(self.port)],
                                  stdout=subprocess.PIPE,stderr=subprocess.PIPE,env={**os.environ,
                                  "MEGAN_VIDEO_EDIT_PROFILE": PROFILE_NAME,"MEGAN_VIDEO_EDIT_WORKER_SECRET":SECRET,
                                  "MEGAN_VIDEO_EDIT_ORIGIN":ORIGIN,"MEGAN_VIDEO_EDIT_DATA_DIR":str(self.root)})
        if not self.proc.stdout.readline().startswith(b"Megan local"):
            raise Exception(self.proc.stderr.read().decode())
        # Test only: sample actual aggregate process RSS/USS; optional throttle
        # approximates .1 CPU via affinity+SIGSTOP duty cycle, not a real cgroup.
        try:
            import psutil
        except ImportError:
            return
        self.psutil=psutil
        self.stop.clear()
        self.monitor=threading.Thread(target=self.sample,daemon=True)
        self.monitor.start()

    def sample(self):
        throttle=os.environ.get("MEGAN_TEST_THROTTLE")=="1"
        psutil=self.psutil
        while not self.stop.is_set():
            try:
                root=psutil.Process(self.proc.pid)
                ps=[root]+root.children(recursive=True)
                if throttle:
                    # stop/resume the local test process tree, never external
                    # processes. All children inherit one-core CPU affinity.
                    for p in ps:
                        try:p.suspend()
                        except psutil.Error:pass
                    self.stop.wait(.09)
                    for p in ps:
                        try:p.resume()
                        except psutil.Error:pass
                rss=uss=0
                for p in ps:
                    try:
                        rss+=p.memory_info().rss
                        uss+=p.memory_full_info().uss
                        c=p.cpu_times();self.cpu[p.pid]=max(self.cpu.get(p.pid,0),c.user+c.system)
                    except (psutil.Error,PermissionError):pass
                self.peak_rss=max(self.peak_rss,rss)
                self.peak_uss=max(self.peak_uss,uss)
            except psutil.Error: pass
            self.stop.wait(.01 if throttle else .05)

    def stop_server(self):
        self.stop.set()
        if hasattr(self,"monitor"):self.monitor.join(timeout=5)
        self.proc.terminate();self.proc.communicate(timeout=15)

    def tearDown(self):
        if self.proc.poll() is None:self.stop_server()
        print(f"{PROFILE_NAME}: sampled peak RSS={self.peak_rss/2**20:.2f} MiB, USS={self.peak_uss/2**20:.2f} MiB, observed CPU={sum(self.cpu.values()):.2f}s",flush=True)
        self.temp.cleanup()

    def req(self,method,path,owner="1",body=None,headers=None,auth=True):
        h={"Origin":ORIGIN,**(headers or {})}
        if auth:h["Authorization"]="Bearer "+bearer(owner)
        if isinstance(body,dict):body=json.dumps(body).encode();h["Content-Type"]="application/json"
        c=http.client.HTTPConnection("127.0.0.1",self.port,timeout=240)
        try:
            c.request(method,path,body,h)
            r=c.getresponse();raw=r.read()
            return r.status,json.loads(raw) if r.getheader("Content-Type")=="application/json" else raw
        finally:c.close()

    def upload(self,p,role,owner="1"):
        start=time.monotonic()
        code,result=self.req("POST","/v1/assets?role="+role,owner,p.read_bytes(),{"Content-Type":"video/mp4"})
        self.assertEqual(code,201,result)
        print(f"{PROFILE_NAME} {role} analysis {time.monotonic()-start:.2f}s",flush=True)
        return result["asset"]

    def wait_job(self,id_):
        start=time.monotonic()
        while time.monotonic()-start<210:
            code,result=self.req("GET","/v1/jobs/"+id_)
            self.assertEqual(code,200,result)
            job=result["job"]
            if job["status"] not in {"queued","running"}:
                print(f"{PROFILE_NAME} {job['mode']} {time.monotonic()-start:.2f}s {job['status']}",flush=True)
                return job
            time.sleep(.4)
        self.fail("Render deadline exceeded")

    def test_profile(self):
        self.assertEqual(self.req("GET","/healthz",auth=False),(200,{"ready":True}))
        self.assertEqual(self.req("GET","/v1/capabilities",auth=False)[0],401)
        self.assertEqual(self.req("GET","/v1/capabilities")[1]["limits"],TEST_PROFILE.capabilities())
        self.assertEqual(self.req("GET","/v1/capabilities",headers={"Origin":"https://untrusted.invalid"})[0],403)
        # Admission limit independent of client claim.
        c=http.client.HTTPConnection("127.0.0.1",self.port,timeout=15)
        c.request("POST","/v1/assets?role=source",headers={"Authorization":"Bearer "+bearer("1"),"Origin":ORIGIN,
              "Content-Type":"video/mp4","Content-Length":str(TEST_PROFILE.max_asset_bytes+1)})
        self.assertEqual(c.getresponse().status,413);c.close()
        source=self.upload(self.source,"source")
        ref=self.upload(self.reference,"reference")
        self.assertEqual(self.req("GET","/v1/assets/"+source["id"]+"/contact-sheet","2")[0],404)
        self.assertTrue(self.req("GET","/v1/assets/"+ref["id"]+"/contact-sheet")[1].startswith(b"\xff\xd8"))
        plan={"version":1,"sourceId":source["id"],"aspect":"9:16","segments":[
              {"startMs":0,"endMs":900,"speed":1.5,"grade":"warm","transition":"cut"},
              {"startMs":source["durationMs"]-1000,"endMs":source["durationMs"]-200,"speed":0.75,"grade":"mono","transition":"fade"}],
              "rationale":"Synthetic only"}
        self.assertEqual(self.req("POST","/v1/jobs",body={"plan":{**plan,"sourceId":ref["id"]},"mode":"preview"})[0],400)
        over=dict(plan,segments=plan["segments"]*(TEST_PROFILE.max_segments+1))
        self.assertEqual(self.req("POST","/v1/jobs",body={"plan":over,"mode":"preview"})[0],400)
        code,result=self.req("POST","/v1/jobs",body={"plan":plan,"mode":"preview"});self.assertEqual(code,202,result)
        id_=result["job"]["id"]
        self.assertEqual(self.req("POST","/v1/assets?role=source","2",self.source.read_bytes(),{"Content-Type":"video/mp4"})[0],429)
        self.assertEqual(self.req("GET","/v1/jobs/"+id_+"/media","2")[0],404)
        job=self.wait_job(id_)
        self.assertEqual(job["status"],"completed",job)
        self.assertEqual(job["engine"],"ffmpeg-cpu")
        self.assertEqual((job["output"]["width"],job["output"]["height"]),(360,640))
        output=self.path/"preview.mp4";output.write_bytes(self.req("GET","/v1/jobs/"+id_+"/media")[1])
        for timestamp in ("0.2","1.2"):
            pixel=cmd("ffmpeg","-v","error","-ss",timestamp,"-i",output,"-frames:v","1","-vf","scale=1:1","-f","rawvideo","-pix_fmt","rgb24","-")
            r,g,b=pixel
            if timestamp=="0.2":self.assertGreater(r,g+90)
            else:self.assertLess(max(pixel)-min(pixel),6)
        samples=cmd("ffmpeg","-v","error","-i",output,"-vn","-f","s16le","-")
        self.assertGreater(len(set(samples)),100)
        code,result=self.req("POST","/v1/jobs",body={"plan":plan,"mode":"final"});self.assertEqual(code,202,result)
        finale=self.wait_job(result["job"]["id"]);self.assertEqual(finale["status"],"completed",finale)
        expect=(720,1280) if PROFILE_NAME=="railway-free" else (360,640)
        self.assertEqual((finale["output"]["width"],finale["output"]["height"]),expect)
        self.assertEqual(finale["output"]["durationMs"],job["output"]["durationMs"])
        # Restart durability: data persists if mounted (Railway). Simulated
        # persisted partial status is explicitly failed and scratch removed.
        self.stop_server()
        crashid="a"*32;interrupted=self.root/("1"*64)/"jobs"/crashid;interrupted.mkdir()
        (interrupted/"state.json").write_text(json.dumps({"job":{"id":crashid,"status":"running","mode":"preview"},"sourceId":source["id"],"updated":int(time.time())}))
        (interrupted/"media.mp4").write_bytes(b"unfinished")
        self.start_server()
        self.assertEqual(self.req("GET","/v1/jobs/"+id_)[1]["job"]["status"],"completed")
        self.assertEqual(self.req("GET","/v1/jobs/"+crashid)[1]["job"]["status"],"failed")
        self.assertFalse((interrupted/"media.mp4").exists())
        for j in (id_,finale["id"],crashid):self.assertEqual(self.req("DELETE","/v1/jobs/"+j)[0],200)
        for a in (source,ref):self.assertEqual(self.req("DELETE","/v1/assets/"+a["id"])[0],200)
        self.assertEqual(self.req("GET","/v1/jobs/"+id_)[0],404)
        if self.peak_rss:self.assertLess(self.peak_rss,400*2**20,"Worker RSS headroom exceeded")

if __name__=="__main__":unittest.main(verbosity=2)
