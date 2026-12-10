# Prepares the downloaded Poly Haven files for the game: python3 tools/assets.py <download dir>
# Expects lebombo_1k.hdr and the 1k JPGs of wood_floor (diff, nor_gl, arm) and beige_wall_001 (nor_gl, arm).
import sys, struct
import numpy as np
from PIL import Image
src = sys.argv[1].rstrip('/') + '/'
out = 'src/assets/'

def read_hdr(p):
    f = open(p, 'rb')
    while f.readline().strip() != b'':
        pass
    dims = f.readline().split(); h = int(dims[1]); w = int(dims[3])
    data = f.read(); px = np.zeros((h, w, 4), np.uint8); i = 0
    for y in range(h):
        i += 4
        for c in range(4):
            x = 0
            while x < w:
                n = data[i]; i += 1
                if n > 128:
                    n -= 128; px[y, x:x + n, c] = data[i]; i += 1
                else:
                    px[y, x:x + n, c] = np.frombuffer(data[i:i + n], np.uint8); i += n
                x += n
    e = px[..., 3].astype(np.int32)
    return px[..., :3].astype(np.float32) * np.where(e > 0, np.ldexp(1.0, e - 136), 0)[..., None]

def write_hdr(p, im):
    h, w, _ = im.shape
    m = im.max(axis=2)
    e = np.where(m > 1e-32, np.ceil(np.log2(np.maximum(m, 1e-32) + 1e-12)), 0).astype(np.int32)
    scale = np.where(m > 1e-32, np.ldexp(256.0, -e), 0)
    rgbe = np.zeros((h, w, 4), np.uint8)
    rgbe[..., :3] = np.clip(im * scale[..., None], 0, 255).astype(np.uint8)
    rgbe[..., 3] = np.where(m > 1e-32, e + 128, 0)
    with open(p, 'wb') as f:
        f.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n' + ('-Y %d +X %d\n' % (h, w)).encode())
        f.write(rgbe.tobytes())

# the environment: turned so its window sits behind the plant (-z), and halved; reflections are blurred anyway
im = read_hdr(src + 'lebombo_1k.hdr')
h, w, _ = im.shape
win = 0.63  # where the window is across the panorama
im = np.roll(im, int(round((0.25 - win) * w)), axis=1)
im = im.reshape(h // 2, 2, w // 2, 2, 3).mean(axis=(1, 3))
write_hdr(out + 'room_env.hdr', im)

def jpg(name, dst, q):
    Image.open(src + name).convert('RGB').save(out + dst, quality=q, optimize=True, progressive=True)
jpg('wood_floor_diff_1k.jpg', 'floor_diff.jpg', 80)
jpg('wood_floor_nor_gl_1k.jpg', 'floor_nor.jpg', 82)
jpg('wood_floor_arm_1k.jpg', 'floor_arm.jpg', 78)
jpg('beige_wall_001_nor_gl_1k.jpg', 'wall_nor.jpg', 82)
jpg('beige_wall_001_arm_1k.jpg', 'wall_arm.jpg', 78)
