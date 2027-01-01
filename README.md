# imgflow 2.0

Process multipart image uploads in Express, NestJS or Fastify. Save each image and its thumbnails to disk, Amazon S3 or Cloudflare R2. Includes CommonJS, ESM and TypeScript declarations. Requires Node.js 22 or later.

## Try this branch

Run `npm ci && npm test && npm pack` in this checkout. In a separate app, run
`npm install /path/to/imgflow-2.0.0.tgz express`. This works before 2.0 is published to npm.

## Express

```js
import express from 'express';
import { imgflowUpload } from 'imgflow';

const app = express();
const options = {
  uploadRoot: './uploads',
  fields: {
    avatar: 'avatars',
    photos: {
      dir: 'products',
      maxCount: 4,
      resize: { width: 1600 },
      output: { format: 'webp', quality: 84 },
      thumbnails: {
        small: { resize: { width: 240, height: 240, fit: 'cover' }, output: { format: 'avif' } }
      }
    }
  }
};
app.post('/photos', ...imgflowUpload(options), (req, res) => {
  res.json({ names: req.body.photos, images: res.locals.imgflow });
});
app.listen(3000);
```

```sh
curl -F 'photos=@product.jpg' http://localhost:3000/photos
```

The response contains a filename array in `names`. Each entry in `images.photos`
has a `name`, a relative `key` such as `products/<id>.webp` and a
`thumbnails` map such as `{ "small": "products/small/<id>.avif" }`.
Single-file fields use a string in req.body. Missing fields are optional.
Validate required fields in your app. Serving files and enforcing access control are up to you.

Already using Multer memory storage? Run `imgflow(options)` after
`upload.single(...)`, `upload.array(...)` or `upload.fields(...)`.
Set byte and file limits on your own parser as well.
Multer errors go to Express error middleware. The processing middleware returns
400 for invalid input or 500 for storage failures. Customize these responses with
`onError: err => ({ status: 422, message: 'Upload rejected' })`.

## Watermarks and formats

Add this to a field or individual thumbnail definition, loading a trusted logo once at startup.

```js
import { readFileSync } from 'node:fs';
const watermark = { image: readFileSync('./logo.png'), gravity: 'southeast' };
```

The logo must fit the resized image. Gravity supports centre and the four corners.
Each thumbnail is rendered independently from the source. To mark all sizes, specify
a suitable watermark for each. EXIF rotation is applied before resizing.
By default, images are not enlarged. Set `resize.withoutEnlargement` to false to upscale.
Inputs include JPEG, PNG, WebP, AVIF, GIF and TIFF (first frame/page).
Output defaults to the source format. Select jpeg, webp or avif with quality 1–100,
or png with compressionLevel 0–9. SVG is rejected.

## NestJS with the Express adapter

Use the same options in your module. The controller receives filenames in
`@Body()`. Avoid parsing the same request again with FileInterceptor.

```ts
import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { imgflowUpload } from 'imgflow';

@Module({})
export class UploadModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(...imgflowUpload({
      uploadRoot: './uploads', fields: { photo: 'photos' }
    })).forRoutes({ path: 'photos', method: RequestMethod.POST });
  }
}
```

## Fastify

Install `fastify` and `@fastify/multipart`. Use the default streaming mode.

```js
import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import { fastifyUpload } from 'imgflow';

const server = Fastify();
await server.register(multipart);
server.post('/photos', req => fastifyUpload(req, {
  uploadRoot: './uploads', fields: { photo: 'photos' }
}));
await server.listen({ port: 3000 });
```

Returns `{ fields, images }` with text fields separate from uploaded images.
For repeated text fields the last value wins. Handle thrown errors in your route
or Fastify error handler.

## Amazon S3 and Cloudflare R2

Install `@aws-sdk/client-s3`. Use the aggregated S3 client with putObject and
deleteObject methods. Supply credentials through the AWS credential provider chain.

```js
import { S3 } from '@aws-sdk/client-s3';
import { s3Storage, processImages } from 'imgflow';
import { readFile } from 'node:fs/promises';

const client = new S3(process.env.R2_ENDPOINT
  ? { region: 'auto', endpoint: process.env.R2_ENDPOINT }
  : { region: process.env.AWS_REGION });
const options = {
  storage: s3Storage(client, process.env.BUCKET),
  fields: { photo: 'photos' }
};
const images = await processImages(options, [{
  fieldname: 'photo', mimetype: 'image/jpeg', buffer: await readFile('./input.jpg')
}]);
console.log(images.photo[0].key);
```

For R2 set R2_ENDPOINT to the account S3 endpoint. For AWS leave it unset.
Grant write and delete permissions for the target prefix. Conditional writes
use If-None-Match * to prevent replacing existing objects. Use the same options
with any adapter. A custom storage implementation must reject collisions,
implement asynchronous put(key, data, contentType) and remove(key), and clean
up partial writes. On failure imgflow attempts to remove all previously saved
objects in the batch. Cleanup can fail, so monitor storage for orphaned objects.

## Migrating from 1.x

- Choose exactly one of uploadRoot or storage. Keep local directories under
  application control. Use relative slash-separated directories with simple
  letters, digits, underscores, dots or hyphens. Paths are validated instead of silently rewritten.
- The default filename is a UUID with the output extension. Custom
  `fileName: ({ field, ext }) => ...` must return a unique basename ending in
  that extension (use jpeg for JPEG). Do not derive paths from user input.
- Default limits are 10 MiB per file (maxBytes), 40 million input pixels
  (maxPixels), one file per field (maxCount), and 100 text fields for the
  bundled parsers. Uploads are buffered in memory. Configure request size
  and concurrency limits at your server or proxy.
- Reserve file field names for images. Express rejects text fields using those names.
  Processing errors now use stable error messages such as INVALID_IMAGE and
  LIMIT_FILE_SIZE. The Express onError override takes precedence.
- CommonJS consumers can still use `const { imgflowUpload } = require('imgflow')`.

## Development

Run `npm ci`, `npm run lint`, `npm test` and `npm pack --dry-run`.
Tests use temporary directories, local HTTP servers and a simulated object store.
No cloud credentials are required.

ISC license. See [LICENSE](LICENSE).
