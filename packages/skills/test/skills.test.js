import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT, parseFrontmatter, library, listSkills, listPlaybooks, listEmployees, getEntry, employeeInstructions, getTools,
} from '../src/index.js';

test('frontmatter parser', () => {
  const { meta, body } = parseFrontmatter('---\nname: x\ntitle: "A: b"\nplaybooks: [a, b]\n---\n\n# Hi\n');
  assert.deepEqual(meta, { name: 'x', title: 'A: b', playbooks: ['a', 'b'] });
  assert.equal(body, '# Hi');
});

test('every skill directory has a SKILL.md whose name matches and a real description', () => {
  const dirs = readdirSync(join(ROOT, 'skills'));
  const skills = listSkills();
  assert.equal(skills.length, dirs.length);
  assert.ok(skills.length >= 15);
  for (const s of library().skills) {
    assert.equal(s.meta.name, s.file.split('/').at(-2), s.file);
    assert.ok(String(s.meta.description || '').length > 40, `${s.name} needs a description`);
    assert.ok(s.body.length > 200, `${s.name} has a body`);
  }
});

test('playbooks have a title and a summary; employees reference only real playbooks and skills', () => {
  const plays = listPlaybooks();
  assert.ok(plays.length >= 20);
  for (const p of plays) { assert.ok(p.title && p.summary, p.name); assert.match(p.name, /^[a-z0-9-]+$/); }
  const playNames = new Set(plays.map((p) => p.name));
  const skillNames = new Set(listSkills().map((s) => s.name));
  const emps = listEmployees();
  assert.ok(emps.length >= 6);
  for (const e of emps) {
    assert.ok(e.playbooks.length, e.name);
    for (const p of e.playbooks) assert.ok(playNames.has(p), `${e.name} -> playbook ${p}`);
    for (const s of e.skills) assert.ok(skillNames.has(s), `${e.name} -> skill ${s}`);
  }
});

test('names are unique across skills, playbooks and employees', () => {
  const lib = library();
  const names = [...lib.skills, ...lib.playbooks, ...lib.employees].map((e) => e.name);
  assert.equal(new Set(names).size, names.length);
});

test('lookup accepts snake_case and builds employee instructions from its playbooks', () => {
  assert.equal(getEntry('hook_writing').kind, 'playbook');
  const ins = employeeInstructions('copywriter');
  assert.match(ins, /ROLE: Copywriter/);
  assert.match(ins, /PLAYBOOK: Hook Writing/);
  assert.throws(() => employeeInstructions('nobody'), /No employee/);
});

test('tools', async () => {
  const [list, get] = getTools();
  assert.equal(list.name, 'list_skills');
  const all = await list.run({});
  assert.ok(all.skills.length && all.playbooks.length && all.employees.length);
  assert.match(list.summarize(all), /playbooks: /);
  const one = await get.run({ name: 'ad-hooks' });
  assert.equal(one.kind, 'skill');
  await assert.rejects(get.run({ name: 'nope' }), /list_skills/);
});
