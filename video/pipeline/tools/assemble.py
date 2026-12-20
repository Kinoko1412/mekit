# python -X utf8 assemble.py : joins rendered scenes with directional transitions, lays narration, sound cues and music
import json, os, subprocess, wave, numpy as np
from scipy.signal import lfilter, butter
import pathlib; HERE = pathlib.Path(__file__).resolve().parent.parent; VID = os.environ.get('VID', str(HERE / 'work')).replace('\\', '/'); V = str(HERE.parent).replace('\\', '/'); SR = 48000
ORDER = ['0', '1', '2', '3', '5', '4', '4b', '4c', '6', 'R', 'C', '6b', '7', '8b', '8']
TRANS = ['slideleft', 'smoothleft', 'circleopen', 'smoothleft', 'fade', 'fade', 'fade', 'fade', 'smoothup', 'smoothleft', 'fade', 'smoothleft', 'smoothup', 'fade']   # into each of ORDER[1:]; the site block sits in a framed window on the dark background (sitecam.py), so it cross-fades; R smoothup, C -> 6b fade
assert len(TRANS) == len(ORDER) - 1
WHOOSH = {'1', '5', '6b', '8'}   # act breaks only; other cuts ride on the music
X = 0.6
def dur(p): return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p], capture_output=True, text=True).stdout)
# site recordings wait on the network; squeeze every still stretch (no visible change) down to KEEP seconds
SITE, KEEP = ('4', '4b', '4c'), 1.6   # after the slight slow-down below a kept still stays under 2 s
def tighten(src, dst):
    W, H, F = 192, 108, 10   # same measure as tools/motion.py
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-vf', f'fps={F},scale={W}:{H},format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
    fr = np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(np.int16); still = list(np.abs(np.diff(fr, axis=0)).mean(axis=(1, 2)) < 0.15) + [False]
    cuts, a = [], None
    for i, v in enumerate(still):
        if v and a is None: a = i
        elif not v and a is not None:
            t0, t1 = (a + 1) / F, (i + 1) / F
            if t1 - t0 > KEEP: cuts.append((round(t0 + KEEP / 2, 2), round(t1 - KEEP / 2, 2)))
            a = None
    if not cuts: subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', src, '-c', 'copy', dst], check=True); return cuts
    sel = '+'.join(f'between(t,{x},{y})' for x, y in cuts)
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', src, '-vf', f"select='not({sel})',setpts=N/30/TB,fps=30", '-an', '-c:v', 'libx264', '-crf', '16', dst], check=True)
    return cuts
# fewer site screens: only these stretches of the raw recordings are used (raw seconds); joined with a short cross-fade.
# 4 = live vault + the demo user's "already sponsored" check with its live grant; 4b = the SDK tabs; 4c = the whole claim demo
KEEPR = {'4': [(0.5, 5.6), (14.4, 19.9)], '4b': [(9.0, 17.45)]}
def cut(src, ranges, dst, xf=.4):
    if len(ranges) == 1:
        a, b = ranges[0]; subprocess.run(['ffmpeg', '-y', '-v', 'error', '-ss', str(a), '-t', str(b - a), '-i', src, '-vf', 'setpts=PTS-STARTPTS,fps=30', '-an', '-c:v', 'libx264', '-crf', '16', dst], check=True); return
    fc, prev, off = [], None, 0
    for i, (a, b) in enumerate(ranges):
        fc.append(f'[0:v]trim={a}:{b},setpts=PTS-STARTPTS,fps=30[s{i}]')
        if prev is None: prev, off = f'[s{i}]', b - a
        else: fc.append(f'{prev}[s{i}]xfade=transition=fade:duration={xf}:offset={off - xf:.3f}[x{i}]'); prev, off = f'[x{i}]', off - xf + (b - a)
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', src, '-filter_complex', ';'.join(fc), '-map', prev, '-an', '-c:v', 'libx264', '-crf', '16', dst], check=True)
SRC = {}
for s in ORDER:
    SRC[s] = f'{VID}/out/v_{s}.mp4'
    if s in KEEPR:   # short cut clips: the camera moves keep them alive, no still-squeeze needed (its timing would shift the camera keys)
        cutf = f'{VID}/out/v_{s}_cut.mp4'; cut(SRC[s], KEEPR[s], cutf)
        cam = f'{VID}/out/v_{s}_cam.mp4'; subprocess.run(['python', '-X', 'utf8', str(HERE / 'tools' / 'sitecam.py'), cutf, cam, s], check=True); SRC[s] = cam
        print(f'{s:>3} cut to', KEEPR[s], round(dur(cutf), 2), 's'); continue
    if s in SITE:
        SRC[s] = f'{VID}/out/v_{s}_tight.mp4'; c = tighten(f'{VID}/out/v_{s}.mp4', SRC[s])
        print(f'{s:>3} squeezed', round(sum(y - x for x, y in c), 2), 's of still frames at', c)
        need = dur(f'{V}/voice/{s}.mp3') + .45 + .55; have = dur(SRC[s])
        if have < need:   # slow it a little rather than freeze the last frame under the narration
            f = need / have; subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', SRC[s], '-vf', f'setpts={f:.4f}*PTS,fps=30', '-an', '-c:v', 'libx264', '-crf', '16', SRC[s].replace('_tight', '_fit')], check=True)
            SRC[s] = SRC[s].replace('_tight', '_fit'); print(f'{s:>3} slowed x{f:.3f} to cover its narration')
        cam = f'{VID}/out/v_{s}_cam.mp4'; subprocess.run(['python', '-X', 'utf8', str(HERE / 'tools' / 'sitecam.py'), SRC[s], cam, s], check=True); SRC[s] = cam   # local push-ins, next-section mask
