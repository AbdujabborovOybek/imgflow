import type { RequestHandler } from "express";
import { processImages } from "./core";
import type { ImgflowOptions, InputFile } from "./types";

export function imgflow(opts: ImgflowOptions): RequestHandler {
  return async (req, res, next) => {
    try {
      const raw = req.files ?? {};
      const files: InputFile[] = Array.isArray(raw) ? raw : Object.values(raw).flat();
      if (req.file) files.push(req.file);
      // A multipart text field must never impersonate a saved filename.
      for (const field of Object.keys(opts.fields)) {
        if (req.body && Object.hasOwn(req.body, field)) throw new Error("UNEXPECTED_FIELD");
      }
      const result = await processImages(opts, files);
      req.body ??= Object.create(null);
      for (const [field, images] of Object.entries(result)) {
        const cfg = opts.fields[field];
        const names = images.map(image => image.name);
        const value = typeof cfg === "string" || (cfg.maxCount ?? 1) === 1 ? names[0] : names;
        Object.defineProperty(req.body, field, { value, enumerable: true, writable: true, configurable: true });
      }
      res.locals.imgflow = result;
    } catch (error) {
      const err = error instanceof Error ? error : new Error("UPLOAD_FAILED");
      const clientError = /^(LIMIT_|INVALID_IMAGE$|INVALID_TYPE$|UNEXPECTED_FIELD$)/.test(err.message);
      const mapped = opts.onError?.(err);
      res.status(mapped?.status ?? (clientError ? 400 : 500)).json({
        ok: false,
        message: mapped?.message ?? (clientError ? err.message : "Upload failed"),
      });
      return;
    }
    next();
  };
}
