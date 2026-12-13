import { BaseWindow, WebContentsView } from 'electron';

export interface ViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserState {
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
}

export class BrowserViewManager {
  private view: WebContentsView;
  private onStateChange: (state: BrowserState) => void;

  constructor(
    parentWindow: BaseWindow,
    initialUrl: string,
    onStateChange: (state: BrowserState) => void,
  ) {
    this.onStateChange = onStateChange;

    this.view = new WebContentsView({
      webPreferences: {
        partition: 'persist:main',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    parentWindow.contentView.addChildView(this.view);
    this.view.setVisible(false);
    this.bindEvents();
    if (initialUrl) {
      this.view.setVisible(true);
      this.navigate(initialUrl);
    }
  }

  private bindEvents() {
    const wc = this.view.webContents;

    const emitState = () => {
      if (wc.isDestroyed()) return;
      this.onStateChange({
        url: wc.getURL(),
        title: wc.getTitle(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        isLoading: wc.isLoading(),
      });
    };

    wc.on('did-start-loading', emitState);
    wc.on('did-stop-loading', emitState);
    wc.on('did-navigate', emitState);
    wc.on('did-navigate-in-page', emitState);
    wc.on('page-title-updated', emitState);

    wc.setWindowOpenHandler(({ url }) => {
      if (url) {
        wc.loadURL(url);
      }
      return { action: 'deny' };
    });
  }

  setVisible(visible: boolean) {
    this.view.setVisible(visible);
  }

  setBounds(bounds: ViewBounds) {
    this.view.setBounds({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height)),
    });
  }

  navigate(rawUrl: string) {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    const targetUrl = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    this.view.webContents.loadURL(targetUrl);
  }

  goBack() {
    if (this.view.webContents.navigationHistory.canGoBack()) {
      this.view.webContents.navigationHistory.goBack();
    }
  }

  goForward() {
    if (this.view.webContents.navigationHistory.canGoForward()) {
      this.view.webContents.navigationHistory.goForward();
    }
  }

  reload() {
    this.view.webContents.reload();
  }

  stop() {
    this.view.webContents.stop();
  }

  getWebContents() {
    return this.view.webContents;
  }
}
