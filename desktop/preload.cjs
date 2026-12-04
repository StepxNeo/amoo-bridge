'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const actions = new Set(['state', 'refresh', 'copy', 'start', 'stop', 'save', 'pair', 'connect', 'sessions']);
contextBridge.exposeInMainWorld('amoo', {
  invoke(action, value) { if (!actions.has(action)) return Promise.reject(new Error('未知操作')); return ipcRenderer.invoke('bridge', action, value); },
  onState(callback) { const listener = (_event, state) => callback(state); ipcRenderer.on('state', listener); return () => ipcRenderer.removeListener('state', listener); }
});
