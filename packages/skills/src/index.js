
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Minimal frontmatter reader: `key: value`, JSON-quoted strings, and `[a, b]` lists. */
export function parseFrontmatter(text) {
  const m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: String(text) };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    else if (/^".*"$/.test(v)) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } } else if (/^'.*'$/.test(v)) v = v.slice(1, -1);
    meta[kv[1]] = v;
  }
  return { meta, body: m[2].trim() };
}

function readDir(kind, { root = ROOT } = {}) {
  const dir = join(root, kind);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const file = kind === 'skills' ? join(dir, name, 'SKILL.md') : join(dir, name);
    if (kind === 'skills' ? !existsSync(file) : !name.endsWith('.md')) continue;
    const { meta, body } = parseFrontmatter(readFileSync(file, 'utf8'));
    const id = meta.name || name.replace(/\.md$/, '');
    out.push({ kind: kind.replace(/s$/, ''), name: id, title: meta.title || id, summary: meta.summary || meta.description || '', meta, body, file });
  }
  return out;
}

let cache = null;
export function library({ root = ROOT, fresh = false } = {}) {
  if (!cache || fresh || root !== ROOT) {
    const lib = { skills: readDir('skills', { root }), playbooks: readDir('playbooks', { root }), employees: readDir('employees', { root }) };
    if (root !== ROOT) return lib;
    cache = lib;
  }
  return cache;
}

const brief = ({ kind, name, title, summary }) => ({ kind, name, title, summary });

export const listSkills = () => library().skills.map(brief);
export const listPlaybooks = () => library().playbooks.map(brief);
export const listEmployees = () => library().employees.map((e) => ({ ...brief(e), playbooks: e.meta.playbooks || [], skills: e.meta.skills || [] }));

/** Any entry by name (a skill, playbook or employee), with its full text. */
export function getEntry(name) {
  const n = String(name || '').trim().toLowerCase().replace(/_/g, '-');
  const lib = library();
  return [...lib.skills, ...lib.playbooks, ...lib.employees].find((e) => e.name === n) || null;
}
export const getSkill = (name) => library().skills.find((e) => e.name === name) || null;
export const getPlaybook = (name) => library().playbooks.find((e) => e.name === name) || null;
export const getEmployee = (name) => library().employees.find((e) => e.name === name) || null;

/** The instructions an agent takes on to work as an employee: the role plus its playbooks. */
export function employeeInstructions(name) {
  const e = getEmployee(name);
  if (!e) throw new Error(`No employee "${name}". Choose one of: ${library().employees.map((x) => x.name).join(', ')}.`);
  const plays = (e.meta.playbooks || []).map(getPlaybook).filter(Boolean);
  return [`ROLE: ${e.title}\n${e.body.replace(/^#.*\n+/, '')}`, ...plays.map((p) => `PLAYBOOK: ${p.title}\n${p.body.replace(/^#.*\n+/, '')}`)].join('\n\n');
}

/** Tools in the shared open shape. */
export function getTools() {
  const READ = { readOnlyHint: true };
  return [
    {
      name: 'list_skills', group: 'skills',
      description: 'List the skills (step-by-step agent workflows), playbooks (marketing expertise) and AI employees (roles that bundle them).',
      inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['skill', 'playbook', 'employee', 'all'] } }, additionalProperties: false },
      annotations: READ,
      run: async ({ kind = 'all' } = {}) => ({
        ...(kind === 'all' || kind === 'skill' ? { skills: listSkills() } : {}),
        ...(kind === 'all' || kind === 'playbook' ? { playbooks: listPlaybooks() } : {}),
        ...(kind === 'all' || kind === 'employee' ? { employees: listEmployees() } : {}),
      }),
      summarize: (o) => Object.entries(o).map(([k, list]) => `${k}: ${list.map((e) => e.name).join(', ')}`).join('\n'),
    },
    {
      name: 'get_skill', group: 'skills',
      description: 'Read one skill, playbook or employee in full by name, to follow it.',
      inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
      annotations: READ,
      run: async ({ name }) => {
        const e = getEntry(name);
        if (!e) throw new Error(`No skill, playbook or employee named "${name}". Use list_skills.`);
        return { kind: e.kind, name: e.name, title: e.title, summary: e.summary, ...(e.kind === 'employee' ? { instructions: employeeInstructions(e.name) } : { body: e.body }) };
      },
      summarize: (o) => `${o.kind} ${o.name}:\n${o.instructions || o.body}`,
    },
  ];
}
