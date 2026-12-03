// installedBrowserGuard.mjs — 子行程內攔下 headless shell 以外之瀏覽器啟動(子行程預載件共用;不帶 .test. 中綴)
//
// 判定依執行檔名(不分大小寫):headless shell(chrome-headless-shell／headless_shell)放行;其餘名稱含 chrome、chromium、msedge、
//   Microsoft Edge 者一律拒絕起行程(涵蓋 Windows 之 chrome.exe／msedge.exe、Linux 之 google-chrome／chromium、macOS 之「Google Chrome」「Microsoft Edge」);
//   其他程式不干預。只攔非同步之起行程(child_process 之 spawn／execFile／fork,即 Playwright 啟動瀏覽器之方式),不攔 *Sync 系。

import cp from 'node:child_process'

const HEADLESS_SHELL = /^(chrome-headless-shell|headless_shell)(\.exe)?$/i
const BROWSER_LIKE = /chrome|chromium|msedge|microsoft[ _-]?edge/i

/**
 * 依執行檔路徑分類
 *
 * @param {String} file 輸入執行檔路徑或名稱
 * @returns {String} 回傳 'headless-shell'、'browser'(須攔)或 'other'
 */
export function judgeExe(file) {
    const base = String(file || '').split(/[\\/]/).pop()
    if (HEADLESS_SHELL.test(base)) return 'headless-shell'
    return BROWSER_LIKE.test(base) ? 'browser' : 'other'
}

/**
 * 掛上本行程之攔截(替換 ChildProcess.prototype.spawn);每次遇 headless shell 或被攔者呼叫 onSpawn
 *
 * @param {Function} [onSpawn] 輸入 ({ exe, verdict: 'allow'|'block' }) => undefined
 * @returns {undefined}
 */
export function blockInstalledBrowsers(onSpawn = () => {}) {
    const orig = cp.ChildProcess.prototype.spawn
    cp.ChildProcess.prototype.spawn = function(options) {
        const exe = String(options?.file || '').split(/[\\/]/).pop()
        const cls = judgeExe(exe)
        if (cls === 'headless-shell') {
            onSpawn({ exe, verdict: 'allow' })
        }
        else if (cls === 'browser') {
            onSpawn({ exe, verdict: 'block' })
            throw new Error(`installedBrowserGuard：已攔下安裝版瀏覽器之啟動（${exe}）`)
        }
        return orig.call(this, options)
    }
}
