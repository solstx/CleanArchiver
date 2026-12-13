import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserViewManager, ViewBounds } from './browserView';
import {
  exportOfflineHtml,
  exportPdf,
  getPageSnapshot,
  injectCleanHtml,
  saveMarkdownFile,
  toggleEraser,
} from './cleanMode';
import {
  CropRect,
  PagedCaptureConfig,
  PickedNextTarget,
  pickNextPageElement,
  toggleCropOverlay,
  VisualPagedCaptureStrategy,
} from './pagedMode';
import { ScrollCaptureConfig, ScrollCaptureManager } from './scrollMode';
import { AppUpdater } from './updater';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];

let mainWindow: BrowserWindow | null = null;
let browserManager: BrowserViewManager | null = null;
let pagedStrategy: VisualPagedCaptureStrategy | null = null;
let scrollManager: ScrollCaptureManager | null = null;
let appUpdater: AppUpdater | null = null;

async function cleanupActiveTasks() {
  if (pagedStrategy) {
    await pagedStrategy.cancel().catch(() => {});
  }
  if (scrollManager) {
    await scrollManager.cancel().catch(() => {});
  }
  if (browserManager) {
    const wc = browserManager.getWebContents();
    if (!wc.isDestroyed() && wc.debugger.isAttached()) {
      wc.debugger.detach();
    }
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 680,
    title: 'CleanArchiver',
    backgroundColor: '#F5F5F7',
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  browserManager = new BrowserViewManager(
    mainWindow,
    '',
    (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('browser:state-changed', state);
      }
    },
  );

  appUpdater = new AppUpdater((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:state-changed', state);
    }
  });
  setTimeout(() => {
    void appUpdater?.checkForUpdates(true);
  }, 3000);

  mainWindow.on('closed', () => {
    void cleanupActiveTasks();
    mainWindow = null;
    browserManager = null;
  });
}

function registerIpcHandlers() {
  ipcMain.on('browser:set-bounds', (_event, bounds: ViewBounds) => {
    browserManager?.setBounds(bounds);
  });

  ipcMain.on('browser:set-visible', (_event, visible: boolean) => {
    browserManager?.setVisible(visible);
  });

  ipcMain.on('browser:navigate', (_event, url: string) => {
    browserManager?.setVisible(true);
    browserManager?.navigate(url);
  });

  ipcMain.on('browser:go-back', () => {
    browserManager?.goBack();
  });

  ipcMain.on('browser:go-forward', () => {
    browserManager?.goForward();
  });

  ipcMain.on('browser:reload', () => {
    browserManager?.reload();
  });

  ipcMain.on('browser:stop', () => {
    browserManager?.stop();
  });

  ipcMain.handle('clean:get-snapshot', async () => {
    if (!browserManager) throw new Error('浏览器未就绪');
    return getPageSnapshot(browserManager.getWebContents());
  });

  ipcMain.handle(
    'clean:inject-html',
    async (
      _event,
      payload: {
        title: string;
        cleanBodyHtml: string;
        theme?: 'light' | 'warm' | 'dark';
        sourceUrl?: string;
      },
    ) => {
      if (!browserManager) throw new Error('浏览器未就绪');
      await injectCleanHtml(
        browserManager.getWebContents(),
        payload.title,
        payload.cleanBodyHtml,
        { theme: payload.theme, sourceUrl: payload.sourceUrl },
      );
    },
  );

  ipcMain.handle('clean:toggle-eraser', async (_event, enabled: boolean) => {
    if (!browserManager) throw new Error('浏览器未就绪');
    await toggleEraser(browserManager.getWebContents(), enabled);
  });

  ipcMain.handle('clean:export-pdf', async (_event, defaultTitle: string) => {
    if (!browserManager || !mainWindow) throw new Error('窗口未就绪');
    return exportPdf(browserManager.getWebContents(), mainWindow, defaultTitle);
  });

  ipcMain.handle('clean:export-html', async (_event, defaultTitle: string) => {
    if (!browserManager || !mainWindow) throw new Error('窗口未就绪');
    return exportOfflineHtml(browserManager.getWebContents(), mainWindow, defaultTitle);
  });

  ipcMain.handle(
    'clean:save-markdown',
    async (_event, payload: { defaultTitle: string; markdown: string }) => {
      if (!mainWindow) throw new Error('窗口未就绪');
      return saveMarkdownFile(mainWindow, payload.defaultTitle, payload.markdown);
    },
  );

  // 模式二：横向自动翻页转 PDF
  const getPagedStrategy = () => {
    if (!pagedStrategy) {
      pagedStrategy = new VisualPagedCaptureStrategy((progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('paged:progress', progress);
        }
      });
    }
    return pagedStrategy;
  };

  ipcMain.handle('paged:toggle-crop', async (_event, enabled: boolean) => {
    if (!browserManager) throw new Error('浏览器未就绪');
    await toggleCropOverlay(browserManager.getWebContents(), enabled, (rect: CropRect) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('paged:crop-selected', rect);
      }
    });
  });

  ipcMain.handle('paged:pick-selector', async () => {
    if (!browserManager) throw new Error('浏览器未就绪');
    await pickNextPageElement(browserManager.getWebContents(), (target: PickedNextTarget) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('paged:selector-picked', target);
      }
    });
  });

  ipcMain.handle('paged:start', async (_event, config: PagedCaptureConfig) => {
    if (!browserManager) throw new Error('浏览器未就绪');
    const strategy = getPagedStrategy();
    // 异步启动循环，立即返回以便前端响应暂停/停止
    void strategy.start(browserManager.getWebContents(), config);
  });

  ipcMain.handle('paged:pause', () => {
    getPagedStrategy().pause();
  });

  ipcMain.handle('paged:resume', () => {
    getPagedStrategy().resume();
  });

  ipcMain.handle('paged:stop-export', async (_event, defaultTitle: string) => {
    if (!mainWindow) throw new Error('窗口未就绪');
    return getPagedStrategy().stopAndExport(mainWindow, defaultTitle);
  });

  ipcMain.handle('paged:cancel', async () => {
    await getPagedStrategy().cancel();
  });

  // 模式三：纵向长截屏
  const getScrollManager = () => {
    if (!scrollManager) {
      scrollManager = new ScrollCaptureManager((progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('scroll:progress', progress);
        }
      });
    }
    return scrollManager;
  };

  ipcMain.handle(
    'scroll:start',
    async (
      _event,
      payload: { defaultTitle: string; config: ScrollCaptureConfig },
    ) => {
      if (!browserManager || !mainWindow) throw new Error('窗口未就绪');
      return getScrollManager().startAndExport(
        browserManager.getWebContents(),
        mainWindow,
        payload.defaultTitle,
        payload.config,
      );
    },
  );

  ipcMain.handle('scroll:cancel', async () => {
    await getScrollManager().cancel();
  });

  // 自动更新
  ipcMain.handle('updater:check', async () => {
    if (!appUpdater) return null;
    return appUpdater.checkForUpdates(false);
  });

  ipcMain.handle('updater:download', async () => {
    await appUpdater?.downloadUpdate();
  });

  ipcMain.on('updater:install', () => {
    appUpdater?.quitAndInstall();
  });

  ipcMain.on('updater:open-releases', () => {
    appUpdater?.openReleasesPage();
  });
}

app.on('before-quit', () => {
  void cleanupActiveTasks();
});

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
