import { useEffect, useRef, useState } from 'react';
import { RefreshCw, BookOpen } from 'lucide-react';
import type { AppMode } from '../types/electron';
import type { CleanTheme, PageSnapshot } from '../../electron/cleanMode';
import type {
  CropRect,
  FlipKey,
  FlipMethod,
  PagedProgress,
} from '../../electron/pagedMode';
import type { ScrollProgress } from '../../electron/scrollMode';
import { htmlToMarkdown, parseAndCleanHtml } from '../utils/cleanHtml';

interface RightPanelProps {
  mode: AppMode;
  currentTitle: string;
  currentUrl: string;
  onOpenTutorial: () => void;
  onCheckUpdates: () => void;
}

const THEME_OPTIONS: { id: CleanTheme; label: string; dotClass: string }[] = [
  { id: 'light', label: '清雅白', dotClass: 'bg-white border-[#D1D1D6]' },
  { id: 'warm', label: '护眼暖纸', dotClass: 'bg-[#F5EBD6] border-[#D9C7A3]' },
  { id: 'dark', label: '静谧深色', dotClass: 'bg-[#1C1C1E] border-[#48484A]' },
];

export function RightPanel({
  mode,
  currentTitle,
  currentUrl,
  onOpenTutorial,
  onCheckUpdates,
}: RightPanelProps) {
  const [isCleaned, setIsCleaned] = useState(false);
  const [cleanedTitle, setCleanedTitle] = useState('');
  const [includeImages, setIncludeImages] = useState(true);
  const [theme, setTheme] = useState<CleanTheme>('light');
  const [eraserEnabled, setEraserEnabled] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [status, setStatus] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(
    null,
  );
  const rawSnapshotRef = useRef<PageSnapshot | null>(null);

  // 模式二状态
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [isCropping, setIsCropping] = useState(false);
  const [flipMethod, setFlipMethod] = useState<FlipMethod>('key');
  const [flipKey, setFlipKey] = useState<FlipKey>('Right');
  const [flipSelector, setFlipSelector] = useState('');
  const [flipPoint, setFlipPoint] = useState<{ x: number; y: number } | null>(null);
  const [isPickingSelector, setIsPickingSelector] = useState(false);
  const [delayMs, setDelayMs] = useState(800);
  const [maxPages, setMaxPages] = useState(500);
  const [pagedProgress, setPagedProgress] = useState<PagedProgress>({
    status: 'idle',
    pageCount: 0,
    unchangedCount: 0,
    message: '准备就绪，请先设置正文区域或翻页方式',
  });

  // 模式三状态
  const [scrollMaxScreens, setScrollMaxScreens] = useState(30);
  const [scrollDelayMs, setScrollDelayMs] = useState(300);
  const [scrollHideFixed, setScrollHideFixed] = useState(true);
  const [scrollProgress, setScrollProgress] = useState<ScrollProgress>({
    status: 'idle',
    currentScreen: 0,
    estimatedTotal: 0,
    message: '准备就绪，点击上方按钮开始纵向滚动截屏',
  });

  useEffect(() => {
    const unsubProgress = window.electronAPI.onPagedProgress((prog) => {
      setPagedProgress(prog);
    });
    const unsubScroll = window.electronAPI.onScrollProgress((prog) => {
      setScrollProgress(prog);
    });
    const unsubCrop = window.electronAPI.onPagedCropSelected((rect) => {
      setCropRect(rect);
      setIsCropping(false);
    });
    const unsubSelector = window.electronAPI.onPagedSelectorPicked((target) => {
      setFlipSelector(target.selector);
      setFlipPoint({ x: target.x, y: target.y });
      setIsPickingSelector(false);
    });
    return () => {
      unsubProgress();
      unsubScroll();
      unsubCrop();
      unsubSelector();
    };
  }, []);

  useEffect(() => {
    setIsCleaned(false);
    setCleanedTitle('');
    setEraserEnabled(false);
    setStatus(null);
    rawSnapshotRef.current = null;
  }, [currentUrl]);

  const disableEraserIfActive = async () => {
    if (eraserEnabled) {
      await window.electronAPI.toggleEraser(false);
      setEraserEnabled(false);
    }
  };

  const applyCleanPreview = async (
    nextIncludeImages: boolean,
    nextTheme: CleanTheme,
    forceFreshSnapshot = false,
  ) => {
    setBusyAction('clean');
    setStatus({ type: 'info', text: '正在提取正文并去噪...' });
    try {
      await disableEraserIfActive();
      const snapshot =
        !forceFreshSnapshot && rawSnapshotRef.current
          ? rawSnapshotRef.current
          : await window.electronAPI.getPageSnapshot();
      rawSnapshotRef.current = snapshot;

      const cleaned = parseAndCleanHtml(snapshot.html, snapshot.url, {
        includeImages: nextIncludeImages,
      });
      await window.electronAPI.injectCleanHtml(cleaned.title, cleaned.contentHtml, {
        theme: nextTheme,
        sourceUrl: snapshot.url,
      });
      setIsCleaned(true);
      setCleanedTitle(cleaned.title);
      setStatus({ type: 'success', text: `已进入净化视图：${cleaned.title}` });
    } catch (err) {
      setStatus({
        type: 'error',
        text: `去噪失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSmartClean = () => applyCleanPreview(includeImages, theme, !isCleaned);

  const handleToggleIncludeImages = async (checked: boolean) => {
    setIncludeImages(checked);
    if (isCleaned) {
      await applyCleanPreview(checked, theme, false);
    }
  };

  const handleThemeChange = async (nextTheme: CleanTheme) => {
    setTheme(nextTheme);
    if (isCleaned) {
      await applyCleanPreview(includeImages, nextTheme, false);
    }
  };

  const handleRestore = async () => {
    setBusyAction('restore');
    try {
      await disableEraserIfActive();
      window.electronAPI.reload();
      setIsCleaned(false);
      setCleanedTitle('');
      setStatus({ type: 'info', text: '正在恢复原网页...' });
    } catch (err) {
      setStatus({
        type: 'error',
        text: `恢复失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleEraser = async () => {
    const next = !eraserEnabled;
    setBusyAction('eraser');
    try {
      await window.electronAPI.toggleEraser(next);
      setEraserEnabled(next);
      setStatus({
        type: 'info',
        text: next
          ? '橡皮擦已开启：点击左侧任意元素可删除，按 Cmd/Ctrl + Z 撤销'
          : '橡皮擦已关闭',
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text: `切换橡皮擦失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportPdf = async () => {
    setBusyAction('pdf');
    setStatus({ type: 'info', text: '正在生成 PDF...' });
    try {
      await disableEraserIfActive();
      const res = await window.electronAPI.exportPdf(cleanedTitle || currentTitle || 'CleanArchiver');
      if (res.canceled) {
        setStatus({ type: 'info', text: '已取消 PDF 导出' });
      } else {
        setStatus({ type: 'success', text: `PDF 已保存：${res.filePath}` });
      }
    } catch (err) {
      setStatus({
        type: 'error',
        text: `导出 PDF 失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportHtml = async () => {
    setBusyAction('html');
    setStatus({ type: 'info', text: '正在内联图片并打包离线 HTML...' });
    try {
      await disableEraserIfActive();
      const res = await window.electronAPI.exportOfflineHtml(
        cleanedTitle || currentTitle || 'CleanArchiver',
      );
      if (res.canceled) {
        setStatus({ type: 'info', text: '已取消离线 HTML 导出' });
      } else {
        setStatus({ type: 'success', text: `离线 HTML 已保存：${res.filePath}` });
      }
    } catch (err) {
      setStatus({
        type: 'error',
        text: `导出离线 HTML 失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportMarkdown = async () => {
    setBusyAction('md');
    setStatus({ type: 'info', text: '正在转换为 Markdown...' });
    try {
      await disableEraserIfActive();
      const snapshot = await window.electronAPI.getPageSnapshot();
      let title = cleanedTitle || snapshot.title;
      let htmlForMd: string;

      if (isCleaned) {
        const doc = new DOMParser().parseFromString(snapshot.html, 'text/html');
        doc.querySelectorAll('script, style').forEach((el) => el.remove());
        if (!includeImages) {
          doc.querySelectorAll('img, picture, svg').forEach((el) => el.remove());
        }
        htmlForMd = doc.body.innerHTML;
      } else {
        const cleaned = parseAndCleanHtml(snapshot.html, snapshot.url, { includeImages });
        title = cleaned.title;
        htmlForMd = cleaned.contentHtml;
      }

      const markdown = htmlToMarkdown(htmlForMd, title);
      const res = await window.electronAPI.saveMarkdown(title, markdown);
      if (res.canceled) {
        setStatus({ type: 'info', text: '已取消 Markdown 导出' });
      } else {
        setStatus({ type: 'success', text: `Markdown 已保存：${res.filePath}` });
      }
    } catch (err) {
      setStatus({
        type: 'error',
        text: `导出 Markdown 失败：${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const isBusy = busyAction !== null;

  return (
    <aside className="w-[340px] bg-[#F5F5F7] border-l border-[#E5E5EA] flex flex-col shrink-0 h-full overflow-y-auto">
      {/* 顶部模式信息与快捷入口 */}
      <div className="p-4 bg-white border-b border-[#E5E5EA]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#007AFF]">
            {mode === 'clean' && '网页去噪与导出'}
            {mode === 'paged' && '电子书自动翻页'}
            {mode === 'scroll' && '纵向长截屏'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenTutorial}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[11px] font-medium text-[#1D1D1F] transition cursor-pointer"
            >
              <BookOpen className="w-3 h-3" />
              <span>教程</span>
            </button>
            <button
              type="button"
              onClick={onCheckUpdates}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[11px] font-medium text-[#1D1D1F] transition cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>更新</span>
            </button>
          </div>
        </div>
        <div className="mt-2 text-xs font-medium text-[#1D1D1F] truncate" title={currentTitle}>
          {currentTitle || '欢迎使用 CleanArchiver'}
        </div>
        <div className="mt-0.5 text-[11px] text-[#6E6E73] truncate" title={currentUrl}>
          {currentUrl || '请先在左侧打开网页'}
        </div>
      </div>

      {/* 模式一：网页去噪与私有化 */}
      {mode === 'clean' && (
        <div className="p-3.5 flex-1 flex flex-col gap-3 text-xs">
          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#007AFF] text-white text-[11px] font-bold flex items-center justify-center">
                1
              </span>
              <span className="font-semibold text-[#1D1D1F]">一键净化网页</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleSmartClean}
                className="px-3 py-2.5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] disabled:opacity-50 text-white font-semibold transition cursor-pointer"
              >
                {busyAction === 'clean' ? '净化中...' : '智能去噪'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleRestore}
                className="px-3 py-2.5 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] disabled:opacity-50 text-[#1D1D1F] font-medium transition cursor-pointer"
              >
                恢复原网页
              </button>
            </div>
            <label className="flex items-center justify-between rounded-xl bg-[#F5F5F7] px-3 py-2 cursor-pointer select-none">
              <span className="text-[#1D1D1F] font-medium">保留图片与图注</span>
              <input
                type="checkbox"
                checked={includeImages}
                disabled={isBusy}
                onChange={(e) => handleToggleIncludeImages(e.target.checked)}
                className="h-4 w-4 rounded border-[#C7C7CC] text-[#007AFF] focus:ring-[#007AFF] cursor-pointer"
              />
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {THEME_OPTIONS.map((opt) => {
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleThemeChange(opt.id)}
                    className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl border text-[11px] font-medium transition cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#007AFF]/10 border-[#007AFF] text-[#007AFF]'
                        : 'bg-[#F5F5F7] border-transparent text-[#3A3A3C] hover:bg-[#E5E5EA]'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full border ${opt.dotClass}`} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#6E6E73]">
              自动去掉广告、侧边栏和弹窗，只留干净正文。
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4 shadow-sm space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#007AFF] text-white text-[11px] font-bold flex items-center justify-center">
                2
              </span>
              <span className="font-semibold text-[#1D1D1F]">手动橡皮擦微调</span>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleToggleEraser}
              className={`w-full px-3 py-2.5 rounded-xl font-semibold transition cursor-pointer disabled:opacity-50 ${
                eraserEnabled
                  ? 'bg-[#FF9500] hover:bg-[#E08600] text-white'
                  : 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#1D1D1F]'
              }`}
            >
              {eraserEnabled ? '退出橡皮擦' : '开启手动橡皮擦'}
            </button>
            <p className="text-[11px] text-[#6E6E73]">
              开启后在左侧点击多余元素即可删掉，按 Cmd/Ctrl + Z 可撤销。
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4 shadow-sm space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#34C759] text-white text-[11px] font-bold flex items-center justify-center">
                3
              </span>
              <span className="font-semibold text-[#1D1D1F]">导出保存</span>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleExportPdf}
              className="w-full px-3 py-2.5 rounded-xl bg-[#34C759] hover:bg-[#2EB350] disabled:opacity-50 text-white font-semibold transition cursor-pointer"
            >
              {busyAction === 'pdf' ? '正在导出 PDF...' : '导出高清可选中 PDF'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleExportHtml}
                className="px-3 py-2 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] disabled:opacity-50 text-[#1D1D1F] font-medium transition cursor-pointer"
              >
                {busyAction === 'html' ? '打包中...' : '离线 HTML'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleExportMarkdown}
                className="px-3 py-2 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] disabled:opacity-50 text-[#1D1D1F] font-medium transition cursor-pointer"
              >
                {busyAction === 'md' ? '导出中...' : 'Markdown'}
              </button>
            </div>
          </div>

          {status && (
            <div
              className={`mt-auto rounded-xl p-3 text-[11px] leading-relaxed break-all border ${
                status.type === 'error'
                  ? 'bg-[#FF3B30]/10 border-[#FF3B30]/30 text-[#D70015]'
                  : status.type === 'success'
                    ? 'bg-[#34C759]/10 border-[#34C759]/30 text-[#248A3D]'
                    : 'bg-white border-[#E5E5EA] text-[#3A3A3C]'
              }`}
            >
              {status.text}
            </div>
          )}
        </div>
      )}

      {/* 模式二：横向自动翻页转 PDF */}
      {mode === 'paged' && (
        <div className="p-3.5 flex-1 flex flex-col gap-3 text-xs">
          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4 shadow-sm space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#007AFF] text-white text-[11px] font-bold flex items-center justify-center">
                1
              </span>
              <span className="font-semibold text-[#1D1D1F]">框选阅读正文区域</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pagedProgress.status === 'running' || pagedProgress.status === 'exporting'}
                onClick={async () => {
                  setIsCropping(true);
                  await window.electronAPI.togglePagedCropOverlay(true);
                  setIsCropping(false);
                }}
                className="px-3 py-2.5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] disabled:opacity-50 text-white font-semibold transition cursor-pointer"
              >
                {isCropping ? '请在左侧拖拽...' : '框选正文区域'}
              </button>
              <button
                type="button"
                disabled={!cropRect || pagedProgress.status === 'running'}
                onClick={() => setCropRect(null)}
                className="px-3 py-2.5 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] disabled:opacity-50 text-[#1D1D1F] font-medium transition cursor-pointer"
              >
                清除框选
              </button>
            </div>
            <div className="rounded-xl bg-[#F5F5F7] px-3 py-2 text-[11px] text-[#6E6E73]">
              {cropRect
                ? `已框选：x=${cropRect.x}, y=${cropRect.y}, ${cropRect.width}×${cropRect.height}`
                : '未框选时将截取整个浏览器画面'}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4 shadow-sm space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#007AFF] text-white text-[11px] font-bold flex items-center justify-center">
                2
              </span>
              <span className="font-semibold text-[#1D1D1F]">设置如何翻到下一页</span>
            </div>
            <div className="grid grid-cols-2 gap-1 bg-[#F2F2F7] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setFlipMethod('key')}
                className={`py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  flipMethod === 'key'
                    ? 'bg-white text-[#007AFF] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                键盘按键
              </button>
              <button
                type="button"
                onClick={() => setFlipMethod('selector')}
                className={`py-1.5 rounded-lg font-medium transition cursor-pointer ${
                  flipMethod === 'selector'
                    ? 'bg-white text-[#007AFF] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                点击下一页按钮
              </button>
            </div>

            {flipMethod === 'key' ? (
              <select
                value={flipKey}
                onChange={(e) => setFlipKey(e.target.value as FlipKey)}
                className="w-full rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] px-3 py-2 text-[#1D1D1F] focus:outline-none focus:border-[#007AFF]"
              >
                <option value="Right">右方向键 (ArrowRight)</option>
                <option value="Left">左方向键 (ArrowLeft)</option>
                <option value="Space">空格键 (Space)</option>
                <option value="PageDown">向下翻页 (PageDown)</option>
              </select>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={flipSelector}
                    onChange={(e) => setFlipSelector(e.target.value)}
                    placeholder="点击右侧「拾取」点选按钮"
                    className="flex-1 min-w-0 rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] px-3 py-2 text-[#1D1D1F] placeholder-[#8E8E93] focus:outline-none focus:border-[#007AFF]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      setIsPickingSelector(true);
                      await window.electronAPI.pickPagedSelector();
                      setIsPickingSelector(false);
                    }}
                    className="px-3 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white font-medium shrink-0 cursor-pointer"
                  >
                    {isPickingSelector ? '点选...' : '拾取'}
                  </button>
                </div>
                {flipPoint && (
                  <div className="text-[11px] text-[#248A3D] font-medium">
                    已锁定点击坐标：x={flipPoint.x}, y={flipPoint.y}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <label className="space-y-1">
                <span className="text-[11px] text-[#6E6E73]">翻页间隔 (ms)</span>
                <input
                  type="number"
                  min={200}
                  step={100}
                  value={delayMs}
                  onChange={(e) => setDelayMs(Math.max(200, Number(e.target.value) || 800))}
                  className="w-full rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] px-2.5 py-1.5 text-[#1D1D1F] focus:outline-none focus:border-[#007AFF]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#6E6E73]">最大页数上限</span>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={maxPages}
                  onChange={(e) => setMaxPages(Math.max(1, Number(e.target.value) || 500))}
                  className="w-full rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] px-2.5 py-1.5 text-[#1D1D1F] focus:outline-none focus:border-[#007AFF]"
                />
              </label>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4 shadow-sm space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#34C759] text-white text-[11px] font-bold flex items-center justify-center">
                3
              </span>
              <span className="font-semibold text-[#1D1D1F]">开始自动翻页并导出</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={
                  pagedProgress.status === 'running' ||
                  pagedProgress.status === 'paused' ||
                  pagedProgress.status === 'exporting'
                }
                onClick={() =>
                  window.electronAPI.startPagedCapture({
                    cropRect,
                    flipMethod,
                    flipKey,
                    flipSelector,
                    flipPoint,
                    delayMs,
                    maxPages,
                  })
                }
                className="px-3 py-2.5 rounded-xl bg-[#34C759] hover:bg-[#2EB350] disabled:opacity-50 text-white font-semibold transition cursor-pointer"
              >
                开始采集
              </button>

              {pagedProgress.status === 'paused' ? (
                <button
                  type="button"
                  onClick={() => window.electronAPI.resumePagedCapture()}
                  className="px-3 py-2.5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white font-semibold transition cursor-pointer"
                >
                  继续
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pagedProgress.status !== 'running'}
                  onClick={() => window.electronAPI.pausePagedCapture()}
                  className="px-3 py-2.5 rounded-xl bg-[#FF9500] hover:bg-[#E08600] disabled:opacity-50 text-white font-semibold transition cursor-pointer"
                >
                  暂停
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pagedProgress.pageCount === 0 || pagedProgress.status === 'exporting'}
                onClick={() =>
                  window.electronAPI.stopAndExportPagedPdf(currentTitle || 'paged-archive')
                }
                className="px-3 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] disabled:opacity-50 text-white font-medium transition cursor-pointer"
              >
                停止并导出 PDF
              </button>
              <button
                type="button"
                disabled={pagedProgress.status === 'idle' || pagedProgress.status === 'exporting'}
                onClick={() => window.electronAPI.cancelPagedCapture()}
                className="px-3 py-2 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] disabled:opacity-50 text-[#1D1D1F] font-medium transition cursor-pointer"
              >
                取消清理
              </button>
            </div>
          </div>

          <div className="mt-auto rounded-2xl border border-[#E5E5EA] bg-white p-3.5 space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#6E6E73]">已抓取页数</span>
              <span className="text-[#007AFF] font-semibold">{pagedProgress.pageCount} 页</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#6E6E73]">末页检测</span>
              <span className="text-[#1D1D1F]">{pagedProgress.unchangedCount} / 3</span>
            </div>
            <p className="text-[11px] text-[#3A3A3C] leading-relaxed break-all pt-1.5 border-t border-[#E5E5EA]">
              {pagedProgress.message}
            </p>
          </div>
        </div>
      )}

      {/* 模式三：纵向长截屏 */}
      {mode === 'scroll' && (
        <div className="p-3.5 flex-1 flex flex-col gap-3 text-xs">
          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#007AFF] text-white text-[11px] font-bold flex items-center justify-center">
                1
              </span>
              <span className="font-semibold text-[#1D1D1F]">滚屏参数设置</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-[#6E6E73]">最大滚屏上限</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={scrollMaxScreens}
                  onChange={(e) =>
                    setScrollMaxScreens(Math.max(1, Number(e.target.value) || 30))
                  }
                  className="w-full rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] px-2.5 py-1.5 text-[#1D1D1F] focus:outline-none focus:border-[#007AFF]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[#6E6E73]">滚动等待 (ms)</span>
                <input
                  type="number"
                  min={150}
                  step={50}
                  value={scrollDelayMs}
                  onChange={(e) =>
                    setScrollDelayMs(Math.max(150, Number(e.target.value) || 300))
                  }
                  className="w-full rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] px-2.5 py-1.5 text-[#1D1D1F] focus:outline-none focus:border-[#007AFF]"
                />
              </label>
            </div>
            <label className="flex items-center justify-between rounded-xl bg-[#F5F5F7] px-3 py-2 cursor-pointer select-none">
              <span className="text-[#1D1D1F] font-medium">自动隐藏悬浮导航栏</span>
              <input
                type="checkbox"
                checked={scrollHideFixed}
                onChange={(e) => setScrollHideFixed(e.target.checked)}
                className="h-4 w-4 rounded border-[#C7C7CC] text-[#007AFF] focus:ring-[#007AFF] cursor-pointer"
              />
            </label>
            <p className="text-[11px] text-[#6E6E73]">
              自动逐屏向下滚动并裁去重叠部分，保留网页完整原貌。
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-4 shadow-sm space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#34C759] text-white text-[11px] font-bold flex items-center justify-center">
                2
              </span>
              <span className="font-semibold text-[#1D1D1F]">一键截屏并导出</span>
            </div>
            <button
              type="button"
              disabled={scrollProgress.status === 'running' || scrollProgress.status === 'exporting'}
              onClick={() =>
                window.electronAPI
                  .startScrollCapture(currentTitle || 'scroll-archive', {
                    maxScreens: scrollMaxScreens,
                    delayMs: scrollDelayMs,
                    hideFixed: scrollHideFixed,
                    exportFormat: 'pdf',
                  })
                  .catch((err) => {
                    setScrollProgress((prev) => ({
                      ...prev,
                      status: 'error',
                      message: err instanceof Error ? err.message : '纵向长截屏失败',
                    }));
                  })
              }
              className="w-full px-3 py-2.5 rounded-xl bg-[#34C759] hover:bg-[#2EB350] disabled:opacity-50 text-white font-semibold transition cursor-pointer"
            >
              长截屏导出 PDF
            </button>
            <button
              type="button"
              disabled={scrollProgress.status === 'running' || scrollProgress.status === 'exporting'}
              onClick={() =>
                window.electronAPI
                  .startScrollCapture(currentTitle || 'scroll-archive', {
                    maxScreens: scrollMaxScreens,
                    delayMs: scrollDelayMs,
                    hideFixed: scrollHideFixed,
                    exportFormat: 'png',
                  })
                  .catch((err) => {
                    setScrollProgress((prev) => ({
                      ...prev,
                      status: 'error',
                      message: err instanceof Error ? err.message : '纵向长截屏失败',
                    }));
                  })
              }
              className="w-full px-3 py-2.5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] disabled:opacity-50 text-white font-semibold transition cursor-pointer"
            >
              长截屏导出单张 PNG
            </button>
            <button
              type="button"
              disabled={scrollProgress.status !== 'running'}
              onClick={() => window.electronAPI.cancelScrollCapture()}
              className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] disabled:opacity-50 text-[#1D1D1F] font-medium transition cursor-pointer"
            >
              取消截屏
            </button>
          </div>

          <div className="mt-auto rounded-2xl border border-[#E5E5EA] bg-white p-3.5 space-y-2 shadow-sm">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#6E6E73]">当前进度</span>
              <span className="text-[#007AFF] font-semibold">
                {scrollProgress.currentScreen} / {scrollProgress.estimatedTotal || '—'} 屏
              </span>
            </div>
            {scrollProgress.estimatedTotal > 0 && (
              <div className="w-full h-1.5 bg-[#E5E5EA] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#007AFF] transition-all duration-200"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (scrollProgress.currentScreen / scrollProgress.estimatedTotal) * 100,
                      ),
                    )}%`,
                  }}
                />
              </div>
            )}
            <p className="text-[11px] text-[#3A3A3C] leading-relaxed break-all">
              {scrollProgress.message}
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
