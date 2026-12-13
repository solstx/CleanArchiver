# CleanArchiver

跨平台（macOS / Windows）桌面网页归档与阅读器导出工具，基于 Electron + Vite + React + TypeScript + Tailwind CSS 构建，**零 C++ 原生依赖**。

## 核心功能模式

### 1. 模式一：普通网页极致去噪与私有化
- **智能去噪**：基于 `@mozilla/readability` 与 `DOMPurify` 剥离广告、侧边栏与技术噪声，支持现代新闻站头图（Hero Image）自动识别与懒加载图片还原。
- **包含图片开关**：支持一键切换图文版 / 纯文字精简版。
- **三套阅读主题**：支持「清雅白」「护眼暖纸」「静谧深色」实时切换，打印导出自动切换为省墨白底。
- **手动橡皮擦**：悬停高亮、点击删除任意残留元素，支持 `Cmd/Ctrl + Z` 逐步撤销。
- **多格式导出**：高清可选中文字 PDF、单文件离线 HTML（内联 CSS 与图片）、Markdown（`.md`）。

### 2. 模式二：横向自动翻页转 PDF
- **可视化正文裁剪框**：拖拽框选阅读正文区域，避开顶部栏与侧边栏。
- **双模式翻页 + CDP 穿透**：支持键盘按键（`ArrowRight` / `ArrowLeft` / `Space` / `PageDown`）与元素拾取（支持穿透跨域 `iframe` 记录精确坐标），底层通过 Electron CDP（`wc.debugger`）派发原生事件。
- **防内存崩溃流式落盘**：逐帧比对（`pngjs` + `pixelmatch`），每页直接以 JPEG 写入 `os.tmpdir()`，连续 3 次无变化自动判定末页停止，最后通过 `pdf-lib` 流式合成 PDF 并清理临时目录。

### 3. 模式三：纵向长截屏
- **自动滚动截屏**：从第 2 屏起自动隐藏 `position: fixed` / `sticky` 悬浮导航栏，最后一屏自动裁切重叠部分，截完恢复原页面位置与样式。
- **双格式导出**：支持导出长截屏 PDF 或纯 JS `pngjs` 拼接的单张完整长图 PNG。

## 快捷键说明
- `Cmd/Ctrl + Z`：在「手动橡皮擦」开启时，撤销上一次删除的页面元素。
- `Esc`：退出裁剪框选或下一页元素拾取遮罩。

## 本地开发

```bash
npm install
npm run dev
```

## 跨平台打包与自动更新

```bash
# macOS (生成 .dmg 安装包至 release/ 目录)
npm run build:mac

# Windows (生成 .exe NSIS 安装包至 release/ 目录)
npm run build:win
```

### 发布与自动更新说明
1. 在 `package.json` 的 `build.publish` 中将 `owner` 和 `repo` 修改为你的 GitHub 仓库。
2. 同步更新 `electron/updater.ts` 中的 `DEFAULT_RELEASES_URL` 为你的仓库 Releases 地址。
3. 打包时设置 `GH_TOKEN` 环境变量并执行 `npm run build -- --publish always`，即可自动上传安装包及 `latest.yml` / `latest-mac.yml` 到 GitHub Releases，客户端将自动检测并提示更新。
