// headlessShellPreload.mjs — 子行程預載件(node --import):Chromium 系瀏覽器改走 Playwright 受管之 headless shell,安裝版瀏覽器一律攔下(不帶 .test. 中綴)
//
// 用途:unit-flow-capture 之瀏覽器案(預設測試不得啟動安裝版 Chrome／Edge,不得跳出有頭視窗)。瀏覽器階梯之子行程(src/fetchers/fetch_web_cli.mjs)
//   經 w-fetch-web 以 channel:'chrome' 啟動系統 Chrome;本件以兩層處置:
//   ①w-playwright 之 setBrowserTypeForTest 替身:收到合併後選項即去掉 channel,以 next() 改啟動 headless shell;
//   ②子行程層攔截(installedBrowserGuard):headless shell 以外之瀏覽器執行檔一律拒絕起行程(①未生效——例如依賴樹出現第二份 w-playwright——時仍不會啟動安裝版)。
// 紀錄:環境變數 WKC_BROWSER_LOG 指向之檔,一行一筆 JSON:
//   { kind:'preload', cli }(各行程載入時;cli 為 true 表示已裝替身)、{ kind:'redirect', channel, headless }、{ kind:'spawn', exe, verdict:'allow'|'block' }
// 用法:父行程設 NODE_OPTIONS=--import=<本檔之 file URL> 與 WKC_BROWSER_LOG(見 captureTestKit.useHeadlessShell);子行程繼承。

import fs from 'fs'
import path from 'path'
import { blockInstalledBrowsers } from './installedBrowserGuard.mjs'

const logFile = process.env.WKC_BROWSER_LOG || ''
const rec = (o) => {
    if (logFile) fs.appendFileSync(logFile, `${JSON.stringify(o)}\n`)
}

blockInstalledBrowsers((e) => rec({ kind: 'spawn', ...e }))

// 只在瀏覽器 CLI 子行程載入 w-playwright(其他子行程只掛攔截,不增加載入時間)
const cli = path.basename(String(process.argv[1] || '')) === 'fetch_web_cli.mjs'
if (cli) {
    const wpw = (await import('w-playwright')).default
    wpw.setBrowserTypeForTest({
        launch: (o, next) => {
            rec({ kind: 'redirect', channel: o.channel || '', headless: o.headless })
            const shell = { ...o, headless: true }
            delete shell.channel
            return next(shell)
        },
    })
}
rec({ kind: 'preload', cli })
