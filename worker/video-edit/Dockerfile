# Deploy from worker/video-edit as the service root. No secrets in image/build.
# Only this nonsecret, operator-controlled profile is a build argument.
# Render injects service variables as build args; Railway defaults to its stage.
ARG MEGAN_VIDEO_EDIT_PROFILE=railway-free
FROM debian:13-slim AS worker-base
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pil ffmpeg util-linux libseccomp2 ca-certificates fonts-dejavu-core fontconfig \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 megan \
    && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin megan \
    && install -d -m 0755 /app /data
WORKDIR /app
COPY server.py profiles.py media_exec.py integrations.py captions.py /app/
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/nonexistent \
    MEGAN_VIDEO_EDIT_DATA_DIR=/data/private TMPDIR=/data/tmp PORT=8080
EXPOSE 8080
STOPSIGNAL SIGTERM

FROM worker-base AS railway-free
COPY hosting/cloud-entrypoint.sh /app/cloud-entrypoint.sh
RUN chmod 0755 /app/cloud-entrypoint.sh
ENV MEGAN_VIDEO_EDIT_PROFILE=railway-free
# Init only: volume mount may be root-owned. Entrypoint immediately drops to
# UID/GID 10001 before starting worker/handling network or user content.
USER 0:0
ENTRYPOINT ["/app/cloud-entrypoint.sh"]

FROM worker-base AS render-free-light
# Ephemeral Render storage is prepared entirely at build time; the runtime
# starts non-root and never needs setpriv or capability bounding-set mutation.
RUN install -d -m 0755 /app/hosting \
    && install -d -m 0700 -o 10001 -g 10001 /data/private /data/tmp
COPY hosting/render_start.py /app/hosting/render_start.py
ENV MEGAN_VIDEO_EDIT_PROFILE=render-free-light
USER 10001:10001
ENTRYPOINT ["/usr/bin/python3","/app/hosting/render_start.py"]

# Set only railway-free or render-free-light in deployment build settings.
# Global ARG in FROM selects one of the preceding, reviewed internal stages.
FROM ${MEGAN_VIDEO_EDIT_PROFILE}
