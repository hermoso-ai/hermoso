
const size = (m) => JSON.stringify(m).length;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function digest(messages) {
  const asks = messages.filter((m) => m.role === 'user' && m.turn).map((m) => `- ${clip(m.content, 160)}`);
  const tools = new Set();
  for (const m of messages) {
    for (const c of m.toolCalls || []) tools.add(c.name);
    if (m.role === 'assistant' && typeof m.content === 'string' && m.content.startsWith('{')) {
      try { for (const c of JSON.parse(m.content).calls || []) tools.add(c.tool); } catch {  }
    }
  }
  return `[Earlier in this conversation the user asked:\n${asks.slice(-12).join('\n') || '- (nothing recorded)'}${tools.size ? `\nTools used: ${[...tools].join(', ')}` : ''}]`;
}

/** Returns the messages unchanged when they fit; otherwise a trimmed copy that starts at a real user turn. */
export function compactMessages(messages, { maxChars = 120_000 } = {}) {
  if (!Array.isArray(messages) || !messages.length) return messages || [];
  let total = messages.reduce((s, m) => s + size(m), 0);
  if (total <= maxChars) return messages;
  let cut = 0;
  while (total > maxChars * 0.6 && cut < messages.length - 1) { total -= size(messages[cut]); cut++; }
  while (cut < messages.length && !(messages[cut].role === 'user' && messages[cut].turn)) cut++;
  if (cut >= messages.length) return messages.slice(-1);
  const head = messages.slice(0, cut);
  const [first, ...rest] = messages.slice(cut);
  return [{ ...first, content: `${digest(head)}\n\n${first.content}` }, ...rest];
}
