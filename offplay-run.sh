#!/bin/sh
# OFFPLAY 0.2.0 — iPhone local, authorized videos only
set -eu
root="$HOME/Documents/OFFPLAY"
engine="$HOME/Documents/offplay_engine.py"
mode=manual
if [ "${1:-}" = "--clipboard" ]; then mode=clipboard; fi
mkdir -p "$root"
work=$(python3 -c 'import sys,tempfile; print(tempfile.mkdtemp(prefix=".work.",dir=sys.argv[1]))' "$root")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
if [ "$mode" = clipboard ]; then
    pbpaste > "$work/url.txt"
fi
python3 "$engine" download "$work" "$mode"
ffprobe -v error -show_streams -show_format -of json "$work/video.input" > "$work/video.json"
ffprobe -v error -show_streams -show_format -of json "$work/audio.input" > "$work/audio.json"
video_mode=$(python3 "$engine" inputs "$work")
echo "MP4を作成中…"
if [ "$video_mode" = copy ]; then
    ffmpeg -hide_banner -loglevel error -xerror -n -i "$work/video.input" -i "$work/audio.input" -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 128k -movflags +faststart -map_metadata -1 "$work/final.mp4"
else
    ffmpeg -hide_banner -loglevel error -xerror -n -i "$work/video.input" -i "$work/audio.input" -map 0:v:0 -map 1:a:0 -c:v h264_videotoolbox -b:v 1500k -c:a aac -b:a 128k -movflags +faststart -map_metadata -1 "$work/final.mp4"
fi
ffprobe -v error -show_streams -show_format -of json "$work/final.mp4" > "$work/final.json"
echo "全編の読み取りを検証中…"
ffmpeg -hide_banner -loglevel error -xerror -i "$work/final.mp4" -map 0:v:0 -map 0:a:0 -f null -
python3 "$engine" finish "$work" "$root"
echo "ファイル → このiPhone内 → a-Shell mini → OFFPLAY"
