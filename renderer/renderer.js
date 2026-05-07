/* ═══════════════════════════════════════════════════════
   Render Utils — Renderer Process
   Made by PAN (パン)
   ═══════════════════════════════════════════════════════ */
'use strict';

const MAX_DISPLAY_LINES = 2500;

// ── DOM refs ──────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const blenderExe       = $('blender-exe');
const blendFile        = $('blend-file');
const outputPath       = $('output-path');
const logFile          = $('log-file');
const cyclesDevice     = $('cycles-device');
const renderMode       = $('render-mode');
const frameSingle      = $('frame-single');
const frameStart       = $('frame-start');
const frameEnd         = $('frame-end');
const threads          = $('threads');
const disableAutoexec  = $('disable-autoexec');
const cyclesPrintStats = $('cycles-print-stats');
const commandPreview   = $('command-preview');
const logArea          = $('log-area');
const logEmpty         = $('log-empty');
const autoscrollCheck  = $('autoscroll-check');

const btnBrowseExe     = $('btn-browse-exe');
const btnDetectExe     = $('btn-detect-exe');
const btnBrowseBlend   = $('btn-browse-blend');
const btnBrowseOutput  = $('btn-browse-output');
const btnBrowseLog     = $('btn-browse-log');
const btnCopyCmd       = $('btn-copy-cmd');
const btnRender        = $('btn-render');
const btnStop          = $('btn-stop');
const btnSaveCfg       = $('btn-save-cfg');
const btnLoadCfg       = $('btn-load-cfg');
const btnClearLog      = $('btn-clear-log');
const btnOpenLogFile   = $('btn-open-log-file');

const statusBadge      = $('status-badge');
const statusDot        = $('status-dot');
const statusText       = $('status-text');
const footerElapsed    = $('footer-elapsed');
const footerStatus     = $('footer-status');
const footerLines      = $('footer-lines');
const footerLogpath    = $('footer-logpath');

// Stats
const statFrame        = $('stat-frame');
const statSample       = $('stat-sample');
const statTiles        = $('stat-tiles');
const statMem          = $('stat-mem');
const statRemaining    = $('stat-remaining');
const statFrametime    = $('stat-frametime');
const statEngine       = $('stat-engine');

// ── State ─────────────────────────────────────────────────────────────────────
let logLineCount   = 0;          // total de linhas recebidas (para o contador)
let logDOMCount    = 0;          // linhas reais no DOM
let isRendering    = false;
let elapsedTimer   = null;
let elapsedSeconds = 0;
let currentLogPath = null;       // caminho do log atual (retornado pelo main)

// Stats state
let frameStartTime = null;       // timestamp do início do frame atual
let lastFrameNum   = null;

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  const desktop = await window.electronAPI.getDesktop();
  logFile.value = desktop + '\\blender_render.log';

  const cfg = await window.electronAPI.loadConfig();
  if (cfg) applyConfig(cfg);

  updateCommand();
}

// ── Collapsible Sections ──────────────────────────────────────────────────────
document.querySelectorAll('.section-header').forEach(header => {
  header.addEventListener('click', () => {
    header.closest('.section').classList.toggle('collapsed');
  });
});

