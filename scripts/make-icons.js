/**
 * Builds the app icons from the embroidered monogram photo.
 *
 * Run with `node scripts/make-icons.js <path-to-photo>`; the photo is also
 * kept in assets/images so the icons can be rebuilt without it.
 *
 * The launcher masks an Android adaptive icon down to the middle 66% of the
 * canvas, which would cut both flourishes off the R, so the foreground is
 * the monogram lifted off the cloth and set back inside that circle. The
 * cloth it came from is reused as the layer behind it.
 */
const fs = require('fs');
const path = require('path');
const Jimp = require('jimp-compact');

const SIZE = 1024;
// Android guarantees only the middle 66% of an adaptive icon is visible, and
// the flourishes want a little air inside that rather than grazing the mask.
const SAFE = 0.53;
const OUT = path.join(__dirname, '..', 'assets', 'images');

const luminance = (data, i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Where the cloth ends and the thread begins, read off the photo itself. */
function inkRange(image) {
  const { width, height } = image.bitmap;
  const edge = [];
  const every = [];
  image.scan(0, 0, width, height, function scanPixel(x, y, i) {
    const value = luminance(this.bitmap.data, i);
    every.push(value);
    if (x < 30 || y < 30 || x > width - 30 || y > height - 30) edge.push(value);
  });
  edge.sort((a, b) => a - b);
  every.sort((a, b) => a - b);
  const cloth = edge[Math.floor(edge.length * 0.5)];
  const thread = every[Math.floor(every.length * 0.01)];
  const spread = cloth - thread;
  return { cloth, thread, hi: cloth - spread * 0.14, lo: thread + spread * 0.12 };
}

/**
 * Opacity per pixel, so the thread keeps its frayed edge instead of being cut
 * out along a hard threshold.
 */
function alphaMask(image, range) {
  const { width, height } = image.bitmap;
  const alpha = new Float32Array(width * height);
  image.scan(0, 0, width, height, function scanPixel(x, y, i) {
    const value = luminance(this.bitmap.data, i);
    alpha[y * width + x] = clamp01((range.hi - value) / (range.hi - range.lo));
  });
  return alpha;
}

function inkBounds(alpha, width, height) {
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[y * width + x] > 0.35) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** The largest square of bare cloth, used as the layer behind the monogram. */
function emptiestSquare(alpha, width, height) {
  const step = 8;
  const cols = Math.floor(width / step);
  const rows = Math.floor(height / step);
  const sums = new Int32Array((rows + 1) * (cols + 1));
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let ink = 0;
      for (let y = r * step; y < (r + 1) * step; y += 1) {
        for (let x = c * step; x < (c + 1) * step; x += 1) {
          if (alpha[y * width + x] > 0.12) ink = 1;
        }
      }
      sums[(r + 1) * (cols + 1) + c + 1] =
        ink + sums[r * (cols + 1) + c + 1] + sums[(r + 1) * (cols + 1) + c] - sums[r * (cols + 1) + c];
    }
  }
  const total = (r0, c0, r1, c1) =>
    sums[r1 * (cols + 1) + c1] - sums[r0 * (cols + 1) + c1] - sums[r1 * (cols + 1) + c0] + sums[r0 * (cols + 1) + c0];

  for (let side = Math.min(rows, cols); side > 2; side -= 1) {
    for (let r = 0; r + side <= rows; r += 1) {
      for (let c = 0; c + side <= cols; c += 1) {
        if (total(r, c, r + side, c + side) === 0) {
          return { x: c * step, y: r * step, size: side * step };
        }
      }
    }
  }
  return { x: 0, y: 0, size: Math.min(width, height) };
}

