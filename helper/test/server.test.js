import assert from 'node:assert/strict';
import test from 'node:test';
import { isAllowedOrigin } from '../src/server.js';

test('isAllowedOrigin permits browser extensions and non-browser local clients, blocks websites', () => {
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin(''), true);
  assert.equal(isAllowedOrigin('moz-extension://12345678-abcd-ef00-1234-567890abcdef'), true);
  assert.equal(isAllowedOrigin('chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef'), true);
  assert.equal(isAllowedOrigin('safari-web-extension://12345678-abcd-ef00-1234-567890abcdef'), true);

  assert.equal(isAllowedOrigin('https://evil.example.com'), false);
  assert.equal(isAllowedOrigin('http://localhost:3000'), false);
  assert.equal(isAllowedOrigin('http://127.0.0.1:8080'), false);
  assert.equal(isAllowedOrigin('null'), false);
});