seg = []
for s in ORDER:
    vd, ad = dur(SRC[s]), dur(f'{V}/voice/{s}.mp3')
    vdel = .3 if s == '0' else .45
    if s == '4': ss = 0; D = max(min(vd, ad + vdel + 1.0), ad + vdel + .55)   # cut clip: vault, then the demo user's live grant
    elif s == '4c': D = min(vd, ad + vdel + 3.0); ss = 0   # keep the head: claim demo, ends on the refusal (relay replies take 2-4 s)
    elif s == '4b': D = max(min(vd, ad + vdel + 1.2), ad + vdel + .55); ss = 0   # cut clip: SDK tabs from the start
    else: D = max(vd, ad + vdel + .55); ss = 0
    seg.append(dict(s=s, vd=vd, ad=ad, D=round(D, 3), ss=round(ss, 3), vdel=vdel))
# start of each scene in the final film
t = 0
for i, g in enumerate(seg):
    g['start'] = t; t += g['D'] - X
TOTAL = t + X
print('total', round(TOTAL, 2))
for g in seg: print(f"{g['s']:>3} start {g['start']:6.2f} D {g['D']:5.2f} video {g['vd']:5.2f} voice {g['ad']:5.2f} ss {g['ss']}")
# --- video: trim each scene (site clips get a slow push-in), then chain xfades
for g in seg:
    s, D = g['s'], g['D']
    vf = f"tpad=stop_mode=clone:stop_duration=10,trim=0:{D},setpts=PTS-STARTPTS"
    vf += ",fps=30,format=yuv420p,settb=1/30"
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-ss', str(g['ss']), '-i', SRC[s], '-vf', vf, '-an', '-c:v', 'libx264', '-crf', '16', f'{VID}/out/t_{s}.mp4'], check=True)
inputs = sum([['-i', f'{VID}/out/t_{g["s"]}.mp4'] for g in seg], [])
fc, prev = [], '[0:v]'
for i in range(1, len(seg)):
    o = f'[x{i}]'; fc.append(f"{prev}[{i}:v]xfade=transition={TRANS[i-1]}:duration={X}:offset={seg[i]['start']:.3f}{o}"); prev = o
subprocess.run(['ffmpeg', '-y', '-v', 'error', *inputs, '-filter_complex', ';'.join(fc), '-map', prev, '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p', f'{VID}/out/picture.mp4'], check=True)
# --- audio, built sample by sample
N = int((TOTAL + .5) * SR); rng = np.random.default_rng(3)
def load(p):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
def place(buf, sig, at, g=1.0):
    i = int(at * SR)
    if i >= len(buf) or i < 0: return
    j = min(len(buf), i + len(sig)); buf[i:j] += sig[:j - i] * g
