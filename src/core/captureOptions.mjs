// captureOptions.mjs — 決定處理範圍、停止條件、批量與寫入目標之選項:給了而無效一律拋錯(內部小件,不列入主入口)
//
// 【為何嚴格】這些鍵給錯時若改用預設,會處理呼叫端沒有要求之範圍(篇數上限給 '1' 而處理全部、指定之 id 不是陣列而處理全部),或使處置不落帳
//   (處置帳路徑給錯而當成未給)。故給了而無效即拋,且於任何讀寫、抓取與 AI 呼叫之前判定;未給(undefined、null)才用預設。整數收數字字串('5' 即 5)。
// 【空陣列】選取之鍵(ids、only、methods 等)之空陣列＝一項都不選,未給才是全部——篩選後恰為空者交入時,不得變成處理全部。
// 【不認得之鍵】會讀寫資料之入口交其可用鍵(strictReader 之 keys):鍵名打錯者正名鍵維持預設,同樣是處理沒有要求之範圍,故亦拋。子階段與動作之
//   opt 為各段平鋪共用(cfg.stageOpts 之同一物件交多個動作),不檢不認得之鍵。
// 【判定取 wsemi】整數、數值、列舉、路徑與自訂檢測皆經 getOptReader 之嚴格讀取(rd.strict…),陣列元素經 chkValues,不另寫一份;本檔只固定
//   各種類之說明字樣與「陣列之元素為非空字串」之組合。訊息為「invalid <名稱>: must be <種類>」,不含傳入之值。
// 【同一鍵兩處可給】設定(settings.capture…)與子階段之 opt 皆可給之鍵:設定經 resolveSettings 解析者本已依 core/settingsDefault 之型別表檢核(較嚴:
//   不收數字字串);未經解析而直接給入之設定,於子階段開工時以本檔判定(settingsReader 之名稱為設定路徑)。

import getOptReader from 'wsemi/src/getOptReader.mjs'
import chkValues from 'wsemi/src/chkValues.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { checkKeys } from './util/values.mjs'
import { isParamObj } from './util/paramObj.mjs'

/** 篇數、件數、次數之上限類整數:1 起(上限同 wsemi 之 count) */
const COUNT_MIN1 = Object.freeze({ use: 'count', min: 1 })

/** 可為 0 之整數(0＝本輪不做) */
const COUNT_MIN0 = Object.freeze({ use: 'count', min: 0 })

/**
 * 選項讀取器:opt 未給(undefined、null)視為無選項,給了而非一般物件即拋(否則全部之鍵皆視為未給,範圍退回預設)
 *
 * @param {String} fn 輸入函數名
 * @param {*} opt 輸入選項
 * @param {String} [name='opt'] 輸入訊息中代表該物件之名稱
 * @param {Array} [keys] 輸入可用鍵;給了則含其他鍵(值為 undefined 者亦算)即拋，未給不檢
 * @returns {Function} 回傳 wsemi getOptReader 之讀取函數
 * @throws {Error} opt 給了而非一般物件、或給了 keys 而含不認得之鍵時拋出
 * @example
 * try { strictReader('f', { limits: 1 }, 'opt', ['limit', 'ids']) } catch (e) { console.log(e.message) }
 * // => f 之 opt 含不認得之鍵：limits（可用：limit、ids）
 */
export function strictReader(fn, opt, name = 'opt', keys) {
    const rd = getOptReader(`w-knowledge-capture ${fn}`, opt, { name }).assertOpt()
    if (keys) checkKeys(opt, keys, `${fn} 之 ${name}`)
    return rd
}

/**
 * 設定某一節之讀取器(名稱為設定路徑:訊息如「invalid settings.capture.articles.perRun: …」);該節未給視為無此節之鍵。
 *   逐節判定:路徑上任一節給了而非一般物件即拋並指出該節——只驗末節者,上層給錯時末節為未給,整段之上限即退回預設
 *
 * @param {String} fn 輸入函數名
 * @param {*} settings 輸入設定(resolveSettings 之產物或未經解析之同形物件)
 * @param {String} at 輸入該節之路徑,如 'capture.articles'
 * @returns {Function} 回傳 wsemi getOptReader 之讀取函數
 * @throws {Error} 路徑上任一節給了而非一般物件時拋出
 * @example
 * const rs = settingsReader('f', { capture: { articles: { perRun: 5, maxTries: 'abc' } } }, 'capture.articles')
 * console.log(countOf(rs, 'perRun', 1, 0), countOf(rs, 'aggregatorLinksPerDoc', 12, 0))
 * // => 5 12
 *
 * try { countOf(rs, 'maxTries', 3) } catch (e) { console.log(e.message) }
 * // => invalid settings.capture.articles.maxTries: must be a positive integer
 *
 * try { settingsReader('f', { capture: 'x' }, 'capture.articles') } catch (e) { console.log(e.message) }
 * // => invalid settings.capture: must be a readable object
 */
