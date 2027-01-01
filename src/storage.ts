import { mkdir, open, realpath, unlink } from "node:fs/promises";
import path from "node:path";
import type { Storage } from "./types";

export function segment(value: string) {
  if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(value) || value.endsWith("."))
    throw new Error("INVALID_PATH");
  return value;
}

export function localStorage(root: string): Storage {
  const base = path.resolve(root);
  return {
    async put(key, data) {
      const parts = key.split("/").map(segment);
      const name = parts.pop()!;
      await mkdir(base, { recursive: true });
      let dir = await realpath(base);
      for (const part of parts) {
        dir = path.join(dir, part);
        await mkdir(dir, { recursive: true });
        if (await realpath(dir) !== dir) throw new Error("INVALID_PATH");
      }
      const target = path.join(dir, name);
      const handle = await open(target, "wx");
      try {
        await handle.writeFile(data);
      } catch (err) {
        await unlink(target).catch(() => {});
        throw err;
      } finally {
        await handle.close();
      }
    },
    async remove(key) {
      await unlink(path.join(base, ...key.split("/").map(segment)));
    },
  };
}

interface ObjectClient {
  putObject(input: { Bucket: string; Key: string; Body: Buffer; ContentType: string; IfNoneMatch: "*" }): Promise<unknown>;
  deleteObject(input: { Bucket: string; Key: string }): Promise<unknown>;
}

export function s3Storage(client: ObjectClient, bucket: string): Storage {
  return {
    async put(Key, Body, ContentType) {
      await client.putObject({ Bucket: bucket, Key, Body, ContentType, IfNoneMatch: "*" });
    },
    async remove(Key) {
      await client.deleteObject({ Bucket: bucket, Key });
    },
  };
}
