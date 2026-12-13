import { BrowserWindow, dialog, WebContents } from 'electron';
import fs from 'node:fs/promises';

export interface PageSnapshot {
  url: string;
  title: string;
  html: string;
}

export interface ExportResult {
  canceled?: boolean;
  filePath?: string;
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]+/g, '_').trim();
  return cleaned.slice(0, 80) || 'clean-archive';
}

function runWithTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label}超时（>${Math.round(ms / 1000)}s），请先点击停止加载或刷新后重试`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function getPageSnapshot(wc: WebContents): Promise<PageSnapshot> {
  if (wc.isLoading()) {
    wc.stop();
  }
  const url = wc.getURL();
  const title = wc.getTitle() || 'untitled';
  const html = await runWithTimeout<string>(
    wc.executeJavaScript(
      `(() => {
        const pickFirstSrcsetUrl = (val) => {
          if (!val) return '';
          const first = val.split(',')[0]?.trim().split(/\s+/)[0] || '';
          return first;
        };
        const isPlaceholder = (src) =>
          !src ||
          src.startsWith('data:image/gif') ||
          src.startsWith('data:image/svg');

        document.querySelectorAll('img').forEach((img) => {
          if (img.naturalWidth > 0 && img.naturalWidth < 40) {
            img.setAttribute('data-clean-tracking', '1');
            return;
          }
          const candidates = [
            img.currentSrc,
            img.getAttribute('data-src'),
            img.getAttribute('data-original'),
            img.getAttribute('data-actualsrc'),
            img.getAttribute('data-lazy-src'),
            pickFirstSrcsetUrl(img.getAttribute('srcset')),
            pickFirstSrcsetUrl(img.getAttribute('data-srcset')),
            img.getAttribute('src'),
          ];
          const resolved = candidates.find((u) => u && !isPlaceholder(u));
          if (resolved) {
            try {
              const abs = new URL(resolved, location.href).href;
              img.setAttribute('src', abs);
            } catch {
              img.setAttribute('src', resolved);
            }
          }
          img.removeAttribute('loading');
          img.removeAttribute('srcset');
        });
        return document.documentElement.outerHTML;
      })()`,
    ),
    15000,
    '获取网页快照',
  );
  return { url, title, html };
}

export type CleanTheme = 'light' | 'warm' | 'dark';

export async function injectCleanHtml(
  wc: WebContents,
  title: string,
  cleanBodyHtml: string,
  options?: { theme?: CleanTheme; sourceUrl?: string },
): Promise<void> {
  if (wc.isLoading()) {
    wc.stop();
  }
  const theme: CleanTheme = options?.theme ?? 'light';
  const sourceUrl = options?.sourceUrl || wc.getURL();
  let sourceHost = '';
  try {
    sourceHost = sourceUrl ? new URL(sourceUrl).hostname : '';
  } catch {
    sourceHost = '';
  }
  const archivedAt = new Date().toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const themes: Record<
    CleanTheme,
    {
      scheme: string;
      bg: string;
      cardBg: string;
      cardBorder: string;
      text: string;
      muted: string;
      heading: string;
      accent: string;
      quoteBg: string;
      quoteText: string;
      codeBg: string;
      codeText: string;
      inlineCodeBg: string;
      tableBorder: string;
      tableHeaderBg: string;
    }
  > = {
    light: {
      scheme: 'light',
      bg: '#eef2f6',
      cardBg: '#ffffff',
      cardBorder: '#e2e8f0',
      text: '#1e293b',
      muted: '#64748b',
      heading: '#0f172a',
      accent: '#0284c7',
      quoteBg: '#f8fafc',
      quoteText: '#475569',
      codeBg: '#0f172a',
      codeText: '#e2e8f0',
      inlineCodeBg: '#f1f5f9',
      tableBorder: '#cbd5e1',
      tableHeaderBg: '#f8fafc',
    },
    warm: {
      scheme: 'light',
      bg: '#f3ede2',
      cardBg: '#fbf8f1',
      cardBorder: '#e6dcc8',
      text: '#3b3228',
      muted: '#7c6f5e',
      heading: '#261f17',
      accent: '#b45309',
      quoteBg: '#f5efe2',
      quoteText: '#574b3d',
      codeBg: '#292524',
      codeText: '#f5f5f4',
      inlineCodeBg: '#efe7d6',
      tableBorder: '#dfd3bc',
      tableHeaderBg: '#f5efe2',
    },
    dark: {
      scheme: 'dark',
      bg: '#090d16',
      cardBg: '#111827',
      cardBorder: '#1f2937',
      text: '#d1d5db',
      muted: '#9ca3af',
      heading: '#f9fafb',
      accent: '#38bdf8',
      quoteBg: '#1e293b',
      quoteText: '#cbd5e1',
      codeBg: '#030712',
      codeText: '#e5e7eb',
      inlineCodeBg: '#1f2937',
      tableBorder: '#374151',
      tableHeaderBg: '#1f2937',
    },
  };
  const t = themes[theme];

  const payload = JSON.stringify({
    title,
    cleanBodyHtml,
    sourceHost,
    archivedAt,
  }).replace(/</g, '\\u003c');

  await runWithTimeout<void>(
    wc.executeJavaScript(`(() => {
      const data = ${payload};
      document.head.innerHTML = \`
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <style>
          :root { color-scheme: ${t.scheme}; }
          html, body {
            overflow: auto !important;
            height: auto !important;
            position: static !important;
          }
          body {
            margin: 0;
            padding: 36px 24px 80px;
            background: ${t.bg};
            color: ${t.text};
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
            font-size: 16px;
            line-height: 1.8;
            -webkit-font-smoothing: antialiased;
          }
          .clean-archiver-article {
            max-width: 800px;
            margin: 0 auto;
            background: ${t.cardBg};
            border: 1px solid ${t.cardBorder};
            padding: 44px 52px;
            border-radius: 14px;
            box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
          }
          .clean-archiver-header {
            margin-bottom: 28px;
            padding-bottom: 20px;
            border-bottom: 1px solid ${t.cardBorder};
          }
          .clean-archiver-bar {
            width: 48px;
            height: 4px;
            border-radius: 999px;
            background: ${t.accent};
            margin-bottom: 14px;
          }
          .clean-archiver-article h1.clean-title {
            font-size: 1.95rem;
            font-weight: 700;
            line-height: 1.32;
            color: ${t.heading};
            margin: 0 0 12px;
            letter-spacing: -0.01em;
          }
          .clean-archiver-meta {
            display: flex;
            flex-wrap: wrap;
            gap: 12px;
            font-size: 0.82rem;
            color: ${t.muted};
          }
          .clean-archiver-article h2 {
            font-size: 1.4rem;
            color: ${t.heading};
            margin: 32px 0 14px;
            padding-left: 12px;
            border-left: 4px solid ${t.accent};
            line-height: 1.4;
          }
          .clean-archiver-article h3 {
            font-size: 1.16rem;
            color: ${t.heading};
            margin: 24px 0 10px;
            padding-bottom: 6px;
            border-bottom: 1px dashed ${t.cardBorder};
          }
          .clean-archiver-article p {
            margin: 0 0 16px;
          }
          .clean-archiver-article a {
            color: ${t.accent};
            text-decoration: underline;
            text-underline-offset: 3px;
          }
          .clean-archiver-article figure {
            margin: 24px auto;
            text-align: center;
          }
          .clean-archiver-article img,
          .clean-archiver-article video,
          .clean-archiver-article svg {
            display: block;
            margin: 20px auto;
            max-width: 100%;
            height: auto;
            border-radius: 8px;
            box-shadow: 0 4px 16px rgba(15, 23, 42, 0.1);
          }
          .clean-archiver-article figcaption {
            margin-top: 8px;
            font-size: 0.85rem;
            color: ${t.muted};
            text-align: center;
          }
          .clean-archiver-article pre {
            background: ${t.codeBg};
            color: ${t.codeText};
            padding: 16px 18px;
            border-radius: 10px;
            overflow-x: auto;
            font-size: 0.88em;
            line-height: 1.6;
            margin: 18px 0;
          }
          .clean-archiver-article code {
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            background: ${t.inlineCodeBg};
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 0.9em;
          }
          .clean-archiver-article pre code {
            background: transparent;
            padding: 0;
            border-radius: 0;
            font-size: inherit;
          }
          .clean-archiver-article blockquote {
            margin: 18px 0;
            padding: 12px 18px;
            border-left: 4px solid ${t.accent};
            background: ${t.quoteBg};
            color: ${t.quoteText};
            border-radius: 0 8px 8px 0;
          }
          .clean-archiver-article table {
            width: 100%;
            border-collapse: collapse;
            margin: 20px 0;
            font-size: 0.92em;
          }
          .clean-archiver-article th {
            background: ${t.tableHeaderBg};
            font-weight: 600;
          }
          .clean-archiver-article th,
          .clean-archiver-article td {
            border: 1px solid ${t.tableBorder};
            padding: 9px 12px;
            text-align: left;
          }
          @media print {
            :root { color-scheme: light; }
            body {
              background: #ffffff !important;
              color: #0f172a !important;
              padding: 0;
            }
            .clean-archiver-article {
              background: #ffffff !important;
              border: none !important;
              box-shadow: none !important;
              padding: 0;
              max-width: 100%;
            }
            .clean-archiver-article h1.clean-title,
            .clean-archiver-article h2,
            .clean-archiver-article h3 {
              color: #0f172a !important;
            }
            .clean-archiver-article img,
            .clean-archiver-article figure,
            .clean-archiver-article pre,
            .clean-archiver-article blockquote,
            .clean-archiver-article table,
            .clean-archiver-article tr {
              break-inside: avoid;
              page-break-inside: avoid;
            }
            .clean-archiver-article h1,
            .clean-archiver-article h2,
            .clean-archiver-article h3,
            .clean-archiver-article h4 {
              break-after: avoid;
              page-break-after: avoid;
            }
          }
        </style>
      \`;
      document.title = data.title;
      document.documentElement.className = '';
      document.body.className = '';
      document.body.removeAttribute('style');
      document.body.innerHTML = '';
      const wrapper = document.createElement('article');
      wrapper.className = 'clean-archiver-article';
      const header = document.createElement('header');
      header.className = 'clean-archiver-header';
      const bar = document.createElement('div');
      bar.className = 'clean-archiver-bar';
      header.appendChild(bar);
      const h1 = document.createElement('h1');
      h1.className = 'clean-title';
      h1.textContent = data.title;
      header.appendChild(h1);
      const meta = document.createElement('div');
      meta.className = 'clean-archiver-meta';
      const metaParts = [];
      if (data.sourceHost) metaParts.push('来源：' + data.sourceHost);
      metaParts.push('归档日期：' + data.archivedAt);
      meta.textContent = metaParts.join('  ·  ');
      header.appendChild(meta);
      wrapper.appendChild(header);
      const content = document.createElement('div');
      content.innerHTML = data.cleanBodyHtml;
      wrapper.appendChild(content);
      document.body.appendChild(wrapper);
      window.scrollTo(0, 0);
    })()`),
    15000,
    '注入净化视图',
  );
}

