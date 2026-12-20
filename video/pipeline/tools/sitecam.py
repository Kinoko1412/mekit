# python -X utf8 sitecam.py <in.mp4> <out.mp4> <scene> : gentle camera moves on a site recording
# Local push-ins onto the block the narration is about, and a soft fade over the bottom edge where the
# next section of the page peeks in. Keys are (t, zoom, cx, cy, mask) in source pixels, eased between keys.
import sys, subprocess, numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1920, 1080, 30
KEYS = {
    # 4: vault panel full width; eligible card a little closer (hides the next section's title);
    #    "already sponsored" / "no ME ID" cards with the live grant panel closer still
    '4': [(0, 1, 960, 540, 0), (10.6, 1, 960, 540, 0), (11.3, 1.12, 960, 482, 1), (14.5, 1.12, 960, 482, 1),
          (15.3, 1.55, 1260, 500, 0), (17.7, 1.55, 1260, 500, 0), (18.4, 1.12, 960, 482, 1), (19.5, 1.12, 960, 482, 1),
          (20.2, 1.55, 1260, 500, 0)],
    # 4b: guestbook (previous section peeks at the bottom), evidence list, then the SDK code closer
    '4b': [(0, 1, 960, 540, 1), (1.6, 1, 960, 540, 1), (2.2, 1, 960, 540, 0), (6.0, 1, 960, 540, 0), (6.7, 1.35, 760, 520, 0)],
    '4c': [(0, 1, 960, 540, 0)],
}
# the light page sits in a framed window on the dark film background, with one headline per beat of the narration
CAPS = {
    '4': [(0, 'Anyone can check the live vault.', ''), (6.6, 'A verified human:', 'eligible.'),
          (14.6, 'Already sponsored:', 'one grant per human.'), (18.4, 'No ME ID:', 'refused, with a reason.')],
    '4b': [(0, 'The first sponsored signatures.', ''), (1.9, 'Every claim links to', 'its transaction.'), (6.0, 'The integration code is', 'the real SDK.')],
    '4c': [(0, 'Users can also claim', 'on the web.'), (7.4, 'The relayer holds 0 MEC.', 'The vault decides.')],
}
S, FX, FY = .80, 192, 182   # page scale and its top-left corner in the film frame


def ease(x): return x * x * (3 - 2 * x)


def at(keys, t):
    if t <= keys[0][0]: return keys[0][1:]
    for a, b in zip(keys, keys[1:]):
        if a[0] <= t <= b[0]:
            u = ease((t - a[0]) / max(b[0] - a[0], 1e-6))
            return tuple(x + (y - x) * u for x, y in zip(a[1:], b[1:]))
    return keys[-1][1:]


def main(src, dst, scene):
    keys = KEYS[scene]
    caps = CAPS[scene]
    # dark background like the stage scenes, frame shadow and rounded mask, drawn once
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    bg = np.zeros((H, W, 3), np.float32) + np.array([11, 20, 34], np.float32)
    for gx, gy, r, col in ((1500, 120, 700, (14, 80, 80)), (300, 950, 650, (20, 50, 110))):
        g = np.exp(-((xx - gx) ** 2 + (yy - gy) ** 2) / (2 * r * r))[..., None]; bg += g * (np.array(col, np.float32) - bg) * .55
    pw, ph = int(W * S), int(H * S)
    mask = Image.new('L', (pw, ph), 0); ImageDraw.Draw(mask).rounded_rectangle([0, 0, pw - 1, ph - 1], 22, fill=255)
    sh = Image.new('L', (W, H), 0); ImageDraw.Draw(sh).rounded_rectangle([FX - 6, FY + 18, FX + pw + 6, FY + ph + 30], 30, fill=150)
    sh = np.asarray(sh.filter(ImageFilter.GaussianBlur(28))).astype(np.float32)[..., None] / 255
    base = Image.fromarray((bg * (1 - sh * .8)).clip(0, 255).astype(np.uint8))
    mk = np.asarray(mask).astype(np.float32)[..., None] / 255
    fb, fr = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 62), None
    def cap_layer(a, b):
        im = Image.new('RGBA', (W, 140), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.text((FX, 40), a, font=fb, fill=(255, 255, 255, 255)); w = d.textlength(a + ' ', font=fb)
        if b: d.text((FX + w, 40), b, font=fb, fill=(46, 214, 150, 255))
        return im
    layers = [cap_layer(a, b) for _, a, b in caps]
    dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', src, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    enc = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                            '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', dst], stdin=subprocess.PIPE)
    ramp = np.clip((np.arange(H) - (H - 360)) / 220, 0, 1)[:, None, None]   # bottom 360 px -> page background (solid for the last 140)
    n = 0
    while True:
        buf = dec.stdout.read(W * H * 3)
        if len(buf) < W * H * 3: break
        z, cx, cy, m = at(keys, n / FPS)
        img = Image.frombuffer('RGB', (W, H), buf)
        if z > 1.001:
            w, h = W / z, H / z
            x0 = min(max(cx - w / 2, 0), W - w); y0 = min(max(cy - h / 2, 0), H - h)
            img = img.transform((W, H), Image.AFFINE, (1 / z, 0, x0, 0, 1 / z, y0), resample=Image.BICUBIC)
        a = np.asarray(img).astype(np.float32)
        if m > .001:
            pc = a[H - 24:H - 4, :, :].reshape(-1, 3).mean(0)   # the page colour along the bottom edge
            a = a * (1 - ramp * m) + pc * ramp * m
        page = np.asarray(Image.fromarray(a.clip(0, 255).astype(np.uint8)).resize((pw, ph), Image.LANCZOS)).astype(np.float32)
        out = np.asarray(base).astype(np.float32).copy()
        out[FY:FY + ph, FX:FX + pw] = out[FY:FY + ph, FX:FX + pw] * (1 - mk) + page * mk
        frame = Image.fromarray(out.clip(0, 255).astype(np.uint8))
        t = n / FPS
        for i, (ct, _, _) in enumerate(caps):
            nt = caps[i + 1][0] if i + 1 < len(caps) else 1e9
            al = min(1, max(0, (t - ct) / .35)) * min(1, max(0, (nt - t) / .3)) if i else min(1, max(0, (nt - t) / .3))
            if al > 0:
                L = layers[i].copy(); L.putalpha(L.getchannel('A').point(lambda v: int(v * al)))
                frame.paste(L, (0, int(8 * (1 - al))), L)
        enc.stdin.write(frame.tobytes()); n += 1
    enc.stdin.close(); enc.wait(); dec.wait()
    print(scene, 'camera frames', n)


if __name__ == '__main__':
    main(*sys.argv[1:4])
