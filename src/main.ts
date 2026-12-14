import './app.css'
import { mount } from 'svelte'
import { initErrorReporting } from './lib/errorMonitor'
import {
  collectPrecacheAssetUrls,
  listenForShellUpdate,
  registerServiceWorker,
} from './lib/serviceWorkerClient'
import { toastStore } from './lib/toast'
import { deleteLegacyTrustedIconDatabase, migrateLegacyIconCopies } from './lib/legacyIconCopyMigration'
import App from './App.svelte'
import { installBrowserThemeColor } from './lib/browserThemeColor'
import { initAppServices } from './lib/appServices'
import { warmIconLocalStore } from './lib/iconLocalStore'

const stopThemeColor = installBrowserThemeColor(document)
if (import.meta.hot) import.meta.hot.dispose(stopThemeColor)

initErrorReporting()
// 模块之间的回调接线（会话生命周期 → 本地图标库 / 图标 key），须先于挂载。
initAppServices()
// 尽早打开图标本地库（IndexedDB 打开是异步的，放在挂载前可与数据请求、渲染并行）。
warmIconLocalStore()
void migrateLegacyIconCopies()
void deleteLegacyTrustedIconDatabase()

const app = mount(App, {
  target: document.getElementById('app')!,
})

// PWA：仅在生产构建中注册 Service Worker（开发模式下避免缓存干扰热更新）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // 新版外壳缓存完整后会通知已打开的页面，消息可能早于 window load。
  listenForShellUpdate(navigator.serviceWorker, () => {
    toastStore.addToast('已检测到新版本，刷新页面即可使用。', 'info', { duration: 10000 })
  })

  window.addEventListener('load', () => {
    void registerServiceWorker(navigator.serviceWorker, () => collectPrecacheAssetUrls(performance))
  })
}

export default app
