import { BrowserWindow, dialog, WebContents } from 'electron';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { PDFDocument } from 'pdf-lib';

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type FlipMethod = 'key' | 'selector';
export type FlipKey = 'Right' | 'Left' | 'Space' | 'PageDown';

export interface PickedNextTarget {
  selector: string;
  x: number;
  y: number;
}

export interface PagedCaptureConfig {
  cropRect?: CropRect | null;
  flipMethod: FlipMethod;
  flipKey: FlipKey;
  flipSelector: string;
  flipPoint?: { x: number; y: number } | null;
  delayMs: number;
  maxPages: number;
  diffThreshold?: number;
}

export type PagedStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'exporting'
  | 'completed'
  | 'canceled'
  | 'error';

export interface PagedProgress {
  status: PagedStatus;
  pageCount: number;
  unchangedCount: number;
  message: string;
  filePath?: string;
}

/**
 * 抓取策略接口预留（Strategy Pattern）：
 * Phase 3 实现默认视觉流式截屏策略；未来可扩展 DOM / EPUB 文本流提取策略。
 */
export interface PageCaptureStrategy {
  readonly id: string;
  start(wc: WebContents, config: PagedCaptureConfig): Promise<void>;
  pause(): void;
  resume(): void;
  stopAndExport(parentWindow: BrowserWindow, defaultTitle: string): Promise<{ canceled?: boolean; filePath?: string }>;
  cancel(): Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]+/g, '_').trim();
  return cleaned.slice(0, 80) || 'paged-archive';
}

export async function toggleCropOverlay(
  wc: WebContents,
  enabled: boolean,
  onSelected: (rect: CropRect) => void,
): Promise<void> {
  await wc.executeJavaScript(`(() => {
    const KEY = '__cleanArchiverCropOverlay';
    if (window[KEY] && window[KEY].cleanup) {
      window[KEY].cleanup();
      delete window[KEY];
    }
    if (!${enabled ? 'true' : 'false'}) return;

    const overlay = document.createElement('div');
    overlay.style.cssText = [
      'position: fixed',
      'inset: 0',
      'z-index: 2147483647',
      'background: rgba(2, 6, 23, 0.45)',
      'cursor: crosshair',
      'user-select: none',
    ].join(';');

    const tip = document.createElement('div');
    tip.textContent = '拖拽框选需要截取的正文区域，松开鼠标完成选择';
    tip.style.cssText = [
      'position: fixed',
      'top: 14px',
      'left: 50%',
      'transform: translateX(-50%)',
      'background: rgba(15, 23, 42, 0.92)',
      'color: #f8fafc',
      'padding: 6px 14px',
      'border-radius: 999px',
      'font-size: 12px',
      'font-family: -apple-system, BlinkMacSystemFont, sans-serif',
      'pointer-events: none',
      'border: 1px solid rgba(56, 189, 248, 0.5)',
    ].join(';');

    const box = document.createElement('div');
    box.style.cssText = [
      'position: fixed',
      'border: 2px solid #38bdf8',
      'background: rgba(56, 189, 248, 0.14)',
      'pointer-events: none',
      'display: none',
    ].join(';');

    overlay.appendChild(tip);
    overlay.appendChild(box);
    document.documentElement.appendChild(overlay);

    let startX = 0;
    let startY = 0;
    let dragging = false;

    const onMouseDown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      box.style.display = 'block';
      box.style.left = startX + 'px';
      box.style.top = startY + 'px';
      box.style.width = '0px';
      box.style.height = '0px';
    };

    const onMouseMove = (e) => {
      if (!dragging) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      box.style.left = x + 'px';
      box.style.top = y + 'px';
      box.style.width = w + 'px';
      box.style.height = h + 'px';
    };

    const cleanup = () => {
      overlay.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      overlay.remove();
    };

    const onMouseUp = (e) => {
      if (!dragging) return;
      dragging = false;
      const x = Math.round(Math.min(startX, e.clientX));
      const y = Math.round(Math.min(startY, e.clientY));
      const width = Math.round(Math.abs(e.clientX - startX));
      const height = Math.round(Math.abs(e.clientY - startY));
      cleanup();
      delete window[KEY];
      if (width >= 20 && height >= 20) {
        window.__cleanArchiverLastCrop = { x, y, width, height };
      }
    };

    overlay.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', onMouseUp, true);

    window[KEY] = { cleanup };
  })()`);

  if (!enabled) return;

  // 轮询等待用户在页面内完成拖拽框选（最多 60 秒）
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (wc.isDestroyed()) return;
    const result = await wc.executeJavaScript(`(() => {
      if (window.__cleanArchiverLastCrop) {
        const r = window.__cleanArchiverLastCrop;
        delete window.__cleanArchiverLastCrop;
        return r;
      }
      if (!window.__cleanArchiverCropOverlay) {
        return 'closed';
      }
      return null;
    })()`);
    if (result === 'closed') return;
    if (result && typeof result === 'object') {
      onSelected({
        x: Math.round(result.x),
        y: Math.round(result.y),
        width: Math.round(result.width),
        height: Math.round(result.height),
      });
      return;
    }
    await sleep(150);
  }
}

