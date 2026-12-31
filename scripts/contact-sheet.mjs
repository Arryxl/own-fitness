// Joins the screenshots of e2e/responsive.spec.ts into one image for reviews:
//   node scripts/contact-sheet.mjs <folder> <width> <out.png> page1 page2 …
import sharp from "sharp";
const [dir, width, out, ...pages] = process.argv.slice(2);
const W = Number(width) > 700 ? 640 : 300;
const H = Number(width) > 700 ? 900 : 1500;
const tiles = await Promise.all(
  pages.map(async (p, i) => {
    const img = await sharp(`${dir}/${p}-${width}.png`).resize({ width: W }).toBuffer();
    const { height } = await sharp(img).metadata();
    return { input: await sharp(img).extract({ left: 0, top: 0, width: W, height: Math.min(H, height) }).toBuffer(), left: i * (W + 16), top: 0 };
  }),
);
await sharp({ create: { width: pages.length * (W + 16), height: H, channels: 3, background: "#888" } }).composite(tiles).png().toFile(out);
