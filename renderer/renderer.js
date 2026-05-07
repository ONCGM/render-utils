/* ═══════════════════════════════════════════════════════
   Render Utils — Renderer Process
   Made by PAN (パン)
   ═══════════════════════════════════════════════════════ */

'use strict';

// ── DOM refs ────────────────────────────────────────────────────────────────

const $ = id => document.getElementById(id);

const blenderExe    = $('blender-exe');
const blendFile     = $('blend-file');
const outputPath    = $('output-path');
const logFile       = $('log-file');
const cyclesDevice  = $('cycles-device');
const renderMode    = $('render-mode');
const frameSingle   = $('frame-single');
const frameStart    = $('frame-start');
const frameEnd      = $('frame-end');
const threads       = $('threads');
const disableAutoexec = $('disable-autoexec');
const cyclesPrintStats = $('cycles-print-stats');
const commandPreview = $('command-preview');
const logArea       = $('log-area');
const logEmpty      = $('log-empty');
const autoscrollCheck = $('autoscroll-check');

const btnBrowseExe  = $('btn-browse-exe');
const btnDetectExe  = $('btn-detect-exe');
const btnBrowseBlend = $('btn-browse-blend');
const btnBrowseOutput = $('btn-browse-output');
const btnBrowseLog  = $('btn-browse-log');
const btnCopyCmd    = $('btn-copy-cmd');
const btnRender     = $('btn-render');
const btnStop       = $('btn-stop');
const btnSaveCfg    = $('btn-save-cfg');
const btnLoadCfg    = $('btn-load-cfg');
const btnClearLog   = $('btn-clear-log');
const btnSaveLogBtn = $('btn-save-log-btn');
const btnOpenLogFolder = $('btn-open-log-folder');

const statusBadge   = $('status-badge');
const statusDot     = $('status-dot');
const statusText    = $('status-text');
const footerFrame   = $('footer-frame');
const footerElapsed = $('footer-elapsed');
const footerStatus  = $('footer-status');
const footerLines   = $('footer-lines');

// ── State ────────────────────────────────────────────────────────────────────

let logLines = [];
let isRendering = false;
let elapsedTimer = null;
let elapsedSeconds = 0;
let currentFrame = '—';

// ── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  // Set default log file path to Desktop
  const desktop = await window.electronAPI.getDesktop();
  logFile.value = desktop + '\\blender_render.log';

  // Load config
  const cfg = await window.electronAPI.loadConfig();
  if (cfg) applyConfig(cfg);

  // Build initial command preview
  updateCommand();
}

// ── Collapsible Sections ─────────────────────────────────────────────────────

document.querySelectorAll('.section-header').forEach(header => {
  header.addEventListener('click', () => {
    const section = header.closest('.section');
    section.classList.toggle('collapsed');
  });
});

// ── Render Mode Conditional Fields ───────────────────────────────────────────

renderMode.addEventListener('change', () => {
  const mode = renderMode.value;
  $('field-single').classList.toggle('visible', mode === 'single');
  $('field-range').classList.toggle('visible', mode === 'range');
  updateCommand();
});

// ── Browse Buttons ────────────────────────────────────────────────────────────

btnBrowseExe.addEventListener('click', async () => {
  const p = await window.electronAPI.openExeDialog();
  if (p) { blenderExe.value = p; updateCommand(); autoSave(); }
});

btnDetectExe.addEventListener('click', async () => {
  btnDetectExe.textContent = '...';
  btnDetectExe.disabled = true;
  const found = await window.electronAPI.detectBlender();
  btnDetectExe.textContent = 'Detect';
  btnDetectExe.disabled = false;
  if (found) {
    blenderExe.value = found;
    updateCommand();
    autoSave();
    showToast('Blender detected: ' + found);
  } else {
    showToast('Blender not found in common paths.', true);
  }
});

btnBrowseBlend.addEventListener('click', async () => {
  const p = await window.electronAPI.openBlendDialog();
  if (p) { blendFile.value = p; updateCommand(); autoSave(); }
});

