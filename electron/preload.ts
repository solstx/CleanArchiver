import { contextBridge, ipcRenderer } from 'electron';
import type { BrowserState, ViewBounds } from './browserView';
import type { CleanTheme, ExportResult, PageSnapshot } from './cleanMode';
import type {
  CropRect,
  PagedCaptureConfig,
  PagedProgress,
  PickedNextTarget,
} from './pagedMode';
import type { ScrollCaptureConfig, ScrollProgress } from './scrollMode';
import type { UpdateState } from './updater';

const electronAPI = {
  setBrowserBounds: (bounds: ViewBounds) => {
    ipcRenderer.send('browser:set-bounds', bounds);
  },
  setBrowserVisible: (visible: boolean) => {
    ipcRenderer.send('browser:set-visible', visible);
  },
  navigate: (url: string) => {
    ipcRenderer.send('browser:navigate', url);
  },
  goBack: () => {
    ipcRenderer.send('browser:go-back');
  },
  goForward: () => {
    ipcRenderer.send('browser:go-forward');
  },
  reload: () => {
    ipcRenderer.send('browser:reload');
  },
  stop: () => {
    ipcRenderer.send('browser:stop');
  },
  onBrowserStateChange: (callback: (state: BrowserState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: BrowserState) => {
      callback(state);
    };
    ipcRenderer.on('browser:state-changed', listener);
    return () => {
      ipcRenderer.removeListener('browser:state-changed', listener);
    };
  },
  getPageSnapshot: (): Promise<PageSnapshot> =>
    ipcRenderer.invoke('clean:get-snapshot'),
  injectCleanHtml: (
    title: string,
    cleanBodyHtml: string,
    options?: { theme?: CleanTheme; sourceUrl?: string },
  ): Promise<void> =>
    ipcRenderer.invoke('clean:inject-html', {
      title,
      cleanBodyHtml,
      theme: options?.theme,
      sourceUrl: options?.sourceUrl,
    }),
  toggleEraser: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('clean:toggle-eraser', enabled),
  exportPdf: (defaultTitle: string): Promise<ExportResult> =>
    ipcRenderer.invoke('clean:export-pdf', defaultTitle),
  exportOfflineHtml: (defaultTitle: string): Promise<ExportResult> =>
    ipcRenderer.invoke('clean:export-html', defaultTitle),
  saveMarkdown: (defaultTitle: string, markdown: string): Promise<ExportResult> =>
    ipcRenderer.invoke('clean:save-markdown', { defaultTitle, markdown }),

  // 模式二：横向自动翻页转 PDF
  togglePagedCropOverlay: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('paged:toggle-crop', enabled),
  pickPagedSelector: (): Promise<void> =>
    ipcRenderer.invoke('paged:pick-selector'),
  startPagedCapture: (config: PagedCaptureConfig): Promise<void> =>
    ipcRenderer.invoke('paged:start', config),
  pausePagedCapture: (): Promise<void> =>
    ipcRenderer.invoke('paged:pause'),
  resumePagedCapture: (): Promise<void> =>
    ipcRenderer.invoke('paged:resume'),
  stopAndExportPagedPdf: (defaultTitle: string): Promise<ExportResult> =>
    ipcRenderer.invoke('paged:stop-export', defaultTitle),
  cancelPagedCapture: (): Promise<void> =>
    ipcRenderer.invoke('paged:cancel'),
  onPagedProgress: (callback: (progress: PagedProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: PagedProgress) => {
      callback(progress);
    };
    ipcRenderer.on('paged:progress', listener);
    return () => {
      ipcRenderer.removeListener('paged:progress', listener);
    };
  },
  onPagedCropSelected: (callback: (rect: CropRect) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, rect: CropRect) => {
      callback(rect);
    };
    ipcRenderer.on('paged:crop-selected', listener);
    return () => {
      ipcRenderer.removeListener('paged:crop-selected', listener);
    };
  },
  onPagedSelectorPicked: (callback: (target: PickedNextTarget) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, target: PickedNextTarget) => {
      callback(target);
    };
    ipcRenderer.on('paged:selector-picked', listener);
    return () => {
      ipcRenderer.removeListener('paged:selector-picked', listener);
    };
  },

  // 模式三：纵向长截屏
  startScrollCapture: (
    defaultTitle: string,
    config: ScrollCaptureConfig,
  ): Promise<ExportResult> =>
    ipcRenderer.invoke('scroll:start', { defaultTitle, config }),
  cancelScrollCapture: (): Promise<void> =>
    ipcRenderer.invoke('scroll:cancel'),
  onScrollProgress: (callback: (progress: ScrollProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: ScrollProgress) => {
      callback(progress);
    };
    ipcRenderer.on('scroll:progress', listener);
    return () => {
      ipcRenderer.removeListener('scroll:progress', listener);
    };
  },

  // 自动更新
  checkForUpdates: (): Promise<UpdateState | null> =>
    ipcRenderer.invoke('updater:check'),
  downloadUpdate: (): Promise<void> =>
    ipcRenderer.invoke('updater:download'),
  quitAndInstallUpdate: (): void => {
    ipcRenderer.send('updater:install');
  },
  openReleasesPage: (): void => {
    ipcRenderer.send('updater:open-releases');
  },
  onUpdateStateChange: (callback: (state: UpdateState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: UpdateState) => {
      callback(state);
    };
    ipcRenderer.on('updater:state-changed', listener);
    return () => {
      ipcRenderer.removeListener('updater:state-changed', listener);
    };
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

export type ElectronAPI = typeof electronAPI;
