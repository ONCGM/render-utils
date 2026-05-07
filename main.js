const { app, BrowserWindow, ipcMain, dialog, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const CONFIG_PATH = path.join(__dirname, 'config.json');
let mainWindow = null;
let blenderProcess = null;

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
    if (blenderProcess) {
      blenderProcess.kill('SIGTERM');
    }
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// ── File Dialogs ────────────────────────────────────────────────────────────

ipcMain.handle('dialog:openExe', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Blender Executable',
    filters: [{ name: 'Executable', extensions: ['exe'] }],
    properties: ['openFile']
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('dialog:openBlend', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select .blend File',
    filters: [{ name: 'Blender Project', extensions: ['blend'] }],
    properties: ['openFile']
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('dialog:openFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Output Folder',
    properties: ['openDirectory', 'createDirectory']
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('dialog:saveLog', async () => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Log File',
    defaultPath: path.join(os.homedir(), 'Desktop', 'blender_render.log'),
    filters: [{ name: 'Log File', extensions: ['log', 'txt'] }]
  });
  return result.canceled ? null : result.filePath;
});

// ── Detect Blender ───────────────────────────────────────────────────────────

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

  // Wildcard search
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

// ── Config ───────────────────────────────────────────────────────────────────

ipcMain.handle('config:load', () => {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error('Failed to load config:', e);
  }
  return null;
});

ipcMain.handle('config:save', (_, data) => {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('Failed to save config:', e);
    return false;
  }
});

// ── Default paths ────────────────────────────────────────────────────────────

ipcMain.handle('app:getDesktop', () => {
  return path.join(os.homedir(), 'Desktop');
});

ipcMain.handle('app:getHome', () => {
  return os.homedir();
});

// ── Open folder in explorer ──────────────────────────────────────────────────

ipcMain.handle('shell:openFolder', (_, folderPath) => {
  if (folderPath && fs.existsSync(folderPath)) {
    shell.openPath(folderPath);
  } else if (folderPath) {
    const dir = path.dirname(folderPath);
    if (fs.existsSync(dir)) shell.openPath(dir);
  }
  return true;
});

// ── Render Process ───────────────────────────────────────────────────────────

ipcMain.handle('render:start', async (_, { command, args, logFile }) => {
  if (blenderProcess) return { error: 'Already running' };

  let logStream = null;
  if (logFile) {
    try {
      const logDir = path.dirname(logFile);
      if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
      logStream = fs.createWriteStream(logFile, { flags: 'w' });
    } catch (e) {
      console.error('Failed to open log file:', e);
    }
  }

  try {
    blenderProcess = spawn(command, args, {
      windowsHide: false,
      shell: false
    });

    blenderProcess.stdout.on('data', (data) => {
      const text = data.toString();
      if (logStream) logStream.write(text);
      if (mainWindow) mainWindow.webContents.send('render:log', { text, stream: 'stdout' });
    });

    blenderProcess.stderr.on('data', (data) => {
      const text = data.toString();
      if (logStream) logStream.write(text);
      if (mainWindow) mainWindow.webContents.send('render:log', { text, stream: 'stderr' });
    });

    blenderProcess.on('close', (code) => {
      blenderProcess = null;
      if (logStream) logStream.end();
      const success = code === 0;
      if (mainWindow) mainWindow.webContents.send('render:done', { code, success });

      // Desktop notification
      if (Notification.isSupported()) {
        new Notification({
          title: success ? '✅ Render Complete' : '❌ Render Failed',
          body: success
            ? 'Blender finished rendering successfully.'
            : `Blender exited with code ${code}.`
        }).show();
      }
    });

    blenderProcess.on('error', (err) => {
      blenderProcess = null;
      if (logStream) logStream.end();
      if (mainWindow) mainWindow.webContents.send('render:error', { message: err.message });

      if (Notification.isSupported()) {
        new Notification({
          title: '❌ Render Error',
          body: err.message
        }).show();
      }
    });

    return { pid: blenderProcess.pid };
  } catch (e) {
    return { error: e.message };
  }
});

ipcMain.handle('render:stop', () => {
  if (blenderProcess) {
    blenderProcess.kill('SIGTERM');
    setTimeout(() => {
      if (blenderProcess) blenderProcess.kill('SIGKILL');
    }, 3000);
    return true;
  }
  return false;
});
