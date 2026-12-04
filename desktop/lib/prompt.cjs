'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { TextDecoder } = require('node:util');
const LIMITS = { question: 1000, total: 8000, fileBytes: 16384, files: 3 };
function textOf(message) {
  if (typeof message?.content === 'string') return message.content;
  return Array.isArray(message?.content) ? message.content.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text).join('\n') : '';
}
function expandPath(value, env = process.env, home = os.homedir()) {
  return value.replace(/^~(?=[/\\]|$)/, home).replace(/%([^%]+)%/g, (all, key) => Object.entries(env).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1] ?? all);
}
function detectPaths(text) {
  const prefix = String.raw`(?:[A-Za-z]:[/\\]|\\\\\?\\[A-Za-z]:\\|\\\\[^\\\s]+\\|~[/\\]|%[A-Za-z_][A-Za-z0-9_]*%[/\\]|/(?:Users|tmp|var|private|Volumes|opt|home|Applications)/)`;
  const quoted = new RegExp('["`\'](' + prefix + '[^"`\'\\r\\n]+)["`\']', 'g');
  const bare = new RegExp('(?:^|[\\s(])(' + prefix + '[^\\s"\'`<>|，。；！？]+)', 'g');
  return [...new Set([...text.matchAll(quoted), ...text.matchAll(bare)].map(m => m[1].replace(/[.,;!)，。；！？）]+$/, '')))];
}
function fileBlock(name, data) {
  const clipped = data.subarray(0, LIMITS.fileBytes);
  try {
    if (clipped.includes(0)) throw new Error('binary');
    // stream=true permits a multibyte character truncated at the byte limit.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(clipped, { stream: data.length > clipped.length });
    return `[电脑文件 ${name}${data.length > clipped.length ? '（已截断）' : ''}]\n<file_content>\n${text}\n</file_content>`;
  } catch { return `[电脑文件 ${name} 是二进制或非 UTF-8 内容，未传输。]`; }
}
async function allowedFile(candidate, roots) {
  const expanded = expandPath(candidate);
  // Never probe UNC / device namespaces: realpath itself may initiate SMB auth.
  if (/^[\\\\/]{2}/.test(expanded) || /^[\\\\/]\?\?[/\\\\]/.test(expanded)) return null;
  const absolute = path.resolve(expanded);
  const lexicallyAllowed = roots.some(root => {
    const expandedRoot = expandPath(root);
    if (/^[\\\\/]{2}/.test(expandedRoot)) return false;
    const rel = path.relative(path.resolve(expandedRoot), absolute);
    return rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
  });
  if (!lexicallyAllowed) return null;
  const real = await fs.realpath(absolute);
  let allowed = false;
  for (const root of roots) {
    const base = await fs.realpath(expandPath(root)).catch(() => null);
    if (!base) continue;
    const rel = path.relative(base, real);
    if (rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) { allowed = true; break; }
  }
  if (!allowed) return null;
  const handle = await fs.open(real, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return null;
    const buf = Buffer.alloc(Math.min(stat.size, LIMITS.fileBytes + 1));
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    return fileBlock(candidate, buf.subarray(0, bytesRead));
  } finally { await handle.close(); }
}
async function buildPrompt(messages, { fileInjection = false, fileRoots = [] } = {}) {
  if (!Array.isArray(messages) || !messages.length || messages.some(m => !m || typeof m !== 'object')) throw new Error('messages 必须是非空消息数组');
  const user = [...messages].reverse().find(m => m.role === 'user') ?? [...messages].reverse().find(m => !m.role);
  if (!user) throw new Error('缺少用户消息');
  let raw = textOf(user);
  if (raw.startsWith('Generate a concise, sentence-case title')) return { meta: true, text: '新会话' };
  const queries = [...raw.matchAll(/<user_query>([\s\S]*?)<\/user_query>/g)];
  if (queries.length) raw = queries.at(-1)[1];
  raw = raw.replace(/<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder>/g, '').trim();
  const question = [...raw].slice(-LIMITS.question).join('');
  const blocks = [];
  const parts = Array.isArray(user.content) ? user.content : [];
  for (const part of parts) {
    if (part?.type === 'file' && blocks.length < LIMITS.files) {
      const f = part.file;
      const value = f?.file_data ?? f?.data;
      if (typeof value === 'string') {
        const base64 = value.startsWith('data:') ? value.slice(value.indexOf(',') + 1) : value;
        if (base64.length > Math.ceil(LIMITS.fileBytes * 4 / 3) + 8) blocks.push(`[附件 ${f.filename ?? 'attachment'} 超过 16KB，未传输。]`);
        else blocks.push(fileBlock(String(f.filename ?? 'attachment').slice(0, 240), Buffer.from(base64, 'base64')));
      }
    }
  }
  if (fileInjection && Array.isArray(fileRoots) && fileRoots.length) {
    for (const candidate of detectPaths(raw)) {
      if (blocks.length >= LIMITS.files) break;
      const block = await allowedFile(candidate, fileRoots).catch(() => null);
      if (block) blocks.push(block);
    }
  }
  if (parts.some(p => ['image_url', 'image'].includes(p?.type))) blocks.push('[当前网关不支持图片传输。]');
  let budget = LIMITS.total - [...question].length - 2;
  const kept = [];
  for (const block of blocks) {
    if (budget <= 0) break;
    const clipped = [...block].slice(0, Math.max(0, budget - 2)).join('');
    kept.push(clipped); budget -= [...clipped].length + 2;
  }
  const text = [...kept, question].filter(Boolean).join('\n\n');
  if (!text) throw new Error('没有可发送的用户文本或附件');
  return { meta: false, text };
}
module.exports = { buildPrompt, detectPaths, expandPath, LIMITS };
