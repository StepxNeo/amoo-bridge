'use strict';
const $ = id => document.getElementById(id);
let state;
let dirty = false;
function notify(text, bad = false) { $('notice').textContent = text; $('notice').classList.toggle('bad', bad); }
function render(s) {
  state = s;
  $('version').textContent = s.version;
  $('device').textContent = s.devices.length ? s.devices.map(d => `${d.serial} (${d.state ?? d.status})`).join(' · ') : '没有检测到设备';
  $('deviceNote').textContent = s.deviceError || 'USB / 无线 ADB · 仅 device 状态可发送';
  $('gateway').textContent = s.running ? `127.0.0.1:${s.port}${s.busy ? ' · 正在处理' : ' · 运行中'}` : '已停止';
  $('toggle').textContent = s.running ? '停止网关' : '启动网关';
  $('base').textContent = `http://127.0.0.1:${s.port ?? s.config.port}/v1`;
  $('key').textContent = s.config.apiKey;
  $('modelName').textContent = s.config.model;
  $('deviceOptions').replaceChildren(...s.devices.map(d => { const o = document.createElement('option'); o.value = d.serial; return o; }));
  if (!dirty) {
    for (const key of ['port', 'model', 'apiKey', 'adbPath', 'serial', 'sessionId']) $(key).value = s.config[key];
    for (const key of ['autoStart', 'loginStart', 'fileInjection']) $(key).checked = s.config[key];
    $('timeout').value = s.config.timeoutMs / 1000;
    for (const key of ['fileRoots', 'allowedOrigins']) $(key).value = s.config[key].join('\n');
  }
}
async function run(button, fn) {
  button.disabled = true;
  try { await fn(); } catch (e) { notify(e.message.replace(/^Error invoking remote method '[^']+': Error: /, ''), true); }
  finally { button.disabled = false; }
}
$('settings').addEventListener('input', () => { dirty = true; });
$('toggle').onclick = () => run($('toggle'), async () => { render(await window.amoo.invoke(state.running ? 'stop' : 'start')); notify('网关状态已更新'); });
$('refresh').onclick = () => run($('refresh'), async () => { render(await window.amoo.invoke('refresh')); notify('设备状态已刷新'); });
$('pair').onclick = () => run($('pair'), async () => { await window.amoo.invoke('pair', { address: $('pairAddress').value.trim(), code: $('pairCode').value.trim() }); $('pairCode').value = ''; notify('配对成功。请填写无线调试主页面的连接地址，再点击连接。'); });
$('connect').onclick = () => run($('connect'), async () => { render(await window.amoo.invoke('connect', { address: $('connectAddress').value.trim() })); notify('已发起无线连接，请检查设备状态'); });
$('sessions').onclick = () => run($('sessions'), async () => {
  const result = await window.amoo.invoke('sessions');
  const rows = result?.sessions;
  if (!Array.isArray(rows)) throw new Error('手机返回的会话列表格式无效');
  $('sessionList').hidden = false;
  $('sessionList').textContent = rows.map(row => `${row.key ?? row.sessionId ?? row.id ?? '(无 ID)'}  ${row.title ?? row.name ?? ''}`).join('\n') || '没有会话。请先在手机 Amoo 创建会话。';
  notify('将目标会话 ID 填入设置并保存；不会自动切换或重置手机会话。');
});
for (const button of document.querySelectorAll('[data-copy]')) button.onclick = () => run(button, async () => { await window.amoo.invoke('copy', $(button.dataset.copy).textContent); notify('已复制'); });
$('settings').onsubmit = event => {
  event.preventDefault();
  const button = event.submitter;
  run(button, async () => {
    const config = {};
    for (const key of ['model', 'apiKey', 'adbPath', 'serial', 'sessionId']) config[key] = $(key).value.trim();
    config.port = Number($('port').value); config.timeoutMs = Number($('timeout').value) * 1000;
    for (const key of ['autoStart', 'loginStart', 'fileInjection']) config[key] = $(key).checked;
    for (const key of ['fileRoots', 'allowedOrigins']) config[key] = $(key).value.split('\n').map(s => s.trim()).filter(Boolean);
    const next = await window.amoo.invoke('save', config); dirty = false; render(next); notify('已保存设置');
  });
};
const unsubscribe = window.amoo.onState(render);
window.addEventListener('unload', unsubscribe);
window.amoo.invoke('state').then(render).catch(e => notify(e.message, true));