btnBrowseOutput.addEventListener('click', async () => {
  const p = await window.electronAPI.openFolderDialog();
  if (p) { outputPath.value = p; updateCommand(); autoSave(); }
});

btnBrowseLog.addEventListener('click', async () => {
  const p = await window.electronAPI.saveLogDialog();
  if (p) { logFile.value = p; updateCommand(); autoSave(); }
});

// ── Copy Command ──────────────────────────────────────────────────────────────

btnCopyCmd.addEventListener('click', () => {
  const cmd = commandPreview.value;
  if (cmd) {
    navigator.clipboard.writeText(cmd).then(() => {
      btnCopyCmd.textContent = '✓ Copied!';
      setTimeout(() => { btnCopyCmd.textContent = '📋 Copy Command'; }, 1800);
    });
  }
});

// ── Live update on field change ───────────────────────────────────────────────

[blenderExe, blendFile, outputPath, logFile, cyclesDevice,
 frameSingle, frameStart, frameEnd, threads].forEach(el => {
  el.addEventListener('input', () => { updateCommand(); autoSave(); });
  el.addEventListener('change', () => { updateCommand(); autoSave(); });
});

[disableAutoexec, cyclesPrintStats].forEach(el => {
  el.addEventListener('change', () => { updateCommand(); autoSave(); });
});

// ── Build Command ─────────────────────────────────────────────────────────────

function buildCommandParts() {
  const exe = blenderExe.value.trim();
  const blend = blendFile.value.trim();
  if (!exe || !blend) return null;

  const args = ['-b', blend];

  const out = outputPath.value.trim();
  if (out) args.push('-o', out);

  const mode = renderMode.value;
  if (mode === 'range') {
    args.push('-s', String(parseInt(frameStart.value) || 1));
    args.push('-e', String(parseInt(frameEnd.value) || 250));
    args.push('-a');
  } else if (mode === 'single') {
    args.push('-f', String(parseInt(frameSingle.value) || 1));
  } else {
    // animation
    args.push('-a');
  }

  if (disableAutoexec.checked) args.push('--disable-autoexec');

  const t = parseInt(threads.value);
  if (t > 0) args.push('-t', String(t));

  args.push('--');
  args.push('--cycles-device', cyclesDevice.value);

  if (cyclesPrintStats.checked) args.push('--cycles-print-stats');

  return { exe, args };
}

function updateCommand() {
  const parts = buildCommandParts();
  if (!parts) {
    commandPreview.value = '(fill in Blender Executable and Blend File)';
    return;
  }
  const { exe, args } = parts;
  const quotedExe = exe.includes(' ') ? `"${exe}"` : exe;
  const quotedArgs = args.map(a => (a.includes(' ') ? `"${a}"` : a));
  commandPreview.value = [quotedExe, ...quotedArgs].join(' ');
}

// ── Render ────────────────────────────────────────────────────────────────────

btnRender.addEventListener('click', async () => {
  const parts = buildCommandParts();
  if (!parts) {
    showToast('Please fill in Blender Executable and Blend File.', true);
    return;
  }

  clearLog();
  setRendering(true);

  const result = await window.electronAPI.startRender({
    command: parts.exe,
    args: parts.args,
    logFile: logFile.value.trim() || null
  });

  if (result && result.error) {
    setRendering(false);
    setStatus('error');
    appendLog('ERROR: ' + result.error + '\n', 'stderr');
  }
});

btnStop.addEventListener('click', async () => {
  await window.electronAPI.stopRender();
  appendLog('\n[Render stopped by user]\n', 'stdout');
});

// ── IPC Events ────────────────────────────────────────────────────────────────

window.electronAPI.onRenderLog(({ text, stream }) => {
  appendLog(text, stream);
});

window.electronAPI.onRenderDone(({ code, success }) => {
  setRendering(false);
  if (success) {
    setStatus('done');
    appendLog('\n[Render completed successfully — exit code 0]\n', 'stdout');
  } else {
    setStatus('error');
    appendLog(`\n[Render exited with code ${code}]\n`, 'stderr');
  }
});

