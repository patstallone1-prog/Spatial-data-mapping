"""sheet.py out.png cols files...: pictures side by side."""
import sys
from PIL import Image
out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).resize((960, 582)) for f in files]
rows = (len(ims) + cols - 1) // cols
W = Image.new("RGB", (960 * cols, 582 * rows))
for i, im in enumerate(ims):
    W.paste(im, ((i % cols) * 960, (i // cols) * 582))
W.save(out)
