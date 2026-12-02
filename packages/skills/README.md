# @hermoso/skills

Marketing know-how for AI agents, as plain Markdown files.

- `skills/<name>/SKILL.md`: step-by-step agent workflows (ad hooks, ad-library research, campaign analysis, an ad from a brand, product photoshoots, local SEO audits, motion design films and more). The `SKILL.md` format works in any agent that reads skills; copy a folder into your agent's skills directory.
- `playbooks/<name>.md`: marketing expertise an agent applies while it works: hook writing, copywriting, offer design, positioning, paid ads strategy, scriptwriting, retention and more.
- `employees/<name>.md`: roles that bundle playbooks and skills: performance marketer, creative director, copywriter, social media manager, brand strategist, growth marketer, YouTube producer, research analyst.

```js
import { listSkills, getEntry, employeeInstructions } from '@hermoso/skills';

listSkills();                          // [{ name, title, summary }, …]
getEntry('hook-writing').body;         // the playbook text
employeeInstructions('copywriter');    // role + its playbooks, ready to use as agent instructions
```

`getTools()` exposes `list_skills` and `get_skill` to `@hermoso/agent` and `@hermoso/mcp`. With the CLI: `hermoso-mcp skills`, `hermoso-mcp chat --employee copywriter`.

Apache-2.0
