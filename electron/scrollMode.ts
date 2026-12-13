import { BrowserWindow, dialog, WebContents } from 'electron';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { PDFDocument } from 'pdf-lib';

export interface ScrollCaptureConfig {
  maxScreens: number;
  delayMs: number;
  hideFixed: boolean;
  exportFormat: 'pdf' | 'png';
}

export type ScrollStatus =
  | 'idle'
  | 'running'
  | 'exporting'
  | 'completed'
  | 'canceled'
  | 'error';

export interface ScrollProgress {
  status: ScrollStatus;
  currentScreen: number;
  estimatedTotal: number;
  message: string;
  filePath?: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label}超时（>${timeoutMs / 1000}s）`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]+/g, '_').trim();
  return cleaned.slice(0, 80) || 'scroll-archive';
}

export class ScrollCaptureManager {
  private onProgress: (progress: ScrollProgress) => void;
  private tempDir: string | null = null;
  private cancelRequested = false;
  private status: ScrollStatus = 'idle';

  constructor(onProgress: (progress: ScrollProgress) => void) {
    this.onProgress = onProgress;
  }

  private emit(
    currentScreen: number,
    estimatedTotal: number,
    message: string,
    filePath?: string,
  ) {
    this.onProgress({
      status: this.status,
      currentScreen,
      estimatedTotal,
      message,
      filePath,
    });
  }

  async startAndExport(
    wc: WebContents,
    parentWindow: BrowserWindow,
    defaultTitle: string,
    config: ScrollCaptureConfig,
  ): Promise<{ canceled?: boolean; filePath?: string }> {
    if (this.status === 'running' || this.status === 'exporting') {
      throw new Error('已有纵向长截屏任务正在运行');
    }

    await this.cleanupTempDir();
    this.tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'clean-archiver-scroll-'));
    this.cancelRequested = false;
    this.status = 'running';
    this.emit(0, 0, '请选择保存位置...');

    const ext = config.exportFormat === 'png' ? 'png' : 'pdf';
    const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
      title: config.exportFormat === 'png' ? '导出长截屏 PNG' : '导出长截屏 PDF',
      defaultPath: `${sanitizeFileName(defaultTitle)}.${ext}`,
      filters: [
        config.exportFormat === 'png'
          ? { name: 'PNG 图片', extensions: ['png'] }
          : { name: 'PDF 文档', extensions: ['pdf'] },
      ],
    });

    if (canceled || !filePath) {
      this.status = 'idle';
      await this.cleanupTempDir();
      this.emit(0, 0, '已取消导出');
      return { canceled: true };
    }

    let originalScrollY = 0;
    const screenFiles: { path: string; cropTopRatio: number }[] = [];

    try {
      if (wc.isLoading()) {
        wc.stop();
      }
      const metrics: { scrollY: number; scrollHeight: number; innerHeight: number } =
        await runWithTimeout(
          wc.executeJavaScript(`(() => {
            const style = document.createElement('style');
            style.id = '__cleanArchiverScrollFix';
            style.textContent = 'html, body { scroll-behavior: auto !important; }';
            document.head.appendChild(style);
            return {
              scrollY: window.scrollY || window.pageYOffset || 0,
              scrollHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
              innerHeight: window.innerHeight || 800,
            };
          })()`),
          10000,
          '读取页面高度',
        );

      originalScrollY = metrics.scrollY;
      const viewportHeight = Math.max(100, metrics.innerHeight);
      const totalHeight = Math.max(viewportHeight, metrics.scrollHeight);
      const estimatedTotal = Math.min(config.maxScreens, Math.ceil(totalHeight / viewportHeight));

      // 第 1 屏：先滚到顶部 0
      await runWithTimeout(
        wc.executeJavaScript(`window.scrollTo({ top: 0, behavior: 'instant' })`),
        10000,
        '滚动到顶部',
      );
      await sleep(Math.max(150, config.delayMs));
      if (this.cancelRequested) {
        this.status = 'canceled';
        this.emit(0, 0, '已取消纵向长截屏');
        return { canceled: true };
      }

      let prevActualY: number = await runWithTimeout(
        wc.executeJavaScript(`window.scrollY || window.pageYOffset || 0`),
        10000,
        '读取滚动位置',
      );

      const firstImg = await wc.capturePage();
      const firstPath = path.join(this.tempDir, 'scroll-0001.png');
      await fs.writeFile(firstPath, firstImg.toPNG());
      screenFiles.push({ path: firstPath, cropTopRatio: 0 });
      let screenIndex = 1;
      this.emit(screenIndex, estimatedTotal, `已截取第 1 / ${estimatedTotal} 屏`);

      while (screenIndex < config.maxScreens && !this.cancelRequested) {
        if (wc.isDestroyed()) throw new Error('浏览器视图已关闭');

        // 第 2 屏开始临时隐藏 fixed / sticky 悬浮导航栏
        if (screenIndex === 1 && config.hideFixed) {
          await runWithTimeout(
            wc.executeJavaScript(`(() => {
              const hidden = [];
              document.querySelectorAll('*').forEach((el) => {
                const pos = getComputedStyle(el).position;
                if (pos === 'fixed' || pos === 'sticky') {
                  hidden.push({ el, prev: el.style.visibility });
                  el.style.visibility = 'hidden';
                }
              });
              window.__cleanArchiverHiddenFixed = hidden;
            })()`),
            10000,
            '隐藏悬浮导航栏',
          );
        }

        const targetY = prevActualY + viewportHeight;
        await runWithTimeout(
          wc.executeJavaScript(`window.scrollTo({ top: ${Math.round(targetY)}, behavior: 'instant' })`),
          10000,
          '滚动页面',
        );
        await sleep(Math.max(150, config.delayMs));

        if (this.cancelRequested) break;

        const actualY: number = await runWithTimeout(
          wc.executeJavaScript(`window.scrollY || window.pageYOffset || 0`),
          10000,
          '读取滚动位置',
        );

        if (actualY <= prevActualY + 1) {
          break;
        }

        const deltaCss = actualY - prevActualY;
        const image = await wc.capturePage();
        let pngBuffer: Buffer = image.toPNG();

        if (deltaCss < viewportHeight) {
          const png = PNG.sync.read(pngBuffer);
          const scale = png.height / viewportHeight;
          const cropTopPx = Math.round((viewportHeight - deltaCss) * scale);
          if (cropTopPx > 0 && cropTopPx < png.height) {
            const sliceHeight = png.height - cropTopPx;
            const cropped = new PNG({ width: png.width, height: sliceHeight });
            png.data.copy(
              cropped.data,
              0,
              cropTopPx * png.width * 4,
              png.height * png.width * 4,
            );
            pngBuffer = PNG.sync.write(cropped);
          }
        }

        screenIndex += 1;
        const fileName = `scroll-${String(screenIndex).padStart(4, '0')}.png`;
        const framePath = path.join(this.tempDir, fileName);
        await fs.writeFile(framePath, pngBuffer);
        screenFiles.push({ path: framePath, cropTopRatio: 0 });
        prevActualY = actualY;

        this.emit(screenIndex, estimatedTotal, `已截取第 ${screenIndex} / ${estimatedTotal} 屏`);
      }

      if (this.cancelRequested) {
        this.status = 'canceled';
        this.emit(0, 0, '已取消纵向长截屏');
        return { canceled: true };
      }

      this.status = 'exporting';
      this.emit(screenFiles.length, screenFiles.length, '正在合成导出文件...');

      if (config.exportFormat === 'png') {
        await this.exportMergedPng(screenFiles, filePath);
      } else {
        await this.exportPdf(screenFiles, filePath);
      }

      this.status = 'completed';
      this.emit(
        screenFiles.length,
        screenFiles.length,
        `已导出 ${screenFiles.length} 屏：${filePath}`,
        filePath,
      );
      return { filePath };
    } catch (err) {
      this.status = 'error';
      this.emit(
        screenFiles.length,
        screenFiles.length,
        err instanceof Error ? err.message : '纵向长截屏失败',
      );
      throw err;
    } finally {
      if (!wc.isDestroyed()) {
        await wc
          .executeJavaScript(
            `(() => {
              if (Array.isArray(window.__cleanArchiverHiddenFixed)) {
                window.__cleanArchiverHiddenFixed.forEach((item) => {
                  item.el.style.visibility = item.prev || '';
                });
                delete window.__cleanArchiverHiddenFixed;
              }
              const fixStyle = document.getElementById('__cleanArchiverScrollFix');
              if (fixStyle) fixStyle.remove();
              window.scrollTo({ top: ${Math.round(originalScrollY)}, behavior: 'instant' });
            })()`,
          )
          .catch(() => {});
      }
      if (this.status === 'running' || this.status === 'exporting') {
        this.status = 'idle';
      }
      await this.cleanupTempDir();
    }
  }

  private async exportMergedPng(
    frames: { path: string; cropTopRatio: number }[],
    outPath: string,
  ): Promise<void> {
    const parsedFrames: { png: PNG; startY: number; height: number }[] = [];
    let totalHeight = 0;
    let width = 0;

    for (const f of frames) {
      const buf = await fs.readFile(f.path);
      const png = PNG.sync.read(buf);
      if (width === 0) width = png.width;
      const startY = Math.round(png.height * f.cropTopRatio);
      const sliceHeight = Math.max(1, png.height - startY);
      parsedFrames.push({ png, startY, height: sliceHeight });
      totalHeight += sliceHeight;
    }

    const merged = new PNG({ width, height: totalHeight });
    let offsetY = 0;
    for (const item of parsedFrames) {
      const rowBytes = width * 4;
      for (let y = 0; y < item.height; y++) {
        const srcStart = (item.startY + y) * item.png.width * 4;
        const dstStart = (offsetY + y) * width * 4;
        item.png.data.copy(merged.data, dstStart, srcStart, srcStart + rowBytes);
      }
      offsetY += item.height;
    }

    const outBuffer = PNG.sync.write(merged);
    await fs.writeFile(outPath, outBuffer);
  }

  private async exportPdf(
    frames: { path: string; cropTopRatio: number }[],
    outPath: string,
  ): Promise<void> {
    const pdfDoc = await PDFDocument.create();
    for (const f of frames) {
      const buf = await fs.readFile(f.path);
      let finalBuf: Uint8Array = buf;
      if (f.cropTopRatio > 0) {
        const png = PNG.sync.read(buf);
        const startY = Math.round(png.height * f.cropTopRatio);
        const sliceHeight = Math.max(1, png.height - startY);
        const cropped = new PNG({ width: png.width, height: sliceHeight });
        png.data.copy(cropped.data, 0, startY * png.width * 4, png.height * png.width * 4);
        finalBuf = PNG.sync.write(cropped);
      }
      const pngImage = await pdfDoc.embedPng(finalBuf);
      const page = pdfDoc.addPage([pngImage.width, pngImage.height]);
      page.drawImage(pngImage, {
        x: 0,
        y: 0,
        width: pngImage.width,
        height: pngImage.height,
      });
    }
    const pdfBytes = await pdfDoc.save();
    await fs.writeFile(outPath, pdfBytes);
  }

  async cancel(): Promise<void> {
    this.cancelRequested = true;
    await this.cleanupTempDir();
    if (this.status === 'running') {
      this.status = 'canceled';
      this.emit(0, 0, '已取消纵向长截屏');
    }
  }

  private async cleanupTempDir(): Promise<void> {
    if (this.tempDir) {
      await fs.rm(this.tempDir, { recursive: true, force: true }).catch(() => {});
      this.tempDir = null;
    }
  }
}
