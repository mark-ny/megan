"""Reviewed Linux-only subprocess guard; invokes fixed ffmpeg/prlimit entrypoints.
No shell, no ambient provider secrets, fail closed if syscall filter unavailable.
"""
import ctypes
import errno
import os
import signal
import sys


def main():
    parent = int(sys.argv[1])
    argv = sys.argv[2:]
    libc = ctypes.CDLL(None, use_errno=True)
    # Ensure ffmpeg cannot survive the worker's death (including SIGKILL).
    if libc.prctl(1, signal.SIGKILL, 0, 0, 0) != 0 or os.getppid() != parent:
        raise SystemExit(126)
    # No network sockets, including Unix sockets, can be created by the media
    # subprocess tree; child has no inherited socket descriptors.
    sec = ctypes.CDLL("libseccomp.so.2", use_errno=True)
    sec.seccomp_init.argtypes = [ctypes.c_uint32]
    sec.seccomp_init.restype = ctypes.c_void_p
    sec.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    sec.seccomp_syscall_resolve_name.restype = ctypes.c_int
    sec.seccomp_rule_add.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
    sec.seccomp_rule_add.restype = ctypes.c_int
    sec.seccomp_load.argtypes = [ctypes.c_void_p]
    sec.seccomp_load.restype = ctypes.c_int
    sec.seccomp_release.argtypes = [ctypes.c_void_p]
    ctx = sec.seccomp_init(0x7FFF0000)  # SCMP_ACT_ALLOW
    if not ctx:
        raise SystemExit(126)
    try:
        for name in (b"socket", b"socketpair", b"connect", b"bind", b"listen",
                     b"accept", b"accept4", b"sendto", b"sendmsg", b"sendmmsg",
                     b"recvfrom", b"recvmsg", b"recvmmsg", b"socketcall"):
            num = sec.seccomp_syscall_resolve_name(name)
            if num >= 0 and sec.seccomp_rule_add(ctx, 0x00050000 | errno.EPERM, num, 0) != 0:
                raise SystemExit(126)
        if sec.seccomp_load(ctx) != 0:
            raise SystemExit(126)
    finally:
        sec.seccomp_release(ctx)
    os.execv(argv[0], argv)


if __name__ == "__main__":
    main()
