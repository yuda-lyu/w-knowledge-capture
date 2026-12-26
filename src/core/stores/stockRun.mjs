// stockRun.mjs — 存量處置之一次套用:先記帳列、再寫集合;寫入未生效者作廢,中斷者於再執行時接續(內部小件,不列入主入口)
//
// 【先記後寫】帳列先於集合之寫入(core/stores/stockLedger 檔頭【先記後寫之作廢列與 seq】):帳寫不進即不寫集合,故集合之每一處改動皆有帳可回退。
//   帳列已記而集合未變者附作廢列(voided)——該列不再列於帳;集合已變而其後之步驟(回讀)失敗者帳列照留,列為未完,再執行時接續。
// 【標記檔】<處置帳>.<名>-apply.json:第一次記帳前建立,正常結束而沒有未完之列即刪除,有者只留那些列;行程中止者整份留下。處置帳記的是「寫過什麼」,
//   看不出某次執行有沒有做完、結果有沒有交給呼叫端:沒有標記檔,中止前已寫之件於再執行時只見「已合格」,呼叫端永遠不知道它被處置過
//   (其筆記亦無人處置)。刪除或收窄失敗不算錯:下次多接續一遍(各步皆可重複)、結果多交一次,不會少交。壞檔即拋(不得當成沒有未完之執行)。
//   未給處置帳者沒有標記檔,亦無從接續。
// 【中斷之列之判定】(valueStateOf、holdStateOf)以現值比帳列之 before／after:done 已為處置後;partial 只寫了一部分;unwritten 仍為處置前;changed 其後已由
//   他處改動,或記錄已不在——不動,帳列照留(回退時報衝突)。

import fs from 'fs'
import isarr from 'wsemi/src/isarr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import { errText } from '../util/errText.mjs'
import { writeFileAtomic } from '../util/fileIo.mjs'
import { strOf as s, sameValue } from '../util/values.mjs'
import { stockLedgerRowsOf, stockLedgerWriter, appendRollbackRow, rollbackPlanOf } from './stockLedger.mjs'

/**
 * 帳列之鍵(同一次處置之同一列)
 *
 * @param {Object} r 輸入帳列 { at, seq?, object, id }
 * @returns {String} 回傳鍵
 * @example
 * console.log(rowKeyOf({ at: 'T', seq: 0, object: 'doc', id: 'd1' }), rowKeyOf({ at: 'T', object: 'doc', id: 'd1' }))
 * // => T|0|doc|d1 T||doc|d1
 */
export function rowKeyOf(r) {
    return `${r?.at}|${r?.seq ?? ''}|${r?.object}|${r?.id}`
}

/**
 * 值列之現況(檔頭【中斷之列之判定】);處置前後相同之單位不計
 *
 * @param {Object|null} cur 輸入現值記錄(null＝不在)
 * @param {Object} row 輸入帳列(取 before、after)
 * @returns {Object} 回傳 { state:'done'|'partial'|'unwritten'|'changed', rest:Object(partial 時尚未寫入之單位與其處置後之值) }
 * @throws {Error} 帳列缺 after(非物件)時拋出
 * @example
 * const row = { before: { status: 'noted' }, after: { status: 'skip', dupOf: 'd1' } }
 * console.log(valueStateOf({ status: 'skip', dupOf: 'd1' }, row).state, valueStateOf({ status: 'noted' }, row).state, valueStateOf({ status: 'gone' }, row).state)
 * // => done unwritten changed
 * console.log(valueStateOf({ status: 'noted', dupOf: 'd1' }, row))
 * // => { state: 'partial', rest: { status: 'skip' } }
 */
export function valueStateOf(cur, row) {
    const p = rollbackPlanOf(cur, row)
    if (!cur || p.conflict.length) return { state: 'changed', rest: {} }
    const before = isobj(row.before) ? row.before : {}
    const rest = p.done.filter((k) => !sameValue(before[k], row.after[k]))
    if (!rest.length) return { state: 'done', rest: {} }
    if (!p.restore.length) return { state: 'unwritten', rest: {} }
    return { state: 'partial', rest: Object.fromEntries(rest.map((k) => [k, row.after[k]])) }
}

/**
 * 待判列(登錄列 hold、結案列 hold-resolved)之現況(檔頭【中斷之列之判定】)
 *
 * @param {Object|null} cur 輸入登錄之現值(null＝無此登錄)
 * @param {Object} row 輸入帳列(取 at、object、before.hold)
 * @returns {String} 回傳 'done'(仍為該次所登錄或所結者)、'unwritten'(與登錄前相同)或 'changed'
 * @example
 * const row = { at: 'T1', object: 'hold', id: 'k', before: { hold: null } }
 * console.log(holdStateOf({ status: 'open', since: 'T1' }, row), holdStateOf(null, row), holdStateOf({ status: 'waived', since: 'T1' }, row))
 * // => done unwritten changed
 */
