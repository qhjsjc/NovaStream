const { app, BrowserWindow, desktopCapturer, dialog, session, Tray, Menu, nativeImage } = require('electron');
const { autoUpdater } = require('electron-updater');

let mainWindow;
let tray;
let isQuitting = false;
let localServer;
let tray;
let isQuitting = false;
let localServer;

async function chooseCaptureSource() {
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 }
  });
  if (!sources.length) return null;

  const labels = sources.map((source, index) => `${index + 1}. ${source.name}`);
  labels.push('취소');

  const result = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    title: 'NovaStream 화면 선택',
    message: '휴대폰으로 전송할 화면 또는 창을 선택하세요.',
    detail: '선택한 화면의 내용이 연결된 휴대폰에 표시됩니다.',
    buttons: labels,
    cancelId: labels.length - 1,
    defaultId: 0,
    noLink: true
  });

  if (result.response === labels.length - 1) return null;
  return sources[result.response];
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 820,
    minHeight: 620,
    title: 'NovaStream',
    backgroundColor: '#0b1020',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const source = await chooseCaptureSource();
      callback(source ? { video: source } : {});
    } catch {
      callback({});
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) { event.preventDefault(); mainWindow.hide(); }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

function setupAutoUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', () => {
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'NovaStream 업데이트',
      message: '새 업데이트를 다운로드하고 있습니다.',
      detail: '다운로드가 끝나면 앱을 종료할 때 자동으로 설치됩니다.',
      buttons: ['확인']
    });
  });
  autoUpdater.on('update-downloaded', async () => {
    const result = await dialog.showMessageBox(mainWindow, {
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
  app.setAppUserModelId('com.novastream.desktop');
  try {
    const { startServer } = require('./server/src/index.js');
    localServer = await startServer(38472, '0.0.0.0');
    const port = localServer.address().port;
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });

    const traySvg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect x="1" y="1" width="30" height="30" rx="8" fill="#4388f5"/><path d="M10 8h12v3H13v4h8v3h-8v6h-3z" fill="white"/></svg>';
    tray = new Tray(nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(traySvg).toString('base64')));
    tray.setToolTip('NovaStream - PC 서버 실행 중');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'NovaStream 열기', click: () => {
        if (!mainWindow) createWindow(port);
        else { mainWindow.show(); mainWindow.focus(); }
      }},
      { label: '서버 상태 확인', click: async () => {
        try {
          const response = await fetch('http://127.0.0.1:38472/health');
          const data = await response.json();
          dialog.showMessageBox({ type: 'info', title: 'NovaStream', message: data.ok ? 'PC 서버가 실행 중입니다.' : '서버 응답을 확인할 수 없습니다.' });
        } catch { dialog.showErrorBox('NovaStream', 'PC 서버에 연결할 수 없습니다.'); }
      }},
      { type: 'separator' },
      { label: '종료', click: () => { isQuitting = true; app.quit(); }}
    ]));
    tray.on('double-click', () => {
      if (!mainWindow) createWindow(port);
      else { mainWindow.show(); mainWindow.focus(); }
    });
    createWindow(port);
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
