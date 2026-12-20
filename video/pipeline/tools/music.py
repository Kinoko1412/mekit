# python -X utf8 music.py <seconds> <out.wav> : original background track, synthesized here (no samples, no licence questions)
import sys, numpy as np
from scipy.signal import lfilter, butter
SR = 48000; L = float(sys.argv[1]); out = sys.argv[2]; N = int(L * SR)
rng = np.random.default_rng(7)
BPM = 100; beat = 60 / BPM; bar = 4 * beat
def midi(m): return 440 * 2 ** ((m - 69) / 12)
prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]   # Am F C G
L_ch = np.zeros(N); R_ch = np.zeros(N)
def add(sig, start, pan=0.0, gain=1.0):
    i = int(start * SR); j = min(N, i + len(sig))
    if i >= N or j <= i: return
    s = sig[:j - i] * gain
    L_ch[i:j] += s * (1 - max(0, pan)); R_ch[i:j] += s * (1 + min(0, pan))
def env(n, a, r):
    e = np.ones(n); na = int(a * SR); nr = int(r * SR)
    if na: e[:na] = np.linspace(0, 1, na)
    if nr: e[-nr:] *= np.linspace(1, 0, nr)
    return e
def lp(x, fc, order=2): b, a = butter(order, fc / (SR / 2)); return lfilter(b, a, x)
def hp(x, fc, order=2): b, a = butter(order, fc / (SR / 2), 'high'); return lfilter(b, a, x)
nb = int(L / bar) + 1
intro, outro = 4, L - 7.0
for k in range(nb):
    t0 = k * bar; ch = prog[k % 4]
    # pad: detuned saws, soft attack
    n = int(bar * SR * 1.05); tt = np.arange(n) / SR; pad = np.zeros(n)
    for m in ch:
        for d in (-0.08, 0.08):
            f = midi(m + 12 * 0) * 2 ** (d / 12); pad += 2 * ((tt * f) % 1) - 1
    pad = lp(pad, 1400) * env(n, .5, .6) * .05
    add(pad, t0, pan=-.2); add(pad, t0 + .01, pan=.2)
    full = t0 >= intro * bar and t0 < outro
    # arp: sixteenth notes over chord tones, bright sine plucks with an echo
    seq = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 24, ch[2] + 12, ch[0] + 24, ch[1] + 12, ch[2] + 12] * 2
    for i, m in enumerate(seq):
        st = t0 + i * beat / 4
        if st >= L: break
        n = int(.25 * SR); tt = np.arange(n) / SR; f = midi(m)
        pl = (np.sin(2 * np.pi * f * tt) + .3 * np.sin(4 * np.pi * f * tt)) * np.exp(-tt * 18)
        g = .045 if full else .03
        add(pl, st, pan=(.35 if i % 2 else -.35), gain=g); add(pl, st + beat * .75, pan=(-.35 if i % 2 else .35), gain=g * .35)
    if not full: continue
    for b in range(4):
        st = t0 + b * beat
        # kick
        n = int(.35 * SR); tt = np.arange(n) / SR; f = 45 + 80 * np.exp(-tt * 30)
        kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 9); add(kick, st, gain=.42)
        # bass on eighths
        for h in (0, .5):
            n = int(beat * .5 * SR); tt = np.arange(n) / SR; f = midi(ch[0] - 24)
            bs = np.tanh(1.6 * np.sin(2 * np.pi * f * tt)) * np.exp(-tt * 5) * env(n, .005, .03); add(bs, st + h * beat, gain=.16)
        # hat on off-beats
        n = int(.06 * SR); hat = hp(rng.standard_normal(n), 7000) * np.exp(-np.arange(n) / SR * 70); add(hat, st + beat / 2, pan=.25, gain=.05)
        if b in (1, 3):  # soft clap
            n = int(.18 * SR); cl = lp(hp(rng.standard_normal(n), 1200), 5000) * np.exp(-np.arange(n) / SR * 22); add(cl, st, gain=.08)
mix = np.stack([L_ch, R_ch], 1)
fade_in = int(1.5 * SR); fade_out = int(4 * SR)
mix[:fade_in] *= np.linspace(0, 1, fade_in)[:, None]; mix[-fade_out:] *= np.linspace(1, 0, fade_out)[:, None]
mix /= np.abs(mix).max() + 1e-9; mix *= .8
import wave
w = wave.open(out, 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes()); w.close()
print('music', out, L)
