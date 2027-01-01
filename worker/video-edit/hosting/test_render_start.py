import os
from pathlib import Path
import subprocess
import sys
import unittest
from render_start import StartupError, validate_status


class RenderStartupGuardTests(unittest.TestCase):
    def setUp(self):
        self.valid = {"Uid": "10001 10001 10001 10001", "Gid": "10001 10001 10001 10001",
                      "Groups": "10001", "CapEff": "0000000000000000",
                      "CapPrm": "0000000000000000", "CapInh": "0000000000000000",
                      "CapAmb": "0000000000000000", "CapBnd": "00000000a80425fb", "NoNewPrivs": "1"}

    def test_status_fail_closed(self):
        validate_status(self.valid, check_no_new_privs=True)
        for key, value in (("Uid", "0 0 0 0"), ("Gid", "0 0 0 0"), ("Groups", "0 10001"),
                           ("CapEff", "1"), ("CapPrm", "1"), ("CapInh", "1"), ("CapAmb", "1"),
                           ("NoNewPrivs", "0")):
            with self.subTest(key=key), self.assertRaises(StartupError):
                validate_status({**self.valid, key: value}, check_no_new_privs=True)
        for omitted in self.valid.keys() - {"CapBnd"}:
            with self.subTest(omitted=omitted), self.assertRaises(StartupError):
                validate_status({k: v for k, v in self.valid.items() if k != omitted}, check_no_new_privs=True)

    def test_actual_no_new_privs_and_exec(self):
        # Local non-root host may have a different UID. Test real irreversible
        # prctl flag and its inheritance without weakening production UID gate.
        snippet = """
from render_start import enable_no_new_privs
import os,sys
enable_no_new_privs()
probe = "from pathlib import Path; s=dict(l.split(':',1) for l in Path('/proc/self/status').read_text().splitlines() if ':' in l); assert s['NoNewPrivs'].strip()=='1'"
os.execv(sys.executable,[sys.executable,'-c',probe])
"""
        child = subprocess.run([sys.executable, "-c", snippet], cwd=Path(__file__).parent,
                               capture_output=True, text=True)
        self.assertEqual(child.returncode, 0, child.stderr)

    @unittest.skipIf(os.getuid()==10001, "Host is already worker UID")
    def test_wrong_runtime_uid_refuses_start(self):
        path=Path(__file__).with_name("render_start.py")
        child=subprocess.run([sys.executable,str(path)],capture_output=True,text=True,
            env={**os.environ,"MEGAN_VIDEO_EDIT_PROFILE":"render-free-light",
                 "MEGAN_VIDEO_EDIT_DATA_DIR":"/data/private","TMPDIR":"/data/tmp","PORT":"8080"})
        self.assertEqual(child.returncode,78,child.stderr)
        self.assertIn("UID 10001",child.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
