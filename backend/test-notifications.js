import assert from 'assert/strict';

// notifications.js imports the normal application config. These values keep
// the test on the Dhan configuration path without using any real credentials.
process.env.DHAN_CLIENT_ID ||= 'test-client';
process.env.DHAN_ACCESS_TOKEN ||= 'test-token';

const { farOiAlertDirection } = await import('./notifications.js');

assert.equal(farOiAlertDirection(1, 1), 'increase');
assert.equal(farOiAlertDirection(2.5, 1), 'increase');
assert.equal(farOiAlertDirection(-1, 1), 'decrease');
assert.equal(farOiAlertDirection(-3.5, 1), 'decrease');
assert.equal(farOiAlertDirection(0.99, 1), null);
assert.equal(farOiAlertDirection(-0.99, 1), null);
assert.equal(farOiAlertDirection(Number.NaN, 1), null);

console.log('Notification direction tests passed');
