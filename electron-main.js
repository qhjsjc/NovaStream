const { app, BrowserWindow, desktopCapturer, dialog, ipcMain, screen, Tray, Menu, nativeImage } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { autoUpdater } = require('electron-updater');

let mainWindow;
let tray;
let isQuitting = false;
let localServer;
let mouseWorker = null;

function startMouseWorker() {
  if (process.platform !== 'win32' || mouseWorker) return;
  const script = String.raw`Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NovaMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, int data, UIntPtr extra);
}
'@
while ($null -ne ($line = [Console]::ReadLine())) {
  try {
    $v = $line | ConvertFrom-Json
    switch ($v.action) {
      'move' { [NovaMouse]::SetCursorPos([int]($v.x * ($v.width - 1)), [int]($v.y * ($v.height - 1))) | Out-Null }
      'left-click' { [NovaMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); [NovaMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero) }
      'right-click' { [NovaMouse]::mouse_event(0x0008,0,0,0,[UIntPtr]::Zero); [NovaMouse]::mouse_event(0x0010,0,0,0,[UIntPtr]::Zero) }
      'scroll' { if ($v.delta -ne 0) { [NovaMouse]::mouse_event(0x0800,0,0,[int]$v.delta,[UIntPtr]::Zero) } }
      'text' { if ($v.text) { $safe = [string]$v.text; $safe = $safe.Replace('{','{{}').Replace('}','{}}').Replace('+','{+}').Replace('^','{^}').Replace('%','{%}').Replace('~','{~}').Replace('(','{(}').Replace(')','{)}').Replace('[','{[}').Replace(']','{]}'); [System.Windows.Forms.SendKeys]::SendWait($safe) } }
    }
  } catch { }
}`;
  mouseWorker = spawn('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',script], { windowsHide: true, stdio: ['pipe','ignore','ignore'] });
  mouseWorker.on('exit', () => { mouseWorker = null; });
}

ipcMain.on('novastream:text-input', (_event, value) => {
  if (!mouseWorker || typeof value !== 'string') return;
  const command = { action: 'text', text: value.slice(0, 2000) };
  if (mouseWorker.stdin.writable) mouseWorker.stdin.write(JSON.stringify(command) + '\n');
});

ipcMain.on('novastream:mouse-input', (_event, input) => {
  if (!mouseWorker || !input || typeof input !== 'object') return;
  const display = screen.getPrimaryDisplay();
  const b = display.bounds;
  const action = ['move','left-click','right-click','scroll'].includes(input.action) ? input.action : null;
  if (!action) return;
  const command = {
    action,
    x: Math.max(0, Math.min(1, Number(input.x) || 0)),
    y: Math.max(0, Math.min(1, Number(input.y) || 0)),
    width: b.width,
    height: b.height,
    delta: Math.max(-1200, Math.min(1200, Number(input.delta) || 0))
  };
  if (mouseWorker.stdin.writable) mouseWorker.stdin.write(JSON.stringify(command) + '\n');
});

// Prevent multiple NovaStream processes from competing for TCP port 38472.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

ipcMain.handle('novastream:get-primary-screen', async () => {
  const display = screen.getPrimaryDisplay();
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 1, height: 1 }
  });
  const source = sources.find(item => item.display_id === String(display.id)) || sources[0];
  if (!source) throw new Error('기본 모니터 화면을 찾을 수 없습니다.');
  return {
    id: source.id,
    width: display.size.width,
    height: display.size.height
  };
});

ipcMain.handle('novastream:get-screen-list', async () => {
  return screen.getAllDisplays().map((display, index) => ({
    id: String(display.id),
    label: display.label || ('디스플레이 ' + (index + 1)),
    width: display.size.width,
    height: display.size.height,
    isPrimary: display.id === screen.getPrimaryDisplay().id
  }));
});

ipcMain.handle('novastream:get-screen-source', async (_event, requestedId) => {
  const displays = screen.getAllDisplays();
  const display = requestedId && requestedId !== 'primary'
    ? displays.find(item => String(item.id) === String(requestedId))
    : screen.getPrimaryDisplay();
  const selected = display || screen.getPrimaryDisplay();
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 1, height: 1 }
  });
  const source = sources.find(item => item.display_id === String(selected.id));
  if (!source) throw new Error('선택한 디스플레이 화면을 찾을 수 없습니다.');
  return { id: source.id, width: selected.size.width, height: selected.size.height, displayId: String(selected.id) };
});

function createWindow(port, showWindow = false) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (showWindow) { mainWindow.show(); mainWindow.focus(); }
    return mainWindow;
  }

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 820,
    minHeight: 620,
    title: 'NovaStream',
    backgroundColor: '#0b1020',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  mainWindow.once('ready-to-show', () => {
    if (showWindow && mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) { event.preventDefault(); mainWindow.hide(); }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  return mainWindow;
}

function setupAutoUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', () => {
    dialog.showMessageBox({
      type: 'info',
      title: 'NovaStream 업데이트',
      message: '새 업데이트를 다운로드하고 있습니다.',
      detail: '다운로드가 끝나면 앱을 종료할 때 자동으로 설치됩니다.',
      buttons: ['확인']
    });
  });
  autoUpdater.on('update-downloaded', async () => {
    const result = await dialog.showMessageBox({
      type: 'info',
      title: 'NovaStream 업데이트 준비 완료',
      message: '새 버전이 다운로드되었습니다.',
      detail: '지금 재시작하여 업데이트를 설치할까요?',
      buttons: ['지금 재시작', '나중에'],
      defaultId: 0
    });
    if (result.response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.on('error', (error) => console.error('NovaStream updater:', error));
  autoUpdater.checkForUpdates().catch(error => console.error('Update check failed:', error));
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  app.setAppUserModelId('com.novastream.desktop');
  startMouseWorker();
  try {
    const { startServer } = require('./server/src/index.js');
    localServer = await startServer(38472, '0.0.0.0');
    const port = localServer.address().port;
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });

    const traySvg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect x="1" y="1" width="30" height="30" rx="8" fill="#4388f5"/><path d="M10 8h12v3H13v4h8v3h-8v6h-3z" fill="white"/></svg>';
    tray = new Tray(nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(traySvg).toString('base64')));
    tray.setToolTip('NovaStream - 백그라운드 연결 대기 중');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'NovaStream 설정 열기', click: () => createWindow(port, true) },
      { label: '서버 상태 확인', click: async () => {
        try {
          const response = await fetch('http://127.0.0.1:38472/health');
          const data = await response.json();
          dialog.showMessageBox({
            type: 'info',
            title: 'NovaStream',
            message: data.ok ? 'PC 서버가 실행 중이며 모바일 연결을 기다리고 있습니다.' : '서버 응답을 확인할 수 없습니다.'
          });
        } catch { dialog.showErrorBox('NovaStream', 'PC 서버에 연결할 수 없습니다.'); }
      }},
      { type: 'separator' },
      { label: '종료', click: () => { isQuitting = true; app.quit(); }}
    ]));
    tray.on('double-click', () => createWindow(port, true));

    // Hidden renderer keeps the signaling client and automatic desktop capture alive.
    createWindow(port, false);
    setupAutoUpdates();
  } catch (error) {
    dialog.showErrorBox('NovaStream 실행 오류', error.message);
    app.quit();
  }
});

app.on('window-all-closed', () => {});
app.on('before-quit', () => {
  isQuitting = true;
  if (localServer?.listening) localServer.close();
});

app.on('activate', () => {
  if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
});