export function settingsReader(fn, settings, at) {
    let name = 'settings'
    let rd = strictReader(fn, settings, name)
    for (const k of at.split('.')) {
        const v = rd.strict(k, undefined, () => true, 'a readable object') // 讀取即拋錯者(存取器)亦指出該節
        name = `${name}.${k}`
        rd = strictReader(fn, v, name)
    }
    return rd
}

/**
 * 整數(收數字字串);未給取 def
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @param {*} def 輸入未給時之值
 * @param {Integer} [min=1] 輸入下限(0 或 1)
 * @returns {*} 回傳整數或 def
 * @throws {Error} 給了而非該範圍之整數時拋出
 * @example
 * const rd = strictReader('f', { limit: '2', perRun: 0 })
 * console.log(countOf(rd, 'limit', Infinity), countOf(rd, 'none', 9), countOf(rd, 'perRun', 1, 0))
 * // => 2 9 0
 *
 * try { countOf(rd, 'perRun', 1) } catch (e) { console.log(e.message) }
 * // => invalid opt.perRun: must be a positive integer
 */
export function countOf(rd, key, def, min = 1) {
    return min === 0
        ? rd.strictInt(key, def, COUNT_MIN0, 'a non-negative integer')
        : rd.strictInt(key, def, COUNT_MIN1, 'a positive integer')
}

/**
 * 非負之有限數(現在時刻毫秒、天數等);未給取 def
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @param {*} def 輸入未給時之值
 * @returns {*} 回傳數值或 def
 * @throws {Error} 給了而非非負有限數(或其十進位數字字串)時拋出
 * @example
 * console.log(numOf(strictReader('f', { nowMs: 1.5 }), 'nowMs', 0), numOf(strictReader('f', {}), 'nowMs', 7))
 * // => 1.5 7
 */
export function numOf(rd, key, def) {
    return rd.strictNum(key, def, { min: 0 }, 'a non-negative number')
}

/**
 * 布林;未給取 def
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @param {*} def 輸入未給時之值
 * @returns {*} 回傳布林或 def
 * @throws {Error} 給了而非布林時拋出
 * @example
 * try { boolOf(strictReader('f', { apply: 'true' }), 'apply', false) } catch (e) { console.log(e.message) }
 * // => invalid opt.apply: must be a boolean
 */
export function boolOf(rd, key, def) {
    return rd.strict(key, def, isbol, 'a boolean')
}

/**
 * 原樣取值(判準在下一層或須自行判定者);未給(undefined、null)回 undefined。讀取即拋錯者(存取器、Proxy)亦為給了而無效——
 *   以 rd.read 取值則得 undefined,與未給無從分辨,篩選即靜默消失
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @returns {*} 回傳值或 undefined
 * @throws {Error} 讀取該鍵即拋錯時拋出
 * @example
 * console.log(valueOf(strictReader('f', { at: 'T1' }), 'at'), valueOf(strictReader('f', {}), 'at'))
 * // => T1 undefined
 *
 * try { valueOf(strictReader('f', { get at() { throw new Error('x') } }), 'at') } catch (e) { console.log(e.message) }
 * // => invalid opt.at: must be a readable value
 */
export function valueOf(rd, key) {
    return rd.strict(key, undefined, () => true, 'a readable value')
}

/**
 * 函數;未給回 null
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @returns {Function|null} 回傳函數或 null
 * @throws {Error} 給了而非函數時拋出
 * @example
 * console.log(funOf(strictReader('f', {}), 'filter'))
 * // => null
 */
export function funOf(rd, key) {
    return rd.strict(key, null, isfun, 'a function')
}

/**
 * 子階段之動作鏈:opt.chain(自組鏈)未給則用內建鏈。內建鏈由呼叫端先行組好——自組鏈使內建各環與 tap 不起作用,而其選項仍於建構時驗過
 *
 * @param {Function} rd 輸入 strictReader 之產物(讀其 chain)
 * @param {Array} builtin 輸入內建鏈(已套用 tap)
 * @returns {Array} 回傳動作鏈
 * @throws {Error} chain 給了而非非空陣列時拋出(false、空字串當成未給即改跑內建鏈)
 * @example
 * console.log(chainOf(strictReader('f', {}), ['a']), chainOf(strictReader('f', { chain: ['b'] }), ['a']))
 * // => [ 'a' ] [ 'b' ]
 *
 * try { chainOf(strictReader('f', { chain: false }), ['a']) } catch (e) { console.log(e.message) }
 * // => invalid opt.chain: must be a non-empty array
 */
