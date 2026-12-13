import { Readability } from '@mozilla/readability';
import DOMPurify from 'dompurify';
import TurndownService from 'turndown';

export interface CleanedArticle {
  title: string;
  contentHtml: string;
  siteName?: string;
}

export interface CleanOptions {
  includeImages?: boolean;
}

export function parseAndCleanHtml(
  rawHtml: string,
  baseUrl: string,
  options: CleanOptions = {},
): CleanedArticle {
  const { includeImages = true } = options;
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // 注入 base 标签以确保 Readability 解析相对路径时保留完整地址
  if (baseUrl && !doc.querySelector('base')) {
    const baseEl = doc.createElement('base');
    baseEl.href = baseUrl;
    doc.head.prepend(baseEl);
  }

  // 回填常见懒加载图片属性（含占位 data:image/gif 或 svg）
  doc.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    const isPlaceholder = !src || src.startsWith('data:image/gif') || src.startsWith('data:image/svg');
    if (isPlaceholder) {
      const lazy =
        img.getAttribute('data-src') ||
        img.getAttribute('data-original') ||
        img.getAttribute('data-actualsrc');
      if (lazy) img.setAttribute('src', lazy);
    }
  });

  // 传入克隆副本，避免 Readability 返回 null 时原地破坏兜底 DOM
  const heroImage = includeImages ? extractHeroImage(doc, baseUrl) : null;
  const reader = new Readability(doc.cloneNode(true) as Document);
  const article = reader.parse();

  const rawContent = article?.content || doc.body.innerHTML;
  let sanitized = DOMPurify.sanitize(rawContent, {
    USE_PROFILES: { html: true },
    ADD_TAGS: ['figure', 'figcaption', 'img'],
    ADD_ATTR: ['target', 'src', 'alt', 'title'],
  });

  if (!includeImages) {
    const contentDoc = parser.parseFromString(sanitized, 'text/html');
    contentDoc.querySelectorAll('img, picture, svg').forEach((el) => el.remove());
    contentDoc.querySelectorAll('figure').forEach((fig) => {
      if (!fig.textContent?.trim() && !fig.querySelector('img, picture, svg')) {
        fig.remove();
      }
    });
    sanitized = contentDoc.body.innerHTML;
  } else if (heroImage) {
    const contentDoc = parser.parseFromString(sanitized, 'text/html');
    const imgs = Array.from(contentDoc.querySelectorAll('img'));
    const hasHero = imgs.some((img) => {
      const s = img.getAttribute('src') || '';
      return s === heroImage.src || s.includes(heroImage.src) || heroImage.src.includes(s);
    });
    if (imgs.length === 0 || !hasHero) {
      const fig = contentDoc.createElement('figure');
      fig.className = 'clean-hero-figure';
      const img = contentDoc.createElement('img');
      img.setAttribute('src', heroImage.src);
      if (heroImage.alt) img.setAttribute('alt', heroImage.alt);
      fig.appendChild(img);
      if (heroImage.caption) {
        const cap = contentDoc.createElement('figcaption');
        cap.textContent = heroImage.caption;
        fig.appendChild(cap);
      }
      contentDoc.body.prepend(fig);
      sanitized = contentDoc.body.innerHTML;
    }
  }

  return {
    title: article?.title || doc.title || 'CleanArchiver 文档',
    contentHtml: sanitized,
    siteName: article?.siteName || undefined,
  };
}

interface HeroImage {
  src: string;
  alt?: string;
  caption?: string;
}

function isLikelyLogoOrAvatar(url: string): boolean {
  return /(?:^|\/|_|-)(?:logo|avatar|icon|favicon|badge|brand|default-share)(?:[._/-]|$)/i.test(
    url,
  );
}

function extractHeroImage(doc: Document, baseUrl: string): HeroImage | null {
  const resolveUrl = (raw: string): string => {
    try {
      return baseUrl ? new URL(raw, baseUrl).href : raw;
    } catch {
      return raw;
    }
  };

  // 1. 优先查找 h1 / header / article 附近带有效大图的 figure
  const scopes = [
    doc.querySelector('article'),
    doc.querySelector('main'),
    doc.querySelector('header'),
    doc.querySelector('h1')?.parentElement,
  ].filter(Boolean) as Element[];

  for (const scope of scopes) {
    const figures = Array.from(scope.querySelectorAll('figure'));
    for (const fig of figures) {
      const img = fig.querySelector('img');
      if (!img || img.getAttribute('data-clean-tracking') === '1') continue;
      const src = img.getAttribute('src') || '';
      if (!src || src.startsWith('data:image/gif') || src.startsWith('data:image/svg')) continue;
      const abs = resolveUrl(src);
      if (isLikelyLogoOrAvatar(abs)) continue;
      const caption = fig.querySelector('figcaption')?.textContent?.trim() || undefined;
      return {
        src: abs,
        alt: img.getAttribute('alt') || undefined,
        caption,
      };
    }
  }

  // 2. 回退读取 og:image / twitter:image
  const metaSelectors = [
    'meta[property="og:image"]',
    'meta[property="og:image:url"]',
    'meta[name="twitter:image"]',
    'meta[name="twitter:image:src"]',
  ];
  for (const sel of metaSelectors) {
    const content = doc.querySelector(sel)?.getAttribute('content')?.trim();
    if (!content) continue;
    const abs = resolveUrl(content);
    if (!isLikelyLogoOrAvatar(abs)) {
      return { src: abs };
    }
  }

  return null;
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
});

export function htmlToMarkdown(html: string, title?: string): string {
  const bodyMd = turndown.turndown(html);
  return title ? `# ${title}\n\n${bodyMd}\n` : `${bodyMd}\n`;
}