export async function toggleEraser(wc: WebContents, enabled: boolean): Promise<void> {
  await runWithTimeout<void>(
    wc.executeJavaScript(`(() => {
      const KEY = '__cleanArchiverEraser';
      const STACK_KEY = '__cleanArchiverUndoStack';
      if (!Array.isArray(window[STACK_KEY])) {
        window[STACK_KEY] = [];
      }
      const prev = window[KEY];
      if (prev && prev.cleanup) {
        prev.cleanup();
        delete window[KEY];
      }
      if (!${enabled ? 'true' : 'false'}) {
        return;
      }

      let hovered = null;
      const prevOutline = new WeakMap();

      const restoreHighlight = (el) => {
        if (!el) return;
        el.style.outline = prevOutline.get(el) || '';
        prevOutline.delete(el);
      };

      const onMouseOver = (e) => {
        const target = e.target;
        if (!(target instanceof Element)) return;
        if (target === document.documentElement || target === document.body) return;
        if (hovered && hovered !== target) {
          restoreHighlight(hovered);
        }
        hovered = target;
        if (!prevOutline.has(target)) {
          prevOutline.set(target, target.style.outline || '');
        }
        target.style.outline = '2px dashed #ef4444';
      };

      const onMouseOut = (e) => {
        const target = e.target;
        if (target === hovered) {
          restoreHighlight(target);
          hovered = null;
        }
      };

      const onClick = (e) => {
        const target = e.target;
        if (!(target instanceof Element)) return;
        if (target === document.documentElement || target === document.body) return;
        e.preventDefault();
        e.stopPropagation();
        restoreHighlight(target);
        if (target.parentNode) {
          window[STACK_KEY].push({
            node: target,
            parent: target.parentNode,
            nextSibling: target.nextSibling,
          });
          target.remove();
        }
        hovered = null;
      };

      const onKeyDown = (e) => {
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
          const stack = window[STACK_KEY];
          if (stack && stack.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            const last = stack.pop();
            if (last && last.parent && last.parent.isConnected) {
              if (last.nextSibling && last.nextSibling.parentNode === last.parent) {
                last.parent.insertBefore(last.node, last.nextSibling);
              } else {
                last.parent.appendChild(last.node);
              }
            }
          }
        }
      };

      document.addEventListener('mouseover', onMouseOver, true);
      document.addEventListener('mouseout', onMouseOut, true);
      document.addEventListener('click', onClick, true);
      window.addEventListener('keydown', onKeyDown, true);
      document.body.style.cursor = 'crosshair';

      window[KEY] = {
        cleanup: () => {
          document.removeEventListener('mouseover', onMouseOver, true);
          document.removeEventListener('mouseout', onMouseOut, true);
          document.removeEventListener('click', onClick, true);
          window.removeEventListener('keydown', onKeyDown, true);
          if (hovered) restoreHighlight(hovered);
          document.body.style.cursor = '';
        },
      };
    })()`),
    10000,
    '切换橡皮擦',
  );
}

