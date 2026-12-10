import assert from 'node:assert/strict';
import test from 'node:test';
import { desktopActionNeedsClearance } from './guardian-desktop-denial.mjs';

test('desktop inspection modes remain available after a denial', () => {
  for (const [name, input] of [
    ['ControlStatus', { release: false }], ['ControlStatus', { release: true }],
    ['DisplayInventory', {}], ['Wait', {}], ['WaitFor', {}],
    ['Screenshot', {}], ['Snapshot', { save_path: null }],
    ['Clipboard', { mode: 'get' }], ['Process', { mode: 'list' }],
  ]) {
    assert.equal(desktopActionNeedsClearance(`windows-mcp_${name}`, input), false, name);
  }
  assert.equal(desktopActionNeedsClearance('browse_Screenshot', { save_path: 'fixture.png' }), false);
});

test('desktop actions and write-capable modes require clearance', () => {
  for (const [name, input] of [
    ['App', {}], ['Click', {}], ['InvokeControl', {}], ['Move', {}],
    ['MultiEdit', {}], ['MultiSelect', {}], ['Notification', {}],
    ['Scrape', {}], ['Scroll', {}], ['Shortcut', {}], ['Type', {}],
    ['Clipboard', { mode: 'set' }], ['Clipboard', {}], ['Process', { mode: 'kill' }],
    ['Screenshot', { save_path: 'fixture.png' }], ['Snapshot', { save_path: 'fixture.png' }],
    ['Screenshot', undefined], ['Snapshot', undefined], ['UnknownTool', {}],
  ]) {
    assert.equal(desktopActionNeedsClearance(`windows-mcp_${name}`, input), true, name);
  }
});
