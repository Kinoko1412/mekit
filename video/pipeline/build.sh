#!/bin/bash
# video/pipeline/build.sh [scenes...]
# Renders stage.html scenes to frames (+ sound cues), records the live site, then assembles the film.
# Needs: node (npm i here once), Chrome, ffmpeg on PATH, python with numpy + scipy.
# Output: video/MEkit-Sponsor-demo.mp4. Scratch lives in video/pipeline/work (gitignored).
set -e; cd "$(dirname "$0")"; [ -d node_modules ] || npm i --silent; mkdir -p work/fr work/out
RENDER="${@:-0 1 2 3 5 6 6b 7 8b 8}"
for s in $RENDER; do
  rm -rf work/fr/$s; node render.cjs $s work/fr/$s 30
  ffmpeg -y -v error -framerate 30 -i work/fr/$s/f%05d.jpg -c:v libx264 -crf 16 -pix_fmt yuv420p work/out/v_$s.mp4
done
if [ ! -f work/site4.mp4 ] || [ -n "$RECORD" ]; then
  node record_site.cjs work/site_rec a && python -X utf8 tools/frames2mp4.py work/site_rec work/site4.mp4
  node record_site.cjs work/site_rec_b b && python -X utf8 tools/frames2mp4.py work/site_rec_b work/site4b.mp4
fi
cp work/site4.mp4 work/out/v_4.mp4; cp work/site4b.mp4 work/out/v_4b.mp4
python -X utf8 tools/assemble.py