def bp(x, lo, hi): b, a = butter(2, [lo / (SR / 2), hi / (SR / 2)], 'band'); return lfilter(b, a, x)
def st(m): return np.stack([m, m], 1)
def noise(n): return rng.standard_normal(n)
def sfx(kind, a, b):
    if kind == 'type':
        out = []; t = a
        while t < b: out.append((t, st(bp(noise(int(.012 * SR)), 1500, 6000) * np.exp(-np.arange(int(.012 * SR)) / SR * 400)) * .065)); t += rng.uniform(.045, .085)
        return out
    n = {'tick': .03, 'pop': .09, 'swoosh': .4, 'ding': .7, 'thud': .35, 'err': .28, 'click': .01}[kind]; tt = np.arange(int(n * SR)) / SR
    if kind == 'tick': s = np.sin(2 * np.pi * 2600 * tt) * np.exp(-tt * 160) * .035
    elif kind == 'pop': f = 380 + 700 * tt / n; s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 35) * .16
    elif kind == 'swoosh': s = bp(noise(len(tt)), 600, 5000) * np.sin(np.pi * tt / n) ** 2 * .10
    elif kind == 'ding': f0 = 1046.5 * 2 ** (STEP.get('n', 0) * 2 / 12); s = (np.sin(2 * np.pi * f0 * tt) + .5 * np.sin(2 * np.pi * f0 * 1.5 * tt)) * np.exp(-tt * 7) * .07
    elif kind == 'thud': f = 40 + 70 * np.exp(-tt * 25); s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 10) * .28
    elif kind == 'err': s = np.sign(np.sin(2 * np.pi * 196 * tt)) * .5 * np.exp(-tt * 9) * .12; s = bp(s, 150, 3000)
    else: s = noise(len(tt)) * np.exp(-tt * 900) * .15
    return [(a, st(s))]
voice = np.zeros((N, 2)); fx = np.zeros((N, 2)); STEP = {'n': 0}
for g in seg:
    place(voice, load(f"{V}/voice/{g['s']}.mp3"), g['start'] + g['vdel'])
    p = f"{VID}/fr/{g['s']}/sfx.json"
    if os.path.exists(p):
        last = -9
        for kind, a, b in sorted(json.load(open(p)), key=lambda e: e[1]):
            if kind == 'ding': STEP['n'] = STEP['n'] + 1 if a - last < .6 else 0; last = a
            if 0 <= a - g['ss'] < g['D'] - .2:
                for at, s in sfx(kind, a - g['ss'], b - g['ss']): place(fx, s, g['start'] + at)
for i in range(1, len(seg)):   # transition whoosh, peaks mid-transition
    if seg[i]['s'] not in WHOOSH: continue
    n = int(.7 * SR); tt = np.arange(n) / SR; w = bp(noise(n), 300, 4000) * np.sin(np.pi * tt / .7) ** 3 * .22
    pan = np.linspace(-1, 1, n) if 'left' in TRANS[i - 1] else np.zeros(n)
    place(fx, np.stack([w * (1 - np.clip(pan, 0, 1)), w * (1 + np.clip(pan, -1, 0))], 1), seg[i]['start'] - .05)
subprocess.run(['python', '-X', 'utf8', str(HERE / 'tools' / 'music.py'), str(TOTAL + .5), f'{VID}/out/music.wav'], check=True)
music = load(f'{VID}/out/music.wav')[:N]; music = np.pad(music, ((0, N - len(music)), (0, 0)))
# duck music under the voice: smoothed envelope, held 0.25 s either side (no pumping between words) -> gain 1.0 .. 0.32
from scipy.ndimage import maximum_filter1d
e = np.abs(voice).max(1); k = int(.1 * SR); c = np.concatenate([[0], np.cumsum(e)]); i = np.arange(len(e)); e = (c[np.minimum(i + k // 2, len(e))] - c[np.maximum(i - k // 2, 0)]) / k
e = maximum_filter1d(e, size=int(.5 * SR))
MUSIC = .45   # music bed level when nobody speaks
e = np.clip(e / (e.max() * .15), 0, 1); a = 1 - .68 * e   # under the voice: .45 x .32, about 12-13 LU below it
b, a2 = butter(1, 10 / (SR / 2)); a = lfilter(b, a2, a)
mix = voice * 1.0 + fx * .8 + music * MUSIC * a[:, None]
mix /= max(1.0, np.abs(mix).max() / .95)
def wav(path, x):   # stems for review: voice, fx and the ducked music, at the gains they have in the mix
    w = wave.open(path, 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()); w.close()
g = max(1.0, np.abs(voice * 1.0 + fx * .8 + music * MUSIC * a[:, None]).max() / .95)
for name, x in (('voice', voice), ('fx', fx * .8), ('music', music * MUSIC * a[:, None])): wav(f'{VID}/out/stem_{name}.wav', x / g)
w = wave.open(f'{VID}/out/mix.wav', 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes()); w.close()
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', f'{VID}/out/picture.mp4', '-i', f'{VID}/out/mix.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k',
  '-shortest', '-map_metadata', '-1', '-movflags', '+faststart', f'{VID}/out/final_tmp.mp4'], check=True)
import os; os.replace(f'{VID}/out/final_tmp.mp4', f'{V}/MEkit-Sponsor-demo.mp4')
print('film', dur(f'{V}/MEkit-Sponsor-demo.mp4'))
