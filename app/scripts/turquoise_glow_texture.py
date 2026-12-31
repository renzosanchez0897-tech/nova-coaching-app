#!/usr/bin/env python3
"""
turquoise_glow_texture.py

Generates a dark, pebbled texture (like grainy leather or reptile skin) where
thousands of tiny raised bumps each catch a little light, with blue-turquoise
energy glowing out of the cracks between the bumps in soft patches, and a few
sweeping streaks of turquoise light. Saves it as a PNG wallpaper/background.

Requires:  pip install numpy scipy pillow

Run:
  python turquoise_glow_texture.py                                  # 1920x1080 desktop
  python turquoise_glow_texture.py -W 1080 -H 1920 -o phone.png     # phone wallpaper
  python turquoise_glow_texture.py -W 2560 -H 1440 --bump 19 -o 1440p.png
  python turquoise_glow_texture.py -W 3840 -H 2160 --bump 28 -o 4k.png

Change the look:
  --glow 1.5          more glow in the cracks   (0 = no glow, plain dark texture)
  --streaks 5         more light streaks        (0 = none)
  --glow-color 0,170,255   bluer turquoise;  0,230,200 greener turquoise
  --bump 10           finer grain;  --bump 20 chunkier pebbles
  --depth 1.5         bumps look more raised
  --sheen 0.4         more matte;  --sheen 1 shinier
  --brightness 1.2    darker overall;  1.6 brighter
  --seed 7            a different arrangement of bumps, glow patches and streaks
  --tile -W 1024 -H 1024   seamless repeating tile (no streaks or vignette)
"""
import argparse

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree


# ---------------------------------------------------------------------------
# Building blocks
# ---------------------------------------------------------------------------
def bump_layer(w, h, cell, rng, jitter=0.9, roundness=0.55):
    """One layer of rounded bumps: a little dome in every Voronoi cell with a
    thin crease between neighbours. Distances wrap around the edges, so the
    layer tiles seamlessly."""
    gx, gy = max(1, round(w / cell)), max(1, round(h / cell))
    sx, sy = w / gx, h / gy
    ix, iy = np.meshgrid(np.arange(gx), np.arange(gy))
    px = (ix + 0.5 + (rng.random(ix.shape) - 0.5) * jitter) * sx
    py = (iy + 0.5 + (rng.random(iy.shape) - 0.5) * jitter) * sy
    pts = np.stack([px.ravel() % w, py.ravel() % h], axis=-1)

    tree = cKDTree(pts, boxsize=[w, h])
    yy, xx = np.mgrid[0:h, 0:w]
    query = np.stack([xx.ravel() + 0.5, yy.ravel() + 0.5], axis=-1)
    dist, idx = tree.query(query, k=2, workers=-1)

    # F2 - F1 is ~0 on the border between two cells and grows toward the centre.
    edge = ((dist[:, 1] - dist[:, 0]) / ((sx + sy) / 2)).reshape(h, w)
    t = np.clip(edge / roundness, 0.0, 1.0)
    dome = np.sqrt(1.0 - (1.0 - t) ** 2)          # rounded, pebble-like profile

    # Each bump gets a slightly different height so the surface isn't uniform.
    per_cell = 0.7 + 0.3 * rng.random(len(pts))
    return dome * per_cell[idx[:, 0]].reshape(h, w)


