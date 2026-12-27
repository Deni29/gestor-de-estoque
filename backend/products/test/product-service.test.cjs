const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { ProductService } = require('../dist/service-check/services/ProductService');
const { NotFoundError, ConflictError, ValidationError } = require('stock-management-shared');

// Never fall back to real Firebase, even if ADC or GOOGLE_CLOUD_PROJECT is set.
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) {
  throw new Error('Set FIRESTORE_EMULATOR_HOST to a running loopback Firestore emulator');
}
let app, db, service;
const audit = [], checks = [], ids = [];
const fixture = {
  sku: 'CI-001', barcode: '123456789', name: 'Test product', description: 'Test',
  categoryId: 'test-category', supplierId: 'test-supplier',
  pricing: { costPrice: 5, salePrice: 10, currency: 'EUR', taxRate: 0, markup: 100 },
  inventory: { minStock: 2, maxStock: 50, reorderPoint: 5, unit: 'un', location: 'A1' },
  specifications: { weight: 3 }
};

before(() => {
  app = initializeApp({ projectId: 'demo-stock-ci' }, 'product-service-test');
  db = getFirestore(app);
  // Only the missing audit and notification adapters are test doubles.
  // All product reads, queries and writes use the Firestore emulator.
  service = new ProductService(db, { log: async event => { audit.push(event); } },
    { checkStockLevels: async id => { checks.push(id); } });
});
after(async () => {
  if (db) await Promise.all(ids.map(id => db.collection('products').doc(id).delete()));
  if (app) await deleteApp(app);
});

test('ProductService requires both side-effect adapters', () => {
  assert.throws(() => new ProductService(db), TypeError);
});

test('product lifecycle persists to Firestore; metadata cannot overwrite stock', async () => {
  const item = await service.createProduct(fixture, 'ci-user');
  ids.push(item.id);
  assert.match(item.id, /^[0-9a-f-]{36}$/i);
  assert.equal(item.inventory.currentStock, 0);
  assert.deepEqual(item.specifications, { weight: 3 });
  assert.deepEqual(item.media, { images: [], documents: [] });
  assert.equal((await service.getProductById(item.id)).id, item.id);
  assert.equal((await service.getProductBySKU(fixture.sku)).id, item.id);
  assert.equal((await service.getProductByBarcode(fixture.barcode)).id, item.id);
  await assert.rejects(service.createProduct(fixture, 'ci-user'), ConflictError);
  await assert.rejects(service.createProduct({ ...fixture, sku: 'OTHER' }, 'ci-user'), ConflictError);
  assert.ok((await service.getLowStockProducts()).some(p => p.id === item.id));
  await assert.rejects(service.updateStock(item.id, -1, 'ci-user'), ValidationError);
  await assert.rejects(service.updateStock(item.id, Infinity, 'ci-user'), ValidationError);
  await assert.rejects(service.updateStock(item.id, NaN, 'ci-user'), ValidationError);
  await service.updateStock(item.id, 8, 'ci-user');
  assert.equal((await service.getProductById(item.id)).inventory.currentStock, 8);
  assert.ok(!(await service.getLowStockProducts()).some(p => p.id === item.id));
  await service.updateProduct(item.id, { id: 'wrong', inventory: { ...fixture.inventory, minStock: 3, currentStock: 999 } }, 'ci-user');
  let fetched = await service.getProductById(item.id);
  assert.equal(fetched.id, item.id);
  assert.equal(fetched.inventory.currentStock, 8);
  assert.equal(fetched.inventory.minStock, 3);
  await service.bulkUpdateProducts([{ id: item.id, data: { id: 'wrong', inventory: { ...fixture.inventory, currentStock: 999 } } }], 'ci-user');
  fetched = await service.getProductById(item.id);
  assert.equal(fetched.id, item.id);
  assert.equal(fetched.inventory.currentStock, 8);
  assert.equal(fetched.createdBy, 'ci-user');
  assert.ok(checks.includes(item.id));
  assert.ok(audit.some(event => event.action === 'create' && event.resourceId === item.id));
  await assert.rejects(service.deleteProduct(item.id, 'ci-user'), ConflictError);
  await service.updateStock(item.id, 0, 'ci-user');
  await service.deleteProduct(item.id, 'ci-user');
  assert.equal((await service.getProductById(item.id)).isActive, false);
  await assert.rejects(service.getProductBySKU(fixture.sku), NotFoundError);
  await assert.rejects(service.getProductById('missing-product'), NotFoundError);
  assert.ok(audit.some(event => event.action === 'delete' && event.resourceId === item.id));
});
