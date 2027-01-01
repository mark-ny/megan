#!/bin/sh
# Minimal reviewed init. No network or provider commands. Never run worker root.
set -eu
case "${MEGAN_VIDEO_EDIT_PROFILE:-}" in
  railway-free)
    # Railway mounts persistent volumes at runtime, never build/predeploy.
    [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" = /data ] && mountpoint -q /data || {
      echo "Required Railway persistent volume missing at /data." >&2; exit 78; }
    ;;
  render-free-light)
    # Render free storage is ephemeral. No persistent retention promise.
    ;;
  *) echo "A constrained worker profile is required for this image." >&2; exit 78 ;;
esac
[ "${MEGAN_VIDEO_EDIT_DATA_DIR:-}" = /data/private ] && [ "${TMPDIR:-}" = /data/tmp ] || exit 78
[ ! -L /data ] && [ ! -L /data/private ] && [ ! -L /data/tmp ] || exit 78
case "${PORT:-}" in ''|*[!0-9]*) exit 78 ;; esac
[ "${PORT}" -ge 1024 ] && [ "${PORT}" -le 65535 ] || exit 78
if [ "$(id -u)" = 0 ]; then
  install -d -m 0700 -o 10001 -g 10001 /data/private /data/tmp
  exec setpriv --reuid=10001 --regid=10001 --clear-groups --no-new-privs \
    --inh-caps=-all --ambient-caps=-all --bounding-set=-all \
    /usr/bin/python3 /app/server.py --host 0.0.0.0 --port "$PORT"
fi
[ "$(id -u)" = 10001 ] && [ -w /data/private ] && [ -w /data/tmp ] || {
  echo "Worker volume permissions need owner-admin bootstrap." >&2; exit 78; }
exec /usr/bin/python3 /app/server.py --host 0.0.0.0 --port "$PORT"
