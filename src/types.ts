export type Fit = "inside" | "cover" | "contain" | "fill" | "outside";

export type ResizeOptions = {
  width?: number;
  height?: number;
  fit?: Fit;
  withoutEnlargement?: boolean;
};

export type OutputOptions = {
  format?: "jpeg" | "png" | "webp" | "avif"; // default: original
  quality?: number; // default: sharp default (jpeg/webp/avif)
  compressionLevel?: number; // png uchun (0..9)
};

export type Transform = {
  resize?: ResizeOptions;
  output?: OutputOptions;
  watermark?: { image: Buffer; gravity?: "centre" | "northwest" | "northeast" | "southwest" | "southeast" };
};
export type FieldConfig = string | (Transform & {
  dir: string;
  maxCount?: number;
  thumbnails?: Record<string, Transform>;
});

export interface Storage {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export type ImgflowOptions = {
  fields: Record<string, FieldConfig>;
  maxBytes?: number;
  maxPixels?: number;
  fileName?: (ctx: { field: string; ext: string }) => string;
  onError?: (err: Error) => { status?: number; message: string };
} & ({ uploadRoot: string; storage?: never } | { storage: Storage; uploadRoot?: never });

export type InputFile = { fieldname: string; mimetype: string; buffer: Buffer };
export type SavedImage = { name: string; key: string; thumbnails: Record<string, string> };
export type Result = Record<string, SavedImage[]>;
