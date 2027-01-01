"""Maximum Render Quick captioned output test on approximate .1 CPU."""
import json
import os
from pathlib import Path
import shutil
import unittest
from test_profiles import Constrained, PROFILE_NAME, cmd
from test_professional import make_motion, rgb, bright_roi, energy_at


class QuickUpperBound(Constrained):
    def test_profile(self):
        self.assertEqual(PROFILE_NAME,"render-free-light")
        self.assertEqual(self.req("GET","/v1/capabilities")[1]["features"],
                         {"editPlanVersions":[1,2],"captions":True,"speedRamps":False,"beatHints":True})
        make_motion(self.source,360,640,8)
        self.assertLess(self.source.stat().st_size,4*1024*1024)
        source=self.upload(self.source,"source")
        plan={"version":2,"sourceId":source["id"],"aspect":"9:16","segments":[
            {"startMs":0,"endMs":2000,"speed":1,"grade":"neutral","transition":"cut"},
            {"startMs":2000,"endMs":4000,"speed":1,"grade":"neutral","transition":"cut"},
            {"startMs":4000,"endMs":6000,"speed":1,"grade":"contrast","transition":"fade"}],
            "captions":[{"startMs":200,"endMs":2800,"text":"A CLEANER RHYTHM","style":"kinetic"},
                        {"startMs":3300,"endMs":5800,"text":"CUT WITH INTENT","style":"clean"}],
            "rationale":"Maximum light synthetic output proof"}
        c,res=self.req("POST","/v1/jobs",body={"plan":plan,"mode":"final"})
        self.assertEqual(c,202,res)
        job=self.wait_job(res["job"]["id"])
        self.assertEqual(job["status"],"completed",job)
        self.assertEqual(job["output"]["durationMs"],6000)
        path=self.path/"maximum.mp4";path.write_bytes(self.req("GET","/v1/jobs/"+job["id"]+"/media")[1])
        meta=json.loads(cmd("ffprobe","-v","error","-show_streams","-of","json",path))
        v=next(x for x in meta["streams"] if x["codec_type"]=="video")
        a=next(x for x in meta["streams"] if x["codec_type"]=="audio")
        self.assertEqual(int(v["nb_frames"]),144)
        self.assertLess(abs(float(a["duration"])-6),.05)
        for t in (.5,2.4,3.7,4.7):
            self.assertGreater(bright_roi(rgb(path,t))[0],70)
        for t in (0,3.0,5.9):
            self.assertLess(bright_roi(rgb(path,t))[0],10)
        self.assertTrue(all(x>1000 for x in energy_at(path,[.6,1.4,3.1,4.3,5.5])))
        proof=os.environ.get("MEGAN_TEST_PROOF_DIR")
        if proof: shutil.copyfile(path,Path(proof)/"render-light-v2-max.mp4")
        if self.peak_rss:self.assertLess(self.peak_rss,400*2**20)


class StandardUpperBound(Constrained):
    def test_profile(self):
        self.assertEqual(PROFILE_NAME,"railway-free")
        self.assertTrue(self.req("GET","/v1/capabilities")[1]["features"]["speedRamps"])
        make_motion(self.source,720,1280,12)
        self.assertLess(self.source.stat().st_size,12*1024*1024)
        source=self.upload(self.source,"source")
        segs=[{"startMs":i*2000,"endMs":(i+1)*2000,"speed":1,"grade":"contrast" if i==5 else "neutral","transition":"cut"} for i in range(6)]
        segs[1]["speedRamp"]=[.75,1,1.5]
        plan={"version":2,"sourceId":source["id"],"aspect":"9:16","segments":segs,
              "captions":[{"startMs":200,"endMs":3700,"text":"MOVE WITH INTENT","style":"clean"},
                          {"startMs":4100,"endMs":7300,"text":"PACE BUILDS","style":"kinetic"},
                          {"startMs":7900,"endMs":11600,"text":"PRECISION IN MOTION","style":"clean"}],
              "rationale":"Maximum Standard source and ramp timing proof"}
        c,res=self.req("POST","/v1/jobs",body={"plan":plan,"mode":"final"})
        self.assertEqual(c,202,res)
        job=self.wait_job(res["job"]["id"])
        self.assertEqual(job["status"],"completed",job)
        self.assertEqual(job["output"]["durationMs"],12000)
        path=self.path/"maximum-standard.mp4";path.write_bytes(self.req("GET","/v1/jobs/"+job["id"]+"/media")[1])
        meta=json.loads(cmd("ffprobe","-v","error","-show_streams","-of","json",path))
        v=next(x for x in meta["streams"] if x["codec_type"]=="video")
        a=next(x for x in meta["streams"] if x["codec_type"]=="audio")
        self.assertEqual(int(v["nb_frames"]),288)
        self.assertLess(abs(float(a["duration"])-12),.05)
        for t in (.8,2.8,5.7,8.7):
            self.assertGreater(bright_roi(rgb(path,t))[0],70)
        self.assertTrue(all(x>1000 for x in energy_at(path,[.6,1.4,4.3,5.5])))
        proof=os.environ.get("MEGAN_TEST_PROOF_DIR")
        if proof: shutil.copyfile(path,Path(proof)/"railway-v2-max.mp4")
        if self.peak_rss:self.assertLess(self.peak_rss,400*2**20)


if __name__=="__main__":
    cls=QuickUpperBound if PROFILE_NAME=="render-free-light" else StandardUpperBound
    result=unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite([cls("test_profile")]))
    raise SystemExit(0 if result.wasSuccessful() else 1)
