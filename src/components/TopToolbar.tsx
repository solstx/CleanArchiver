import { useEffect, useState, FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  X,
  Globe,
  Home,
  Sparkles,
  BookOpen,
  ScrollText,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import type { AppMode } from '../types/electron';

interface TopToolbarProps {
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
  isWelcome: boolean;
  mode: AppMode;
  isPanelOpen: boolean;
  onNavigate: (url: string) => void;
  onGoHome: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onReloadOrStop: () => void;
  onModeChange: (mode: AppMode) => void;
  onTogglePanel: () => void;
}

const MODE_OPTIONS: { id: AppMode; label: string; icon: typeof Sparkles }[] = [
  { id: 'clean', label: '网页去噪', icon: Sparkles },
  { id: 'paged', label: '自动翻页', icon: BookOpen },
  { id: 'scroll', label: '纵向长截屏', icon: ScrollText },
];

export function TopToolbar({
  url,
  canGoBack,
  canGoForward,
  isLoading,
  isWelcome,
  mode,
  isPanelOpen,
  onNavigate,
  onGoHome,
  onGoBack,
  onGoForward,
  onReloadOrStop,
  onModeChange,
  onTogglePanel,
}: TopToolbarProps) {
  const [inputUrl, setInputUrl] = useState(url);

  useEffect(() => {
    setInputUrl(isWelcome ? '' : url);
  }, [url, isWelcome]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputUrl.trim();
    if (!trimmed) return;
    const normalized = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    onNavigate(normalized);
  };

  return (
    <header className="h-14 bg-white/95 backdrop-blur border-b border-[#E5E5EA] px-4 flex items-center gap-3 shrink-0">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onGoBack}
          disabled={!canGoBack || isWelcome}
          title="后退"
          className="p-2 rounded-lg text-[#1D1D1F] hover:bg-[#F2F2F7] disabled:opacity-30 disabled:hover:bg-transparent transition cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onGoForward}
          disabled={!canGoForward || isWelcome}
          title="前进"
          className="p-2 rounded-lg text-[#1D1D1F] hover:bg-[#F2F2F7] disabled:opacity-30 disabled:hover:bg-transparent transition cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onReloadOrStop}
          disabled={isWelcome}
          title={isLoading ? '停止加载' : '刷新'}
          className="p-2 rounded-lg text-[#1D1D1F] hover:bg-[#F2F2F7] disabled:opacity-30 disabled:hover:bg-transparent transition cursor-pointer"
        >
          {isLoading ? (
            <X className="w-4 h-4 text-[#FF3B30]" />
          ) : (
            <RotateCw className="w-4 h-4" />
          )}
        </button>
        <button
          type="button"
          onClick={onGoHome}
          title="欢迎主页 / 使用教程"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
            isWelcome
              ? 'bg-[#007AFF]/10 text-[#007AFF]'
              : 'text-[#1D1D1F] hover:bg-[#F2F2F7]'
          }`}
        >
          <Home className="w-4 h-4" />
          <span className="hidden sm:inline">主页</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex-1 max-w-2xl mx-auto flex items-center">
        <div className="w-full flex items-center bg-[#F5F5F7] border border-transparent focus-within:bg-white focus-within:border-[#007AFF] focus-within:ring-4 focus-within:ring-[#007AFF]/15 rounded-full px-3.5 py-1.5 transition">
          <Globe className="w-3.5 h-3.5 text-[#8E8E93] mr-2 shrink-0" />
          <input
            type="text"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="输入网页地址，例如 weread.qq.com"
            className="w-full bg-transparent text-xs text-[#1D1D1F] placeholder-[#8E8E93] focus:outline-none select-text"
          />
        </div>
      </form>

      <div className="flex items-center gap-2">
        <div className="flex items-center bg-[#F2F2F7] p-1 rounded-xl border border-[#E5E5EA]">
          {MODE_OPTIONS.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onModeChange(item.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-white text-[#007AFF] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onTogglePanel}
          title={isPanelOpen ? '折叠控制面板' : '展开控制面板'}
          className="p-2 rounded-lg text-[#1D1D1F] hover:bg-[#F2F2F7] transition cursor-pointer"
        >
          {isPanelOpen ? (
            <PanelRightClose className="w-4 h-4" />
          ) : (
            <PanelRightOpen className="w-4 h-4" />
          )}
        </button>
      </div>
    </header>
  );
}
