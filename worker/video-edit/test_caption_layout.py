"""Native fixed font proof across all supported safe framing ratios."""
from pathlib import Path
import tempfile
import unittest
import server
import captions


class LayoutProof(unittest.TestCase):
    def test_native_aspects_and_literal_punctuation(self):
        charset=captions.startup_probe(server.run_media,server.ffmpeg)
        text="YOUR SITE'S FIRST IMPRESSION!"
        for aspect,(w,h) in server.ASPECTS.items():
            with self.subTest(aspect=aspect),tempfile.TemporaryDirectory() as t:
                scratch=Path(t)
                entries=[{"startMs":0,"endMs":600,"text":text,"style":"kinetic"}]
                captions.validate_entries(entries,600,2,w,h,charset)
                prepared=captions.prepare(entries,w,h,scratch)
                vf=captions.filters_for_segment(prepared,w,h,0,15)
                self.assertNotIn(text,vf)
                self.assertIn("textfile=caption-00.txt:expansion=none",vf)
                raw,_=server.ffmpeg("-v","error","-f","lavfi","-i",f"color=black:s={w}x{h}:r=24:d=0.6",
                                    "-vf",vf,"-ss","0.3","-frames:v","1","-threads","1","-f","rawvideo","-pix_fmt","rgb24","-",
                                    cwd=scratch,timeout=30)
                self.assertEqual(len(raw),w*h*3)
                pixels=[i//3 for i in range(0,len(raw),3) if min(raw[i:i+3])>140]
                self.assertGreater(len(pixels),100)
                xs=[x%w for x in pixels];ys=[y//w for y in pixels]
                self.assertGreater(min(xs),w*.07)
                self.assertLess(max(xs),w*.93)
                self.assertGreater(min(ys),h*.63)
                self.assertLess(max(ys),h*.81)
                print(aspect,"native glyph bbox",(min(xs),min(ys),max(xs),max(ys)),flush=True)

    def test_feature_gate_no_font(self):
        before=server.CAPTION_CHARSET
        try:
            server.CAPTION_CHARSET=frozenset()
            self.assertEqual(server.edit_features(),{"editPlanVersions":[1],"captions":False,"speedRamps":False,"beatHints":True})
            plan={"version":2,"sourceId":"a"*32,"aspect":"9:16","segments":[
                {"startMs":0,"endMs":1000,"speed":1,"grade":"neutral","transition":"cut"}],
                "captions":[],"rationale":""}
            with self.assertRaises(server.PublicError):
                server.validate_plan(plan,{"id":"a"*32,"role":"source","durationMs":2000})
        finally:
            server.CAPTION_CHARSET=before


if __name__=="__main__":
    unittest.main(verbosity=2)
