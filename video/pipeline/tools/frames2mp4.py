# python -X utf8 frames2mp4.py <rec_dir> <out.mp4>  : screencast frames (variable timing) -> 30 fps CFR mp4
import json, sys, subprocess, os
d, out = sys.argv[1], sys.argv[2]
ts = json.load(open(os.path.join(d, 'ts.json')))
L = ['ffconcat version 1.0']
for i, t in enumerate(ts):
    dur = (ts[i + 1] - t) if i + 1 < len(ts) else 0.5
    L += [f"file '{i:05d}.jpg'", f'duration {dur:.4f}']
L.append(f"file '{len(ts)-1:05d}.jpg'")
open(os.path.join(d, 'list.ffconcat'), 'w').write('\n'.join(L) + '\n')
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', os.path.join(d, 'list.ffconcat'),
  '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-crf', '17', out], check=True)
print(out, round(ts[-1] - ts[0], 2))
