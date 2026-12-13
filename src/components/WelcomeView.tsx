import { useState, FormEvent } from 'react';
import {
  Sparkles,
  BookOpen,
  ScrollText,
  ArrowRight,
  Globe,
  ExternalLink,
} from 'lucide-react';
import type { AppMode } from '../types/electron';

interface WelcomeViewProps {
  onOpenUrl: (url: string, targetMode?: AppMode) => void;
}

const QUICK_LINKS: { label: string; url: string; mode: AppMode; desc: string }[] = [
  {
    label: '微信读书',
    url: 'https://weread.qq.com',
    mode: 'paged',
    desc: '自动翻页转 PDF',
  },
  {
    label: 'Google Play Books',
    url: 'https://play.google.com/books',
    mode: 'paged',
    desc: '自动翻页转 PDF',
  },
  {
    label: '维基百科示例',
    url: 'https://zh.wikipedia.org/wiki/Electron',
    mode: 'clean',
    desc: '网页去噪与导出',
  },
];

export function WelcomeView({ onOpenUrl }: WelcomeViewProps) {
  const [urlInput, setUrlInput] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (urlInput.trim()) {
      onOpenUrl(urlInput.trim());
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[#F5F5F7] px-8 py-10">
      <div className="max-w-4xl mx-auto flex flex-col items-center">
        {/* 品牌标题区 */}
        <div className="text-center max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-[#E5E5EA] text-xs font-medium text-[#007AFF] shadow-sm mb-4">
            <Sparkles className="w-3.5 h-3.5" />
            <span>CleanArchiver v1.1</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-[#1D1D1F]">
            纯净归档网页，自动把电子书转为高清 PDF
          </h1>
          <p className="mt-2.5 text-sm text-[#6E6E73] leading-relaxed">
            内置持久化登录浏览器，一次登录即可在「网页去噪」「自动翻页」「纵向长截屏」三大模式间自由切换。
          </p>
        </div>

        {/* 大号网址输入框 */}
        <form onSubmit={handleSubmit} className="w-full max-w-2xl mt-7">
          <div className="flex items-center bg-white border border-[#D1D1D6] focus-within:border-[#007AFF] focus-within:ring-4 focus-within:ring-[#007AFF]/15 rounded-2xl px-4 py-2.5 shadow-sm transition">
            <Globe className="w-5 h-5 text-[#8E8E93] mr-3 shrink-0" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="粘贴或输入网页地址（例如 weread.qq.com 或 https://...）"
              className="flex-1 bg-transparent text-sm text-[#1D1D1F] placeholder-[#8E8E93] focus:outline-none select-text"
            />
            <button
              type="submit"
              className="ml-2 px-4 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shrink-0"
            >
              <span>打开网页</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>

        {/* 快捷体验入口 */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <span className="text-xs text-[#6E6E73] mr-1">快捷体验：</span>
          {QUICK_LINKS.map((item) => (
            <button
              key={item.url}
              type="button"
              onClick={() => onOpenUrl(item.url, item.mode)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E5E5EA] text-xs font-medium text-[#1D1D1F] shadow-sm transition cursor-pointer"
            >
              <span>{item.label}</span>
              <span className="text-[11px] text-[#8E8E93]">· {item.desc}</span>
              <ExternalLink className="w-3 h-3 text-[#8E8E93]" />
            </button>
          ))}
        </div>

        {/* 三大核心模式教程卡片 */}
        <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-4 mt-10">
          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-5 shadow-sm flex flex-col">
            <div className="w-10 h-10 rounded-xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center mb-4">
              <Sparkles className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-[#1D1D1F]">1. 网页去噪与导出</h2>
            <p className="mt-1 text-xs text-[#6E6E73] mb-3">适合长文章、新闻报道、技术博客</p>
            <ol className="text-xs text-[#3A3A3C] space-y-2 leading-relaxed mt-auto">
              <li>① 打开目标文章网页</li>
              <li>② 点击「智能去噪」剥离广告，用橡皮擦微调</li>
              <li>③ 导出高清 PDF、离线 HTML 或 Markdown</li>
            </ol>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-5 shadow-sm flex flex-col">
            <div className="w-10 h-10 rounded-xl bg-[#34C759]/12 text-[#248A3D] flex items-center justify-center mb-4">
              <BookOpen className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-[#1D1D1F]">2. 电子书自动翻页</h2>
            <p className="mt-1 text-xs text-[#6E6E73] mb-3">适合微信读书、Google Play Books 等</p>
            <ol className="text-xs text-[#3A3A3C] space-y-2 leading-relaxed mt-auto">
              <li>① 登录阅读平台并打开书籍第 1 页</li>
              <li>② 框选正文区域，设置翻页键或点选下一页按钮</li>
              <li>③ 点击「开始采集」，自动翻页并合成 PDF</li>
            </ol>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E5EA] p-5 shadow-sm flex flex-col">
            <div className="w-10 h-10 rounded-xl bg-[#FF9500]/12 text-[#C93400] flex items-center justify-center mb-4">
              <ScrollText className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-[#1D1D1F]">3. 纵向长截屏</h2>
            <p className="mt-1 text-xs text-[#6E6E73] mb-3">适合保留完整原貌的长网页与报表</p>
            <ol className="text-xs text-[#3A3A3C] space-y-2 leading-relaxed mt-auto">
              <li>① 打开需要完整保存的长网页</li>
              <li>② 一键开启无缝滚动截屏（自动隐藏悬浮栏）</li>
              <li>③ 直接导出为多页 PDF 或单张高清长图 PNG</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
