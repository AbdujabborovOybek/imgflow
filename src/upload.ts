import multer from "multer";
import type { RequestHandler } from "express";
import { imgflow } from "./middleware";
import { limits, processImages } from "./core";
import type { ImgflowOptions, InputFile } from "./types";

export function imgflowUpload(opts: ImgflowOptions): RequestHandler[] {
  const { fields, fileSize, files } = limits(opts);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize, files, fields: 100 } });
  return [upload.fields(fields), imgflow(opts)];
}

type Part = { type: "field"; fieldname: string; value: unknown } | {
  type: "file"; fieldname: string; mimetype: string;
  toBuffer(): Promise<Buffer>; file: { truncated?: boolean };
};
interface MultipartRequest {
  parts(options: { limits: { files: number; fileSize: number; fields: number } }): AsyncIterable<Part>;
}

export async function fastifyUpload(request: MultipartRequest, opts: ImgflowOptions) {
  const { files, fileSize } = limits(opts);
  const inputs: InputFile[] = [];
  const fields: Record<string, unknown> = Object.create(null);
  for await (const part of request.parts({ limits: { files, fileSize, fields: 100 } })) {
    if (part.type === "field") fields[part.fieldname] = part.value;
    else {
      const buffer = await part.toBuffer();
      if (part.file.truncated) throw new Error("LIMIT_FILE_SIZE");
      inputs.push({ fieldname: part.fieldname, mimetype: part.mimetype, buffer });
    }
  }
  return { fields, images: await processImages(opts, inputs) };
}
