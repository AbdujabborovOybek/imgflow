import sharp from "sharp";
import type { Transform } from "./types";

export async function render(input: Buffer, config: Transform, maxPixels: number) {
  const image = sharp(input, { limitInputPixels: maxPixels, failOn: "error" }).rotate();
  const meta = await image.metadata().catch(() => { throw new Error("INVALID_IMAGE"); });
  const source = meta.format === "heif" && meta.compression === "av1" ? "avif" : meta.format;
  if (!["jpeg", "png", "webp", "avif", "gif", "tiff"].includes(source))
    throw new Error("INVALID_IMAGE");
  const { resize, output, watermark } = config;
  if (resize?.width || resize?.height) {
    image.resize({ withoutEnlargement: true, ...resize });
  }
  if (watermark) image.composite([{ input: watermark.image, gravity: watermark.gravity ?? "southeast" }]);
  const ext = output?.format ?? source;
  const quality = output?.quality;
  switch (ext) {
    case "jpeg": image.jpeg({ mozjpeg: true, quality }); break;
    case "png": image.png({ compressionLevel: output?.compressionLevel }); break;
    case "webp": image.webp({ quality }); break;
    case "avif": image.avif({ quality }); break;
    case "gif": image.gif(); break;
    case "tiff": image.tiff(); break;
    default: throw new Error("INVALID_IMAGE");
  }
  const data = await image.toBuffer().catch(() => { throw new Error("INVALID_IMAGE"); });
  return { data, ext };
}
