// settingsUse.mjs — 子階段與內建之環所用之設定值:於開工時一次檢核(內部小件,不列入主入口)
//
// 【為何集中於開工時】設定經 resolveSettings 者已依型別表檢核;零件庫用法可直接給裸設定。各值若於用到時才驗,前面之環已讀寫集合、已對外請求——
//   停用了來源才發現冷卻天數給錯、抓完文章才發現連結上限給錯。故該段會用到之值於任何集合讀寫與網路探測之前全部驗過。
// 【各環自述所用】環以 usingSettings 附上自己之讀取函數(opt 已給之鍵不讀設定,由各環自行略去);子階段開工時對整條鏈呼叫一次(checkChainSettings)——
//   以 tap 換掉之環不驗、混入自組鏈之內建環照驗,子階段不必另抄一份各環之鍵。單獨使用之環於其第一個讀寫之前呼叫自己之讀取函數。
// 【取值】回傳驗過之值(數字字串已轉為數值),未給者為 undefined,由使用處沿用其預設。
// 【只收數字者】瀏覽器分流與健全閘之門檻由下游直接以數值運算或判型,數字字串會被當成未給或串接成另一個數,故不收(int0、int1)。

import iseint from 'wsemi/src/iseint.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import { settingsReader, countOf, numOf, boolOf, valueOf, funOf } from './captureOptions.mjs'
import { seatProblem, SETTING_TYPES } from './settingsDefault.mjs'
import { gateDetectorProblems } from './util/injectables.mjs'
import { toPatterns } from './util/patterns.mjs'
import { isParamObj } from './util/paramObj.mjs'

/** 附於環上之讀取函數之鍵(符號:認名掛載複製錨點時隨之帶過) */
const USES = Symbol('settingsUse')

/** 進計時器之毫秒數(0＝不設限) */
const TIMER = Object.freeze({ use: 'timer', min: 0 })

/** 只收數值之整數 */
const intOf = (min, use) => (rd, k) => rd.strict(k, undefined, (v) => typeof v === 'number' && iseint(v, { use, min }), `a ${min ? 'positive' : 'non-negative'} integer (a number, not a string)`)

/** 以檢測函數判定之種類 */
const testOf = (test, desc) => (rd, k) => rd.strict(k, undefined, test, desc)

/** 以說明問題之函數判定之種類(合格回空字串);訊息帶其說明(哪一鍵、哪一項不合) */
const whyOf = (problem) => (rd, k, at) => {
    const v = valueOf(rd, k)
    const why = v === undefined ? '' : problem(v)
    if (why) throw new Error(`invalid ${at}.${k}: ${why}`)
    return v
}

/** 樣式清單:非陣列者拋,各項由 toPatterns 驗(訊息帶索引) */
const patternsOf = (rd, k, at) => {
    const v = rd.strict(k, undefined, isarr, 'an array of patterns (RegExp or { p, f? })')
    toPatterns(v, `${at}.${k}`)
    return v
}

/**
 * 設定值之種類(名稱 → 讀取函數 (rd, 鍵, 節之設定路徑) => 值｜undefined)
 *
 * @type {Object}
 */
const KINDS = Object.freeze({
    count1: (rd, k) => countOf(rd, k, undefined),
    count0: (rd, k) => countOf(rd, k, undefined, 0),
    num0: (rd, k) => numOf(rd, k, undefined),
    timer: (rd, k) => rd.strictInt(k, undefined, TIMER, 'a non-negative integer'),
    int1: intOf(1, 'count'),
    int0: intOf(0, 'count'),
    msec0: intOf(0, 'timer'),
    port: testOf((v) => SETTING_TYPES.port.test(v), 'a port number (an integer from 1 to 65535)'),
    bool: (rd, k) => boolOf(rd, k, undefined),
    fun: (rd, k) => funOf(rd, k) ?? undefined,
    str: testOf((v) => typeof v === 'string', 'a string'),
    strs: (rd, k) => rd.strictArr(k, undefined, { check: (x) => typeof x === 'string' }, 'an array of strings'),
    patterns: patternsOf,
    seat: whyOf(seatProblem),
    detectors: whyOf((v) => gateDetectorProblems(v).join('；')),
    timers: testOf((v) => isParamObj(v) && Object.values(v).every((x) => iseint(x, TIMER)), 'an object of non-negative integers'),
    objs: (rd, k) => rd.strictArr(k, undefined, { check: isParamObj }, 'an array of objects'),
})

