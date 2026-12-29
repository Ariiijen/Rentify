/** Renders the Android adaptive icon the way a launcher masks it, to check it by eye. */
const path = require('path');
const Jimp = require('jimp-compact');

const OUT = path.join(__dirname, '..', 'assets', 'images');
const SIZE = 1024;

async function main() {
  const background = await Jimp.read(path.join(OUT, 'android-icon-background.png'));
  const foreground = await Jimp.read(path.join(OUT, 'android-icon-foreground.png'));

  const stacked = background.clone().composite(foreground, 0, 0);

  // Launchers mask to a circle inscribed in the middle 66% of the canvas.
  const visible = SIZE * 0.667;
  const radius = visible / 2;
  const centre = SIZE / 2;
  const masked = new Jimp(SIZE, SIZE, 0x00000000);
  masked.composite(stacked, 0, 0);
  masked.scan(0, 0, SIZE, SIZE, function scanPixel(x, y, i) {
    const distance = Math.hypot(x - centre, y - centre);
    this.bitmap.data[i + 3] = distance <= radius ? 255 : 0;
  });

  const sheet = new Jimp(SIZE * 2 + 60, SIZE, 0xf2f2f2ff);
  sheet.composite(stacked, 0, 0);
  sheet.composite(masked, SIZE + 60, 0);
  await sheet.resize(760, 380, Jimp.RESIZE_BICUBIC).writeAsync(path.join(__dirname, 'icon-preview.png'));
  console.log('wrote scripts/icon-preview.png');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