window.electronAPI.onRenderError(({ message }) => {
  setRendering(false);
  setStatus('error');
  appendLog('\nFATAL ERROR: ' + message + '\n', 'stderr');
});

// ── Log Helpers ───────────────────────────────────────────────────────────────

function clearLog() {
  logLines = [];
  logArea.innerHTML = '';
  logEmpty.style.display = 'flex';
  logArea.appendChild(logEmpty);
  footerFrame.textContent = '—';
  footerLines.textContent = '0 lines';
  elapsedSeconds = 0;
  footerElapsed.textContent = '0s';
  currentFrame = '—';
}

function appendLog(text, stream) {
  if (logEmpty && logEmpty.parentNode) {
    logEmpty.style.display = 'none';
  }

  // Split into lines, keep trailing empty for \n
  const rawLines = text.split('\n');
  rawLines.forEach((line, i) => {
    if (i === rawLines.length - 1 && line === '') return; // skip trailing empty
    if (line === '') {
      const br = document.createElement('br');
      logArea.appendChild(br);
      return;
    }

    const span = document.createElement('span');
    span.className = 'log-line ' + classifyLine(line, stream);
    span.textContent = line;
    logArea.appendChild(span);
    logArea.appendChild(document.createTextNode('\n'));
    logLines.push(line);

    // Parse frame
    const frameMatch = line.match(/^Fra:(\d+)/);
    if (frameMatch) {
      currentFrame = frameMatch[1];
      footerFrame.textContent = currentFrame;
    }
  });

  footerLines.textContent = logLines.length + ' lines';

  if (autoscrollCheck.checked) {
    logArea.scrollTop = logArea.scrollHeight;
  }
}

function classifyLine(line, stream) {
  if (stream === 'stderr' || /\bERROR\b|\berror\b/i.test(line)) return 'log-error';
  if (/^Fra:/i.test(line) || /\bFra:\d+/i.test(line)) return 'log-frame';
  if (/\bWARNING\b|\bwarning\b/i.test(line)) return 'log-warning';
  return 'log-normal';
}

// ── Status / State ────────────────────────────────────────────────────────────

function setStatus(state) {
  statusBadge.className = '';
  statusDot.className = 'status-dot';

  const labels = {
    idle:    'Idle',
    running: 'Rendering...',
    done:    'Completed',
    error:   'Error'
  };

  statusBadge.classList.add(state === 'running' ? 'running' : state === 'done' ? 'done' : state === 'error' ? 'error' : 'idle');
  statusText.textContent = labels[state] || 'Idle';
  footerStatus.textContent = labels[state] || 'Idle';
  footerStatus.style.color = state === 'running' ? 'var(--green)' : state === 'done' ? 'var(--accent)' : state === 'error' ? 'var(--red)' : 'var(--text-muted)';

  if (state === 'running') {
    statusDot.classList.add('pulse');
    statusDot.style.color = 'var(--green)';
  } else {
    statusDot.style.color = state === 'done' ? 'var(--accent)' : state === 'error' ? 'var(--red)' : 'var(--text-muted)';
  }
}

function setRendering(active) {
  isRendering = active;
  btnRender.disabled = active;
  btnStop.disabled = !active;

  // Disable form fields during render
  const fields = [blenderExe, blendFile, outputPath, logFile, cyclesDevice,
    renderMode, frameSingle, frameStart, frameEnd, threads,
    disableAutoexec, cyclesPrintStats, btnBrowseExe, btnDetectExe,
    btnBrowseBlend, btnBrowseOutput, btnBrowseLog];

  fields.forEach(el => { if (el) el.disabled = active; });

  if (active) {
    setStatus('running');
    elapsedSeconds = 0;
    clearInterval(elapsedTimer);
    elapsedTimer = setInterval(() => {
      elapsedSeconds++;
      footerElapsed.textContent = formatElapsed(elapsedSeconds);
    }, 1000);
  } else {
    clearInterval(elapsedTimer);
  }
}

