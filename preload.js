const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Dialogs
  openExeDialog:    ()     => ipcRenderer.invoke('dialog:openExe'),
  openBlendDialog:  ()     => ipcRenderer.invoke('dialog:openBlend'),
  openFolderDialog: ()     => ipcRenderer.invoke('dialog:openFolder'),
  saveLogDialog:    ()     => ipcRenderer.invoke('dialog:saveLog'),

  // Blender detection
  detectBlender:    ()     => ipcRenderer.invoke('blender:detect'),

  // Config
  loadConfig:       ()     => ipcRenderer.invoke('config:load'),
  saveConfig:       (data) => ipcRenderer.invoke('config:save', data),

  // Paths
  getDesktop:       ()     => ipcRenderer.invoke('app:getDesktop'),
  getHome:          ()     => ipcRenderer.invoke('app:getHome'),

  // Shell
  openFile:         (p)    => ipcRenderer.invoke('shell:openFile', p),
  openFolder:       (p)    => ipcRenderer.invoke('shell:openFolder', p),

  // Render
  startRender:      (opts) => ipcRenderer.invoke('render:start', opts),
  stopRender:       ()     => ipcRenderer.invoke('render:stop'),

  // Events
  onRenderLog:      (cb)   => ipcRenderer.on('render:log',   (_, d) => cb(d)),
  onRenderDone:     (cb)   => ipcRenderer.on('render:done',  (_, d) => cb(d)),
  onRenderError:    (cb)   => ipcRenderer.on('render:error', (_, d) => cb(d)),

  removeAllListeners: (ch) => ipcRenderer.removeAllListeners(ch)
});
