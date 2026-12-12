import test from 'node:test';
import assert from 'node:assert/strict';
import { pythonCompletions, pythonHover } from '../python-intelligence.mjs';

test('Python runtime suggestions complete keywords and builtins', async () => {
  const keyword=await pythonCompletions({prefix:'fro',line:'fro',text:'fro'});
  assert.ok(keyword.items.some(item=>item.label==='from'&&item.kind===14));
  const builtin=await pythonCompletions({prefix:'pri',line:'pri',text:'pri'});
  assert.ok(builtin.items.some(item=>item.label==='print'&&item.kind===3));
});

test('Python import suggestions come from installed modules and actual stdlib members', async () => {
  const modules=await pythonCompletions({prefix:'datet',line:'import datet',text:'import datet'});
  assert.ok(modules.items.some(item=>item.label==='datetime'));
  const members=await pythonCompletions({prefix:'da',line:'from datetime import da',text:'from datetime import da'});
  assert.ok(members.items.some(item=>item.label==='date'));
});

test('Python local symbols and builtin hover use the running Python interpreter', async () => {
  const source='def calculate_total(value):\n    return value\n';
  const local=await pythonCompletions({prefix:'calc',line:'calc',text:source});
  assert.ok(local.items.some(item=>item.label==='calculate_total'));
  const hover=await pythonHover('print');
  assert.match(hover,/print\(\*args/);
  assert.match(hover,/Writes|Prints/);
});
