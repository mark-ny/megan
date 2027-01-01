"""One-core real max-duration test pattern render; optional duty-cycle throttle."""
from test_profiles import Constrained, TEST_PROFILE, PROFILE_NAME, cmd
import time,unittest

class UpperBound(Constrained):
    # Reuse authenticated test infrastructure without repeating short test.
    def test_profile(self):
        size="1280x720" if PROFILE_NAME=="railway-free" else "640x360"
        duration=TEST_PROFILE.max_duration_ms/1000
        cmd("ffmpeg","-v","error","-y","-f","lavfi","-i",f"testsrc2=s={size}:r=24:d={duration}",
            "-f","lavfi","-i",f"sine=frequency=480:sample_rate=48000:duration={duration}",
            "-c:v","libx264","-preset","veryfast","-threads","1","-crf","30",
            "-pix_fmt","yuv420p","-c:a","aac","-shortest",self.source)
        self.assertLess(self.source.stat().st_size,TEST_PROFILE.max_asset_bytes)
        print(f"{PROFILE_NAME} max-duration patterned source bytes={self.source.stat().st_size}",flush=True)
        source=self.upload(self.source,"source")
        plan={"version":1,"sourceId":source["id"],"aspect":"9:16","segments":[
            {"startMs":0,"endMs":TEST_PROFILE.max_output_ms,"speed":1,
             "grade":"contrast","transition":"cut"}],"rationale":"Patterned source load proof"}
        code,result=self.req("POST","/v1/jobs",body={"plan":plan,"mode":"final"})
        self.assertEqual(code,202,result)
        job=self.wait_job(result["job"]["id"])
        self.assertEqual(job["status"],"completed",job)
        self.assertEqual(job["output"]["durationMs"],TEST_PROFILE.max_output_ms)
        self.assertEqual(job["output"]["height"],1280 if PROFILE_NAME=="railway-free" else 640)
        self.assertGreater(len(self.req("GET","/v1/jobs/"+job["id"]+"/media")[1]),0)

if __name__=="__main__":
    suite=unittest.TestSuite([UpperBound("test_profile")])
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    raise SystemExit(0 if result.wasSuccessful() else 1)