// ── Render Mode Conditional Fields ────────────────────────────────────────────
renderMode.addEventListener('change', () => {
  const mode = renderMode.value;
  $('field-single').classList.toggle('visible', mode === 'single');
  $('field-range').classList.toggle('visible',  mode === 'range');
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
    updateCommand(); autoSave();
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

// ── Open Log File ─────────────────────────────────────────────────────────────
btnOpenLogFile.addEventListener('click', async () => {
  const target = currentLogPath || logFile.value.trim() || null;
  if (target) await window.electronAPI.openFile(target);
  else showToast('No log file available yet.', true);
});

// ── Copy Command ──────────────────────────────────────────────────────────────
btnCopyCmd.addEventListener('click', () => {
  if (commandPreview.value) {
    navigator.clipboard.writeText(commandPreview.value).then(() => {
      btnCopyCmd.textContent = '✓ Copied!';
      setTimeout(() => { btnCopyCmd.textContent = '📋 Copy Command'; }, 1800);
    });
  }
});

// ── Live update ───────────────────────────────────────────────────────────────
[blenderExe, blendFile, outputPath, logFile, cyclesDevice,
 frameSingle, frameStart, frameEnd, threads].forEach(el => {
  el.addEventListener('input',  () => { updateCommand(); autoSave(); });
  el.addEventListener('change', () => { updateCommand(); autoSave(); });
});
[disableAutoexec, cyclesPrintStats].forEach(el => {
  el.addEventListener('change', () => { updateCommand(); autoSave(); });
});

// ── Build Command ─────────────────────────────────────────────────────────────
function buildCommandParts() {
  const exe   = blenderExe.value.trim();
  const blend = blendFile.value.trim();
  if (!exe || !blend) return null;

  const args = ['-b', blend];
  const out  = outputPath.value.trim();
  if (out) args.push('-o', out);

  const mode = renderMode.value;
  if (mode === 'range') {
    args.push('-s', String(parseInt(frameStart.value) || 1));
    args.push('-e', String(parseInt(frameEnd.value)   || 250));
    args.push('-a');
  } else if (mode === 'single') {
    args.push('-f', String(parseInt(frameSingle.value) || 1));
  } else {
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
  if (!parts) { commandPreview.value = '(fill in Blender Executable and Blend File)'; return; }
  const quotedExe  = parts.exe.includes(' ') ? `"${parts.exe}"` : parts.exe;
  const quotedArgs = parts.args.map(a => a.includes(' ') ? `"${a}"` : a);
  commandPreview.value = [quotedExe, ...quotedArgs].join(' ');
}

// ── Render ────────────────────────────────────────────────────────────────────
btnRender.addEventListener('click', async () => {
  const parts = buildCommandParts();
  if (!parts) { showToast('Please fill in Blender Executable and Blend File.', true); return; }

  clearLog();
  setRendering(true);
  currentLogPath = null;
  footerLogpath.textContent = '';

  const result = await window.electronAPI.startRender({
    command: parts.exe,
    args:    parts.args,
    logFile: logFile.value.trim() || null
  });

  if (result && result.error) {
    setRendering(false);
    setStatus('error');
    appendLog('ERROR: ' + result.error + '\n', 'stderr');
  } else if (result && result.logPath) {
    currentLogPath = result.logPath;
    footerLogpath.textContent = result.logPath;
    footerLogpath.title = result.logPath;
  }
});

btnStop.addEventListener('click', async () => {
  await window.electronAPI.stopRender();
  appendLog('\n[Render stopped by user]\n', 'stdout');
});

// ── IPC Events ────────────────────────────────────────────────────────────────
window.electronAPI.onRenderLog(({ text, stream }) => {
  appendLog(text, stream);
  parseStats(text);
});

window.electronAPI.onRenderDone(({ code, success, logPath }) => {
  setRendering(false);
  if (logPath) { currentLogPath = logPath; footerLogpath.textContent = logPath; footerLogpath.title = logPath; }
  if (success) {
    setStatus('done');
    appendLog('\n[Render completed successfully]\n', 'stdout');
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

// ── Stats Parser ──────────────────────────────────────────────────────────────
// Formato: 03:11.219  render  | Fra: 1253 | Remaining: 00:10.76 | Mem: 3153M | Rendered 37/60 Tiles, Sample 96/96
function parseStats(text) {
  const lines = text.split('\n');
  for (const line of lines) {
    // Engine
    const engineMatch = line.match(/Engine:\s*(.+)/);
    if (engineMatch) {
      statEngine.textContent = engineMatch[1].trim();
    }

    // Fra: principal
    // "Fra: 1253 | Remaining: 00:10.76 | Mem: 3153M | Rendered 37/60 Tiles, Sample 96/96"
    const fraMatch = line.match(/Fra:\s*(\d+)\s*\|\s*Remaining:\s*([^\|]+)\|\s*Mem:\s*([^\|]+)\|\s*Rendered\s*(\d+)\/(\d+)\s*Tiles,\s*Sample\s*(\d+)\/(\d+)/);
    if (fraMatch) {
      const frameNum    = parseInt(fraMatch[1]);
      const remaining   = fraMatch[2].trim();
      const mem         = fraMatch[3].trim();
      const tilesRend   = parseInt(fraMatch[4]);
      const tilesTotal  = parseInt(fraMatch[5]);
      const sampleCurr  = parseInt(fraMatch[6]);
      const sampleTotal = parseInt(fraMatch[7]);

      // Detecta mudança de frame para calcular frame time
      if (lastFrameNum !== null && frameNum !== lastFrameNum) {
        if (frameStartTime !== null) {
          const ft = (Date.now() - frameStartTime) / 1000;
          statFrametime.textContent = ft.toFixed(1) + 's';
        }
        frameStartTime = Date.now();
      }
      if (lastFrameNum === null || frameNum !== lastFrameNum) {
        if (frameStartTime === null) frameStartTime = Date.now();
        lastFrameNum = frameNum;
      }

      statFrame.textContent     = String(frameNum);
      statFrame.classList.add('active');
      statRemaining.textContent = remaining;
      statMem.textContent       = mem;
      statTiles.textContent     = `${tilesRend}/${tilesTotal}`;

      // Sample com barra de progresso implícita no texto
      const samplePct = sampleTotal > 0 ? Math.round((sampleCurr / sampleTotal) * 100) : 0;
      statSample.textContent = `${sampleCurr}/${sampleTotal} (${samplePct}%)`;
      statSample.classList.toggle('active', sampleCurr === sampleTotal);
    }
  }
}

// ── Log Helpers ───────────────────────────────────────────────────────────────
function clearLog() {
  // Remove todos os filhos exceto o log-empty
  while (logArea.firstChild) logArea.removeChild(logArea.firstChild);
  logEmpty.style.display = 'flex';
  logArea.appendChild(logEmpty);
  logLineCount = 0;
  logDOMCount  = 0;
  footerLines.textContent = '0 lines';
  footerElapsed.textContent = '0s';
  elapsedSeconds = 0;
  // Reset stats
  [statFrame, statSample, statTiles, statMem, statRemaining, statFrametime].forEach(el => {
    el.textContent = '—';
    el.classList.remove('active');
  });
  lastFrameNum   = null;
  frameStartTime = null;
}

function appendLog(text, stream) {
  if (logEmpty && logEmpty.parentNode) logEmpty.style.display = 'none';

  const rawLines = text.split('\n');
  const fragment = document.createDocumentFragment();

  rawLines.forEach((line, i) => {
    if (i === rawLines.length - 1 && line === '') return;

    logLineCount++;

    const span = document.createElement('span');
    span.className = 'log-line ' + classifyLine(line, stream);
    span.textContent = line;
    fragment.appendChild(span);
    fragment.appendChild(document.createTextNode('\n'));
    logDOMCount++;
  });

  logArea.appendChild(fragment);

  // Trim DOM para manter no máximo MAX_DISPLAY_LINES linhas
  // Cada par (span + textnode) = 2 nós, mais o logEmpty que não conta
  trimLogDOM();

  footerLines.textContent = logLineCount + ' lines';

  if (autoscrollCheck.checked) logArea.scrollTop = logArea.scrollHeight;
}

function trimLogDOM() {
  if (logDOMCount <= MAX_DISPLAY_LINES) return;
  const excess = logDOMCount - MAX_DISPLAY_LINES;
  let removed = 0;
  while (removed < excess && logArea.childNodes.length > 0) {
    const child = logArea.childNodes[0];
    if (child === logEmpty) break;
    logArea.removeChild(child);
    removed++;
  }
  logDOMCount -= removed;
}

function classifyLine(line, stream) {
  if (stream === 'stderr' || /\berror\b/i.test(line)) return 'log-error';
  if (/Fra:\s*\d+/i.test(line))                       return 'log-frame';
  if (/\bwarning\b/i.test(line))                      return 'log-warning';
  return 'log-normal';
}

// ── Status / State ────────────────────────────────────────────────────────────
function setStatus(state) {
  statusBadge.className = state;
  statusDot.className   = 'status-dot' + (state === 'running' ? ' pulse' : '');

  const labels = { idle: 'Idle', running: 'Rendering...', done: 'Completed', error: 'Error' };
  const colors  = { idle: 'var(--text-muted)', running: 'var(--green)', done: 'var(--accent)', error: 'var(--red)' };

  statusText.textContent        = labels[state]  || 'Idle';
  footerStatus.textContent      = labels[state]  || 'Idle';
  footerStatus.style.color      = colors[state]  || 'var(--text-muted)';
  statusDot.style.color         = colors[state]  || 'var(--text-muted)';
}

function setRendering(active) {
  isRendering       = active;
  btnRender.disabled = active;
  btnStop.disabled  = !active;

  const fields = [blenderExe, blendFile, outputPath, logFile, cyclesDevice, renderMode,
    frameSingle, frameStart, frameEnd, threads, disableAutoexec, cyclesPrintStats,
    btnBrowseExe, btnDetectExe, btnBrowseBlend, btnBrowseOutput, btnBrowseLog];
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
    if (!['done','error'].includes(statusBadge.className)) setStatus('idle');
  }
}

function formatElapsed(s) {
  if (s < 60)  return s + 's';
  const m = Math.floor(s / 60), sec = s % 60;
  if (m < 60)  return `${m}m ${sec}s`;
  return `${Math.floor(m/60)}h ${m%60}m ${sec}s`;
}

// ── Log buttons ───────────────────────────────────────────────────────────────
btnClearLog.addEventListener('click', clearLog);

// ── Config ────────────────────────────────────────────────────────────────────
function getConfig() {
  return {
    blenderExe:       blenderExe.value,
    blendFile:        blendFile.value,
    outputPath:       outputPath.value,
    logFile:          logFile.value,
    cyclesDevice:     cyclesDevice.value,
    renderMode:       renderMode.value,
    frameSingle:      frameSingle.value,
    frameStart:       frameStart.value,
    frameEnd:         frameEnd.value,
    threads:          threads.value,
    disableAutoexec:  disableAutoexec.checked,
    cyclesPrintStats: cyclesPrintStats.checked
  };
}

function applyConfig(cfg) {
  if (cfg.blenderExe      != null) blenderExe.value      = cfg.blenderExe;
  if (cfg.blendFile       != null) blendFile.value        = cfg.blendFile;
  if (cfg.outputPath      != null) outputPath.value       = cfg.outputPath;
  if (cfg.logFile         != null) logFile.value          = cfg.logFile;
  if (cfg.cyclesDevice    != null) cyclesDevice.value     = cfg.cyclesDevice;
  if (cfg.renderMode      != null) {
    renderMode.value = cfg.renderMode;
    $('field-single').classList.toggle('visible', cfg.renderMode === 'single');
    $('field-range').classList.toggle('visible',  cfg.renderMode === 'range');
  }
  if (cfg.frameSingle     != null) frameSingle.value      = cfg.frameSingle;
  if (cfg.frameStart      != null) frameStart.value       = cfg.frameStart;
  if (cfg.frameEnd        != null) frameEnd.value         = cfg.frameEnd;
  if (cfg.threads         != null) threads.value          = cfg.threads;
  if (cfg.disableAutoexec != null) disableAutoexec.checked  = cfg.disableAutoexec;
  if (cfg.cyclesPrintStats!= null) cyclesPrintStats.checked = cfg.cyclesPrintStats;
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
  if (cfg) { applyConfig(cfg); showToast('Configuration loaded.'); }
  else showToast('No saved configuration found.', true);
});

// ── Toast ─────────────────────────────────────────────────────────────────────
let toastTimer = null;
function showToast(msg, isError = false) {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.style.cssText = `position:fixed;bottom:60px;right:20px;padding:7px 14px;
      border-radius:3px;font-size:12px;font-family:var(--font);z-index:9999;
      pointer-events:none;transition:opacity 0.3s;`;
    document.body.appendChild(toast);
  }
  toast.textContent     = msg;
  toast.style.background = isError ? '#3A1A1A' : '#1A2E1A';
  toast.style.border     = `1px solid ${isError ? '#C23B3B' : '#3DB35A'}`;
  toast.style.color      = isError ? '#FF7070' : '#7EE89E';
  toast.style.opacity    = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.style.opacity = '0'; }, 2500);
}

// ── Start ─────────────────────────────────────────────────────────────────────
init();