def smooth_noise(w, h, sigma, rng):
    """Soft, wrap-around noise in the range 0..1 (for large-scale variation)."""
    n = gaussian_filter(rng.random((h, w)), sigma, mode="wrap")
    return (n - n.min()) / (n.max() - n.min() + 1e-9)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def normalize(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def light_streaks(w, h, count, rng):
    """Long curved streaks of light sweeping across the image.
    Returns (core, halo): the thin bright line and its soft glow."""
    core = np.zeros((h, w))
    halo = np.zeros((h, w))
    if count <= 0:
        return core, halo
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    diag = np.hypot(w, h)
    scale = diag / np.hypot(1920, 1080)
    for _ in range(count):
        # A huge circle whose edge passes through a point in the image.
        px, py = rng.uniform(0.1, 0.9) * w, rng.uniform(0.1, 0.9) * h
        radius = rng.uniform(0.7, 1.8) * diag
        ang = rng.uniform(0, 2 * np.pi)
        cx, cy = px + np.cos(ang) * radius, py + np.sin(ang) * radius
        r = np.hypot(xx - cx, yy - cy)
        d = np.abs(r - radius)
        width = rng.uniform(1.0, 2.6) * scale
        # brightness rises and falls along the streak
        theta = np.arctan2(yy - cy, xx - cx)
        fade = (0.5 + 0.5 * np.sin(theta * rng.uniform(4, 10) + rng.uniform(0, 6.3))) ** 1.5
        strength = rng.uniform(0.6, 1.0)
        core += strength * fade * np.exp(-(d / width) ** 2)
        halo += strength * fade * (0.55 * np.exp(-d / (width * 9)) + 0.18 * np.exp(-d / (width * 45)))
    return core, halo


# ---------------------------------------------------------------------------
# Texture
# ---------------------------------------------------------------------------
def make_texture(w, h, bump=14.0, seed=1, tint=(200, 210, 216), base=(6, 9, 11),
                 light=(0.55, -0.65, 0.55), depth=1.0, sheen=0.7, brightness=1.4,
                 glow=1.0, glow_color=(0, 210, 235), streaks=3, tile=False):
    rng = np.random.default_rng(seed)

    # 1) Height map: main bumps + smaller filler bumps + fine grain.
    main = bump_layer(w, h, bump, rng)
    height = main + 0.35 * bump_layer(w, h, bump * 0.5, rng, roundness=0.6)
    grain = gaussian_filter(rng.random((h, w)), 0.8, mode="wrap")
    height += 0.25 * (grain - grain.mean()) / grain.std() * 0.15

    # Large soft swells, like the material stretching over a body.
    swell = smooth_noise(w, h, bump * 6, rng)
    height *= 0.75 + 0.5 * swell
    height = gaussian_filter(height, 0.6, mode="wrap")   # soften / anti-alias

    # 2) Surface normals from the height map (wrap-around differences).
    strength = 6.0 * depth
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
    n = normalize(np.stack([-dx * strength, -dy * strength, np.ones_like(height)], axis=-1))

    # 3) Lighting: soft matte diffuse + a tight satin highlight on each bump.
    L = normalize(np.array(light, dtype=float))
    V = np.array([0.0, 0.0, 1.0])
    Hv = normalize(L + V)
    diffuse = np.clip(n @ L, 0.0, 1.0)
    spec = np.clip(n @ Hv, 0.0, 1.0) ** 38

    hn = (height - height.min()) / (height.max() - height.min() + 1e-9)
    occlusion = 0.25 + 0.75 * hn ** 0.8           # creases stay dark

    lum = 0.02 + 0.30 * diffuse * occlusion + sheen * spec * occlusion

    # 4) Big lighting falloff (wallpaper only; a seamless tile must stay even).
    vignette = np.ones((h, w))
    if not tile:
        yy, xx = np.mgrid[0:h, 0:w]
        u, v = xx / w, yy / h
        # pool of light from the upper right, darker toward the lower left
        cx, cy = 0.5 + light[0] * 0.35, 0.5 + light[1] * 0.35
        r = np.sqrt(((u - cx) * (w / h)) ** 2 + (v - cy) ** 2)
        pool = np.clip(1.15 - 0.9 * r, 0.15, 1.0)
        vignette = np.clip(1.0 - 0.55 * (((u - 0.5) * 1.6) ** 2 + ((v - 0.5) * 1.6) ** 2), 0.0, 1.0)
        lum *= pool * (0.55 + 0.45 * vignette)

    lum = np.clip(lum * brightness, 0.0, 1.0) ** 1.1

    # 5) Surface colour: near-black base, highlights pick up the tint.
    base = np.array(base, dtype=float)
    tint = np.array(tint, dtype=float)
    rgb = base + lum[..., None] * (tint - base) * 1.6

    # 6) Turquoise energy glowing out of the cracks between the bumps.
    if glow > 0:
        gcol = np.array(glow_color, dtype=float) / 255.0

        # Streaks are not seamless, so a tile gets crack glow only.
        s_core, s_halo = light_streaks(w, h, 0 if tile else streaks, rng)

        # Where the energy is strong: soft patches, plus wherever a streak passes.
        patches = smoothstep(0.40, 0.80, smooth_noise(w, h, bump * 9, rng))
        energy = np.clip(0.18 + 0.82 * patches + 1.5 * s_halo, 0.0, 1.6)

        crevice = 1.0 - smoothstep(0.0, 0.6, main)           # 1 in the cracks
        crevice = gaussian_filter(crevice, 0.5, mode="wrap") ** 1.3
        crack = crevice * energy

        mode = "wrap" if tile else "reflect"
        bloom = (0.6 * gaussian_filter(crack, bump * 0.3, mode=mode)
                 + 0.3 * gaussian_filter(crack, bump * 2.0, mode=mode))

        light_amt = (1.5 * crack + bloom + 1.6 * s_core + 0.6 * s_halo)
        light_amt *= glow * (0.45 + 0.55 * vignette)

        # The glow colour, with the hottest spots burning toward white.
        rgb += light_amt[..., None] * gcol * 255.0
        rgb += np.clip(light_amt - 0.9, 0.0, None)[..., None] * 140.0

        # Bumps near the energy catch turquoise on their highlights.
        rgb += (lum * np.clip(energy, 0, 1) * glow * 0.45)[..., None] * gcol * 255.0

    # Soft roll-off instead of hard clipping, so bright areas stay smooth.
    knee = 200.0
    rgb = np.where(rgb < knee, rgb, knee + 55.0 * (1.0 - np.exp(-(rgb - knee) / 55.0)))

    # Tiny dither so dark gradients don't band on screens.
    rgb += rng.normal(0, 0.8, rgb.shape)
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")


# ---------------------------------------------------------------------------
# Command line
# ---------------------------------------------------------------------------
def parse_rgb(s):
    parts = [int(p) for p in s.split(",")]
    if len(parts) != 3 or not all(0 <= p <= 255 for p in parts):
        raise argparse.ArgumentTypeError("use R,G,B with values 0-255, e.g. 0,210,235")
    return tuple(parts)


def main():
    ap = argparse.ArgumentParser(description="Dark pebbled texture with turquoise glow")
    ap.add_argument("-W", "--width", type=int, default=1920)
    ap.add_argument("-H", "--height", type=int, default=1080)
    ap.add_argument("--bump", type=float, default=14.0,
                    help="bump size in pixels (bigger = coarser grain). Default 14")
    ap.add_argument("--depth", type=float, default=1.0,
                    help="how raised the bumps look (0.5 subtle - 2 deep). Default 1")
    ap.add_argument("--sheen", type=float, default=0.7,
                    help="highlight on each bump (0 fully matte - 1 shiny). Default 0.7")
    ap.add_argument("--brightness", type=float, default=1.4,
                    help="overall brightness of the surface. Default 1.4")
    ap.add_argument("--tint", type=parse_rgb, default=(200, 210, 216),
                    help="highlight colour of the bumps R,G,B. Default cool silver")
    ap.add_argument("--glow", type=float, default=1.0,
                    help="strength of the turquoise glow (0 = off). Default 1")
    ap.add_argument("--glow-color", type=parse_rgb, default=(0, 210, 235),
                    help="glow colour R,G,B. Default blue-turquoise 0,210,235")
    ap.add_argument("--streaks", type=int, default=3,
                    help="number of sweeping light streaks (0 = none). Default 3")
    ap.add_argument("--seed", type=int, default=1,
                    help="change for a different arrangement. Default 1")
    ap.add_argument("--tile", action="store_true",
                    help="seamless repeating tile (no vignette, falloff or streaks)")
    ap.add_argument("-o", "--out", default="turquoise_glow_wallpaper.png")
    a = ap.parse_args()

    img = make_texture(a.width, a.height, bump=a.bump, seed=a.seed, tint=a.tint,
                       depth=a.depth, sheen=a.sheen, brightness=a.brightness,
                       glow=a.glow, glow_color=a.glow_color, streaks=a.streaks,
                       tile=a.tile)
    img.save(a.out)
    print(f"Saved {a.out} ({a.width}x{a.height})")


if __name__ == "__main__":
    main()