function formatElapsed(secs) {
  if (secs < 60) return secs + 's';
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m ${s}s`;
}

// ── Log buttons ───────────────────────────────────────────────────────────────

btnClearLog.addEventListener('click', clearLog);

btnSaveLogBtn.addEventListener('click', async () => {
  const content = logLines.join('\n');
  if (!content) { showToast('Log is empty.', true); return; }
  const savePath = await window.electronAPI.saveLogDialog();
  if (savePath) {
    // Use IPC to write via main process (renderer can't write files directly)
    await window.electronAPI.saveConfig({ __logContent: content, __logPath: savePath });
    showToast('Log saved.');
  }
});

btnOpenLogFolder.addEventListener('click', async () => {
  const lf = logFile.value.trim();
  await window.electronAPI.openFolder(lf || null);
});

// ── Config ────────────────────────────────────────────────────────────────────

function getConfig() {
  return {
    blenderExe:      blenderExe.value,
    blendFile:       blendFile.value,
    outputPath:      outputPath.value,
    logFile:         logFile.value,
    cyclesDevice:    cyclesDevice.value,
    renderMode:      renderMode.value,
    frameSingle:     frameSingle.value,
    frameStart:      frameStart.value,
    frameEnd:        frameEnd.value,
    threads:         threads.value,
    disableAutoexec: disableAutoexec.checked,
    cyclesPrintStats: cyclesPrintStats.checked
  };
}

function applyConfig(cfg) {
  if (cfg.blenderExe     !== undefined) blenderExe.value     = cfg.blenderExe;
  if (cfg.blendFile      !== undefined) blendFile.value      = cfg.blendFile;
  if (cfg.outputPath     !== undefined) outputPath.value     = cfg.outputPath;
  if (cfg.logFile        !== undefined) logFile.value        = cfg.logFile;
  if (cfg.cyclesDevice   !== undefined) cyclesDevice.value   = cfg.cyclesDevice;
  if (cfg.renderMode     !== undefined) {
    renderMode.value = cfg.renderMode;
    // trigger conditional fields
    const mode = cfg.renderMode;
    $('field-single').classList.toggle('visible', mode === 'single');
    $('field-range').classList.toggle('visible', mode === 'range');
  }
  if (cfg.frameSingle    !== undefined) frameSingle.value    = cfg.frameSingle;
  if (cfg.frameStart     !== undefined) frameStart.value     = cfg.frameStart;
  if (cfg.frameEnd       !== undefined) frameEnd.value       = cfg.frameEnd;
  if (cfg.threads        !== undefined) threads.value        = cfg.threads;
  if (cfg.disableAutoexec !== undefined) disableAutoexec.checked = cfg.disableAutoexec;
  if (cfg.cyclesPrintStats !== undefined) cyclesPrintStats.checked = cfg.cyclesPrintStats;
  updateCommand();
}

async function autoSave() {
  await window.electronAPI.saveConfig(getConfig());
}

btnSaveCfg.addEventListener('click', async () => {
  await window.electronAPI.saveConfig(getConfig());
  showToast('Configuration saved.');
});

btnLoadCfg.addEventListener('click', async () => {
  const cfg = await window.electronAPI.loadConfig();
  if (cfg && !cfg.__logContent) {
    applyConfig(cfg);
    showToast('Configuration loaded.');
  } else {
    showToast('No saved configuration found.', true);
  }
});

// ── Toast ─────────────────────────────────────────────────────────────────────

let toastTimer = null;

function showToast(msg, isError = false) {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.style.cssText = `
      position: fixed; bottom: 60px; right: 20px;
      padding: 7px 14px; border-radius: 3px;
      font-size: 12px; font-family: var(--font);
      z-index: 9999; pointer-events: none;
      transition: opacity 0.3s;
    `;
    document.body.appendChild(toast);
  }

  toast.textContent = msg;
  toast.style.background = isError ? '#3A1A1A' : '#1A2E1A';
  toast.style.border = isError ? '1px solid #C23B3B' : '1px solid #3DB35A';
  toast.style.color = isError ? '#FF7070' : '#7EE89E';
  toast.style.opacity = '1';

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.style.opacity = '0'; }, 2500);
}

// ── Start ─────────────────────────────────────────────────────────────────────

init();
