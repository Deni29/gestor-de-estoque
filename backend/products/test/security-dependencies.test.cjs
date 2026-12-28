const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { Storage } = require('@google-cloud/storage');

test('UUID v4 and server-side Firebase/Google SDK initialization (no network)', async () => {
  assert.match(randomUUID(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  const app = initializeApp({ projectId: 'local-test' }, 'security-test');
  try {
    assert.equal(typeof getFirestore(app).collection('products').doc('test').set, 'function');
    assert.equal(new Storage({ projectId: 'local-test' }).bucket('local-test').name, 'local-test');
  } finally {
    await deleteApp(app);
  }
});

test('Multer 2 accepts a bounded upload and Sharp encodes a PNG', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const app = express();
  const upload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: 1024 } });
  app.post('/upload', upload.single('image'), async (req, res, next) => {
    try {
      const meta = await sharp(req.file.buffer).metadata();
      res.json({ format: meta.format, width: meta.width });
    } catch (error) { next(error); }
  });
  app.use((error, _req, res, _next) => {
    res.status(error instanceof multer.MulterError ? 400 : 500).json({ code: error.code });
  });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/upload';
    let form = new FormData();
    form.append('image', new Blob([png], { type: 'image/png' }), 'image.png');
    let result = await fetch(url, { method: 'POST', body: form });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { format: 'png', width: 2 });
    form = new FormData();
    form.append('image', new Blob([Buffer.alloc(1025)]), 'oversized.png');
    result = await fetch(url, { method: 'POST', body: form });
    assert.equal(result.status, 400);
    assert.equal((await result.json()).code, 'LIMIT_FILE_SIZE');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