export async function exportPdf(
  wc: WebContents,
  parentWindow: BrowserWindow,
  defaultTitle: string,
): Promise<ExportResult> {
  const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
    title: '导出高清 PDF',
    defaultPath: `${sanitizeFileName(defaultTitle)}.pdf`,
    filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return { canceled: true };

  const pdfBuffer = await wc.printToPDF({
    printBackground: true,
    pageSize: 'A4',
  });
  await fs.writeFile(filePath, pdfBuffer);
  return { filePath };
}

export async function exportOfflineHtml(
  wc: WebContents,
  parentWindow: BrowserWindow,
  defaultTitle: string,
): Promise<ExportResult> {
  const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
    title: '导出私有化离线 HTML',
    defaultPath: `${sanitizeFileName(defaultTitle)}.html`,
    filters: [{ name: 'HTML 网页', extensions: ['html'] }],
  });
  if (canceled || !filePath) return { canceled: true };

  const singleHtml: string = await runWithTimeout<string>(
    wc.executeJavaScript(`(async () => {
      const clone = document.documentElement.cloneNode(true);
      const toDataUri = async (url) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const res = await fetch(url, { signal: controller.signal });
          const blob = await res.blob();
          return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : url);
            reader.onerror = () => resolve(url);
            reader.readAsDataURL(blob);
          });
        } catch {
          return url;
        } finally {
          clearTimeout(timer);
        }
      };

      const imgs = Array.from(clone.querySelectorAll('img'));
      await Promise.all(
        imgs.map(async (img) => {
          const src = img.getAttribute('src');
          if (!src || src.startsWith('data:')) return;
          try {
            const absUrl = new URL(src, location.href).href;
            const dataUri = await toDataUri(absUrl);
            img.setAttribute('src', dataUri);
            img.removeAttribute('srcset');
          } catch {
            // 非法 URL 跳过
          }
        }),
      );

      let inlineCss = '';
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules)) {
            inlineCss += rule.cssText + '\\n';
          }
        } catch {
          // 跨域样式表跳过
        }
      }
      clone.querySelectorAll('link[rel="stylesheet"], script').forEach((el) => el.remove());
      const head = clone.querySelector('head') || clone.insertBefore(document.createElement('head'), clone.firstChild);
      if (inlineCss) {
        const styleEl = document.createElement('style');
        styleEl.textContent = inlineCss;
        head.appendChild(styleEl);
      }

      return '<!DOCTYPE html>\\n' + clone.outerHTML;
    })()`),
    30000,
    '导出离线 HTML',
  );

  await fs.writeFile(filePath, singleHtml, 'utf-8');
  return { filePath };
}

export async function saveMarkdownFile(
  parentWindow: BrowserWindow,
  defaultTitle: string,
  markdown: string,
): Promise<ExportResult> {
  const { canceled, filePath } = await dialog.showSaveDialog(parentWindow, {
    title: '导出 Markdown',
    defaultPath: `${sanitizeFileName(defaultTitle)}.md`,
    filters: [{ name: 'Markdown 文件', extensions: ['md'] }],
  });
  if (canceled || !filePath) return { canceled: true };

  await fs.writeFile(filePath, markdown, 'utf-8');
  return { filePath };
}
