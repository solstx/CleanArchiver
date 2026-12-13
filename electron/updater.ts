import { app, shell } from 'electron';
import { autoUpdater } from 'electron-updater';

export type UpdateStatusType =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'not-available'
  | 'error';

export interface UpdateState {
  status: UpdateStatusType;
  version?: string;
  percent?: number;
  message?: string;
  releaseUrl: string;
}

const DEFAULT_RELEASES_URL = 'https://github.com/CleanArchiver/CleanArchiver/releases';

export class AppUpdater {
  private onStateChange: (state: UpdateState) => void;
  private state: UpdateState = {
    status: 'idle',
    releaseUrl: DEFAULT_RELEASES_URL,
  };

  constructor(onStateChange: (state: UpdateState) => void) {
    this.onStateChange = onStateChange;
    this.setupListeners();
  }

  private emit(patch: Partial<UpdateState>) {
    this.state = { ...this.state, ...patch };
    this.onStateChange(this.state);
  }

  private setupListeners() {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      this.emit({ status: 'checking', message: '正在检查更新...' });
    });

    autoUpdater.on('update-available', (info) => {
      this.emit({
        status: 'available',
        version: info.version,
        percent: 0,
        message: `发现新版本 v${info.version}`,
      });
    });

    autoUpdater.on('update-not-available', () => {
      this.emit({
        status: 'not-available',
        message: `当前已是最新版本（v${app.getVersion()}）`,
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      this.emit({
        status: 'downloading',
        percent: Math.round(progress.percent),
        message: `正在下载更新 ${Math.round(progress.percent)}%`,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.emit({
        status: 'downloaded',
        version: info.version,
        percent: 100,
        message: `v${info.version} 已下载完成，重启即可安装`,
      });
    });

    autoUpdater.on('error', (err) => {
      this.emit({
        status: 'error',
        message: err?.message || '检查更新失败，可前往 GitHub Releases 手动下载',
      });
    });
  }

  async checkForUpdates(silent = false): Promise<UpdateState> {
    if (!app.isPackaged) {
      if (!silent) {
        this.emit({
          status: 'not-available',
          message: `当前为开发模式（v${app.getVersion()}），打包后可自动检查更新`,
        });
      }
      return this.state;
    }

    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      if (!silent) {
        this.emit({
          status: 'error',
          message: err instanceof Error ? err.message : '检查更新失败',
        });
      }
    }
    return this.state;
  }

  async downloadUpdate(): Promise<void> {
    if (!app.isPackaged) return;
    try {
      this.emit({ status: 'downloading', percent: 0, message: '准备下载更新...' });
      await autoUpdater.downloadUpdate();
    } catch (err) {
      this.emit({
        status: 'error',
        message: err instanceof Error ? err.message : '下载更新失败，请前往 Releases 手动下载',
      });
    }
  }

  quitAndInstall(): void {
    if (!app.isPackaged) return;
    autoUpdater.quitAndInstall();
  }

  openReleasesPage(): void {
    void shell.openExternal(this.state.releaseUrl);
  }
}
