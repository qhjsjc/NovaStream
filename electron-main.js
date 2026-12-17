const { app, BrowserWindow, desktopCapturer, dialog, session, Tray, Menu, nativeImage } = require('electron');
const { autoUpdater } = require('electron-updater');

let mainWindow;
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

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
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
    const localServer = await startServer(38472, '0.0.0.0');
    const port = localServer.address().port;
    createWindow(port);
    setupAutoUpdates();
  } catch (error) {
    dialog.showErrorBox('NovaStream 실행 오류', error.message);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && mainWindow) createWindow();
});