async function main() {
  const source = process.argv[2];
  if (!source) throw new Error('Pass the path to the monogram photo.');

  const photo = await Jimp.read(source);
  const { width, height } = photo.bitmap;
  const range = inkRange(photo);
  const alpha = alphaMask(photo, range);
  const bounds = inkBounds(alpha, width, height);
  const cloth = emptiestSquare(alpha, width, height);

  let ink = [0, 0, 0];
  let inkCount = 0;
  photo.scan(0, 0, width, height, function scanPixel(x, y, i) {
    if (alpha[y * width + x] > 0.8) {
      ink = [ink[0] + this.bitmap.data[i], ink[1] + this.bitmap.data[i + 1], ink[2] + this.bitmap.data[i + 2]];
      inkCount += 1;
    }
  });
  const threadRgb = ink.map((v) => Math.round(v / Math.max(1, inkCount)));
  const clothRgb = [cloth.x, cloth.y].length
    ? (() => {
        const patch = photo.clone().crop(cloth.x, cloth.y, cloth.size, cloth.size);
        let sum = [0, 0, 0];
        let count = 0;
        patch.scan(0, 0, patch.bitmap.width, patch.bitmap.height, function scanPixel(x, y, i) {
          sum = [sum[0] + this.bitmap.data[i], sum[1] + this.bitmap.data[i + 1], sum[2] + this.bitmap.data[i + 2]];
          count += 1;
        });
        return sum.map((v) => Math.round(v / count));
      })()
    : [237, 231, 220];
  const hex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

  console.log('photo          ', width, 'x', height);
  console.log('cloth / thread ', Math.round(range.cloth), '/', Math.round(range.thread));
  console.log('monogram box   ', bounds);
  console.log('bare cloth     ', cloth);
  console.log('thread colour  ', hex(threadRgb));
  console.log('cloth colour   ', hex(clothRgb));

  // The monogram on its own, trimmed to the stitching.
  const pad = Math.round(Math.max(bounds.width, bounds.height) * 0.02);
  const cutLeft = Math.max(0, bounds.left - pad);
  const cutTop = Math.max(0, bounds.top - pad);
  const cutWidth = Math.min(width - cutLeft, bounds.width + pad * 2);
  const cutHeight = Math.min(height - cutTop, bounds.height + pad * 2);

  const mark = photo.clone().crop(cutLeft, cutTop, cutWidth, cutHeight);
  mark.scan(0, 0, cutWidth, cutHeight, function scanPixel(x, y, i) {
    this.bitmap.data[i + 3] = Math.round(alpha[(y + cutTop) * width + (x + cutLeft)] * 255);
  });

  // Scaled so its longest side sits inside the launcher's safe circle.
  const markScale = (SIZE * SAFE) / Math.max(cutWidth, cutHeight);
  const markWidth = Math.round(cutWidth * markScale);
  const markHeight = Math.round(cutHeight * markScale);
  const safeMark = mark.clone().resize(markWidth, markHeight, Jimp.RESIZE_BICUBIC);
  const markX = Math.round((SIZE - markWidth) / 2);
  const markY = Math.round((SIZE - markHeight) / 2);

  const clothPlate = photo
    .clone()
    .crop(cloth.x, cloth.y, cloth.size, cloth.size)
    .resize(SIZE, SIZE, Jimp.RESIZE_BICUBIC);

  const write = (image, name) =>
    image.writeAsync(path.join(OUT, name)).then(() => console.log('wrote', name));

  // The whole photo, squared off: iOS, the web and older Android launchers
  // show this one unmasked, so it keeps the cloth it was stitched on.
  const squared = photo.clone().cover(SIZE, SIZE, Jimp.HORIZONTAL_ALIGN_CENTER | Jimp.VERTICAL_ALIGN_MIDDLE);

  // Android stacks these two and masks the result.
  const foreground = new Jimp(SIZE, SIZE, 0x00000000).composite(safeMark, markX, markY);
  const monochrome = new Jimp(SIZE, SIZE, 0x00000000);
  monochrome.composite(safeMark, markX, markY);
  monochrome.scan(0, 0, SIZE, SIZE, function scanPixel(x, y, i) {
    this.bitmap.data[i] = 0;
    this.bitmap.data[i + 1] = 0;
    this.bitmap.data[i + 2] = 0;
  });

  await write(squared, 'icon.png');
  await write(clothPlate, 'android-icon-background.png');
  await write(foreground, 'android-icon-foreground.png');
  await write(monochrome, 'android-icon-monochrome.png');
  await write(squared.clone().resize(48, 48, Jimp.RESIZE_BICUBIC), 'favicon.png');
  await write(mark, 'rentify-monogram.png');

  fs.writeFileSync(
    path.join(OUT, 'rentify-monogram.json'),
    `${JSON.stringify({ cloth: hex(clothRgb), thread: hex(threadRgb) }, null, 2)}\n`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
