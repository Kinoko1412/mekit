# python -X utf8 motion.py film.mp4 [min_static_sec]
# Lists stretches where the picture barely changes (mean abs diff per frame < threshold).
import subprocess, sys, numpy as np
f = sys.argv[1]; mins = float(sys.argv[2]) if len(sys.argv) > 2 else 2.0
W, H, FPS = 192, 108, 10
raw = subprocess.run(['/c/ffmpeg/bin/ffmpeg' if False else 'ffmpeg', '-v', 'error', '-i', f, '-vf', f'fps={FPS},scale={W}:{H},format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
fr = np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(np.int16)
d = np.abs(np.diff(fr, axis=0)).mean(axis=(1, 2))
static = d < 0.15
runs, s = [], None
for i, v in enumerate(list(static) + [False]):
    if v and s is None: s = i
    if not v and s is not None:
        if (i - s) / FPS >= mins: runs.append((s / FPS, i / FPS))
        s = None
tot = sum(b - a for a, b in runs); dur = len(fr) / FPS
print(f'duration {dur:.1f}s  static runs >= {mins}s: {len(runs)}  total {tot:.1f}s ({100*tot/dur:.0f}%)')
for a, b in runs: print(f'  {int(a//60)}:{a%60:05.2f} - {int(b//60)}:{b%60:05.2f}  ({b-a:.1f}s)')