export function holdStateOf(cur, row) {
    if (row.object === 'hold-resolved' ? cur?.status === 'resolved' && cur.resolvedAt === row.at : cur?.status === 'open' && cur.since === row.at) return 'done'
    return sameValue(cur ?? null, row.before?.hold ?? null) ? 'unwritten' : 'changed'
}

/**
 * 讀標記檔(檔頭【標記檔】)
 *
 * @param {String} file 輸入標記檔路徑(空字串＝沒有)
 * @returns {Object} 回傳 { ats:Array(中止之執行之時刻), rows:Array(未完之帳列之鍵), exists:Boolean }
 * @throws {Error} 存在而讀不到或無法解析時拋出
 */
function readMark(file) {
    const none = { ats: [], rows: [], exists: false }
    if (!file) return none
    try {
        const v = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (!isobj(v) || !isarr(v.ats) || !isarr(v.rows)) throw new Error('形狀不符')
        return { ats: v.ats, rows: v.rows, exists: true }
    }
    catch (e) {
        if (e?.code === 'ENOENT') return none
        throw new Error(`未完之存量處置之標記檔讀不到或無法解析（${file}）：${errText(e)}`)
    }
}

/**
 * 開始一次套用(檔頭)
 *
 * @param {String} ledgerFile 輸入處置帳絕對路徑(空字串＝不落檔、無從接續)
 * @param {String} name 輸入標記檔之名(各工作不同,如 'cs10')
 * @param {String} at 輸入本次處置之時刻
 * @param {Function} keep 輸入 (列)=>Boolean:本工作之列
 * @returns {Object} 回傳 {
 *   open:Array(前次未完之帳列;依檔內順序),
 *   rows:Array(本次之帳列:所記者與接續完成者;作廢者不在內),
 *   log:(列)=>列(記一列;失敗即拋,呼叫端不得寫集合),
 *   resumed:(列)=>void(前次之列於本次接續完成),
 *   drop:(列, 原因)=>void(附作廢列;失敗即拋),
 *   keepOpen:(列)=>void(仍未完,留待再執行),
 *   settle:async (列, 判定)=>void(記帳後失敗之列:判定〔async (列) => 現況〕為 unwritten 者作廢,其餘及作廢不成者留待再執行),
 *   end:()=>void(正常結束) }
 * @throws {Error} 標記檔讀不到或無法解析、或處置帳讀不到(非不存在)時拋出(先於任何寫入)
 * @example
 * need test in nodejs.
 *
 * const run = stockRunOf(ledgerFile, 'cs10', at, isCs10Row)
 * const row = run.log({ object: 'doc', id: 'd1', stds: ['CS10'], before, after })
 * // …寫集合、回讀;失敗則 await run.settle(row, stateOf)…
 * run.end()
 */
export function stockRunOf(ledgerFile, name, at, keep) {
    const file = isestr(ledgerFile) ? `${ledgerFile}.${name}-apply.json` : ''
    const prior = readMark(file)
    const open = prior.exists
        ? stockLedgerRowsOf(ledgerFile, { allowBad: true, keep }).filter((r) => prior.ats.includes(r.at) || prior.rows.includes(rowKeyOf(r)))
        : []
    const w = stockLedgerWriter(ledgerFile, at, { seq: true })
    const left = new Set()
    let begun = false
    let exists = prior.exists
    const save = (ats, rows) => writeFileAtomic(file, JSON.stringify({ ats, rows }))
    const drop = (row, why) => {
        appendRollbackRow(ledgerFile, row, at, { voided: why })
        const i = w.rows.indexOf(row)
        if (i >= 0) w.rows.splice(i, 1)
    }
    const keepOpen = (row) => {
        left.add(rowKeyOf(row))
    }
    return {
        open,
        rows: w.rows,
        log: (row) => {
            if (file && !begun) {
                save([...prior.ats, at], prior.rows)
                begun = true
                exists = true
            }
            return w.log(row)
        },
        resumed: (row) => {
            w.rows.push(row)
        },
        drop,
        keepOpen,
        settle: async (row, stateOf) => {
            try {
                if (await stateOf(row) === 'unwritten') return drop(row, 'write-failed')
            }
            catch {
                // 現值讀不到或作廢列寫不進:留待再執行
            }
            keepOpen(row)
        },
        end: () => {
            if (!exists) return
            try {
                if (left.size) save([], [...left])
                else fs.unlinkSync(file)
            }
            catch {
                // 檔頭【標記檔】:留著者下次多接續一遍
            }
        },
    }
}

/**
 * 待判登錄之鍵所指之物件 id(`<物件>:<id>:<標準>` 之中段;id 可含冒號)
 *
 * @param {String} key 輸入登錄鍵
 * @returns {String} 回傳物件 id
 * @example
 * console.log(holdOidOf('label:a:b:CS12'))
 * // => a:b
 */
export function holdOidOf(key) {
    return s(key).split(':').slice(1, -1).join(':')
}

export default { rowKeyOf, valueStateOf, holdStateOf, stockRunOf, holdOidOf }
