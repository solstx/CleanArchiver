import type { ElectronAPI } from '../../electron/preload';

export type AppMode = 'clean' | 'paged' | 'scroll';

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
