'use strict';
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, clipboard } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { Gateway } = require('./lib/gateway.cjs');
const { Adb } = require('./lib/adb.cjs');
const { replyText } = require('./lib/reply.cjs');
if (process.argv.includes('--version')) { console.log(app.getVersion()); app.exit(0); }
else if (!app.requestSingleInstanceLock()) app.quit();
else {
  let win, tray, gateway, config, configPath, quitting = false, poll, adb, devices = [], deviceError = '', activeBus, saving = false, polling = false;
  const defaults = () => ({ port: 8788, apiKey: `sk-amoo-${randomBytes(24).toString('hex')}`, model: 'amoo-phone', adbPath: '', serial: '', sessionId: '', timeoutMs: 300000, autoStart: true, loginStart: false, fileInjection: false, fileRoots: [], allowedOrigins: [] });
  function newAdb() { return new Adb({ adbPath: config.adbPath || process.env.AMOO_ADB_PATH, resourcesPath: app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'vendor-resources') }); }
  function snapshot() { return { version: app.getVersion(), config, devices, deviceError, running: Boolean(gateway?.server), port: gateway?.port, busy: gateway?.busy ?? false }; }
  function emit() { if (win && !win.isDestroyed()) win.webContents.send('state', snapshot()); }
  async function refresh() {
    if (polling || saving || quitting) return snapshot(); polling = true;
    try { devices = await adb.devices(); deviceError = ''; } catch (e) { deviceError = e.message; devices = []; }
    finally { polling = false; }
    emit(); return snapshot();
  }
  function selectedSerial() {
    const usable = devices.filter(d => (d.state ?? d.status) === 'device');
    if (config.serial) { if (!usable.some(d => d.serial === config.serial)) throw new Error('选定设备未连接或未授权'); return config.serial; }
    if (usable.length !== 1) throw new Error(usable.length ? '检测到多台设备，请在设置中明确选择' : '未检测到已授权设备；请连接 USB 或无线 ADB');
    return usable[0].serial;
  }
  let busOpening = false;
  async function withBus(fn) {
    if (activeBus || busOpening || saving || quitting) throw new Error('设备通道忙');
    busOpening = true;
    let bus;
    try {
      bus = await adb.openBus(selectedSerial()); activeBus = bus;
      if (quitting) throw new Error('程序正在退出');
      return await fn(bus);
    } finally {
      try { if (bus) await bus.close(); }
      finally { activeBus = null; busOpening = false; emit(); }
    }
  }
  function createWindow() {
    if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
    win = new BrowserWindow({ width: 1040, height: 800, minWidth: 780, minHeight: 640, backgroundColor: '#FAF4EA', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true } });
    win.setMenuBarVisibility(false); win.loadFile(path.join(__dirname, 'ui', 'index.html'));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.on('close', event => { if (!quitting && tray) { event.preventDefault(); win.hide(); } });
  }
  function validate(input) {
    const next = { ...config };
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65516) throw new Error('端口范围为 1–65516');
    if (typeof input.apiKey !== 'string' || input.apiKey.length < 12 || input.apiKey.length > 256 || /[\r\n]/.test(input.apiKey)) throw new Error('API Key 应为 12–256 个字符');
    for (const key of ['model', 'adbPath', 'serial', 'sessionId']) { if (typeof input[key] !== 'string' || input[key].length > 4096) throw new Error('设置字段无效'); next[key] = input[key].trim(); }
    if (!next.model) throw new Error('模型名不能为空');
    if (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 10000 || input.timeoutMs > 3600000) throw new Error('超时范围为 10–3600 秒');
    for (const key of ['fileRoots', 'allowedOrigins']) if (!Array.isArray(input[key]) || input[key].length > 32 || input[key].some(v => typeof v !== 'string' || v.length > 4096)) throw new Error('目录/Origin 列表无效');
    for (const origin of input.allowedOrigins) { const u = new URL(origin); if (!['http:', 'https:'].includes(u.protocol) || u.origin !== origin) throw new Error('Origin 只能是 http(s)://主机:端口，不含路径'); }
    return { ...next, port: input.port, apiKey: input.apiKey, timeoutMs: input.timeoutMs, autoStart: Boolean(input.autoStart), loginStart: Boolean(input.loginStart), fileInjection: Boolean(input.fileInjection), fileRoots: input.fileRoots, allowedOrigins: input.allowedOrigins };
  }
  app.on('second-instance', createWindow);
  app.whenReady().then(async () => {
    configPath = path.join(app.getPath('userData'), 'settings.json'); config = defaults();
    try { const stored = JSON.parse(await fs.readFile(configPath, 'utf8')); config = validate({ ...config, ...stored }); } catch (error) { if (error.code !== 'ENOENT') deviceError = '配置无效，已使用默认设置'; }
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
    adb = newAdb();
    gateway = new Gateway({ config: () => config, send: (text, options) => {
      if (!config.sessionId) throw new Error('请先刷新会话，并在设置中填写目标 sessionId');
      return withBus(async bus => {
        const result = await bus.sendAndWait(config.sessionId, text, options);
        return replyText(result);
      });
    } });
    const pixels = Buffer.alloc(16 * 16 * 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      const mark = (x === 4 || x === 11) && y >= 5 && y <= 12 || y === 4 && x >= 5 && x <= 10 || y === 8 && x >= 5 && x <= 10;
      pixels[i] = mark ? 247 : 79; pixels[i + 1] = mark ? 252 : 107; pixels[i + 2] = mark ? 255 : 47; pixels[i + 3] = 255;
    }
    const image = nativeImage.createFromBitmap(pixels, { width: 16, height: 16 });
    try { tray = new Tray(image); tray.setToolTip('Amoo Bridge'); tray.setContextMenu(Menu.buildFromTemplate([{ label: '打开 Amoo Bridge', click: createWindow }, { label: '退出', click: () => app.quit() }])); tray.on('double-click', createWindow); } catch { tray = null; }
    ipcMain.handle('bridge', async (event, action, value) => {
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('非法调用来源');
      switch (action) {
        case 'state': return snapshot();
        case 'refresh': return refresh();
        case 'copy': if (typeof value === 'string' && value.length < 4096) clipboard.writeText(value); return true;
        case 'start': await gateway.start(); emit(); return snapshot();
        case 'stop': await gateway.stop(); emit(); return snapshot();
        case 'save': {
          if (gateway.busy || activeBus || busOpening || saving) throw new Error('有任务正在执行，请完成后保存');
          saving = true;
          try {
            const next = validate(value);
            await gateway.stop();
            if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: next.loginStart, path: process.execPath });
            const temp = configPath + '.tmp'; await fs.writeFile(temp, JSON.stringify(next, null, 2), { mode: 0o600 }); await fs.rename(temp, configPath);
            config = next; adb = newAdb(); if (config.autoStart) await gateway.start();
          } finally { saving = false; emit(); }
          return refresh();
        }
        case 'pair': if (saving) throw new Error('正在保存'); return adb.pair(value?.address, value?.code);
        case 'connect': if (saving) throw new Error('正在保存'); await adb.connect(value?.address); return refresh();
        case 'sessions': return withBus(bus => bus.call('sessions.list', { limit: 100 }));
        default: throw new Error('未知操作');
      }
    });
    createWindow(); await refresh(); poll = setInterval(refresh, 5000);
    if (config.autoStart) { try { await gateway.start(); } catch (e) { deviceError = e.message; } emit(); }
  }).catch(error => { console.error(error.message); app.quit(); });
  app.on('before-quit', event => {
    if (quitting) return; event.preventDefault(); quitting = true; clearInterval(poll);
    Promise.allSettled([gateway?.stop(), activeBus?.close()]).finally(() => { tray?.destroy(); app.quit(); });
  });
  app.on('window-all-closed', () => { if (!tray) app.quit(); });
}
