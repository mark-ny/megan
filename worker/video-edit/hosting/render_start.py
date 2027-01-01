"""Render-only start guard. Never acquires privileges or handles user media."""
from __future__ import annotations

import ctypes
import os
from pathlib import Path
import re
import stat
import sys

WORKER_UID = 10001
WORKER_GID = 10001


class StartupError(Exception):
    pass


def process_status() -> dict[str, str]:
    return dict(line.split(":", 1) for line in Path("/proc/self/status").read_text().splitlines() if ":" in line)


def validate_status(status: dict[str, str], *, check_no_new_privs: bool) -> None:
    try:
        if list(map(int, status["Uid"].split())) != [WORKER_UID] * 4:
            raise StartupError("Render worker must start as UID 10001.")
        if list(map(int, status["Gid"].split())) != [WORKER_GID] * 4:
            raise StartupError("Render worker must start as GID 10001.")
        if set(map(int, status["Groups"].split())) - {WORKER_GID}:
            raise StartupError("Render worker has unexpected supplementary groups.")
        for key in ("CapEff", "CapPrm", "CapInh", "CapAmb"):
            if int(status[key].strip(), 16) != 0:
                raise StartupError("Render worker has capabilities; startup refused.")
        if check_no_new_privs and status["NoNewPrivs"].strip() != "1":
            raise StartupError("Render worker no-new-privileges guard missing.")
    except (KeyError, ValueError, TypeError):
        raise StartupError("Render worker process security status unavailable.") from None


def enable_no_new_privs() -> None:
    # Unprivileged, irreversible flag; inherited across fork/exec. An allowed
    # capability *bounding* set cannot grant privileges to this process once
    # actual effective/permitted/inheritable/ambient sets are zero and this
    # flag is set. No attempt to mutate the provider-owned bounding set.
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(38, 1, 0, 0, 0) != 0:  # PR_SET_NO_NEW_PRIVS
        raise StartupError("Render worker cannot enable no-new-privileges.")


def validate_storage() -> None:
    parent = Path("/data")
    if parent.is_symlink() or not parent.is_dir():
        raise StartupError("Render worker private data parent unavailable.")
    for path in (parent / "private", parent / "tmp"):
        s = path.stat(follow_symlinks=False)
        if (not stat.S_ISDIR(s.st_mode) or stat.S_IMODE(s.st_mode) != 0o700
                or s.st_uid != WORKER_UID or s.st_gid != WORKER_GID
                or not os.access(path, os.W_OK | os.X_OK)):
            raise StartupError("Render worker private storage permissions invalid.")


def main() -> None:
    if (os.environ.get("MEGAN_VIDEO_EDIT_PROFILE") != "render-free-light"
            or os.environ.get("MEGAN_VIDEO_EDIT_DATA_DIR") != "/data/private"
            or os.environ.get("TMPDIR") != "/data/tmp"):
        raise StartupError("Render worker requires its constrained ephemeral profile.")
    port = os.environ.get("PORT", "")
    if not re.fullmatch(r"[0-9]{1,5}", port) or not 1024 <= int(port) <= 65535:
        raise StartupError("Render worker port is invalid.")
    validate_status(process_status(), check_no_new_privs=False)
    enable_no_new_privs()
    validate_status(process_status(), check_no_new_privs=True)
    validate_storage()
    # Existing server retains independent non-root and libseccomp-guarded
    # FFmpeg startup check. This exec inherits no-new-privileges.
    os.execv("/usr/bin/python3", ["/usr/bin/python3", "/app/server.py", "--host", "0.0.0.0", "--port", port])


if __name__ == "__main__":
    try:
        main()
    except (StartupError, OSError) as err:
        # Fixed safe diagnostics only (OS exceptions can expose internal paths).
        print(str(err) if isinstance(err, StartupError) else "Render worker startup guard failed.", file=sys.stderr)
        raise SystemExit(78)
