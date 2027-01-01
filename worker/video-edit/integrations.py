"""Optional pinned native Concat MCP assembly and OpenTimelineIO interchange."""
import hashlib
import json
import os
from pathlib import Path
import select
import signal
import subprocess
import sys
import time

CONCAT_SHA = "33c4f032711ca1615f2ff9bf40d9cec8a43f931d7f33277ff1d0ccc9c43cd36c"
CONCAT_PKG_SHA = "b91563bca038916aa75ad2d2c9abc5006936ca2a98125c0b4543e19b43f8e603"


def configured_concat():
    name = os.environ.get("MEGAN_VIDEO_EDIT_CONCAT_BIN")
    if not name:
        return None
    path = Path(name)
    if not path.is_absolute() or not path.is_file() or not os.access(path, os.X_OK):
        raise ValueError("Pinned Concat binary missing")
    with path.open("rb") as f:
        if hashlib.file_digest(f,"sha256").hexdigest() != CONCAT_SHA:
            raise ValueError("Pinned Concat binary checksum mismatch")
    return path


def concat_assemble(binary, pieces, directory, width, height, cancel=None):
    """Only imports vetted, self-contained local H.264 segment intermediates.
    Native editing creates one sequence and exports its rendered video. Source
    cuts/speed/grade/fades and exact audio retiming remain FFmpeg operations.
    No raw input, arbitrary commands, models, URLs, user paths or templates.
    """
    home = directory/"concat-private"
    home.mkdir(mode=0o700)
    project = home/"edit"
    result = home/"concat-video.mp4"
    wrapper = str(Path(__file__).with_name("media_exec.py"))
    argv = [sys.executable,wrapper,str(os.getpid()),"/usr/bin/prlimit","--as=6442450944",
            "--fsize=268435456","--cpu=180","--",str(binary),"--mcp","headless"]
    with (home/"native.log").open("wb") as err:
        proc = subprocess.Popen(argv,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=err,
                                start_new_session=True,env={"PATH":"/usr/bin:/bin","HOME":str(home),"LANG":"C"})
        deadline = time.monotonic()+180
        buf = b""
        counter = 0
        def rpc(method,params):
            nonlocal buf,counter
            counter += 1
            proc.stdin.write((json.dumps({"jsonrpc":"2.0","id":counter,"method":method,"params":params})+"\n").encode())
            proc.stdin.flush()
            while True:
                if cancel and cancel.is_set():
                    raise RuntimeError("Cancelled")
                if time.monotonic() >= deadline or proc.poll() is not None:
                    raise RuntimeError("Concat did not complete")
                if b"\n" not in buf:
                    if select.select([proc.stdout],[],[],.25)[0]:
                        piece = os.read(proc.stdout.fileno(),65536)
                        if not piece:
                            raise RuntimeError("MCP stream closed")
                        buf += piece
                        if len(buf)>2*1024*1024:
                            raise RuntimeError("MCP response too large")
                    continue
                line,buf = buf.split(b"\n",1)
                response=json.loads(line)
                if response.get("id")==counter:
                    if "error" in response:
                        raise RuntimeError("Concat MCP operation refused")
                    return response["result"]
        def call(tool, **kwargs):
            data=rpc("tools/call",{"name":tool,"arguments":kwargs})
            if data.get("isError"):
                raise RuntimeError("Concat MCP operation refused")
            return data.get("structuredContent") or json.loads(data["content"][0]["text"])
        try:
            init=rpc("initialize",{"protocolVersion":"2024-11-05","capabilities":{},
                                  "clientInfo":{"name":"megan-local-worker","version":"1"}})
            if init["serverInfo"]["version"]!="0.2.15":
                raise RuntimeError("Unexpected Concat version")
            proc.stdin.write(b'{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
            proc.stdin.flush()
            timeline=call("project_create",location=str(home),name="edit",
                          video={"width":width,"height":height,"rateNum":24,"rateDen":1})
            track=timeline["timeline"]["tracks"][-1]["id"]
            ids=[]
            for piece in pieces:
                imported=call("media_import",path=str(project),file=str(piece))
                ids.append(imported["createdId"])
            sequence=call("clips_add_sequence",path=str(project),mediaIds=ids,start=0,trackId=track)
            if len(sequence["timeline"]["clips"]) != len(ids):
                raise RuntimeError("Native sequence did not contain all segments")
            job=call("export_start",path=str(project),output=str(result),codec="h264")["job"]
            while True:
                response=call("export_wait",job=job,timeoutSeconds=1)
                if response["state"]=="done":
                    break
                if response["state"]!="running":
                    raise RuntimeError("Native export failed")
            if not result.is_file():
                raise RuntimeError("Native export did not create media")
            return result
        finally:
            if proc.poll() is None:
                try:
                    os.killpg(proc.pid,signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()


def make_otio(plan, asset, target, engine):
    """Serialize actual source-only sequence and reopen it with pinned OTIO.
    Media reference uses an opaque relink name, never a server file path.
    Exact source trim, grade, fade and frame-rounded output are explicit metadata;
    third-party editors may not honor custom Megan metadata.
    """
    try:
        import opentimelineio as o
    except ImportError:
        return False
    if o.__version__!="0.18.1":
        return False
    ot=o.opentime
    timeline=o.schema.Timeline(name="Megan Edit")
    timeline.metadata["megan"]={"version":1,"aspect":plan["aspect"],"engine":engine,"sourceId":asset["id"]}
    for kind in ([o.schema.TrackKind.Video,o.schema.TrackKind.Audio] if asset["hasAudio"] else [o.schema.TrackKind.Video]):
        track=o.schema.Track(name=kind,kind=kind)
        timeline.tracks.append(track)
        for i,p in enumerate(plan["segments"]):
            frames=round((p["endMs"]-p["startMs"])/p["speed"]*24/1000)
            ref=o.schema.ExternalReference(target_url="source-"+asset["id"]+".mp4",
                available_range=ot.TimeRange(ot.RationalTime(0,1000),ot.RationalTime(asset["durationMs"],1000)))
            clip=o.schema.Clip(name=f"Source edit {i+1}",media_reference=ref,
                  source_range=ot.TimeRange(ot.RationalTime(p["startMs"],1000),ot.RationalTime(frames,24)))
            if p["speed"]!=1:
                clip.effects.append(o.schema.LinearTimeWarp(name="Playback speed",time_scalar=p["speed"]))
            clip.metadata["megan"]={**p,"outputFrames":frames,"sourceId":asset["id"]}
            track.append(clip)
    o.adapters.write_to_file(timeline,str(target))
    check=o.adapters.read_from_file(str(target))
    expected=sum(round((p["endMs"]-p["startMs"])/p["speed"]*24/1000) for p in plan["segments"])
    if round(check.duration().rescaled_to(24).value)!=expected or len(check.tracks[0])!=len(plan["segments"]):
        target.unlink(missing_ok=True)
        raise ValueError("OTIO timeline clock mismatch")
    return True