export async function pickNextPageElement(
  wc: WebContents,
  onPicked: (target: PickedNextTarget) => void,
): Promise<void> {
  await wc.executeJavaScript(`(() => {
    const KEY = '__cleanArchiverPicker';
    if (window[KEY] && window[KEY].cleanup) {
      window[KEY].cleanup();
      delete window[KEY];
    }

    const overlay = document.createElement('div');
    overlay.style.cssText = [
      'position: fixed',
      'inset: 0',
      'z-index: 2147483647',
      'cursor: crosshair',
      'background: rgba(14, 165, 233, 0.08)',
      'user-select: none',
    ].join(';');

    const tip = document.createElement('div');
    tip.textContent = '请点击下一页按钮，按 Esc 取消';
    tip.style.cssText = [
      'position: fixed',
      'top: 14px',
      'left: 50%',
      'transform: translateX(-50%)',
      'background: rgba(15, 23, 42, 0.92)',
      'color: #f8fafc',
      'padding: 6px 14px',
      'border-radius: 999px',
      'font-size: 12px',
      'font-family: -apple-system, BlinkMacSystemFont, sans-serif',
      'pointer-events: none',
      'border: 1px solid rgba(14, 165, 233, 0.5)',
    ].join(';');
    overlay.appendChild(tip);
    document.documentElement.appendChild(overlay);

    const buildSelector = (el) => {
      if (!el || el === document.documentElement || el === document.body) return '';
      if (el.tagName === 'IFRAME') return '';
      if (el.id) return '#' + CSS.escape(el.id);
      const parts = [];
      let curr = el;
      while (curr && curr.nodeType === 1 && curr !== document.body) {
        let part = curr.tagName.toLowerCase();
        if (curr.classList && curr.classList.length > 0) {
          const cls = Array.from(curr.classList)
            .slice(0, 2)
            .map((c) => '.' + CSS.escape(c))
            .join('');
          part += cls;
        }
        const parent = curr.parentElement;
        if (parent) {
          const siblings = Array.from(parent.children).filter(
            (c) => c.tagName === curr.tagName,
          );
          if (siblings.length > 1) {
            part += ':nth-of-type(' + (siblings.indexOf(curr) + 1) + ')';
          }
        }
        parts.unshift(part);
        if (document.querySelectorAll(parts.join(' > ')).length === 1) break;
        curr = parent;
      }
      return parts.join(' > ');
    };

    const cleanup = () => {
      overlay.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKeyDown, true);
      overlay.remove();
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup();
        delete window[KEY];
      }
    };

    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const x = Math.round(e.clientX);
      const y = Math.round(e.clientY);
      overlay.style.display = 'none';
      const el = document.elementFromPoint(x, y);
      const sel = buildSelector(el);
      cleanup();
      delete window[KEY];
      window.__cleanArchiverPickedTarget = { selector: sel, x, y };
    };

    overlay.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKeyDown, true);
    window[KEY] = { cleanup };
  })()`);

  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (wc.isDestroyed()) return;
    const picked = await wc.executeJavaScript(`(() => {
      if (window.__cleanArchiverPickedTarget) {
        const t = window.__cleanArchiverPickedTarget;
        delete window.__cleanArchiverPickedTarget;
        return t;
      }
      if (!window.__cleanArchiverPicker) return '__closed__';
      return null;
    })()`);
    if (picked === '__closed__') return;
    if (picked && typeof picked === 'object' && typeof picked.selector === 'string') {
      onPicked({
        selector: picked.selector,
        x: Math.round(picked.x),
        y: Math.round(picked.y),
      });
      return;
    }
    await sleep(150);
  }
}

