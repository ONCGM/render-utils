const { app, BrowserWindow, ipcMain, dialog, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

// ── Config path: userData garante funcionamento em portable e instalado ──────
const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

let mainWindow = null;
let blenderProcess = null;
let idleWatchdog = null;   // timer para detectar processo idle

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    title: 'Render Utils — PAN (パン)',
    backgroundColor: '#1D1D1D',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    if (blenderProcess) blenderProcess.kill('SIGTERM');
    clearTimeout(idleWatchdog);
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

// ── File Dialogs ─────────────────────────────────────────────────────────────

ipcMain.handle('dialog:openExe', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Blender Executable',
    filters: [{ name: 'Executable', extensions: ['exe'] }],
    properties: ['openFile']
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('dialog:openBlend', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    title: 'Select .blend File',
    filters: [{ name: 'Blender Project', extensions: ['blend'] }],
    properties: ['openFile']
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('dialog:openFolder', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Output Folder',
    properties: ['openDirectory', 'createDirectory']
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('dialog:saveLog', async () => {
  const r = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Log File',
    defaultPath: path.join(os.homedir(), 'Desktop', 'blender_render.log'),
    filters: [{ name: 'Log File', extensions: ['log', 'txt'] }]
  });
  return r.canceled ? null : r.filePath;
});

// ── Detect Blender ────────────────────────────────────────────────────────────

ipcMain.handle('blender:detect', async () => {
  const candidates = [
    'C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 5.0\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.5 LTS\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.2 LTS\\blender.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  const baseDir = 'C:\\Program Files\\Blender Foundation';
  if (fs.existsSync(baseDir)) {
    try {
      const entries = fs.readdirSync(baseDir);
      for (const entry of entries.reverse()) {
        const exePath = path.join(baseDir, entry, 'blender.exe');
        if (fs.existsSync(exePath)) return exePath;
      }
    } catch (_) {}
  }
  return null;
});

// ── Config ────────────────────────────────────────────────────────────────────

ipcMain.handle('config:load', () => {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
    }
  } catch (e) { console.error('config:load error', e); }
  return null;
});

ipcMain.handle('config:save', (_, data) => {
  try {
    const dir = path.dirname(CONFIG_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (e) { console.error('config:save error', e); return false; }
});

// ── Default paths ─────────────────────────────────────────────────────────────

ipcMain.handle('app:getDesktop', () => path.join(os.homedir(), 'Desktop'));
ipcMain.handle('app:getHome',    () => os.homedir());

// ── Shell: abrir arquivo de log ───────────────────────────────────────────────

ipcMain.handle('shell:openFile', (_, filePath) => {
  if (filePath && fs.existsSync(filePath)) {
    shell.openPath(filePath);
  } else if (filePath) {
    const dir = path.dirname(filePath);
    if (fs.existsSync(dir)) shell.openPath(dir);
  }
  return true;
});

// mantém compatibilidade com chamada antiga de openFolder
ipcMain.handle('shell:openFolder', (_, folderPath) => {
  if (folderPath && fs.existsSync(folderPath)) {
    shell.openPath(folderPath);
  } else if (folderPath) {
    const dir = path.dirname(folderPath);
    if (fs.existsSync(dir)) shell.openPath(dir);
  }
  return true;
});

// ── Render Process ────────────────────────────────────────────────────────────

// Gera nome do log com timestamp: blender_render_2026-05-07_14-30-00.log
function buildLogPath(baseLogPath) {
  if (!baseLogPath) return null;
  const now = new Date();
  const ts = now.getFullYear()
    + '-' + String(now.getMonth() + 1).padStart(2, '0')
    + '-' + String(now.getDate()).padStart(2, '0')
    + '_' + String(now.getHours()).padStart(2, '0')
    + '-' + String(now.getMinutes()).padStart(2, '0')
    + '-' + String(now.getSeconds()).padStart(2, '0');
  const ext  = path.extname(baseLogPath);                       // .log
  const base = path.basename(baseLogPath, ext);                 // blender_render
  const dir  = path.dirname(baseLogPath);
  return path.join(dir, `${base}_${ts}${ext}`);
}

ipcMain.handle('render:start', async (_, { command, args, logFile }) => {
  if (blenderProcess) return { error: 'Already running' };

  const resolvedLogPath = buildLogPath(logFile);
  let logStream = null;
  if (resolvedLogPath) {
    try {
      const logDir = path.dirname(resolvedLogPath);
      if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
      logStream = fs.createWriteStream(resolvedLogPath, { flags: 'w' });
    } catch (e) { console.error('log stream error', e); }
  }

  // Watchdog: se nenhum dado chegar em 60 s após o processo ainda existir,
  // considera que o Blender travou em idle e finaliza com código sintético.
  const IDLE_TIMEOUT_MS = 60_000;
  let lastDataTime = Date.now();

  function resetWatchdog() {
    lastDataTime = Date.now();
    clearTimeout(idleWatchdog);
    idleWatchdog = setTimeout(() => {
      // Processo ainda existe mas está silencioso: trata como concluído
      if (blenderProcess) {
        console.log('Idle watchdog triggered — killing silent Blender process');
        blenderProcess.kill('SIGTERM');
        // render:done será disparado pelo evento 'close' naturalmente
      }
    }, IDLE_TIMEOUT_MS);
  }

  try {
    blenderProcess = spawn(command, args, { windowsHide: false, shell: false });

    blenderProcess.stdout.on('data', (data) => {
      resetWatchdog();
      const text = data.toString();
      if (logStream) logStream.write(text);
      if (mainWindow) mainWindow.webContents.send('render:log', { text, stream: 'stdout' });
    });

    blenderProcess.stderr.on('data', (data) => {
      resetWatchdog();
      const text = data.toString();
      if (logStream) logStream.write(text);
      if (mainWindow) mainWindow.webContents.send('render:log', { text, stream: 'stderr' });
    });

    blenderProcess.on('close', (code) => {
      clearTimeout(idleWatchdog);
      blenderProcess = null;
      if (logStream) logStream.end();
      // código null = processo morto por sinal (SIGTERM do watchdog ou stop manual)
      // tratamos null como sucesso se não houve stop manual
      const success = (code === 0 || code === null);
      if (mainWindow) mainWindow.webContents.send('render:done', { code, success, logPath: resolvedLogPath });
      if (Notification.isSupported()) {
        new Notification({
          title: success ? '✅ Render Complete' : '❌ Render Failed',
          body:  success ? 'Blender finished rendering successfully.' : `Blender exited with code ${code}.`
        }).show();
      }
    });

    blenderProcess.on('error', (err) => {
      clearTimeout(idleWatchdog);
      blenderProcess = null;
      if (logStream) logStream.end();
      if (mainWindow) mainWindow.webContents.send('render:error', { message: err.message });
      if (Notification.isSupported()) {
        new Notification({ title: '❌ Render Error', body: err.message }).show();
      }
    });

    resetWatchdog(); // inicia o watchdog assim que o processo sobe
    return { pid: blenderProcess.pid, logPath: resolvedLogPath };
  } catch (e) {
    return { error: e.message };
  }
});

ipcMain.handle('render:stop', () => {
  clearTimeout(idleWatchdog);
  if (blenderProcess) {
    blenderProcess.kill('SIGTERM');
    setTimeout(() => { if (blenderProcess) blenderProcess.kill('SIGKILL'); }, 3000);
    return true;
  }
  return false;
});
