"""Local CPU worker for Megan Video Studio. No remote model/media calls."""
from __future__ import annotations

import argparse
import base64
import binascii
import hashlib
import fcntl
import hmac
import json
import math
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import socket
import struct
import sys
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs
from integrations import configured_concat, concat_assemble, make_otio
from profiles import PROFILE, MIB
import captions

MAX_BYTES = PROFILE.max_asset_bytes
MAX_JSON = 32 * 1024
MAX_DURATION = PROFILE.max_duration_ms
MAX_RESULTS = 80
ENGINE = "ffmpeg-cpu"
ID = re.compile(r"[0-9a-f]{32}\Z")
OWNER = re.compile(r"[0-9a-f]{64}\Z")
MIMES = {"video/mp4": "mov", "video/quicktime": "mov", "video/webm": "matroska"}
GRADES = {
    "neutral": "null",
    "warm": "colorbalance=rs=0.065:gs=0.015:bs=-0.055",
    "cool": "colorbalance=rs=-0.055:gs=0.005:bs=0.075",
    "contrast": "eq=contrast=1.13:saturation=1.07",
    "mono": "hue=s=0",
}
SPEEDS = {0.5, 0.75, 1, 1.25, 1.5, 2}
ASPECTS = {"9:16": (360, 640), "16:9": (640, 360), "1:1": (360, 360)}
ACTIVE = {"queued", "running"}
FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")
PRLIMIT = shutil.which("prlimit")
OPERATION = threading.local()
CAPTION_CHARSET = frozenset()


def edit_features():
    ready=bool(CAPTION_CHARSET)
    return {"editPlanVersions":[1,2] if ready else [1],"captions":ready,
            "speedRamps":ready and PROFILE.name!="render-free-light","beatHints":True}


class PublicError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def now():
    return int(time.time())


def b64decode(value):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        raise ValueError("encoding")
    return base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)


def owner_from_token(token, secret, origin):
    try:
        if len(token) > 2048:
            raise ValueError()
        first, sig = token.split(".")
        expected = hmac.digest(secret.encode("utf-8"), first.encode("ascii"), "sha256")
        if not hmac.compare_digest(expected, b64decode(sig)):
            raise ValueError()
        claims = strict_json(b64decode(first))
        if not isinstance(claims, dict) or set(claims) != {"aud", "sub", "iat", "exp", "origin"}:
            raise ValueError()
        if claims["aud"] != "megan-video-edit" or claims["origin"] != origin:
            raise ValueError()
        if not isinstance(claims["sub"], str) or not OWNER.fullmatch(claims["sub"]):
            raise ValueError()
        iat, exp, current = claims["iat"], claims["exp"], now()
        if type(iat) is not int or type(exp) is not int or not iat <= current + 5 or not current < exp <= iat + 900 or exp <= iat:
            raise ValueError()
        return claims["sub"]
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError, binascii.Error):
        raise PublicError("Invalid or expired worker session.", 401) from None


def strict_json(data):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("Duplicate key")
            result[key] = value
        return result
    return json.loads(data, object_pairs_hook=pairs,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError("Nonfinite number")))


def atomic_write(path, value):
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "w") as file:
            json.dump(value, file, separators=(",", ":"), allow_nan=False)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def run_media(argv, timeout=90, cancel=None, output_limit=16 * 1024 * 1024, cwd=None):
    # FFmpeg gets only reviewed fixed arguments and local paths. prlimit bounds
    # address space, CPU, and file output; process group handles cancellation.
    if cancel and cancel.is_set():
        raise PublicError("Job cancelled.")
    if PROFILE.constrained and hasattr(OPERATION, "deadline"):
        timeout = min(timeout, max(0.01, OPERATION.deadline - time.monotonic()))
    if PRLIMIT:
        argv = [PRLIMIT, "--as="+str(PROFILE.child_as), "--fsize="+str(PROFILE.child_file),
                "--cpu=" + str(math.ceil(timeout + 10)), "--", *argv]
    argv = [sys.executable, str(Path(__file__).with_name("media_exec.py")), str(os.getpid()), *argv]
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=out, stderr=err,
                                cwd=cwd, start_new_session=True, env={"PATH": "/usr/bin:/bin", "LANG": "C",
                                                            "HOME": "/nonexistent"})
        deadline = time.monotonic() + timeout
        try:
            while proc.poll() is None:
                if cancel and cancel.is_set():
                    raise PublicError("Job cancelled.")
                if time.monotonic() >= deadline:
                    raise PublicError("Media operation exceeded its time limit.")
                time.sleep(0.05)
            if proc.returncode:
                raise PublicError("Media operation could not decode or render the supplied video.")
            if out.tell() > output_limit or err.tell() > output_limit:
                raise PublicError("Media analysis exceeded its output limit.")
            out.seek(0)
            err.seek(0)
            return out.read(), err.read()
        finally:
            if proc.poll() is None:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()


def ffmpeg(*args, **kwargs):
    return run_media([FFMPEG, "-nostdin", "-hide_banner", "-y", "-filter_threads", "1",
                      "-filter_complex_threads", "1", *map(str, args)], **kwargs)


def input_args(path, fmt):
    args = ["-protocol_whitelist", "file,pipe", "-format_whitelist", "mov,matroska,webm",
            "-f", fmt, "-threads", str(PROFILE.media_threads)]
    if fmt == "mov":
        # Never follow QuickTime data references into filesystem/network.
        args += ["-enable_drefs", "0", "-use_absolute_path", "0"]
    return args + ["-i", str(path)]


