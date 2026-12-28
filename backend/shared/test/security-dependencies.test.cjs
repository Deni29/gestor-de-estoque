const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NotFoundError, ROLE_PERMISSIONS } = require('../dist');

test('shared module compiles and exports existing errors and role permissions', () => {
  assert.equal(new NotFoundError('Product', '1').statusCode, 404);
  assert.equal(ROLE_PERMISSIONS.operator.products.delete, false);
  assert.equal(ROLE_PERMISSIONS.admin.products.delete, true);
});
