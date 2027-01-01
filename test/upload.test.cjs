const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { processImages, imgflowUpload, fastifyUpload, s3Storage } = require('../dist');

let buffer;
const png = (width, background) => sharp({ create: { width, height: width, channels: 3, background } }).png().toBuffer();
before(async () => { buffer = await png(32, 'white'); });
const input = () => ({ fieldname: 'photo', mimetype: 'image/png', buffer });
const fields = { photo: 'photos' };
async function root(t) {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'imgflow-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

for (const format of ['webp','avif','jpeg','png']) {
  test('encodes ' + format + ' and resizes', async t => {
    const uploadRoot = await root(t);
    const out = await processImages({ uploadRoot, fields: { photo: {
      dir: 'items', resize: {width: 16}, output: {format, quality: 80}
    }}}, [input()]);
    const file = path.join(uploadRoot, out.photo[0].key);
    const meta = await sharp(file).metadata();
    assert.equal(meta.width, 16);
    assert.equal(meta.format, format === 'avif' ? 'heif' : format);
    if (format === 'avif') {
      const again = await processImages({ uploadRoot, fields }, [{...input(), buffer: await fs.readFile(file)}]);
      assert.match(again.photo[0].name, /\.avif$/);
    }
  });
}

test('watermark and independent thumbnail', async t => {
  const uploadRoot = await root(t);
  const result = await processImages({ uploadRoot, fields: { photo: {
    dir: 'photos', watermark: {image: await png(4, 'red')},
    thumbnails: { small: {resize: {width:8}, output: {format:'webp'}} }
  }}}, [input()]);
  const image = result.photo[0];
  const pixels = await sharp(path.join(uploadRoot, image.key)).raw().toBuffer();
  assert.deepEqual([...pixels.subarray(-4)], [255,0,0,255]);
  assert.equal((await sharp(path.join(uploadRoot,image.thumbnails.small)).metadata()).width, 8);
});

test('rejects invalid images, size, counts, paths and collisions', async t => {
  const uploadRoot = await root(t);
  const opts = {uploadRoot, fields};
  await assert.rejects(processImages(opts,[{...input(), buffer: Buffer.from('bad')}]), /INVALID_IMAGE/);
  await assert.rejects(processImages({...opts,maxBytes:2},[input()]), /LIMIT_FILE_SIZE/);
  await assert.rejects(processImages({...opts,maxPixels:10},[input()]), /INVALID_IMAGE/);
  await assert.rejects(processImages(opts,[input(),input()]), /LIMIT_photo/);
  await assert.rejects(processImages({...opts,fileName:()=> '../bad.png'},[input()]), /INVALID_PATH/);
  assert.deepEqual(await fs.readdir(path.join(uploadRoot,'photos')), []);
  const fixed = {...opts,fileName:()=> 'same.png'};
  await processImages(fixed,[input()]);
  await assert.rejects(processImages(fixed,[input()]), /EEXIST/);
  assert.deepEqual(await fs.readdir(path.join(uploadRoot,'photos')), ['same.png']);
});

test('conditional writes and rollback across fields in S3-compatible storage', async () => {
  const deleted = [];
  const client = {
    async putObject(o) {
      assert.equal(o.IfNoneMatch, '*');
      assert.equal(o.Bucket, 'images');
      assert.equal(o.ContentType, 'image/png');
      if (o.Key.startsWith('other/')) throw new Error('offline');
    },
    async deleteObject(o) { deleted.push(o.Key); }
  };
  const storage = s3Storage(client, 'images');
  await assert.rejects(processImages({storage,fields:{...fields,banner:'other'},fileName:()=> 'test.png'},
    [input(),{...input(),fieldname:'banner'}]), /offline/);
  assert.deepEqual(deleted, ['photos/test.png']);
});

async function send(port) {
  const body = new FormData();
  body.append('title','Hello');
  body.append('photo', new Blob([buffer], {type:'image/png'}), 'photo.png');
  const res = await fetch('http://127.0.0.1:' + port + '/', {method:'POST', body});
  assert.equal(res.status, 200);
  return res.json();
}

test('Express multipart preserves body fields and filename arrays', async t => {
  const app = require('express')();
  app.post('/', ...imgflowUpload({uploadRoot:await root(t), fields:{photo:{dir:'photos',maxCount:2}}}),
    (req,res) => res.json({body:req.body, images:res.locals.imgflow}));
  const server = app.listen(0,'127.0.0.1');
  await require('node:events').once(server,'listening');
  t.after(() => server.close());
  const res = await send(server.address().port);
  assert.equal(res.body.title,'Hello');
  assert.deepEqual(res.body.photo,[res.images.photo[0].name]);
});

test('Fastify multipart via ESM', async t => {
  const app = require('fastify')();
  const esm = await import('../dist/index.mjs');
  assert.equal(typeof fastifyUpload,'function');
  await app.register(require('@fastify/multipart'));
  const uploadRoot = await root(t);
  app.post('/', req => esm.fastifyUpload(req, {uploadRoot,fields}));
  await app.listen({port:0,host:'127.0.0.1'});
  t.after(() => app.close());
  const res = await send(app.server.address().port);
  assert.equal(res.fields.title,'Hello');
  assert.match(res.images.photo[0].key,/^photos\/.*\.png$/);
});

test('Express rejects a text field posing as an uploaded filename', async t => {
  const app = require('express')();
  app.post('/', ...imgflowUpload({uploadRoot:await root(t),fields}), (req,res) => res.json(req.body));
  const server = app.listen(0,'127.0.0.1');
  await require('node:events').once(server,'listening');
  t.after(() => server.close());
  const body = new FormData();
  body.append('photo','existing.png');
  const res = await fetch('http://127.0.0.1:' + server.address().port + '/', {method:'POST', body});
  assert.equal(res.status,400);
  assert.equal((await res.json()).message,'UNEXPECTED_FIELD');
});
