import { randomUUID } from "node:crypto";
import { localStorage, segment } from "./storage";
import { render } from "./processor";
import type { ImgflowOptions, InputFile, Result, SavedImage } from "./types";

export function limits(opts: ImgflowOptions) {
  const fields = Object.entries(opts.fields).map(([name, cfg]) => ({
    name, maxCount: typeof cfg === "string" ? 1 : cfg.maxCount ?? 1,
  }));
  const fileSize = opts.maxBytes ?? 10 * 1024 * 1024;
  const pixels = opts.maxPixels ?? 40_000_000;
  for (const n of [fileSize, pixels, ...fields.map(f => f.maxCount)])
    if (!Number.isSafeInteger(n) || n <= 0) throw new Error("INVALID_LIMIT");
  return { fields, fileSize, pixels, files: fields.reduce((n, f) => n + f.maxCount, 0) };
}

export async function processImages(opts: ImgflowOptions, files: InputFile[]): Promise<Result> {
  const storage = opts.storage ?? localStorage(opts.uploadRoot);
  const { fileSize, pixels } = limits(opts);
  const result: Result = Object.create(null);
  const written: string[] = [];
  try {
    for (const file of files) {
      const field = file.fieldname;
      if (!Object.hasOwn(opts.fields, field)) throw new Error("UNEXPECTED_FIELD");
      const raw = opts.fields[field];
      const cfg = typeof raw === "string" ? { dir: raw } : raw;
      const group = result[field] ??= [];
      if (group.length >= (cfg.maxCount ?? 1)) throw new Error("LIMIT_" + field);
      if (file.buffer.length > fileSize) throw new Error("LIMIT_FILE_SIZE");
      if (!file.mimetype.startsWith("image/")) throw new Error("INVALID_TYPE");
      const dir = cfg.dir ? cfg.dir.split("/").map(segment).join("/") + "/" : "";
      const main = await render(file.buffer, cfg, pixels);
      const name = segment(opts.fileName?.({ field, ext: main.ext }) ?? randomUUID() + "." + main.ext);
      if (!name.endsWith("." + main.ext)) throw new Error("INVALID_EXTENSION");
      const saved: SavedImage = { name, key: dir + name, thumbnails: Object.create(null) };
      await storage.put(saved.key, main.data, "image/" + main.ext);
      written.push(saved.key);
      for (const [label, variant] of Object.entries(cfg.thumbnails ?? {})) {
        const thumb = await render(file.buffer, variant, pixels);
        const key = dir + segment(label) + "/" + name.slice(0, -main.ext.length) + thumb.ext;
        await storage.put(key, thumb.data, "image/" + thumb.ext);
        written.push(key);
        saved.thumbnails[label] = key;
      }
      group.push(saved);
    }
    return result;
  } catch (err) {
    await Promise.allSettled(written.map(async key => storage.remove(key)));
    throw err;
  }
}