export function chainOf(rd, builtin) {
    return rd.strict('chain', builtin, (v) => Array.isArray(v) && v.length > 0, 'a non-empty array')
}

/**
 * 非空字串之陣列(id、標準 id、線索型別);未給回 undefined(＝全部或預設)。空陣列為有效值,＝一項都不選(檔頭【空陣列】)
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @param {String} [name='opt'] 輸入訊息中代表該物件之名稱(同 strictReader)
 * @returns {Array|undefined} 回傳新陣列或 undefined
 * @throws {Error} 給了而非陣列、或元素非非空字串時拋出(訊息帶索引)
 * @example
 * const rd = strictReader('f', { ids: ['a', 1], only: 'CS10', stds: ['CS10'] })
 * console.log(strListOf(rd, 'stds'), strListOf(rd, 'none'))
 * // => [ 'CS10' ] undefined
 *
 * for (const k of ['ids', 'only']) try { strListOf(rd, k) } catch (e) { console.log(e.message) }
 * // => invalid opt.ids[1]: must be a non-empty string
 * // => invalid opt.only: must be an array
 */
export function strListOf(rd, key, name = 'opt') {
    if (rd.status(key) === 'absent') return undefined
    const r = chkValues(valueOf(rd, key), 'S1', `${name}.${key}`)
    if (!r.ok) throw new Error(r.msg)
    return r.vs
}

/**
 * 名稱之清單:非空字串之陣列,或逗號分隔字串(命令列薄殼可直接傳);各項去頭尾空白。未給回 undefined(＝不以此篩選),空陣列＝一項都不選
 *
 * @param {Function} rd 輸入 strictReader 之產物
 * @param {String} key 輸入鍵名
 * @param {String} [name='opt'] 輸入訊息中代表該物件之名稱(同 strictReader)
 * @returns {Array|undefined} 回傳新陣列或 undefined
 * @throws {Error} 給了而非陣列與字串、字串內沒有任何名稱(空字串、只有逗號)、元素非非空白字串時拋出
 * @example
 * const rd = strictReader('f', { cls: 'a, b', none: [], bad: ',' })
 * console.log(namesOf(rd, 'cls'), namesOf(rd, 'none'), namesOf(rd, 'x'))
 * // => [ 'a', 'b' ] [] undefined
 *
 * try { namesOf(rd, 'bad') } catch (e) { console.log(e.message) }
 * // => invalid opt.bad: must be an array or a comma-separated string
 */
export function namesOf(rd, key, name = 'opt') {
    const v = valueOf(rd, key)
    if (v === undefined || Array.isArray(v)) {
        const vs = strListOf(rd, key, name)?.map((x) => x.trim())
        const i = vs ? vs.indexOf('') : -1
        if (i >= 0) throw new Error(`invalid ${name}.${key}[${i}]: must be a non-blank string`)
        return vs
    }
    const vs = typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : []
    if (!vs.length) throw new Error(`invalid ${name}.${key}: must be an array or a comma-separated string`)
    return vs
}

/**
 * 清單之各項須在可用值內(封閉值域:方法、物件種類)
 *
 * @param {Array|undefined} vs 輸入 strListOf 或 namesOf 之產物
 * @param {Array} list 輸入可用值
 * @param {String} name 輸入該清單之名稱(如 'opt.methods')
 * @returns {Array|undefined} 回傳原清單
 * @throws {Error} 任一項不在可用值內時拋出(訊息帶索引)
 * @example
 * try { oneOfEach(['a', 'x'], ['a', 'b'], 'opt.methods') } catch (e) { console.log(e.message) }
 * // => invalid opt.methods[1]: must be one of 'a', 'b'
 */
export function oneOfEach(vs, list, name) {
    const i = vs ? vs.findIndex((x) => !list.includes(x)) : -1
    if (i >= 0) throw new Error(`invalid ${name}[${i}]: must be one of ${list.map((x) => `'${x}'`).join(', ')}`)
    return vs
}

/**
 * 處置帳之路徑(寫入目標);未給回空字串(＝不落檔)
 *
 * @param {Function} rd 輸入 strictReader 之產物(讀其 ledgerFile)
 * @returns {String} 回傳路徑或空字串
 * @throws {Error} 給了而非非空白字串時拋出——當成未給即不記帳,其後無從回退
 * @example
 * try { ledgerFileOf(strictReader('f', { ledgerFile: ['a.jsonl'] })) } catch (e) { console.log(e.message) }
 * // => invalid opt.ledgerFile: must be a non-empty string
 */
export function ledgerFileOf(rd) {
    return rd.strictPath('ledgerFile', '', { nonBlank: true })
}

export { isParamObj }

export default { strictReader, settingsReader, countOf, numOf, boolOf, valueOf, funOf, chainOf, strListOf, namesOf, oneOfEach, ledgerFileOf, isParamObj }
