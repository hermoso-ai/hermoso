
import { request, mediaList, requireField, userError } from './_shared.js';
import { assertText } from '../limits.js';

export const discord = {
  id: 'discord',
  label: 'Discord',
  provider: 'discord',
  visibility: { public: 1 },
  visibilityWhy: 'A Discord webhook message is posted or it is not; who sees it is decided by the channel the webhook belongs to.',
  textCap: 'discord.content',
  requiresMedia: false,
  validate(input) {
    assertText('discord.content', input.text || '');
    if (mediaList(input).length > 10) throw userError('A Discord message carries at most 10 embeds. Nothing was published.');
    if (!input.text && !mediaList(input).length) throw userError('A Discord message needs text or media. Nothing was published.');
  },
  async publish(ctx, creds, input, stage) {
    const url = requireField(creds, 'webhookUrl', 'discord');
    const media = mediaList(input);
    const embeds = media.filter((m) => m.type === 'image').map((m) => ({ image: { url: m.url } }));
    const videoLinks = media.filter((m) => m.type === 'video').map((m) => m.url);
    const content = [input.text || '', ...videoLinks].filter(Boolean).join('\n');
    assertText('discord.content', content, { where: 'the Discord message with its video links' });
    await stage.markSent();
    const r = await request(ctx, { method: 'POST', url, query: { wait: 'true' }, json: { content: content || undefined, embeds: embeds.length ? embeds : undefined, username: input.options?.username }, platform: 'Discord' });
    return { id: r.data?.id ? String(r.data.id) : null, url: null };
  },
};

export const slack = {
  id: 'slack',
  label: 'Slack',
  provider: 'slack',
  visibility: { public: 1 },
  visibilityWhy: 'A Slack webhook message is posted or it is not; who sees it is decided by the channel the webhook belongs to.',
  textCap: 'slack.text',
  requiresMedia: false,
  validate(input) {
    assertText('slack.text', input.text || '');
    if (!input.text && !mediaList(input).length) throw userError('A Slack message needs text or media. Nothing was published.');
  },
  async publish(ctx, creds, input, stage) {
    const url = requireField(creds, 'webhookUrl', 'slack');
    const media = mediaList(input);
    const blocks = [];
    if (input.text) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: input.text } });
    for (const m of media) {
      if (m.type === 'image') blocks.push({ type: 'image', image_url: m.url, alt_text: m.alt || 'image' });
      else blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `<${m.url}|Watch the video>` } });
    }
    await stage.markSent();
    await request(ctx, { method: 'POST', url, json: { text: input.text || 'New post', blocks }, platform: 'Slack' });
    return { id: null, url: null };
  },
};
