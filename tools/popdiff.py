# Reads the frames written by popdiff.cjs and reports how many pixels change across each growth event.
import glob, sys
from PIL import Image, ImageChops
def diff(a, b):
    d = ImageChops.difference(Image.open(a).convert('RGB'), Image.open(b).convert('RGB')).convert('L').point(lambda v: 255 if v > 14 else 0)
    return sum(1 for v in d.getdata() if v)
for a in sorted(glob.glob('shots/pd/*.a.png')):
    t = a[:-6]
    print(f"{t.split('/')[-1]:24s} across event: {diff(a, t + '.b.png'):6d}   same instant twice: {diff(t + '.b.png', t + '.b2.png'):5d}   equal step just after: {diff(t + '.b.png', t + '.c.png'):6d}")
