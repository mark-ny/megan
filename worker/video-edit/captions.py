"""Bounded, source-only caption layout; no user text in filter expressions."""
from __future__ import annotations
import math
from pathlib import Path
import re
import shutil
import tempfile
import unicodedata

FONT = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")
PUNCT = " '.,?!-:"
SAFE_STYLES = {"clean", "kinetic"}


class CaptionError(ValueError):
    pass


def parse_charset(data: bytes) -> frozenset[int]:
    values = set()
    for token in data.decode("ascii").split():
        if not re.fullmatch(r"[0-9a-fA-F]{1,6}(?:-[0-9a-fA-F]{1,6})?", token):
            raise CaptionError("Fixed caption font coverage unavailable.")
        ends = [int(x, 16) for x in token.split("-")]
        lo, hi = ends[0], ends[-1]
        if not 0 <= lo <= hi <= 0x10FFFF or hi-lo>65536:
            raise CaptionError("Fixed caption font coverage unavailable.")
        values.update(range(lo,hi+1))
    if not values or not all(ord(c) in values for c in "Megan 123"):
        raise CaptionError("Fixed caption font coverage unavailable.")
    return frozenset(values)


def verify_text(text, charset):
    if (not isinstance(text,str) or not 1 <= len(text) <= 36 or not text.strip()
        or any(unicodedata.category(c)[0] not in {"L","N"} and c not in PUNCT for c in text)):
        raise CaptionError("Caption must contain 1–36 printable letters, numbers or basic punctuation on one line.")
    if any(ord(c) not in charset for c in text):
        raise CaptionError("Caption contains a character unsupported by the fixed font; choose supported text.")


def layout(text, style, width, height):
    """Conservative font width (shaped and isolated advances), safe margins."""
    from PIL import ImageFont
    edge=min(width,height)
    size=max(12, round(edge*(.057 if style=="kinetic" else .046)))
    minimum=max(12,round(edge/30))
    outline=max(1,round(edge/180))
    available=int(width*.84)-outline*2-4
    while size>=minimum:
        font=ImageFont.truetype(str(FONT), size)
        left,top,right,bottom=font.getbbox(text)
        measured=max(right-left, font.getlength(text),
                     sum(font.getlength(c) for c in text))
        # Allow for small FFmpeg-vs-Pillow shaping/kerning differences.
        if measured <= available and bottom-top <= height*.16:
            return size,outline
        size-=1
    raise CaptionError("Caption is too wide to stay legible; shorten the line.")


def validate_entries(entries, duration_ms, max_captions, width, height, charset):
    if not isinstance(entries,list) or len(entries)>max_captions:
        raise CaptionError(f"At most {max_captions} captions are supported.")
    last=0
    for c in entries:
        if not isinstance(c,dict) or set(c)!={"startMs","endMs","text","style"}:
            raise CaptionError("Invalid caption fields.")
        a,b=c["startMs"],c["endMs"]
        if type(a) is not int or type(b) is not int or not 0<=a<b<=duration_ms or b-a<400 or a<last:
            raise CaptionError("Captions must be ordered, nonoverlapping and within output time, at least 400ms each.")
        if not isinstance(c["style"],str) or c["style"] not in SAFE_STYLES:
            raise CaptionError("Unsupported caption style.")
        verify_text(c["text"],charset)
        layout(c["text"],c["style"],width,height)
        last=b


def prepare(entries, width, height, scratch):
    prepared=[]
    for i,c in enumerate(entries):
        # Fixed local file name, never the text, user path, or model expression.
        filename=f"caption-{i:02d}.txt"
        with (scratch/filename).open("x",encoding="utf-8") as f:
            f.write(c["text"])
        size,outline=layout(c["text"],c["style"],width,height)
        prepared.append({
            "name":filename, "a":(c["startMs"]*24+999)//1000,
            "b":(c["endMs"]*24+999)//1000, "size":size,"outline":outline,
            "kinetic":c["style"]=="kinetic"})
    return prepared


def filters_for_segment(prepared, width, height, offset, count):
    """Draw on already retimed 24fps frames; no additional encode pass.

    Frame indexes are global output time, independent of segment source clocks.
    Exact half-open caption interval, short alpha fade and vertical movement.
    """
    filters=[]
    edge=min(width,height)
    for c in prepared:
        a,b=c["a"],c["b"]
        if b<=offset or a>=offset+count:
            continue
        n=f"(n+{offset})"
        motion=max(3,round(edge*(.030 if c["kinetic"] else .015)))
        fade=min(4 if c["kinetic"] else 3,max(1,(b-a)//3))
        # Remaining frame count (including first/last visible frames) controls
        # the alpha, easing in/out without flashing a separate rectangle.
        alpha=f"max(0,min(1,min(({n}-{a}+1)/{fade},({b}-{n})/{fade})))"
        entrance=f"max(0,1-({n}-{a}+1)/{fade})"
        exit_=f"max(0,1-({b}-{n})/{fade})"
        y=f"h*0.72-th/2+{motion}*({entrance}-{exit_})"
        color="0xFFF2CE" if c["kinetic"] else "white"
        shadow=max(1,edge//360)
        filters.append(
            f"drawtext=fontfile={FONT}:textfile={c['name']}:expansion=none:"
            f"fontsize={c['size']}:fontcolor={color}:borderw={c['outline']}:"
            f"bordercolor=black:shadowx={shadow}:shadowy={shadow}:shadowcolor=black@0.8:"
            f"x=(w-tw)/2:y='{y}':alpha='{alpha}':"
            f"enable='gte({n},{a})*lt({n},{b})'")
    return ",".join(filters)


def startup_probe(run_media, ffmpeg):
    """Actual guarded fixed-font drawtext/H264 encode/decode readiness probe."""
    if not FONT.is_file() or not shutil.which("fc-query"):
        raise CaptionError("Fixed caption font tool unavailable.")
    raw,_=run_media([shutil.which("fc-query"),"--format=%{charset}",str(FONT)],timeout=12)
    charset=parse_charset(raw)
    verify_text("Megan",charset)
    with tempfile.TemporaryDirectory(prefix="megan-caption-probe-") as tmp:
        scratch=Path(tmp)
        entries=[{"startMs":0,"endMs":500,"text":"Megan","style":"kinetic"}]
        prep=prepare(entries,360,360,scratch)
        f=filters_for_segment(prep,360,360,0,12)
        destination=scratch/"probe.mp4"
        ffmpeg("-v","error","-f","lavfi","-i","color=black:s=360x360:r=24:d=0.5",
               "-vf",f,"-frames:v","12","-c:v","libx264","-pix_fmt","yuv420p",
               "-preset","veryfast","-threads","1",destination,
               timeout=25,cwd=scratch)
        pixels,_=ffmpeg("-v","error","-ss","0.25","-protocol_whitelist","file,pipe","-f","mov",
                        "-threads","1","-i",destination,"-frames:v","1","-pix_fmt","rgb24","-threads","1","-f","rawvideo","-",
                        timeout=15,cwd=scratch)
        if len(pixels)!=360*360*3 or sum(x>150 for x in pixels)<300:
            raise CaptionError("Fixed caption drawtext/codec did not render visible pixels.")
    return charset
