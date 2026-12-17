const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createProtocolContext, runSource } = require('../fixtures/source');

const context = createProtocolContext();
const protocol = context.projectAutoDelete.protocol;

test('通信定義は再注入で置き換わらない', () => {
  runSource(context, 'shared/protocol.js');
  assert.strictEqual(context.projectAutoDelete.protocol, protocol);
  for (const value of [protocol, protocol.LIST_STATUS, protocol.OPERATION_STATUS, protocol.MESSAGE_TYPE]) {
    assert.ok(Object.isFrozen(value));
  }
});

for (const [url, expected] of [
  ['https://chatgpt.com/projects', true],
  ['https://chatgpt.com/projects?source=test#list', true],
  ['https://chatgpt.com/projects/', false],
  ['https://chatgpt.com/projects/other', false],
  ['https://chatgpt.com/', false],
  ['http://chatgpt.com/projects', false],
  ['https://chatgpt.com.example.org/projects', false],
  ['https://chatgpt.com:444/projects', false],
  [undefined, false],
  ['', false],
]) {
  test(`対象URL判定: ${String(url)}`, () => assert.equal(protocol.isProjectsUrl(url), expected));
}

test('不正形式のURLは例外として扱う現行契約', () => {
  assert.throws(() => protocol.isProjectsUrl('invalid'), { name: 'TypeError' });
});

for (const [status, active] of [
  ['idle', false], ['checking', true], ['menu', true], ['dialog', true],
  ['verify', true], ['completed', false], ['failed', false], ['unknown', false],
  [undefined, false], ['unsupported', false],
]) {
  test(`削除処理の実行状態: ${String(status)}`, () => assert.equal(protocol.isOperationActive(status), active));
}
