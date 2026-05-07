# Render Utils — Made by PAN (パン)

Blender render controller desktop app for Windows.  
Built with Electron 33 + Node.js 20 + pure HTML/CSS/JS.

## Requirements

- Node.js >= 20.19.0 — https://nodejs.org
- npm (included with Node.js)

## Install & Run

```bash
npm install
npm start
```

## Build (Windows installer)

```bash
npm run build
```

## Features

- Blender executable auto-detection
- Full command builder (Animation / Single Frame / Frame Range)
- Cycles device selection (CPU, CUDA, OPTIX, HIP, METAL, ONEAPI)
- Live log output with color-coded lines
- Config auto-saved to `config.json`
- Desktop notification on render complete/error
- Blender-like dark mode UI

## Project Structure

```
render-utils/
├── main.js          ← Electron main process
├── preload.js       ← contextBridge (secure IPC bridge)
├── renderer/
│   ├── index.html   ← App UI
│   ├── style.css    ← Blender dark theme
│   └── renderer.js  ← UI logic
├── package.json
└── config.json      ← Generated at runtime (not in repo)
```
