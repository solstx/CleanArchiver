import { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, ExternalLink, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { TopToolbar } from './components/TopToolbar';
import { RightPanel } from './components/RightPanel';
import { WelcomeView } from './components/WelcomeView';
import type { AppMode } from './types/electron';
import type { BrowserState } from '../electron/browserView';
import type { UpdateState } from '../electron/updater';

export function App() {
  const browserContainerRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<AppMode>('clean');
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const [isWelcome, setIsWelcome] = useState(true);
  const [browserState, setBrowserState] = useState<BrowserState>({
    url: '',
    title: '',
    canGoBack: false,
    canGoForward: false,
    isLoading: false,
  });
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  useEffect(() => {
    const unsubBrowser = window.electronAPI.onBrowserStateChange((state) => {
      setBrowserState(state);
    });
    const unsubUpdater = window.electronAPI.onUpdateStateChange((state) => {
      setUpdateState(state);
      setBannerDismissed(false);
    });
    return () => {
      unsubBrowser();
      unsubUpdater();
    };
  }, []);

  useEffect(() => {
    window.electronAPI.setBrowserVisible(!isWelcome);
  }, [isWelcome]);

  useEffect(() => {
    const el = browserContainerRef.current;
    if (!el) return;

    const syncBounds = () => {
      const rect = el.getBoundingClientRect();
      window.electronAPI.setBrowserBounds({
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      });
    };

    syncBounds();
    const observer = new ResizeObserver(syncBounds);
    observer.observe(el);
    window.addEventListener('resize', syncBounds);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncBounds);
    };
  }, [isPanelOpen, isWelcome, updateState, bannerDismissed]);

  const handleOpenUrl = (rawUrl: string, targetMode?: AppMode) => {
    if (targetMode) setMode(targetMode);
    setIsWelcome(false);
    window.electronAPI.navigate(rawUrl);
  };

  const handleGoHome = () => {
    setIsWelcome(true);
  };

  const showUpdateBanner =
    !bannerDismissed &&
    updateState &&
    updateState.status !== 'idle' &&
    updateState.status !== 'checking';

  return (
    <div className="h-screen w-screen flex flex-col bg-[#F5F5F7] text-[#1D1D1F] overflow-hidden">
      <TopToolbar
        url={browserState.url}
        canGoBack={browserState.canGoBack}
        canGoForward={browserState.canGoForward}
        isLoading={browserState.isLoading}
        isWelcome={isWelcome}
        mode={mode}
        isPanelOpen={isPanelOpen}
        onNavigate={(url) => handleOpenUrl(url)}
        onGoHome={handleGoHome}
        onGoBack={() => window.electronAPI.goBack()}
        onGoForward={() => window.electronAPI.goForward()}
        onReloadOrStop={() => {
          if (browserState.isLoading) {
            window.electronAPI.stop();
          } else {
            window.electronAPI.reload();
          }
        }}
        onModeChange={setMode}
        onTogglePanel={() => setIsPanelOpen((prev) => !prev)}
      />

      {showUpdateBanner && updateState && (
        <div className="bg-white border-b border-[#E5E5EA] px-4 py-2 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {updateState.status === 'error' ? (
              <AlertCircle className="w-4 h-4 text-[#FF3B30] shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#007AFF] shrink-0" />
            )}
            <span className="text-[#1D1D1F] font-medium truncate">
              {updateState.message}
            </span>
            {updateState.status === 'downloading' && typeof updateState.percent === 'number' && (
              <div className="w-28 h-1.5 bg-[#E5E5EA] rounded-full overflow-hidden shrink-0">
                <div
                  className="h-full bg-[#007AFF] transition-all"
                  style={{ width: `${updateState.percent}%` }}
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {updateState.status === 'available' && (
              <button
                type="button"
                onClick={() => window.electronAPI.downloadUpdate()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] text-white font-medium transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>立即下载</span>
              </button>
            )}
            {updateState.status === 'downloaded' && (
              <button
                type="button"
                onClick={() => window.electronAPI.quitAndInstallUpdate()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#34C759] hover:bg-[#2EB350] text-white font-medium transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重启并更新</span>
              </button>
            )}
            {updateState.status === 'error' && (
              <button
                type="button"
                onClick={() => window.electronAPI.openReleasesPage()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#1D1D1F] font-medium transition cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>前往 Releases</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              className="p-1 rounded-md text-[#8E8E93] hover:text-[#1D1D1F] hover:bg-[#F2F2F7] transition cursor-pointer"
              title="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        <div
          ref={browserContainerRef}
          className="flex-1 bg-[#F5F5F7] relative min-w-0"
        >
          {isWelcome && <WelcomeView onOpenUrl={handleOpenUrl} />}
        </div>
        {isPanelOpen && (
          <RightPanel
            mode={mode}
            currentTitle={browserState.title}
            currentUrl={browserState.url}
            onOpenTutorial={handleGoHome}
            onCheckUpdates={() => {
              setBannerDismissed(false);
              void window.electronAPI.checkForUpdates();
            }}
          />
        )}
      </div>
    </div>
  );
}

export default App;
