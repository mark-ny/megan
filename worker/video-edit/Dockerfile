# Deploy from worker/video-edit as the service root. No secrets in image/build.
FROM debian:13-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 ffmpeg util-linux libseccomp2 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 megan \
    && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin megan \
    && install -d -m 0755 /app /data
WORKDIR /app
COPY server.py profiles.py media_exec.py integrations.py /app/
COPY hosting/cloud-entrypoint.sh /app/cloud-entrypoint.sh
RUN chmod 0755 /app/cloud-entrypoint.sh
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/nonexistent \
    MEGAN_VIDEO_EDIT_PROFILE=railway-free MEGAN_VIDEO_EDIT_DATA_DIR=/data/private TMPDIR=/data/tmp PORT=8080
# Init only: volume mount may be root-owned. Entrypoint immediately drops to
# UID/GID 10001 before starting worker/handling network or user content.
USER 0:0
EXPOSE 8080
STOPSIGNAL SIGTERM
ENTRYPOINT ["/app/cloud-entrypoint.sh"]