def verify_magic(path, fmt):
    with path.open("rb") as fp:
        header = fp.read(4096)
    if fmt == "mov":
        if len(header) < 12 or header[4:8] not in {b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip"}:
            raise PublicError("Only MP4 or QuickTime video containers are supported.")
    else:
        # The matroska demuxer also accepts MKV, so verify the bounded EBML
        # header declares WebM (DocType ID 0x4282, 4-byte "webm" value).
        if not header.startswith(b"\x1a\x45\xdf\xa3") or b"\x42\x82\x84webm" not in header[:1024]:
            raise PublicError("Only WebM video containers are supported.")


def probe(path, fmt, cancel=None):
    verify_magic(path, fmt)
    data, _ = run_media([FFPROBE, "-v", "error", *input_args(path, fmt),
                        "-show_format", "-show_streams", "-of", "json"], timeout=20, cancel=cancel)
    try:
        obj = strict_json(data)
        streams = obj["streams"]
        vs = [s for s in streams if s["codec_type"] == "video"]
        aud = [s for s in streams if s["codec_type"] == "audio"]
        if len(vs) != 1 or len(aud) > 1 or len(streams) != len(vs) + len(aud):
            raise ValueError()
        v = vs[0]
        if v.get("disposition", {}).get("attached_pic") or v["codec_name"] not in {
            "h264", "hevc", "vp8", "vp9", "av1", "mpeg4", "prores", "mjpeg"
        }:
            raise ValueError()
        if PROFILE.constrained and v["codec_name"] not in {"h264","vp8","vp9"}:
            raise ValueError()
        duration = float(obj["format"]["duration"])
        if not math.isfinite(duration) or not 0.3 <= duration <= MAX_DURATION/1000:
            raise ValueError()
        if not 1 <= v["width"] <= PROFILE.max_dim or not 1 <= v["height"] <= PROFILE.max_dim:
            raise ValueError()
        if PROFILE.constrained:
            w,h=v["width"],v["height"]
            if w*h > PROFILE.max_pixels or min(w,h)<64 or max(w,h)>4*min(w,h):
                raise ValueError()
        fps = float(Fraction(v["avg_frame_rate"]))
        if not math.isfinite(fps) or not 1 <= fps <= PROFILE.max_fps:
            raise ValueError()
        if aud and (int(aud[0]["sample_rate"]) > 192000 or int(aud[0]["channels"]) > 8):
            raise ValueError()
        if PROFILE.constrained and aud and (int(aud[0]["sample_rate"]) > 96000 or int(aud[0]["channels"]) > 2):
            raise ValueError()
        # Treat non-video tail as invalid; prevents copying stale video through end.
        video_duration = float(v.get("duration", duration))
        if not math.isfinite(video_duration) or abs(video_duration - duration) > max(0.2, 2/fps):
            raise ValueError()
        return {"durationMs": round(min(duration, video_duration)*1000), "width": v["width"],
                "height": v["height"], "fps": round(fps, 5), "hasAudio": bool(aud)}, obj
    except (ValueError, ZeroDivisionError, KeyError, TypeError, OverflowError):
        raise PublicError("Unsupported or out-of-range video metadata.") from None


def timestamps(items, duration):
    return sorted(set(x for x in items if 0 <= x < duration))[:MAX_RESULTS]


def energy_timing(pcm, duration):
    # Actual 8kHz mono PCM transient candidates; this is not a beat grid.
    # Short 25ms windows + local adaptive baseline catch quiet-to-loud
    # transitions without inventing music or claiming semantic rhythm.
    from array import array
    samples=array("h")
    samples.frombytes(pcm[:len(pcm)//2*2])
    if sys.byteorder!="little":
        samples.byteswap()
    energy=[]
    stride=200
    for i in range(0,len(samples),stride):
        window=samples[i:i+stride]
        if window:
            energy.append(math.sqrt(sum(x*x for x in window)/len(window)))
    if not energy:
        return []
    floor=max(80.0,sorted(energy)[len(energy)//2]*0.25)
    peaks=[]
    for i in range(1,len(energy)):
        history=sorted(energy[max(0,i-6):i])
        baseline=history[len(history)//2]
        previous=energy[i-1]
        if (energy[i]>=floor and energy[i]>previous*1.55+20
                and energy[i]>baseline*1.30+20):
            t=i*25
            if not peaks or t-peaks[-1]>=150:
                peaks.append(t)
    return timestamps(peaks,duration)


def analyze(path, fmt, asset_id, role, sheet, cancel=None):
    meta, _ = probe(path, fmt, cancel)
    dur = meta["durationMs"]
    ffargs = input_args(path, fmt)
    # Full decoded source sampled at max 12 fps in 320px frame space for scene
    # changes. Explicit first timestamp 0 denotes first shot, not detected cut.
    _, log = ffmpeg("-v", "info", "-xerror", *ffargs, "-map", "0:v:0", "-an", "-sn", "-dn",
                    "-vf", "fps=12,scale=320:180:force_original_aspect_ratio=decrease,select='gt(scene,0.3)',showinfo",
                    "-f", "null", "-", timeout=120, cancel=cancel)
    scene = [round(float(s)*1000) for s in re.findall(rb"pts_time:([0-9.]+)", log)]
    beats = []
    if meta["hasAudio"]:
        pcm, _ = ffmpeg("-v", "error", "-xerror", *ffargs, "-map", "0:a:0", "-vn",
                        "-ac", "1", "-ar", "8000", "-f", "s16le", "-", timeout=90, cancel=cancel,
                        output_limit=2 * 1024 * 1024)
        beats = energy_timing(pcm, dur)
    # Fixed 3x3 grid sampled across local video, 600x~420 maximum JPEG.
    freq = min(24.0, 9/(dur/1000))
    filter_ = (f"fps={freq:.8f},scale=196:136:force_original_aspect_ratio=decrease,"
               "pad=196:136:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,"
               "tile=3x3:padding=2:margin=2:color=black")
    ffmpeg("-v", "error", "-xerror", *ffargs, "-map", "0:v:0", "-an", "-vf", filter_,
           "-frames:v", "1", "-q:v", "4", "-threads", "1", sheet, timeout=90, cancel=cancel)
    if not sheet.is_file() or not 0 < sheet.stat().st_size <= 256*1024:
        raise PublicError("Could not create a bounded local contact sheet.")
    return {"id": asset_id, "role": role, **meta,
            "shotsMs": timestamps([0, *scene], dur), "beatsMs": beats}


TICKS = {0.5:60,0.75:40,1:30,1.25:24,1.5:20,2:15}


def expanded_segments(plan):
    """Already-validated source segments; fade at original boundaries only."""
    out=[]
    for p in plan["segments"]:
        if "speedRamp" not in p:
            out.append(p)
            continue
        a,b=p["startMs"],p["endMs"]
        n=len(p["speedRamp"])
        for i,speed in enumerate(p["speedRamp"]):
            out.append({"startMs":a+(b-a)*i//n,"endMs":a+(b-a)*(i+1)//n,
                        "speed":speed,"grade":p["grade"],
                        "transition":p["transition"] if i==0 else "cut"})
    return out


def segment_frames(p,version):
    span=p["endMs"]-p["startMs"]
    if version==1:
        return round(span/p["speed"]*24/1000)
    return round(Fraction(span*TICKS[p["speed"]]*24,30000))


def validate_plan(plan, asset):
    if not isinstance(plan, dict) or type(plan.get("version")) is not int:
        raise PublicError("Invalid edit plan.")
    version=plan["version"]
    required={"version", "sourceId", "aspect", "segments", "rationale"}
    if version==2:
        if not CAPTION_CHARSET:
            raise PublicError("Professional edit features are unavailable on this worker.")
        required.add("captions")
    elif version!=1:
        raise PublicError("Unsupported edit plan version.")
    if set(plan)!=required:
        raise PublicError("Invalid edit plan.")
    if asset["role"] != "source" or plan["sourceId"] != asset["id"]:
        raise PublicError("Only the owning source video may be rendered.")
    if not isinstance(plan["aspect"], str) or plan["aspect"] not in ASPECTS:
        raise PublicError("Invalid aspect ratio.")
    if not isinstance(plan["rationale"], str) or not 0 <= len(plan["rationale"]) <= 4000:
        raise PublicError("Invalid rationale.")
    pieces = plan["segments"]
    if not isinstance(pieces, list) or not 1 <= len(pieces) <= PROFILE.max_segments:
        raise PublicError(f"An edit requires one to {PROFILE.max_segments} segments.")
    ramps=0
    for p in pieces:
        if not isinstance(p, dict):
            raise PublicError("Invalid segment fields.")
        keys={"startMs","endMs","speed","grade","transition"}
        if version==2 and "speedRamp" in p:
            keys.add("speedRamp")
        if set(p)!=keys:
            raise PublicError("Invalid segment fields.")
        a,b,speed=p["startMs"],p["endMs"],p["speed"]
        if type(a) is not int or type(b) is not int or not 0 <= a < b <= asset["durationMs"] or b-a < 300:
            raise PublicError("Segment is outside the actual source duration.")
        if type(speed) not in (int, float) or speed not in SPEEDS:
            raise PublicError("Unsupported segment speed.")
        if not isinstance(p["grade"], str) or p["grade"] not in GRADES:
            raise PublicError("Unsupported grade.")
        if not isinstance(p["transition"], str) or p["transition"] not in {"cut", "fade"}:
            raise PublicError("Unsupported transition.")
        if "speedRamp" in p:
            ramps+=1
            r=p["speedRamp"]
            if PROFILE.name=="render-free-light" or ramps>1:
                raise PublicError("This edit does not support another speed ramp.")
            if not isinstance(r,list) or len(r) not in (3,4) or any(type(x) not in (int,float) or x not in SPEEDS for x in r):
                raise PublicError("Speed ramps require three or four supported speeds.")
            if r==[r[0]]*len(r) or not (all(x<=y for x,y in zip(r,r[1:])) or all(x>=y for x,y in zip(r,r[1:]))):
                raise PublicError("Speed ramp must rise or fall monotonically with different speeds.")
            if (b-a)//len(r)<300:
                raise PublicError("Each speed ramp step requires at least 300ms of source.")
    expanded=expanded_segments(plan)
    frames=sum(segment_frames(p,version) for p in expanded)
    if version==2:
        ticks=sum((p["endMs"]-p["startMs"])*TICKS[p["speed"]] for p in expanded)
        if ticks > PROFILE.max_output_ms*30 or frames*1000 > PROFILE.max_output_ms*24:
            raise PublicError(f"Edit exceeds the {PROFILE.max_output_ms//1000}-second output limit.")
        duration_ms=min(ticks//30,frames*1000//24)
        try:
            captions.validate_entries(plan["captions"],duration_ms,
                2 if PROFILE.name=="render-free-light" else 3,*ASPECTS[plan["aspect"]],CAPTION_CHARSET)
        except captions.CaptionError as err:
            raise PublicError(str(err)) from None
    else:
        total=sum((p["endMs"]-p["startMs"])/p["speed"] for p in expanded)
        if total > PROFILE.max_output_ms or frames > PROFILE.max_output_ms*24/1000:
            raise PublicError(f"Edit exceeds the {PROFILE.max_output_ms//1000}-second output limit.")
    return frames


def render(path, fmt, asset, plan, mode, directory, callback, cancel, concat_bin=None):
    expected = validate_plan(plan, asset)
    width, height = ASPECTS[plan["aspect"]]
    if mode == "final" and PROFILE.max_resolution == 720:
        width *= 2
        height *= 2
    scratch = directory / "scratch"
    scratch.mkdir()
    listing = []
    pieces=expanded_segments(plan)
    version=plan["version"]
    prepared=captions.prepare(plan["captions"],width,height,scratch) if version==2 else []
    offset=0
    pcm_path = scratch / "all.pcm"
    with pcm_path.open("wb") as audio:
        for i, p in enumerate(pieces):
            count = segment_frames(p,version)
            seconds = count/24
            start = p["startMs"]/1000
            length = (p["endMs"]-p["startMs"])/1000
            name = f"segment-{i:02d}.mp4"
            destination = scratch / name
            speed = p["speed"]
            vf = (f"trim=duration={length:.9f},setpts=(PTS-STARTPTS)/{speed},fps=24,"
                  f"scale={width}:{height}:force_original_aspect_ratio=increase,"
                  f"crop={width}:{height},setsar=1,{GRADES[p['grade']]},"
                  f"tpad=stop_mode=clone:stop_duration=0.09,trim=end_frame={count},setpts=N/(24*TB)")
            fade = min(0.18, seconds/3)
            # Fade marks entrance to this segment; exit of prior segment also
            # fades if the following segment requests a fade.
            fade_in = p["transition"] == "fade"
            fade_out = i+1 < len(pieces) and pieces[i+1]["transition"] == "fade"
            if fade_in:
                vf += f",fade=t=in:st=0:d={fade:.9f}"
            if fade_out:
                vf += f",fade=t=out:st={seconds-fade:.9f}:d={fade:.9f}"
            text_filters=captions.filters_for_segment(prepared,width,height,offset,count)
            if text_filters:
                vf+=","+text_filters
            ffmpeg("-v", "error", "-ss", f"{start:.9f}", *input_args(path, fmt),
                   "-map", "0:v:0", "-an", "-sn", "-dn", "-vf", vf, "-frames:v", count,
                   "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20",
                   *(["-maxrate","3M","-bufsize","3M"] if PROFILE.constrained else []),
                   "-r", "24", "-video_track_timescale", "24000", "-threads", str(PROFILE.media_threads), destination,
                   timeout=120, cancel=cancel, cwd=scratch if version==2 else None)
            listing.append(f"file '{name}'\n")
            if asset["hasAudio"]:
                samples = count * 2000
                af = (f"atrim=duration={length:.9f},asetpts=PTS-STARTPTS,atempo={speed},"
                      f"aresample=48000,apad=whole_len={samples},atrim=end_sample={samples}")
                if fade_in:
                    af += f",afade=t=in:st=0:d={fade:.9f}"
                if fade_out:
                    af += f",afade=t=out:st={seconds-fade:.9f}:d={fade:.9f}"
                raw, _ = ffmpeg("-v", "error", "-ss", f"{start:.9f}", *input_args(path, fmt),
                                "-map", "0:a:0", "-vn", "-af", af, "-ac", 2, "-ar", 48000,
                                "-f", "s16le", "-", timeout=60, cancel=cancel, output_limit=6*1024*1024)
                if len(raw) > samples*4:
                    raw = raw[:samples*4]
                audio.write(raw.ljust(samples*4, b"\0"))
            offset+=count
            callback(10 + int(70 * (i+1)/len(pieces)))
    listing_path = scratch / "list.txt"
    listing_path.write_text("".join(listing))
    out = directory / "media.mp4"
    engine = ENGINE
    args = ["-v", "error", "-protocol_whitelist", "file,pipe", "-f", "concat", "-safe", "1",
            "-i", listing_path]
    if concat_bin and version==1:
        try:
            native=concat_assemble(concat_bin, sorted(scratch.glob("segment-*.mp4")), scratch,
                                   width,height,cancel)
            native_meta,native_obj=probe(native,"mov",cancel)
            v=next(s for s in native_obj["streams"] if s["codec_type"]=="video")
            if (native_meta["width"],native_meta["height"],native_meta["fps"]) != (width,height,24) or v.get("codec_name") != "h264" or int(v.get("nb_frames",0))!=expected:
                raise ValueError("Native clock mismatch")
            args=["-v","error",*input_args(native,"mov")]
            engine="ffmpeg-cpu+concat-mcp"
        except Exception:
            # Explicitly fall back to verified CPU sequence, never claim native
            # assembly on failure. Cancellation must stop rather than fall back.
            if cancel and cancel.is_set():
                raise PublicError("Job cancelled.") from None

    if asset["hasAudio"]:
        args += ["-f", "s16le", "-ar", "48000", "-ac", "2", "-i", pcm_path,
                 "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "128k"]
    else:
        args += ["-map", "0:v:0", "-an"]
    ffmpeg(*args, "-c:v", "copy", "-movflags", "+faststart", "-map_metadata", "-1",
           "-map_chapters", "-1", out, timeout=60, cancel=cancel)
    if not out.is_file() or out.stat().st_size > MAX_BYTES:
        raise PublicError("Rendered file exceeded size limit.")
    callback(85)
    meta, obj = probe(out, "mov", cancel)
    v = next(s for s in obj["streams"] if s["codec_type"] == "video")
    if (meta["width"], meta["height"], meta["fps"], meta["hasAudio"]) != (width, height, 24, asset["hasAudio"]):
        raise PublicError("Output media format verification failed.")
    if v["codec_name"] != "h264" or abs(meta["durationMs"] - expected/24*1000) > 50:
        raise PublicError("Output clock verification failed.")
    if asset["hasAudio"]:
        a = next(s for s in obj["streams"] if s["codec_type"] == "audio")
        if a["codec_name"] != "aac" or abs(float(a["duration"])-expected/24) > 0.05:
            raise PublicError("Output audio clock verification failed.")
    # Complete decode, count authoritative video frames and fail decoder errors.
    data, _ = run_media([FFPROBE, "-v", "error", *input_args(out, "mov"), "-count_frames",
                        "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames",
                        "-of", "json"], timeout=120, cancel=cancel)
    if int(strict_json(data)["streams"][0]["nb_read_frames"]) != expected:
        raise PublicError("Output frame count verification failed.")
    ffmpeg("-v", "error", "-xerror", *input_args(out, "mov"), "-map", "0:v:0", "-map", "0:a:0?",
           "-f", "null", "-", timeout=120, cancel=cancel)
    result = analyze(out, "mov", directory.name, "preview", directory/"sheet.jpg", cancel)
    if version==1:
        make_otio(plan,asset,directory/"timeline.otio",engine)
    shutil.rmtree(scratch)
    return result,engine

class Studio:
    """Owner-isolated disk store and bounded background render executor."""
    def __init__(self, root, secret, origin, ttl=86400):
        self.root = Path(root).resolve()
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(self.root, 0o700)
        self.instance_lock = (self.root/".worker.lock").open("a")
        try:
            fcntl.flock(self.instance_lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            self.instance_lock.close()
            raise ValueError("Data directory is already owned by another worker.") from None
        self.secret = secret
        self.origin = origin
        self.ttl = PROFILE.ttl_seconds if PROFILE.constrained else ttl
        self.concat_bin = None if PROFILE.constrained else configured_concat()
        self.lock = threading.RLock()
        self.pool = ThreadPoolExecutor(max_workers=1 if PROFILE.constrained else 2, thread_name_prefix="video-edit")
        self.upload_slots = threading.BoundedSemaphore(1 if PROFILE.constrained else 2)
        self.uploads = set()
        self.cancels = {}
        # Interrupted upload/render directories cannot be reused after restart.
        for entry in self.root.glob("*/*/*"):
            if entry.is_dir() and entry.name.startswith(".upload-"):
                shutil.rmtree(entry)
            if not entry.is_dir() or entry.parent.name != "jobs":
                continue
            path = entry / "state.json"
            try:
                state = strict_json(path.read_bytes())
                if state["job"]["status"] in ACTIVE:
                    state["job"].update(status="failed", error="Worker restarted during rendering.")
                    state["updated"] = now()
                    atomic_write(path, state)
                if state["job"]["status"] != "completed":
                    self.cleanup_job_media(entry)
            except (OSError, KeyError, ValueError):
                shutil.rmtree(entry, ignore_errors=True)
        self.cleanup()
        threading.Thread(target=self.janitor, daemon=True).start()

    def janitor(self):
        while True:
            time.sleep(60)
            with self.lock:
                self.cleanup()

    def path(self, owner, category, id_=None):
        assert OWNER.fullmatch(owner) and category in {"assets", "jobs"}
        directory = self.root / owner / category
        if id_ is None:
            return directory
        if not isinstance(id_, str) or not ID.fullmatch(id_):
            raise PublicError("Resource not found.", 404)
        return directory / id_

    def read(self, path):
        try:
            return strict_json((path/"state.json").read_bytes())
        except (FileNotFoundError, ValueError, OSError):
            raise PublicError("Resource not found.", 404) from None

    def records(self, owner, category):
        return [x for x in self.path(owner, category).glob("[0-9a-f]*")
                if x.is_dir() and ID.fullmatch(x.name) and (x/"state.json").is_file()]

    def active_source(self, owner, id_):
        return any(self.read(p)["job"]["status"] in ACTIVE and self.read(p)["sourceId"] == id_
                   for p in self.records(owner, "jobs"))

    def cleanup_job_media(self, directory):
        for name in ("media.mp4", "sheet.jpg", "scratch", "timeline.otio"):
            p = directory/name
            if p.is_dir():
                shutil.rmtree(p, ignore_errors=True)
            else:
                p.unlink(missing_ok=True)

    def cleanup(self):
        cutoff = now() - self.ttl
        for owner in self.root.iterdir():
            if not owner.is_dir() or not OWNER.fullmatch(owner.name):
                continue
            for category in ("jobs", "assets"):
                for path in self.records(owner.name, category):
                    state = self.read(path)
                    protected = ((category == "jobs" and
                                  (state["job"]["status"] in ACTIVE or (owner.name,path.name) in self.cancels))
                                 or (category == "assets" and self.active_source(owner.name, path.name)))
                    if not protected and state["updated"] < cutoff:
                        shutil.rmtree(path)
            for category in ("jobs","assets"):
                directory = owner/category
                if directory.is_dir() and not any(directory.iterdir()):
                    directory.rmdir()
            if not any(owner.iterdir()):
                owner.rmdir()

    def capacity(self, category, limit):
        # Fixed count and bytes bound for finished objects, plus reserved
        # uploads and in-progress render working space. Limit is independent
        # of number of users and checked on all admissions.
        count = sum(len(self.records(owner.name, category))
                    for owner in self.root.iterdir() if OWNER.fullmatch(owner.name) and owner.is_dir())
        if count + (len(self.uploads) if category == "assets" else 0) >= limit:
            raise PublicError("Worker storage capacity reached; delete old assets or retry later.", 429)
        # Reserve 512MB for active rendering; require disk headroom.
        if shutil.disk_usage(self.root).free < PROFILE.disk_headroom:
            raise PublicError("Worker disk capacity reached.", 507)
        if PROFILE.constrained:
            # Temp subprocess files have a small independent per-file limit;
            # reserve room for source, scratch video/PCM, output and logs.
            used=sum(p.stat().st_size for p in self.root.rglob("*") if p.is_file())
            reserve=PROFILE.max_asset_bytes + 3*PROFILE.child_file
            if used + reserve > PROFILE.data_budget or shutil.disk_usage(self.root).free < PROFILE.disk_headroom + reserve:
                raise PublicError("Worker storage budget reached; delete old assets or jobs.", 507)

    def upload(self, owner, role, mime, length, body):
        if role not in {"source","reference"} or mime not in MIMES:
            raise PublicError("Upload a source or reference MP4, MOV, or WebM.", 415)
        if not 0 < length <= MAX_BYTES:
            raise PublicError("Video exceeds upload limit or is empty.", 413)
        if not self.upload_slots.acquire(blocking=False):
            raise PublicError("Worker analysis is busy; retry shortly.", 429)
        directory = None
        reservation = (owner, role)
        reserved = False
        try:
            with self.lock:
                self.cleanup()
                self.capacity("assets", PROFILE.max_assets)
                if PROFILE.constrained and self.cancels:
                    raise PublicError("Worker rendering is busy; retry shortly.",429)
                if reservation in self.uploads:
                    raise PublicError("An upload of this role is already in progress.", 409)
                limit = 1 if role == "source" else PROFILE.max_references
                count = sum(self.read(p)["asset"]["role"] == role for p in self.records(owner, "assets"))
                if count >= limit:
                    raise PublicError("Asset limit reached; delete the old asset first.", 409)
                self.uploads.add(reservation)
                reserved = True
                parent = self.path(owner, "assets")
                parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                id_ = secrets.token_hex(16)
                directory = parent / (".upload-"+id_)
                directory.mkdir(mode=0o700)
            path = directory/"input"
            remaining = length
            deadline = time.monotonic() + PROFILE.body_seconds
            if PROFILE.constrained:
                OPERATION.deadline = time.monotonic() + PROFILE.work_seconds
            with path.open("wb") as fp:
                while remaining:
                    if time.monotonic() >= deadline:
                        raise PublicError("Upload exceeded its time limit.", 408)
                    chunk = body.read(min(remaining, 65536))
                    if not chunk:
                        raise PublicError("Upload ended unexpectedly.")
                    fp.write(chunk)
                    remaining -= len(chunk)
            fmt = MIMES[mime]
            result = analyze(path, fmt, id_, role, directory/"sheet.jpg")
            atomic_write(directory/"state.json", {"asset":result, "format":fmt, "updated":now()})
            with self.lock:
                directory.rename(self.path(owner,"assets",id_))
                directory = None
            return result
        finally:
            with self.lock:
                if reserved:
                    self.uploads.discard(reservation)
                if directory:
                    shutil.rmtree(directory, ignore_errors=True)
            self.upload_slots.release()
            if hasattr(OPERATION,"deadline"):
                del OPERATION.deadline

    def delete_asset(self, owner, id_):
        with self.lock:
            path = self.path(owner,"assets",id_)
            self.read(path)
            if self.active_source(owner, id_) or any(
                key[0] == owner and self.read(self.path(owner,"jobs",key[1]))["sourceId"] == id_
                for key in self.cancels):
                raise PublicError("Source is in use by a render job.", 409)
            shutil.rmtree(path)

    def start(self, owner, payload):
        if not isinstance(payload,dict) or set(payload) != {"plan","mode"}:
            raise PublicError("Invalid job request.")
        plan, mode = payload["plan"], payload["mode"]
        if mode not in ("preview","final") or not isinstance(plan,dict):
            raise PublicError("Invalid edit job.")
        with self.lock:
            self.cleanup()
            self.capacity("jobs",PROFILE.max_jobs)
            if PROFILE.constrained and self.uploads:
                raise PublicError("Worker analysis is busy; retry shortly.",429)
            directory = self.path(owner,"assets",plan.get("sourceId"))
            asset = self.read(directory)
            validate_plan(plan, asset["asset"])
            owned = self.records(owner,"jobs")
            if len(owned) >= PROFILE.jobs_per_owner:
                raise PublicError("Job history limit reached; delete an old job.", 409)
            if any(self.read(p)["job"]["status"] in ACTIVE for p in owned) or any(key[0] == owner for key in self.cancels):
                raise PublicError("Only one active job per account is allowed.", 409)
            if len(self.cancels) >= PROFILE.max_active:
                raise PublicError("Render queue is full; retry shortly.", 429)
            id_ = secrets.token_hex(16)
            path = self.path(owner,"jobs",id_)
            path.mkdir(parents=True, mode=0o700)
            job = {"id":id_, "status":"queued", "mode":mode, "engine":ENGINE, "progress":0}
            atomic_write(path/"state.json",{"job":job,"sourceId":plan["sourceId"],"updated":now()})
            event = threading.Event()
            self.cancels[(owner,id_)] = event
            self.pool.submit(self.execute, owner, path, directory, asset, plan, mode, event)
            return job.copy()

    def update(self, path, **kwargs):
        with self.lock:
            state = self.read(path)
            if state["job"]["status"] == "cancelled":
                return
            state["job"].update(**kwargs)
            state["updated"] = now()
            atomic_write(path/"state.json", state)

    def execute(self, owner, path, directory, asset, plan, mode, event):
        try:
            if event.is_set():
                return
            self.update(path,status="running",progress=5)
            if PROFILE.constrained:
                OPERATION.deadline=time.monotonic()+PROFILE.work_seconds
            result,engine = render(directory/"input", asset["format"], asset["asset"], plan, mode, path,
                            lambda value: self.update(path,progress=value), event,self.concat_bin)
            if not event.is_set():
                self.update(path,status="completed",progress=100,output=result,engine=engine)
        except PublicError as err:
            self.update(path,status="failed",error=str(err))
        except Exception:
            self.update(path,status="failed",error="Rendering failed safely.")
        finally:
            if hasattr(OPERATION,"deadline"):
                del OPERATION.deadline
            with self.lock:
                job = self.read(path)["job"]
                if job["status"] != "completed":
                    self.cleanup_job_media(path)
                self.cancels.pop((owner,path.name),None)

    def delete_job(self, owner, id_):
        with self.lock:
            path = self.path(owner,"jobs",id_)
            state = self.read(path)
            event = self.cancels.get((owner,id_))
            if event is not None:
                event.set()
                state["job"]["status"] = "cancelled"
                state["job"].pop("output",None)
                state["updated"] = now()
                atomic_write(path/"state.json",state)
            else:
                shutil.rmtree(path)

    def job(self, owner, id_):
        with self.lock:
            return self.read(self.path(owner,"jobs",id_))["job"]

    def media(self, owner, category, id_, media):
        with self.lock:
            path = self.path(owner,category,id_)
            state = self.read(path)
            if category == "jobs" and state["job"]["status"] != "completed":
                raise PublicError("Media is not ready.",409)
            try:
                # Caller owns open fd, safe even if concurrent deletion occurs.
                return (path/media).open("rb")
            except FileNotFoundError:
                raise PublicError("Media not found.",404) from None


class HTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 10

    def __init__(self, address, handler, studio):
        super().__init__(address, handler)
        self.studio = studio
        self.slots = threading.BoundedSemaphore(8)

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        super().process_request(request,address)

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request,address)
        finally:
            self.slots.release()


class Handler(BaseHTTPRequestHandler):
    server_version = "MeganEditWorker/1"
    sys_version = ""

    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    def log_message(self, *_):
        # Never log URLs, tokens, file names, or user content.
        pass

    @property
    def studio(self):
        return self.server.studio

    def headers_for(self,status,mime,length):
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(length))
        self.send_header("Cache-Control","no-store, private")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Vary","Origin")
        self.send_header("Connection","close")
        if self.headers.get("Origin") == self.studio.origin:
            self.send_header("Access-Control-Allow-Origin",self.studio.origin)
        self.end_headers()
        self.close_connection = True

    def json(self,value,status=200):
        data = json.dumps(value,separators=(",",":"),allow_nan=False).encode()
        self.headers_for(status,"application/json",len(data))
        if data:
            self.wfile.write(data)

    def do_OPTIONS(self):
        if self.headers.get("Origin") != self.studio.origin:
            self.json({"error":"Origin is not allowed."},403)
            return
        method = self.headers.get("Access-Control-Request-Method")
        headers = {s.strip().lower() for s in self.headers.get("Access-Control-Request-Headers","").split(",") if s.strip()}
        if method not in {"GET","POST","DELETE"} or headers - {"authorization","content-type"}:
            self.json({"error":"Preflight not allowed."},403)
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", self.studio.origin)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def length(self,limit):
        values = self.headers.get_all("Content-Length") or []
        if self.headers.get("Transfer-Encoding") or len(values) != 1 or not re.fullmatch(r"[0-9]{1,10}",values[0]):
            raise PublicError("A valid Content-Length is required.",411)
        size = int(values[0])
        if not 0 < size <= limit:
            raise PublicError("Request exceeds its size limit.",413)
        return size

    def media(self, owner, category, id_, name):
        with self.studio.media(owner,category,id_,name) as fp:
            self.headers_for(200,{"media.mp4":"video/mp4","sheet.jpg":"image/jpeg","timeline.otio":"application/json"}[name],
                             os.fstat(fp.fileno()).st_size)
            shutil.copyfileobj(fp,self.wfile)

    def handle_route(self):
        if self.headers.get("Origin") not in (None,self.studio.origin):
            raise PublicError("Origin is not allowed.",403)
        if PROFILE.constrained and self.command == "GET" and self.path == "/healthz":
            return self.json({"ready":True})
        auth = self.headers.get_all("Authorization") or []
        if len(auth) != 1 or not auth[0].startswith("Bearer "):
            raise PublicError("Worker session required.",401)
        owner = owner_from_token(auth[0][7:], self.studio.secret, self.studio.origin)
        route = urlsplit(self.path)
        if route.scheme or route.netloc or route.fragment:
            raise PublicError("Resource not found.",404)
        if self.command == "GET" and route.path == "/v1/capabilities" and not route.query:
            return self.json({"limits":PROFILE.capabilities(),"features":edit_features()})
        parts = route.path.split("/")
        if self.command == "POST" and route.path == "/v1/assets":
            query = parse_qs(route.query)
            if set(query) != {"role"} or len(query["role"]) != 1:
                raise PublicError("A single asset role is required.")
            mime = self.headers.get("Content-Type","").split(";")[0].strip().lower()
            result = self.studio.upload(owner,query["role"][0],mime,self.length(MAX_BYTES),self.rfile)
            return self.json({"asset":result},201)
        if route.query:
            raise PublicError("Resource not found.",404)
        if self.command == "POST" and route.path == "/v1/jobs":
            if self.headers.get("Content-Type","").split(";")[0].strip().lower() != "application/json":
                raise PublicError("Expected JSON.",415)
            try:
                payload = strict_json(self.rfile.read(self.length(MAX_JSON)))
            except (ValueError, UnicodeError, RecursionError):
                raise PublicError("Invalid JSON.") from None
            return self.json({"job":self.studio.start(owner,payload)},202)
        if not 4 <= len(parts) <= 5 or parts[:2] != ["","v1"] or parts[2] not in {"assets","jobs"}:
            raise PublicError("Resource not found.",404)
        category, id_ = parts[2:4]
        if len(parts) == 5 and self.command == "GET":
            if parts[4] == "contact-sheet":
                return self.media(owner,category,id_,"sheet.jpg")
            if category == "jobs" and parts[4] == "media":
                return self.media(owner,category,id_,"media.mp4")
            if category == "jobs" and parts[4] == "timeline":
                return self.media(owner,category,id_,"timeline.otio")
        if len(parts) == 4:
            if self.command == "DELETE":
                if category == "jobs":
                    self.studio.delete_job(owner,id_)
                else:
                    self.studio.delete_asset(owner,id_)
                return self.json({"deleted":True})
            if self.command == "GET" and category == "jobs":
                return self.json({"job":self.studio.job(owner,id_)})
        raise PublicError("Resource not found.",404)

    def dispatch(self):
        try:
            self.handle_route()
        except PublicError as err:
            self.json({"error":str(err)},err.status)
        except (socket.timeout, TimeoutError):
            try:
                self.json({"error":"Request timed out."},408)
            except OSError:
                pass
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            self.json({"error":"Worker request failed safely."},500)

    do_GET = do_POST = do_DELETE = dispatch


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host",default="127.0.0.1")
    parser.add_argument("--port",type=int,default=8788)
    args = parser.parse_args()
    secret = os.environ.get("MEGAN_VIDEO_EDIT_WORKER_SECRET","")
    origin = os.environ.get("MEGAN_VIDEO_EDIT_ORIGIN","")
    directory = os.environ.get("MEGAN_VIDEO_EDIT_DATA_DIR","")
    parsed = urlsplit(origin)
    if (not FFMPEG or not FFPROBE or not PRLIMIT or len(secret) < 32 or not directory or
        not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment or
        (parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in {"127.0.0.1","localhost","::1"}))):
        parser.error("FFmpeg, ffprobe, prlimit, secret (32+ characters), exact UI origin, and private data directory required.")
    if PROFILE.constrained and os.geteuid() == 0:
        parser.error("Constrained media worker must run as a non-root service user.")
    os.umask(0o077)
    # Fail closed before accepting jobs if the guarded decoder is unavailable.
    try:
        run_media([FFMPEG, "-version"], timeout=10)
    except (PublicError, OSError):
        parser.error("Linux subprocess guard (libseccomp) or FFmpeg is unavailable.")
    global CAPTION_CHARSET
    try:
        CAPTION_CHARSET=captions.startup_probe(run_media,ffmpeg)
    except (PublicError,OSError,ImportError,ValueError):
        CAPTION_CHARSET=frozenset()
        print("Professional caption engine unavailable; v1 only.",flush=True)
    try:
        studio = Studio(directory,secret,origin)
    except ValueError:
        parser.error("Worker data directory is busy or configured Concat binary is invalid.")
    server = HTTPServer((args.host,args.port),Handler,studio)
    print("Megan local video editing worker ready.",flush=True)
    def terminate(*_):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, terminate)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        with studio.lock:
            for event in studio.cancels.values():
                event.set()
        server.server_close()
        studio.pool.shutdown(wait=True,cancel_futures=True)


if __name__ == "__main__":
    main()
