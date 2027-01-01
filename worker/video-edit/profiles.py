"""Explicitly opt-in cloud resource profiles. Default worker stays unchanged."""
import os
from dataclasses import dataclass

MIB = 1024 * 1024

@dataclass(frozen=True)
class ResourceProfile:
    name: str
    max_asset_bytes: int
    max_references: int
    max_duration_ms: int
    max_dim: int
    max_pixels: int
    max_fps: int
    max_output_ms: int
    max_segments: int
    max_resolution: int
    ttl_seconds: int
    max_assets: int
    max_jobs: int
    jobs_per_owner: int
    max_active: int
    data_budget: int
    disk_headroom: int
    work_seconds: int
    body_seconds: int
    child_as: int
    child_file: int
    media_threads: int

    @property
    def constrained(self):
        return self.name != "default"

    def capabilities(self):
        return {"profile": self.name, "maxAssetBytes":self.max_asset_bytes,
                "maxReferences":self.max_references,"maxDurationMs":self.max_duration_ms,
                "maxWidth":self.max_dim,"maxHeight":self.max_dim,"maxPixels":self.max_pixels,
                "maxFps":self.max_fps,"maxOutputMs":self.max_output_ms,
                "maxSegments":self.max_segments,"maxResolution":self.max_resolution,
                "retentionSeconds":self.ttl_seconds,"maxGlobalJobs":self.max_active,
                "ephemeral":self.name=="render-free-light"}

PROFILES = {
    "default": ResourceProfile("default",64*MIB,3,120000,4096,4096*4096,120,30000,12,720,
                               86400,24,24,4,4,0,1024*MIB,0,300,3*1024*MIB,256*MIB,2),
    "railway-free": ResourceProfile("railway-free",12*MIB,2,20000,1280,921600,30,12000,6,720,
                                    21600,9,6,3,1,220*MIB,64*MIB,140,90,1024*MIB,16*MIB,1),
    "render-free-light": ResourceProfile("render-free-light",4*MIB,1,8000,640,230400,24,6000,3,360,
                                         600,4,3,2,1,80*MIB,40*MIB,180,90,768*MIB,8*MIB,1),
}
PROFILE = PROFILES.get(os.environ.get("MEGAN_VIDEO_EDIT_PROFILE","default"))
if PROFILE is None:
    raise SystemExit("Unknown worker resource profile.")
