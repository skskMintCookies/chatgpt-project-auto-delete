const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');

const SOURCE = resolve(__dirname, '../../src');
const SOURCE_FILE = Object.freeze({
  PROTOCOL: 'shared/protocol.js',
  DOM: 'content/dom.js',
  PROJECT_LIST: 'content/project-list.js',
  PROJECT_DELETION: 'content/project-deletion.js',
  CONTENT: 'content/content.js',
});
const PROJECT_LIST_FILES = Object.freeze([SOURCE_FILE.PROTOCOL, SOURCE_FILE.DOM, SOURCE_FILE.PROJECT_LIST]);
const PROJECT_DELETION_FILES = Object.freeze([...PROJECT_LIST_FILES, SOURCE_FILE.PROJECT_DELETION]);
const CONTENT_FILES = Object.freeze([...PROJECT_DELETION_FILES, SOURCE_FILE.CONTENT]);

function readSource(file) {
  return readFileSync(resolve(SOURCE, file), 'utf8');
}

function runSource(context, file) {
  return vm.runInContext(readSource(file), context, { filename: file });
}

function createProtocolContext(globals = {}) {
  const context = vm.createContext({ URL, ...globals });
  runSource(context, SOURCE_FILE.PROTOCOL);
  return context;
}

module.exports = { SOURCE, SOURCE_FILE, PROJECT_LIST_FILES, PROJECT_DELETION_FILES, CONTENT_FILES, readSource, runSource, createProtocolContext };