/** 健全閘所用之設定(capture.standards;正文閘、feed 退路閘與瀏覽器子行程之閘同一組) */
export const GATE_USES = Object.freeze({ minTextChars: 'int0', minFallbackChars: 'int0', maxSaneChars: 'int1', placeholderPatterns: 'patterns', paywallPatterns: 'patterns', detectors: 'detectors' })

/** 瀏覽器分流所用之設定(capture.browser 與其 camofox) */
export const BROWSER_USES = Object.freeze({
    'browser': Object.freeze({ perRun: 'int0', maxMs: 'int0', navTimeoutMs: 'msec0' }),
    'browser.camofox': Object.freeze({ enabled: 'bool', port: 'port' }),
})

/**
 * 入庫(去重占位、同一內容判定)所用之設定;自訂記錄組裝函數者不讀內文上限
 *
 * @param {Function|null} ownToRecord 輸入 opt 之 toRecord
 * @returns {Object} 回傳 readSettings 之 uses
 */
export const admitUses = (ownToRecord) => ({ articles: { maxTextChars: !ownToRecord && 'count1' }, standards: { sameContent: 'bool' } })

/**
 * 一次讀出並檢核所用之設定值
 *
 * @param {String} fn 輸入函數名(錯誤訊息用)
 * @param {*} settings 輸入設定(resolveSettings 之產物或未經解析之同形物件)
 * @param {Object} uses 輸入所用之鍵 { 節: { 鍵: 種類 } };節為 capture 下之路徑(如 'sources'、'browser.camofox'),'ai' 為 settings.ai;種類為假值者不讀(opt 已給)
 * @returns {Object} 回傳 { 節: { 鍵: 值 } }(未給之鍵為 undefined)
 * @throws {Error} 任一節給了而非一般物件、任一鍵給了而不合其種類時拋出(訊息之名稱為設定路徑,不含傳入之值)
 * @example
 * const r = readSettings('f', { capture: { sources: { perRun: '3' } } }, { sources: { perRun: 'count0', reprobeDays: 'num0' }, areas: { perRun: false } })
 * console.log(r)
 * // => { sources: { perRun: 3, reprobeDays: undefined }, areas: {} }
 *
 * try { readSettings('f', { capture: { browser: { perRun: '3' } } }, { browser: { perRun: 'int0' } }) } catch (e) { console.log(e.message) }
 * // => invalid settings.capture.browser.perRun: must be a non-negative integer (a number, not a string)
 */
export function readSettings(fn, settings, uses) {
    const out = {}
    for (const [at, keys] of Object.entries(uses)) {
        const used = Object.entries(keys).filter(([, kind]) => kind)
        const sec = at === 'ai' ? at : `capture.${at}`
        const rd = used.length ? settingsReader(fn, settings, sec) : null
        out[at] = Object.fromEntries(used.map(([k, kind]) => [k, KINDS[kind](rd, k, `settings.${sec}`)]))
    }
    return out
}

/**
 * 為一環附上其設定讀取函數(檔頭【各環自述所用】)
 *
 * @param {Object} mw 輸入環(defineMw／defineFirstMw 之產物)
 * @param {Function} read 輸入 (settings) => 值;給了而無效者拋錯
 * @returns {Object} 回傳同一環
 */
export function usingSettings(mw, read) {
    mw[USES] = read
    return mw
}

/**
 * 整條鏈所用之設定值之檢核(子階段開工時、任何讀寫與網路探測之前呼叫)
 *
 * @param {Array} chain 輸入動作鏈
 * @param {*} settings 輸入設定
 * @returns {undefined} 無回傳值
 * @throws {Error} 任一環所用之設定給了而無效時拋出
 */
export function checkChainSettings(chain, settings) {
    for (const mw of isarr(chain) ? chain : []) mw?.[USES]?.(settings)
}

export default { GATE_USES, BROWSER_USES, admitUses, readSettings, usingSettings, checkChainSettings }
