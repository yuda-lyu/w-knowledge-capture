// tzRunner.mjs — 多時區測試之子行程執行器(不帶 .test. 中綴)
//
// 時區以子行程之環境變數 TZ 指定(行程啟動時即生效);子行程回報自己實際之偏移(offset＝分鐘,東為正),由呼叫端斷言時區確已生效。
// 不用 shell 之 TZ=區/城 前置寫法:Git Bash 不把含斜線之值傳給原生程式,看似通過而其實沒換時區。
// 模式:
//   produced-now          makeProduced 未給 at 之結果:{ offset, before, at, after }
//   reset-start <JSON>    resetStartMs 逐筆:參數為 [[ms, resetUtcHour], …];回 { offset, results }
//   produced-switch <JSON> 同一行程內依序把 process.env.TZ 換成各時區後 makeProduced(未給 at):回 [{ offset, before, at, after }, …]
//   produced-at <JSON>    明給之 at 逐筆交 makeProduced:參數 { probeMs, ats };回 { offset, probeOffset(probeMs 當時之本機偏移), accepted:[布林…] }
//   time-params <JSON>    時刻參數收嚴之各入口於本時區之結果:參數 { probeMs, ledger(處置帳路徑) };回 { offset, probeOffset, got:{…} }
//   produced-dayjs-locale 呼叫端把 dayjs 全域語系設為非拉丁數字(外掛 preParsePostFormat＋ar;取 wsemi 所用之同一份)後 makeProduced(未給 at):回 { offset, probe, at }

import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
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
 * @param {String} mode 輸入模式(見檔頭〈模式〉)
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
            const before = Date.now()
            const p = makeProduced({ stamp: null, stage: 'note-write', seat: null, provider: null, pkg: 'w-demo-kb@1.0.10' })
            const after = Date.now()
            return { offset: 0 - new Date().getTimezoneOffset(), before, at: p.at, after }
        })
        process.stdout.write(JSON.stringify(out))
    }
    else if (mode === 'produced-at') {
        const accepted = arg.ats.map((at) => {
            try {
                return makeProduced({ stamp: null, stage: 'note-write', seat: null, provider: null, pkg: 'w-demo-kb@1.0.10', at }).at === at
            }
            catch (e) {
                if (/^invalid o\.at: /.test(e.message)) return false
                throw e
            }
        })
        process.stdout.write(JSON.stringify({ offset, probeOffset: 0 - new Date(arg.probeMs).getTimezoneOffset(), accepted }))
    }
    else if (mode === 'produced-dayjs-locale') {
        // dayjs 非本套件之依賴,src 不引用;此處只為模擬呼叫端之全域設定,自 wsemi 之位置解析以取得同一份
        const req = createRequire(import.meta.resolve('wsemi/package.json'))
        const dayjs = req('dayjs')
        dayjs.extend(req('dayjs/plugin/preParsePostFormat'))
        req('dayjs/locale/ar')
        dayjs.locale('ar')
        const p = makeProduced({ stamp: null, stage: 'note-write', seat: null, provider: null, pkg: 'w-demo-kb@1.0.10' })
        process.stdout.write(JSON.stringify({ offset, probe: dayjs('2026-01-01').format('YYYY'), at: p.at }))
    }
    else if (mode === 'time-params') {
        const E = await import('../../src/WKnowledgeCapture.mjs')
        const { memStore } = await import('./memStore.mjs')
        const messageOf = async (f) => {
            try {
                await f()
                return '(未拋錯)'
            }
            catch (e) {
                return e.message
            }
        }
        const since = '2026-10-05T10:00:00+08:00'
        const noOffset = '2026-10-05T05:00:00'
        const docs = memStore([
            { id: 'on', status: 'dead', deadAt: since },
            { id: 'before', status: 'dead', deadAt: '2026-10-05T09:59:59+08:00' },
            { id: 'legacy', status: 'dead', deadAt: noOffset },
        ])
        const rows = async (opt) => (await E.rejectListOf({ docs }, { objects: ['docs'], ...opt })).rows.map((x) => x.id)
        const holds = [{ oid: 'due', status: 'open', deadline: '2026-10-05T09:59:59+08:00' }, { oid: 'legacy', status: 'open', deadline: noOffset }]
        const got = {
            rejectsSince: await rows({ since }),
            rejectsAll: await rows({}),
            rejectsBad: await messageOf(() => rows({ since: noOffset })),
            ledgerSince: E.parseStockLedger(arg.ledger, { since }).rows.map((x) => x.id),
            ledgerUndated: E.parseStockLedger(arg.ledger, { since }).undated.map((x) => x.id),
            ledgerBad: await messageOf(() => E.parseStockLedger(arg.ledger, { since: noOffset })),
            overdue: E.overdueHolds(holds, since).map((h) => h.oid),
            overdueBad: await messageOf(() => E.overdueHolds(holds, noOffset)),
            deadlineBad: await messageOf(() => E.holdDeadlineOf(noOffset, 1)),
            putBad: await messageOf(() => E.putHold(memStore([]), { object: 'note', oid: 'n', std: 'SS2', reason: 'r', next: 'n', deadline: noOffset }, since)),
            retry: E.retryRequestedOf({ at: '2026-10-05T02:00:00Z', retryRequestedAt: '2026-10-05T03:00:00' }),
            source: E.sourceRecordProblems({ id: 'a', disabledAt: noOffset, windowFrom: since }),
            deferBad: await messageOf(() => E.deferClue({ patch: async () => {} }, { id: 'c' }, { nowIso: noOffset })),
            reprobeBad: await messageOf(() => E.reprobeSources(memStore([]), { nowIso: noOffset })),
        }
        process.stdout.write(JSON.stringify({ offset, probeOffset: 0 - new Date(arg.probeMs).getTimezoneOffset(), got }))
    }
    else {
        throw new Error(`tzRunner: 未知模式 ${mode}`)
    }
}
