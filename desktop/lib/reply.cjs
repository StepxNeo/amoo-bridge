'use strict';
function replyText(result) {
  const message = result?.message;
  const text = typeof message?.text === 'string' ? message.text : typeof message?.content === 'string' ? message.content : Array.isArray(message?.content) ? message.content.filter(p => p?.type === 'text').map(p => p.text ?? '').join('\n') : null;
  if (text === null || text === '') {
    const error = new Error('该轮已结束但未返回可用文本；请在手机查看结果，不要盲目重发');
    error.runId = result?.runId; error.idempotencyKey = result?.idempotencyKey; throw error;
  }
  return { text };
}
module.exports = { replyText };