export class VisualPagedCaptureStrategy implements PageCaptureStrategy {
  readonly id = 'visual-paged';

  private onProgress: (progress: PagedProgress) => void;
  private tempDir: string | null = null;
  private pageFiles: string[] = [];
  private isPaused = false;
  private stopRequested = false;
  private cancelRequested = false;
  private loopPromise: Promise<void> | null = null;
  private status: PagedStatus = 'idle';

  constructor(onProgress: (progress: PagedProgress) => void) {
    this.onProgress = onProgress;
  }

  private emit(pageCount: number, unchangedCount: number, message: string, filePath?: string) {
    this.onProgress({
      status: this.status,
      pageCount,
      unchangedCount,
      message,
      filePath,
    });
  }

  async start(wc: WebContents, config: PagedCaptureConfig): Promise<void> {
    if (this.status === 'running' || this.status === 'paused') {
      throw new Error('已有翻页任务正在运行');
    }

    await this.cleanupTempDir();
    this.tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'clean-archiver-paged-'));
    this.pageFiles = [];
    this.isPaused = false;
    this.stopRequested = false;
    this.cancelRequested = false;
    this.status = 'running';

    this.loopPromise = this.runLoop(wc, config);
    await this.loopPromise;
  }

  pause(): void {
    if (this.status === 'running') {
      this.isPaused = true;
      this.status = 'paused';
      this.emit(this.pageFiles.length, 0, '任务已暂停');
    }
  }

  resume(): void {
    if (this.status === 'paused') {
      this.isPaused = false;
      this.status = 'running';
      this.emit(this.pageFiles.length, 0, '继续采集...');
    }
  }

  private async runLoop(wc: WebContents, config: PagedCaptureConfig): Promise<void> {
    const diffThreshold = config.diffThreshold ?? 0.005;
    let prevPngBuffer: Buffer | null = null;
    let unchangedCount = 0;

    try {
      if (!wc.debugger.isAttached()) {
        wc.debugger.attach('1.3');
      }
      while (!this.stopRequested && !this.cancelRequested) {
        if (wc.isDestroyed()) {
          throw new Error('浏览器视图已关闭');
        }

        while (this.isPaused && !this.stopRequested && !this.cancelRequested) {
          await sleep(200);
        }
        if (this.stopRequested || this.cancelRequested) break;

        if (this.pageFiles.length >= config.maxPages) {
          this.emit(
            this.pageFiles.length,
            unchangedCount,
            `已达到最大页数上限（${config.maxPages} 页），自动停止`,
          );
          break;
        }

        const rect = config.cropRect
          ? {
              x: Math.round(config.cropRect.x),
              y: Math.round(config.cropRect.y),
              width: Math.max(1, Math.round(config.cropRect.width)),
              height: Math.max(1, Math.round(config.cropRect.height)),
            }
          : undefined;

        const image = rect ? await wc.capturePage(rect) : await wc.capturePage();
        const currPngBuffer = image.toPNG();

        let isChanged = true;
        if (prevPngBuffer) {
          const prevPng = PNG.sync.read(prevPngBuffer);
          const currPng = PNG.sync.read(currPngBuffer);
          if (prevPng.width === currPng.width && prevPng.height === currPng.height) {
            const diffPixels = pixelmatch(
              prevPng.data,
              currPng.data,
              null,
              currPng.width,
              currPng.height,
              { threshold: 0.1 },
            );
            const ratio = diffPixels / (currPng.width * currPng.height);
            isChanged = ratio >= diffThreshold;
          }
        }

        if (!isChanged) {
          unchangedCount += 1;
          this.emit(
            this.pageFiles.length,
            unchangedCount,
            `画面未变化（${unchangedCount}/3），等待或尝试翻页...`,
          );
          if (unchangedCount >= 3) {
            this.emit(
              this.pageFiles.length,
              unchangedCount,
              '连续 3 次画面无变化，已自动判定到达末页',
            );
            break;
          }
        } else {
          unchangedCount = 0;
          prevPngBuffer = currPngBuffer;
          const index = this.pageFiles.length + 1;
          const fileName = `page-${String(index).padStart(4, '0')}.jpg`;
          const filePath = path.join(this.tempDir!, fileName);
          await fs.writeFile(filePath, image.toJPEG(85));
          this.pageFiles.push(filePath);
          this.emit(this.pageFiles.length, 0, `已保存第 ${this.pageFiles.length} 页`);
        }

        await this.triggerNextPage(wc, config);
        await sleep(Math.max(200, config.delayMs));
      }

      if (this.cancelRequested) {
        this.status = 'canceled';
        await this.cleanupTempDir();
        this.emit(0, 0, '已取消任务并清理临时文件');
      } else if (this.status === 'running' || this.status === 'paused') {
        this.status = 'idle';
      }
    } catch (err) {
      this.status = 'error';
      this.emit(
        this.pageFiles.length,
        unchangedCount,
        err instanceof Error ? err.message : '翻页采集出错',
      );
    } finally {
      if (!wc.isDestroyed() && wc.debugger.isAttached()) {
        wc.debugger.detach();
      }
    }
  }

  private async triggerNextPage(wc: WebContents, config: PagedCaptureConfig): Promise<void> {
    if (!wc.debugger.isAttached()) {
      wc.debugger.attach('1.3');
    }

    if (config.flipMethod === 'selector') {
      let targetPoint: { x: number; y: number } | null = config.flipPoint
        ? { x: Math.round(config.flipPoint.x), y: Math.round(config.flipPoint.y) }
        : null;

      if (!targetPoint && config.flipSelector.trim()) {
        const sel = JSON.stringify(config.flipSelector.trim());
        targetPoint = await wc.executeJavaScript(`(() => {
          const el = document.querySelector(${sel});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return null;
          return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
        })()`).catch(() => null);
      }

      if (targetPoint) {
        wc.focus();
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: targetPoint.x,
          y: targetPoint.y,
        });
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          x: targetPoint.x,
          y: targetPoint.y,
          button: 'left',
          clickCount: 1,
        });
        await sleep(50);
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x: targetPoint.x,
          y: targetPoint.y,
          button: 'left',
          clickCount: 1,
        });
        return;
      }

      if (config.flipSelector.trim()) {
        const sel = JSON.stringify(config.flipSelector.trim());
        await wc.executeJavaScript(`(() => {
          const el = document.querySelector(${sel});
          if (el && typeof el.click === 'function') el.click();
        })()`).catch(() => {});
      }
      return;
    }

    const cdpKeyMap: Record<
      string,
      { key: string; code: string; windowsVirtualKeyCode: number; nativeVirtualKeyCode: number }
    > = {
      ArrowRight: {
        key: 'ArrowRight',
        code: 'ArrowRight',
        windowsVirtualKeyCode: 39,
        nativeVirtualKeyCode: 39,
      },
      Right: {
        key: 'ArrowRight',
        code: 'ArrowRight',
        windowsVirtualKeyCode: 39,
        nativeVirtualKeyCode: 39,
      },
      ArrowLeft: {
        key: 'ArrowLeft',
        code: 'ArrowLeft',
        windowsVirtualKeyCode: 37,
        nativeVirtualKeyCode: 37,
      },
      Left: {
        key: 'ArrowLeft',
        code: 'ArrowLeft',
        windowsVirtualKeyCode: 37,
        nativeVirtualKeyCode: 37,
      },
      PageDown: {
        key: 'PageDown',
        code: 'PageDown',
        windowsVirtualKeyCode: 34,
        nativeVirtualKeyCode: 34,
      },
      Space: {
        key: ' ',
        code: 'Space',
        windowsVirtualKeyCode: 32,
        nativeVirtualKeyCode: 32,
      },
    };
    const keyPayload = cdpKeyMap[config.flipKey] || cdpKeyMap.ArrowRight;

    wc.focus();
    await sleep(60);
    await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      ...keyPayload,
    });
    await sleep(50);
    await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
      type: 'keyUp',
      ...keyPayload,
    });
  }

  async stopAndExport(
    parentWindow: BrowserWindow,
    defaultTitle: string,
  ): Promise<{ canceled?: boolean; filePath?: string }> {
    this.stopRequested = true;
    this.isPaused = false;
    if (this.loopPromise) {
      await this.loopPromise;
      this.loopPromise = null;
    }

    if (this.pageFiles.length === 0) {
      await this.cleanupTempDir();
      this.status = 'idle';
      this.emit(0, 0, '没有可导出的页面');
      return { canceled: true };
    }

    const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
      title: '导出翻页合成 PDF',
      defaultPath: `${sanitizeFileName(defaultTitle)}.pdf`,
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    });

    if (canceled || !filePath) {
      this.status = 'idle';
      this.emit(this.pageFiles.length, 0, '已取消保存，可再次点击导出或取消清理');
      return { canceled: true };
    }

    this.status = 'exporting';
    this.emit(this.pageFiles.length, 0, `正在合成 ${this.pageFiles.length} 页 PDF...`);

    try {
      const pdfDoc = await PDFDocument.create();
      for (let i = 0; i < this.pageFiles.length; i++) {
        const jpgBytes = await fs.readFile(this.pageFiles[i]);
        const jpgImage = await pdfDoc.embedJpg(jpgBytes);
        const page = pdfDoc.addPage([jpgImage.width, jpgImage.height]);
        page.drawImage(jpgImage, {
          x: 0,
          y: 0,
          width: jpgImage.width,
          height: jpgImage.height,
        });
      }

      const pdfBytes = await pdfDoc.save();
      await fs.writeFile(filePath, pdfBytes);
      const total = this.pageFiles.length;
      await this.cleanupTempDir();
      this.status = 'completed';
      this.emit(total, 0, `已导出 ${total} 页 PDF：${filePath}`, filePath);
      return { filePath };
    } catch (err) {
      this.status = 'error';
      this.emit(
        this.pageFiles.length,
        0,
        err instanceof Error ? err.message : '合成 PDF 失败',
      );
      throw err;
    }
  }

  async cancel(): Promise<void> {
    this.cancelRequested = true;
    this.isPaused = false;
    if (this.loopPromise) {
      await this.loopPromise;
      this.loopPromise = null;
    } else {
      await this.cleanupTempDir();
      this.status = 'canceled';
      this.emit(0, 0, '已取消任务并清理临时文件');
    }
  }

  private async cleanupTempDir(): Promise<void> {
    if (this.tempDir) {
      await fs.rm(this.tempDir, { recursive: true, force: true }).catch(() => {});
      this.tempDir = null;
    }
    this.pageFiles = [];
  }
}
