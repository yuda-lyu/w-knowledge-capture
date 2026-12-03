// tzRunner.mjs — 多時區測試之子行程執行器(不帶 .test. 中綴)
//
// 時區以子行程之環境變數 TZ 指定(行程啟動時即生效);子行程回報自己實際之偏移(offset＝分鐘,東為正),由呼叫端斷言時區確已生效。
// 不用 shell 之 TZ=區/城 前置寫法:Git Bash 不把含斜線之值傳給原生程式,看似通過而其實沒換時區。
// 模式:
//   produced-now          makeProduced 未給 at 之結果:{ offset, before, at, after }
//   reset-start <JSON>    resetStartMs 逐筆:參數為 [[ms, resetUtcHour], …];回 { offset, results }
//   produced-switch <JSON> 同一行程內依序把 process.env.TZ 換成各時區後 makeProduced(未給 at):回 [{ offset, at }, …]

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeProduced } from '../../src/core/ops/provenance.mjs'
import { resetStartMs } from '../../src/core/ai/poolQuota.mjs'

const SELF = fileURLToPath(import.meta.url)

/**
 * 固定偏移(無日光節約)之時區與其偏移分鐘數(東為正);測試以此斷言子行程之時區確已生效
 *
 * @type {Array<Array>}
 */
export const FIXED_ZONES = [['UTC', 0], ['Asia/Taipei', 480], ['Asia/Kolkata', 330], ['Asia/Kathmandu', 345], ['America/Phoenix', -420], ['Pacific/Kiritimati', 840], ['Etc/GMT+12', -720]]

/**
 * 於指定時區之子行程執行一個模式
 *
 * @param {String} zone 輸入時區名稱(寫入子行程之 TZ)
 * @param {String} mode 輸入模式('produced-now'、'reset-start')
 * @param {*} [arg] 輸入模式參數(以 JSON 傳給子行程)
 * @returns {Object} 回傳子行程輸出之物件
 * @throws {Error} 子行程失敗或輸出不可解析時拋出
 */
export function runInZone(zone, mode, arg = null) {
    const p = spawnSync(process.execPath, [SELF, mode, JSON.stringify(arg)], { env: { ...process.env, TZ: zone }, encoding: 'utf8', windowsHide: true, timeout: 30000 })
    if (p.status !== 0) throw new Error(`tzRunner(${zone}, ${mode}) 失敗：status ${p.status} ${String(p.stderr || p.error || '').slice(0, 300)}`)
    return JSON.parse(p.stdout)
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === SELF
if (isMain) {
    const [mode, raw] = process.argv.slice(2)
    const arg = JSON.parse(raw || 'null')
    const offset = 0 - new Date().getTimezoneOffset() // 用減法以免 UTC 得 -0
    if (mode === 'produced-now') {
        const before = Date.now()
        const p = makeProduced({ stamp: null, stage: 'note-write', seat: null, provider: null, pkg: 'w-demo-kb@1.0.10' })
        const after = Date.now()
        process.stdout.write(JSON.stringify({ offset, before, at: p.at, after }))
    }
    else if (mode === 'reset-start') {
        process.stdout.write(JSON.stringify({ offset, results: arg.map(([ms, h]) => resetStartMs(ms, h)) }))
    }
    else if (mode === 'produced-switch') {
        const out = arg.map((zone) => {
            process.env.TZ = zone // Node 於指派時即換本行程之本地時區
            return { offset: 0 - new Date().getTimezoneOffset(), at: makeProduced({ stamp: null, stage: 'note-write', seat: null, provider: null, pkg: 'w-demo-kb@1.0.10' }).at }
        })
        process.stdout.write(JSON.stringify(out))
    }
    else {
        throw new Error(`tzRunner: 未知模式 ${mode}`)
    }
}
