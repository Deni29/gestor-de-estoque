import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jsPDF } from 'jspdf';
import { build } from 'vite';

test('jsPDF generates a PDF in memory', () => {
  const doc = new jsPDF();
  doc.text('Stock report', 10, 10);
  const contents = Buffer.from(doc.output('arraybuffer'));
  assert.equal(contents.subarray(0, 5).toString(), '%PDF-');
  assert.ok(contents.includes(Buffer.from('%%EOF')));
});

test('Vite compiles TypeScript in an isolated fixture', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'stock-vite-'));
  try {
    const entry = join(dir, 'fixture.ts');
    await writeFile(entry, 'export const value: number = 37;');
    const result = await build({
      configFile: false, root: dir, logLevel: 'silent',
      build: { write: false, lib: { entry, formats: ['es'], fileName: 'fixture' } }
    });
    const output = (Array.isArray(result) ? result[0] : result).output;
    assert.ok(output.some(item => item.type === 'chunk' && item.code.includes('37')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Workbox scans build assets using the patched glob dependency', async () => {
  const { getManifest } = await import('workbox-build');
  const dir = await mkdtemp(join(tmpdir(), 'stock-workbox-'));
  try {
    await writeFile(join(dir, 'fixture.js'), 'export const value = 37;');
    const result = await getManifest({ globDirectory: dir, globPatterns: ['*.js'] });
    assert.equal(result.count, 1);
    assert.equal(result.manifestEntries[0].url, 'fixture.js');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('React Router matches existing product routes', async () => {
  const { matchRoutes } = await import('react-router-dom');
  const result = matchRoutes([{ path: '/products/:id' }], '/products/example');
  assert.equal(result[0].params.id, 'example');
});

test('Firebase client SDK exposes its modular app API', async () => {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const app = initializeApp({ projectId: 'local-test' }, 'security-test');
  assert.equal(app.options.projectId, 'local-test');
  await deleteApp(app);
});
