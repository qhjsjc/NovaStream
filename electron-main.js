const { app, BrowserWindow, desktopCapturer, dialog, session } = require('electron');
const http = require('node:http');

let mainWindow;

function waitForServer() {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const check = () => {
      const req = http.get('http://127.0.0.1:8080/health', (res) => {
        res.resume();
        if (res.statusCode === 200) resolve();
        else retry();
      });
      req.on('error', retry);
      req.setTimeout(700, () => req.destroy());
      function retry() {
        if (Date.now() - startedAt > 15000) reject(new Error('NovaStream local server did not start.'));
        else setTimeout(check, 250);
      }
    };
    check();
  });
}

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

function createWindow() {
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

  mainWindow.loadURL('http://127.0.0.1:8080/');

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

app.whenReady().then(async () => {
  app.setAppUserModelId('com.novastream.desktop');
  try {
    require('./server/src/index.js');
    await waitForServer();
    createWindow();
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
