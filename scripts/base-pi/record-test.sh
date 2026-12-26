#!/bin/bash
# Manually test recording one MediaMTX camera stream to disk with ffmpeg.
# MediaMTX must already be running. Press Ctrl+C to stop recording.
#
#   ./record-test.sh wheels          record a live camera
#   ./record-test.sh --fake wheels   publish a test pattern and record it
#                                    (don't use with a camera that is live)
#
# Optional environment variables:
#   RTSP_HOST       MediaMTX address   (default 127.0.0.1:8554)
#   RECORDINGS_DIR  output directory   (default ~/Recordings)

RTSP_HOST="${RTSP_HOST:-127.0.0.1:8554}"
RECORDINGS_DIR="${RECORDINGS_DIR:-$HOME/Recordings}"

FAKE=false
if [ "$1" = "--fake" ]; then
    FAKE=true
    shift
fi

CAMERA="$1"
case "$CAMERA" in
    mast|wheels|scout|feet|module1|module2) ;;
    *)
        echo "Usage: $0 [--fake] mast|wheels|scout|feet|module1|module2"
        exit 1
        ;;
esac

URL="rtsp://${RTSP_HOST}/${CAMERA}"
NAME="${RECORDINGS_DIR}/${CAMERA}_$(date +%Y-%m-%d_%H-%M-%S)"
OUTPUT="${NAME}.mkv"
# Pick an unused name. Otherwise ffmpeg would refuse to overwrite the old file,
# and the check at the end would test that old file instead.
COPY=2
while [ -e "$OUTPUT" ]; do
    OUTPUT="${NAME}_${COPY}.mkv"
    COPY=$((COPY + 1))
done
mkdir -p "$RECORDINGS_DIR" || exit 1

if [ "$FAKE" = true ]; then
    # Match the size, frame rate, and bitrate in scripts/cams/cam.sh.
    ffmpeg -nostdin -hide_banner -loglevel error \
        -re -f lavfi -i testsrc2=size=1240x960:rate=30 \
        -c:v libx264 -preset ultrafast -tune zerolatency -pix_fmt yuv420p \
        -b:v 2500k -g 30 \
        -f rtsp -rtsp_transport tcp "$URL" &
    PUBLISHER_PID=$!
    trap 'kill "$PUBLISHER_PID" 2>/dev/null' EXIT
    sleep 2 # give the stream time to appear in MediaMTX
    if ! kill -0 "$PUBLISHER_PID" 2>/dev/null; then
        echo "Could not publish the test pattern. Is MediaMTX running at ${RTSP_HOST}?"
        exit 1
    fi
fi

# Keep this script alive on Ctrl+C so it can check the file. ffmpeg still
# receives the signal and finishes the recording itself.
trap ':' INT

echo "Recording ${URL} to ${OUTPUT} (Ctrl+C to stop)"

# -rtsp_transport tcp   avoid losing packets between MediaMTX and ffmpeg
# -timeout              5 s socket timeout (value in microseconds); ffmpeg may
#                       retry once, so a frozen stream can take 10 s to end
# -c copy               save the camera's H.264 as is, without re-encoding
# -cluster_time_limit   write to disk about every second (value in
#                       milliseconds), so a crash loses little video
# -n                    never overwrite an existing recording
ffmpeg -nostdin -hide_banner -loglevel warning \
    -rtsp_transport tcp -timeout 5000000 -i "$URL" \
    -map 0:v:0 -c copy \
    -f matroska -cluster_time_limit 1000 -flush_packets 1 \
    -n "$OUTPUT"
STATUS=$?

echo "ffmpeg exited with status ${STATUS}"

# Decode the whole file to confirm that it plays.
if [ -s "$OUTPUT" ] && ffmpeg -nostdin -v error -xerror -i "$OUTPUT" -f null -; then
    echo "Playable: ${OUTPUT} ($(du -h "$OUTPUT" | cut -f1))"
else
    echo "No playable recording was saved."
    exit 1
fi
