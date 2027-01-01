// stockLedger.mjs — 存量處置帳(JSONL)之讀寫協定(唯一一份;四工作之存量處置與使用端之連鎖處置寫同一本帳)
//
// 【一本帳】帳檔為 dirs.state 下之 STOCK_LEDGER_FILE(呼叫端可明給路徑);每列 { at, object, id, stds, before, … }(其餘欄位屬寫列之工作);
//   回退列 { at, rollbackOf:被回退列之 at, object, id }——讀帳據以排除已回退者:每一回退列只抵銷其前之一列(同 at、同物件、同 id;由檔內最後一列起;
//   見【一列回退列抵銷一列】)。各工作只讀「本工作之列」(keep 判定)。
// 【逐列附寫】每列立即附寫;目錄於首次寫入時建立(無列即不建)。未給帳檔(空字串)者照收列於記憶體、不落檔(帳為選用之處置)。
//   帳列與寫入之先後屬各工作:一律先記帳列再寫(見【先記後寫之作廢列與 seq】)——先寫後記者,於兩步之間中止即留下帳上沒有之改動,無從回退。
// 【壞行即拒(fail-closed)】讀帳回報無法解析或非物件之列(行號與原因;含檔尾截斷——截斷之列其處置前之值已失,略過即無從還原、亦無人知道)。
//   各工作之讀帳(stockLedgerRowsOf)遇壞行即拋,呼叫端確認後明給 allowBad 才略過。
// 【時刻】寫入端(stockAtOf、stockLedgerWriter、appendRollbackRow)之時刻給了而非帶時差之時刻字串即拒,未給者補現在。since 以時刻比較(時區表示
//   可不同);列之 at 無法解析之舊值不與 since 比先後,亦不退回比字面——列於 undated,stockLedgerRowsOf 比照壞行即拋(allowBad 才略過)。
//   at 取某次套用之列(字面相等:同一次套用之列 at 相同)。
// 【逐件錯誤列】預演、套用、回退逐件隔離,失敗之件記 { id, object, error } 而續處置他件——列之形狀與訊息之上限只在 stockErrorOf
//   (四工作與使用端同用;原各寫一份)。
// 【回退＝撤銷該次處置之效果(回退防護;rollbackPlanOf)】值列記該次處置所動之單位之處置前(before)與處置後(after)——處置前不存在之單位
//   不列於 before、處置後不存在者不列於 after(回退時刪除而非寫 null)。回退逐單位比現值:＝before → 已回到處置前(冪等);＝after → 寫回 before;
//   皆不是 → 其後被改動(衝突:不覆寫、不記回退列,該列仍列於帳;使用者明示「接受現值」者記取代列 { accepted:'current' }——appendRollbackRow 之 extra)。
//   記錄已不在者亦為衝突(不復活)。缺 after 之值列即拋(無從判定其後是否被改動)。待判之登錄列與結案列另見 core/stores/holds(登錄身分)。
// 【先記後寫之作廢列與 seq】先記帳列再寫入,寫入失敗即附寫作廢列(appendRollbackRow 之 extra { voided })使該列不再列於帳——同一次套用
//   (同 at)對同一物件可有多列(先記之列與其作廢、待判列與核心列),故寫列器可開 seq(opt.seq:true,每列 { at, seq, … }),回退列與作廢列帶
//   rollbackOfSeq 精確對應那一列;未開 seq 者維持 { at, object, id } 對應(列形狀不變)。同一時刻可有多次套用:序號由帳內同一 at 既有之最大
//   序號加 1 起算(沒有則 0),故同一 at 之各列序號不重複;帳檔讀不到(非不存在)即拋——不知既有之序號,續寫會使回退對錯列。
//   起始序號於建立寫列器時取一次:同一 at 之兩個寫列器不得交錯寫(執行鎖由呼叫端取)。
// 【一列回退列抵銷一列】依檔內順序逐列讀:遇回退列即抵銷其前尚未抵銷之一列——帶 rollbackOfSeq 者為該 at、該序號、同物件同 id 者;未帶者為同 at、
//   同物件、同 id 之最後一列(先取未帶 seq 者:未帶 rollbackOfSeq 之回退列出自未帶 seq 之列)。同一時刻對同一物件處置兩次(甲→乙、乙→丙)而只回退
//   後一次者,前一次仍列於帳,可再回退。對應不到者略過。
// 【附寫失敗即收回】附寫中途失敗(磁碟已滿等)可能已落下本列之一部分:半列留在帳內,其後之讀帳一律停在該行。故失敗時檔尾新增者恰為本列之前段
//   (含全列)才截回原大小——呼叫端得到的是失敗,帳上不得有該列;有他方寫入之內容者不動。收不回者照拋原錯誤,讀帳仍回報該行。
// 【onRow 之失敗不影響處置】每寫一列即通知之回呼於附寫之後呼叫:其拋錯(或回傳之 Promise 拒絕)若往外拋,呼叫端即當成記帳失敗而不寫集合,
//   帳上留下沒有發生之處置。故隔離並收於寫列器之 rowErrors。
// 【不再處置之列】回退所給之列可能在帳上已回退、已作廢或已接受現值(上次讀出之列重給一次、套用之回傳含其後作廢者):再處置一次會把使用者其後
//   之改動當成衝突,或再記一列回退列而抵銷另一次處置。各工作之回退先以 rollbackRowsOf 分出(唯一一份判準)。

import fs from 'fs'
import path from 'path'
import isarr from 'wsemi/src/isarr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import fsGetAbsPath from 'wsemi/src/fsGetAbsPath.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import { strOf as s, canonOf, sameValue, msOfTimeTZ, msOfTimeTZParam, timeTZOrNow } from '../util/values.mjs'
import { cutAtChar } from '../util/text.mjs'
import { readJsonlRows, appendJsonlRow } from '../util/jsonl.mjs'
import { strictReader, funOf, boolOf, valueOf, ledgerFileOf } from '../captureOptions.mjs'
import { isParamObj } from '../util/paramObj.mjs'

/**
 * 存量處置帳之檔名(dirs.state 下;四工作與使用端同一本帳)
 *
 * @type {String}
 */
export const STOCK_LEDGER_FILE = 'stock-fix.jsonl'

/**
 * 處置帳之路徑:opt.ledgerFile 優先,其次 deps.dirs.state 下之 STOCK_LEDGER_FILE
 *
 * @param {Object} deps 輸入依賴物件(讀 dirs.state)
 * @param {Object} opt 輸入設定物件(讀 ledgerFile)
 * @param {String} where 輸入呼叫處之名稱(錯誤訊息用)
 * @returns {String} 回傳處置帳之絕對路徑(相對者以呼叫當下之工作目錄為基準:其後之讀寫隔著集合之等待)
 * @throws {Error} 兩者皆未給時拋出(寫入須可回退與稽核);opt.ledgerFile 給了而非非空白字串時拋出(invalid opt.ledgerFile: …)——退回預設之帳檔,帳列即不在呼叫端所指之處
 * @example
 * console.log(stockLedgerFileOf({ dirs: { state: 'c:/kb/state' } }, {}, 'apply').replace(/\\/g, '/'))
 * // => c:/kb/state/stock-fix.jsonl
 */
export function stockLedgerFileOf(deps, opt, where) {
    const own = ledgerFileOf(strictReader('stockLedgerFileOf', opt))
    if (own) return fsGetAbsPath(own)
    if (isestr(deps?.dirs?.state)) return fsGetAbsPath(path.join(deps.dirs.state, STOCK_LEDGER_FILE))
    throw new Error(`${where} 需要處置帳之路徑（opt.ledgerFile 或 deps.dirs.state）——寫入須記帳，否則無從回退與稽核`)
}

/**
 * 處置之時刻:opt.at 優先,其次 deps.clock.iso8(),再無則現在(未給＝undefined、null、空字串)
 *
 * @param {Object} deps 輸入依賴物件(讀 clock.iso8;回 undefined、null、空字串者取現在)
 * @param {Object} opt 輸入設定物件(讀 at)
 * @returns {String} 回傳 ISO 時刻
 * @throws {Error} opt.at 給了而非帶時差之時刻字串(invalid opt.at: …)、或未給 opt.at 而 deps.clock.iso8() 回其他而非帶時差之時刻字串(invalid deps.clock.iso8(): …)時拋出——
 *   改取主機之時間會使帳列之時刻與呼叫端所知者不同,其後以時刻取列即對不上
 * @example
 * console.log(stockAtOf({}, { at: '2026-09-01T00:00:00Z' }), stockAtOf({ clock: { iso8: () => '2026-09-02T08:00:00+08:00' } }, {}))
 * // => 2026-09-01T00:00:00Z 2026-09-02T08:00:00+08:00
 */
export function stockAtOf(deps, opt) {
    const own = opt?.at
    if (Number.isFinite(msOfTimeTZParam(own, 'opt.at'))) return own
    return timeTZOrNow(deps?.clock?.iso8?.(), 'deps.clock.iso8()')
}

/**
 * 已被回退(含作廢、接受現值)之列(檔頭【一列回退列抵銷一列】)
 *
 * @param {Array} all 輸入帳檔之全部列(依檔內順序)
 * @returns {Map} 回傳 被抵銷之列(同一參照)→ 抵銷它之回退列
 */
function undoneRowsOf(all) {
    const undone = new Map()
    const plain = new Map() // 未帶 seq 之列:鍵 → 尚未抵銷者(依檔內順序)
    const seqs = new Map() // 帶 seq 之列:同上
    const keyOf = (at, r) => `${at}|${r.object}|${r.id}`
    for (const r of all) {
        if (!r.rollbackOf) {
            const m = Number.isInteger(r.seq) ? seqs : plain
            const k = keyOf(r.at, r)
            if (m.has(k)) m.get(k).push(r)
            else m.set(k, [r])
            continue
        }
        const k = keyOf(r.rollbackOf, r)
        if (Number.isInteger(r.rollbackOfSeq)) {
            const list = seqs.get(k) || []
            const i = list.findLastIndex((x) => x.seq === r.rollbackOfSeq)
            if (i >= 0) undone.set(list.splice(i, 1)[0], r)
            continue
        }
        const list = plain.get(k)?.length ? plain.get(k) : seqs.get(k)
        if (list?.length) undone.set(list.pop(), r)
    }
    return undone
}

/**
 * 解析處置帳:未回退之處置列(回退列與已被回退者不列;keep 判定本工作之列;since／at 之篩選)與無法解析之列
 *
 * @param {String} file 輸入處置帳絕對路徑(不存在或非字串 → 無列)
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Function} [opt.keep] 輸入 (列) => Boolean,只留本工作之列(未給＝全部)
 * @param {String} [opt.since] 輸入只取此時刻起之列(帶時差之時刻字串;以時刻比較,列之 at 無法解析者不列於 rows 而列於 undated;未給〔undefined、null、空字串〕不篩)
 * @param {String} [opt.at] 輸入只取此時刻之列(某次套用;字面相等;未給〔undefined、null〕不篩)
 * @returns {Object} 回傳 { rows:Array(依檔內順序), bad:[{ line:行號(1 起), error }], undated:Array(給了 since 而時刻無法解析、無從比先後之列;依檔內順序) }
 * @throws {Error} opt 給了而非一般物件(invalid opt: …)或含不認得之鍵、since 給了而非帶時差之時刻字串(invalid opt.since: …)、at 給了而非非空字串
 *   (invalid opt.at: …)、keep 給了而非函數(invalid opt.keep: …)時拋出,先於讀帳——當成未給會回全部之列,交回退即撤銷每一次處置
 * @example
 * import fs from 'fs'
 * let file = './state/demo-ledger.jsonl'
 * fs.rmSync(file, { force: true }) //先清掉舊檔,範例可重複執行
 * let { log } = stockLedgerWriter(file, '2026-09-01T00:00:00Z')
 * log({ object: 'doc', id: 'd1' })
 * log({ object: 'edge', id: 'e1' })
 * fs.appendFileSync(file, '{壞行\n')
 * let { rows, bad } = parseStockLedger(file, { keep: (r) => r.object === 'doc' })
 * console.log(rows, bad.map((b) => b.line))
 * // => [ { at: '2026-09-01T00:00:00Z', object: 'doc', id: 'd1' } ] [ 3 ]
 */
export function parseStockLedger(file, opt = {}) {
    // 篩選之鍵先驗(先於讀帳):給了而不合即拋——當成未給會回全部列,回退即擴及不該回退者。各取一次:驗的值即篩選的值
    const rd = strictReader('parseStockLedger', opt, 'opt', ['keep', 'since', 'at'])
    const from = msOfTimeTZParam(valueOf(rd, 'since'), 'opt.since') // 未給為 NaN
    const at = rd.strict('at', null, isestr, 'a non-empty string')
    const keep = funOf(rd, 'keep') ?? (() => true)
    if (!isestr(file)) return { rows: [], bad: [], undated: [] }
    // 讀法為 JSONL 共用件(缺檔空、壞行逐行回報;讀取失敗拋)——壞行之處置(拒或略過)在本層
    const bad = []
    const all = readJsonlRows(file, { onBad: (b) => bad.push(b) })
    // 回退列(含作廢列、取代列)之對應(檔頭【一列回退列抵銷一列】)
    const undone = undoneRowsOf(all)
    const mine = all.filter((r) => !r.rollbackOf && !undone.has(r) && keep(r) && (at === null || s(r.at) === at))
    if (!Number.isFinite(from)) return { rows: mine, bad, undated: [] }
    const undated = mine.filter((r) => !Number.isFinite(msOfTimeTZ(r.at)))
    return { rows: mine.filter((r) => msOfTimeTZ(r.at) >= from), bad, undated }
}

/**
 * 處置帳有無法解析之列時所拋錯誤之 code(呼叫端據以提示其略過之開關;訊息另列行號)
 *
 * @type {String}
 */
export const STOCK_LEDGER_BAD_LINES = 'STOCK_LEDGER_BAD_LINES'

/**
 * 讀處置帳之列(parseStockLedger 之列);有無法解析之列,或給了 since 而有時刻無法解析之列,即拋(fail-closed),opt.allowBad 為 true 才略過
 *
 * @param {String} file 輸入處置帳絕對路徑
 * @param {Object} [opt={}] 輸入設定物件(同 parseStockLedger 再加 allowBad)
 * @param {Function} [opt.keep] 輸入 (列) => Boolean,只留本工作之列(未給＝全部)
 * @param {String} [opt.since] 輸入只取此時刻起之列(帶時差之時刻字串;同 parseStockLedger)
 * @param {String} [opt.at] 輸入只取此時刻之列(某次套用;字面相等)
 * @param {Boolean} [opt.allowBad=false] 輸入是否略過無法解析之列與時刻無法解析之列(true 才略過;否則遇之即拋)
 * @returns {Array} 回傳列陣列(依檔內順序)
 * @throws {Error} opt、since、at、keep 給了而無效或含不認得之鍵(同 parseStockLedger)、allowBad 給了而非布林(invalid opt.allowBad: …);有無法解析之列或時刻無法解析之列而未給 allowBad 時拋出
 *   (訊息列行號或筆數;code 為 STOCK_LEDGER_BAD_LINES、bad 為無法解析之列、undated 為時刻無法解析之列)
 * @example
 * import fs from 'fs'
 * let file = './state/demo-ledger.jsonl'
 * fs.rmSync(file, { force: true }) //先清掉舊檔,範例可重複執行
 * let { log } = stockLedgerWriter(file, '2026-09-01T00:00:00Z')
 * log({ object: 'doc', id: 'd1' })
 * fs.appendFileSync(file, '{壞行\n')
 * try {
 *     stockLedgerRowsOf(file)
 * }
 * catch (e) {
 *     console.log(e.code, e.bad.length)
 * }
 * console.log(stockLedgerRowsOf(file, { allowBad: true }))
 * // => STOCK_LEDGER_BAD_LINES 1
 * // => [ { at: '2026-09-01T00:00:00Z', object: 'doc', id: 'd1' } ]
 */
export function stockLedgerRowsOf(file, opt = {}) {
    const rd = strictReader('stockLedgerRowsOf', opt, 'opt', ['keep', 'since', 'at', 'allowBad'])
    const allowBad = boolOf(rd, 'allowBad', false)
    const { rows, bad, undated } = parseStockLedger(file, { keep: valueOf(rd, 'keep'), since: valueOf(rd, 'since'), at: valueOf(rd, 'at') })
    if ((bad.length || undated.length) && !allowBad) {
        const e = new Error(bad.length
            ? `處置帳 ${file} 有 ${bad.length} 行無法解析（${bad.slice(0, 5).map((b) => `第 ${b.line} 行：${b.error}`).join('；')}）——截斷或手改之列其處置前之值不可得，回退與連鎖斷言須先處理（確認後以 allowBad 略過）`
            : `處置帳 ${file} 有 ${undated.length} 列之時刻無法解析（${undated.slice(0, 5).map((r) => `${s(r.object)}:${s(r.id)}`).join('、')}）——無從判定是否在 since 之後，須先改正其時刻或改以 at 取列（確認後以 allowBad 略過）`)
        e.code = STOCK_LEDGER_BAD_LINES
        e.bad = bad
        e.undated = undated
        throw e
    }
    return rows
}

/**
 * 回退所給之列中須處置者與不再處置者(檔頭【不再處置之列】);各工作之回退於任何讀寫之前先經本函數
 *
 * 帶 seq 之列以時刻、序號、物件、id 對應帳上之列;未帶者(舊列)以整列內容對應,內容對不上者以時刻、物件、id。帳上找不到之列照列須處置者
 *   (是否已被改動由回退防護 rollbackPlanOf 判)
 *
 * @param {String} ledgerFile 輸入處置帳絕對路徑(空字串＝沒有帳:只分出重複給者)
 * @param {Array} rows 輸入本工作之帳列(依處置之序,通常為帳之逆序)
 * @returns {Object} 回傳 { rows:Array(須處置之列;依輸入序), skipped:[{ id, object, at, seq?(列帶 seq 時), kind:'rolledBack'(已回退)|'voided'(已作廢)
 *   |'accepted'(已接受現值)|'duplicate'(同一列給了兩次以上) }] }
 * @throws {Error} 帳讀取失敗時拋出(不存在者視為空帳;無法解析之列略過)
 * @example
 * import fs from 'fs'
 * let file = './state/demo-ledger.jsonl'
 * fs.rmSync(file, { force: true }) //先清掉舊檔,範例可重複執行
 * let { log, rows } = stockLedgerWriter(file, '2026-09-01T00:00:00Z', { seq: true })
 * log({ object: 'doc', id: 'd1' })
 * log({ object: 'doc', id: 'd2' })
 * appendRollbackRow(file, rows[0], '2026-09-02T00:00:00Z')
 * console.log(rollbackRowsOf(file, rows))
 * // => {
 * // =>   rows: [ { at: '2026-09-01T00:00:00Z', seq: 1, object: 'doc', id: 'd2' } ],
 * // =>   skipped: [
 * // =>     { id: 'd1', object: 'doc', at: '2026-09-01T00:00:00Z', seq: 0, kind: 'rolledBack' }
 * // =>   ]
 * // => }
 */
export function rollbackRowsOf(ledgerFile, rows) {
    const out = { rows: [], skipped: [] }
    const list = (isarr(rows) ? rows : []).filter(isobj)
    if (!list.length) return out
    const all = isestr(ledgerFile) ? readJsonlRows(ledgerFile) : []
    const undone = undoneRowsOf(all)
    const keyOf = (r) => JSON.stringify([s(r.at), Number.isInteger(r.seq) ? r.seq : null, s(r.object), s(r.id)])
    const known = new Map() // 鍵 → 帳上之列
    for (const r of all) if (!r.rollbackOf) known.set(keyOf(r), [...(known.get(keyOf(r)) || []), r])
    const seen = new Map() // 鍵(未帶 seq 者另含整列內容)→ 已給過幾次
    for (const r of list) {
        const key = keyOf(r)
        const same = known.get(key) || []
        const exact = Number.isInteger(r.seq) ? same : same.filter((x) => sameValue(x, r))
        const mine = exact.length ? exact : same
        const live = mine.filter((x) => !undone.has(x)).length
        const by = mine.length && !live ? undone.get(mine.at(-1)) : null
        const id = Number.isInteger(r.seq) ? key : `${key}${canonOf(r)}`
        const n = seen.get(id) || 0
        seen.set(id, n + 1)
        const kind = by ? (by.voided ? 'voided' : (by.accepted ? 'accepted' : 'rolledBack')) : (n >= Math.max(1, live) ? 'duplicate' : '')
        if (kind) out.skipped.push({ id: s(r.id), object: s(r.object), at: s(r.at), ...(Number.isInteger(r.seq) ? { seq: r.seq } : {}), kind })
        else out.rows.push(r)
    }
    return out
}

/**
 * 檔案大小(附寫前記之)
 *
 * @param {String} file 輸入檔案路徑
 * @returns {Integer|null} 回傳位元組數(不存在為 0;讀不到為 null)
 */
function sizeOf(file) {
    try {
        return fs.statSync(file).size
    }
    catch (e) {
        return e?.code === 'ENOENT' ? 0 : null
    }
}

/**
 * 收回附寫失敗所留下之半列(檔頭【附寫失敗即收回】);不拋
 *
 * @param {String} file 輸入處置帳絕對路徑
 * @param {Integer|null} size 輸入附寫前之大小
 * @param {Object} row 輸入該列
 * @returns {undefined} 無回傳值
 */
function takeBack(file, size, row) {
    if (size === null) return
    let fd = null
    try {
        const line = Buffer.from(`\n${JSON.stringify(row)}\n`) // 首位元組為補於前次半行之後之換行(檔尾原即換行者沒有)
        fd = fs.openSync(file, 'r+')
        const n = fs.fstatSync(fd).size - size
        if (n <= 0 || n > line.length) return
        const tail = Buffer.alloc(n)
        fs.readSync(fd, tail, 0, n, size)
        if ([line, line.subarray(1)].some((x) => x.subarray(0, n).equals(tail))) fs.ftruncateSync(fd, size)
    }
    catch {
        // 收不回:半列留在檔尾,讀帳時逐行回報
    }
    finally {
        if (fd !== null) fs.closeSync(fd)
    }
}

/**
 * 附寫一帳列;失敗者收回已落下之部分後原樣拋出(檔頭【附寫失敗即收回】)
 *
 * @param {String} file 輸入處置帳絕對路徑
 * @param {Object} row 輸入列
 * @returns {undefined} 無回傳值
 * @throws {Error} 寫入失敗時拋出(appendJsonlRow 之錯誤)
 */
function appendLedgerRow(file, row) {
    const size = sizeOf(file)
    try {
        appendJsonlRow(file, row)
    }
    catch (e) {
        takeBack(file, size, row)
        throw e
    }
}

/** onRow 失敗之錯誤列之前綴 */
const ROW_ERROR_PREFIX = 'onRow 拋錯（帳列已記，處置照常）：'

/**
 * 寫列器:每列 { at, ...列 } 立即附寫(首次寫入時建目錄);未給帳檔者只收於記憶體;opt.seq 開啟時每列另帶 seq(由帳內同一 at 既有之最大序號加 1 起,
 *   沒有則 0 起——作廢列與回退列據以精確對應;檔頭【先記後寫之作廢列與 seq】)
 *
 * @param {String} file 輸入處置帳路徑(相對者以建立當下之工作目錄為基準;空字串＝不落檔)
 * @param {String} [at] 輸入本次處置之時刻(帶時差之時刻字串;未給補現在)
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Function} [opt.onRow] 輸入 (列)=>void,每寫一列即呼叫;拋錯或回傳之 Promise 拒絕者收於 rowErrors,不中止處置(檔頭【onRow 之失敗不影響處置】)
 * @param {Boolean} [opt.seq=false] 輸入是否每列帶 seq
 * @returns {Object} 回傳 { log:(列)=>列(附寫失敗即拋,帳上不留該列), rows:Array(本次寫之列), rowErrors:Array(onRow 之失敗;stockErrorOf 之形狀) }
 * @throws {Error} 時刻給了而非帶時差之時刻字串(invalid at: …)、開 seq 而帳檔讀不到(非不存在)時拋出(建立時即拋,先於任何寫入)
 * @example
 * let { log, rows } = stockLedgerWriter('', '2026-09-01T00:00:00Z', { seq: true })
 * log({ object: 'doc', id: 'd1' })
 * log({ object: 'doc', id: 'd2' })
 * console.log(rows)
 * // => [
 * // =>   { at: '2026-09-01T00:00:00Z', seq: 0, object: 'doc', id: 'd1' },
 * // =>   { at: '2026-09-01T00:00:00Z', seq: 1, object: 'doc', id: 'd2' }
 * // => ]
 */
export function stockLedgerWriter(file, at, opt = {}) {
    const when = timeTZOrNow(at, 'at')
    const abs = fsGetAbsPath(file)
    const rows = []
    const rowErrors = []
    const tell = (r) => {
        const fail = (e) => {
            rowErrors.push(stockErrorOf(r.id, r.object, e, ROW_ERROR_PREFIX))
        }
        try {
            const back = opt.onRow(r)
            if (isfun(back?.then)) back.then(undefined, fail)
        }
        catch (e) {
            fail(e)
        }
    }
    let n = 0
    if (opt?.seq === true && isestr(file)) {
        for (const r of readJsonlRows(abs)) if (r.at === when && Number.isInteger(r.seq) && r.seq >= n) n = r.seq + 1
    }
    const log = (row) => {
        const r = opt?.seq === true ? { at: when, seq: n++, ...row } : { at: when, ...row }
        if (isestr(file)) appendLedgerRow(abs, r)
        rows.push(r)
        if (isfun(opt?.onRow)) tell(r)
        return r
    }
    return { log, rows, rowErrors }
}

/**
 * 附寫回退列 { at, rollbackOf:被回退列之 at, rollbackOfSeq?(被回退列帶 seq 時), object, id, ...extra }(未給帳檔者不寫);extra 如接受現值之取代列
 *   { accepted:'current', units }、先記後寫之作廢列 { voided:'write-failed' }(檔頭【回退＝撤銷】【seq】)
 *
 * @param {String} file 輸入處置帳絕對路徑(空字串＝不寫)
 * @param {Object} r 輸入被回退之帳列
 * @param {String} [at] 輸入回退之時刻(帶時差之時刻字串;未給補現在)
 * @param {Object} [extra] 輸入附帶欄位(不覆寫 at、rollbackOf、rollbackOfSeq、object、id;被回退列無 seq 者所帶之 rollbackOfSeq 不寫入——會改而抵銷另一列)
 * @returns {undefined} 無回傳值(未給帳檔者不寫)
 * @throws {Error} 時刻給了而非帶時差之時刻字串(invalid at: …)、附寫失敗時拋出(帳上不留該列)
 * @example
 * import fs from 'fs'
 * let file = './state/demo-ledger.jsonl'
 * fs.rmSync(file, { force: true }) //先清掉舊檔,範例可重複執行
 * let { log } = stockLedgerWriter(file, '2026-09-01T00:00:00Z')
 * let row = log({ object: 'doc', id: 'd1', stds: ['S1'], before: { status: 'noted' }, after: { status: 'skip' } })
 * console.log(stockLedgerRowsOf(file).length)
 * appendRollbackRow(file, row, '2026-09-02T00:00:00Z')
 * console.log(stockLedgerRowsOf(file).length)
 * // => 1
 * // => 0
 */
export function appendRollbackRow(file, r, at, extra) {
    const when = timeTZOrNow(at, 'at')
    if (!isestr(file)) return
    const { rollbackOfSeq, ...rest } = isParamObj(extra) ? extra : {}
    appendLedgerRow(file, { ...rest, at: when, rollbackOf: r.at, ...(Number.isInteger(r.seq) ? { rollbackOfSeq: r.seq } : {}), object: r.object, id: r.id })
}

/**
 * 回退防護之逐單位計畫(檔頭【回退＝撤銷該次處置之效果】):帳列之 before／after 之聯集為該次處置所動之單位,逐單位比現值——
 *   ＝before(含「處置前不存在」而現亦不存在)→ done;＝after → restore;皆不是 → conflict(其後被改動)。值之比較為正規化比較(sameValue)
 *
 * @param {Object|null} cur 輸入現值(以單位為鍵之物件;null＝記錄不在——各單位依其 before 判)
 * @param {Object} row 輸入帳列(取 before、after;皆以單位為鍵)
 * @returns {Object} 回傳 { restore:Array(單位), done:Array, conflict:Array }
 * @throws {Error} 帳列缺 after(非物件)時拋出——無從判定其後是否被改動
 * @example
 * const row = { before: { status: 'noted' }, after: { status: 'skip', dupOf: 'd1' } }
 * console.log(rollbackPlanOf({ status: 'skip', dupOf: 'd1' }, row), rollbackPlanOf({ status: 'noted' }, row).done, rollbackPlanOf({ status: 'gone', dupOf: 'd1' }, row).conflict)
 * // => { restore: [ 'status', 'dupOf' ], done: [], conflict: [] } [ 'status', 'dupOf' ] [ 'status' ]
 */
export function rollbackPlanOf(cur, row) {
    if (!isobj(row?.after)) throw new Error('帳列缺 after（處置後之值），無從判定其後是否被改動')
    const before = isobj(row.before) ? row.before : {}
    const after = row.after
    const has = (o, k) => isobj(o) && Object.hasOwn(o, k) && o[k] !== undefined
    const same = (a, b, k) => has(a, k) === has(b, k) && (!has(a, k) || sameValue(a[k], b[k]))
    const out = { restore: [], done: [], conflict: [] }
    for (const k of [...new Set([...Object.keys(before), ...Object.keys(after)])]) {
        if (same(cur, before, k)) out.done.push(k)
        else if (same(cur, after, k)) out.restore.push(k)
        else out.conflict.push(k)
    }
    return out
}

/**
 * 回退之寫回(扁平記錄):給定之單位寫回 before;處置前不存在者列 unset(刪除——而非寫 null)
 *
 * @param {Object} row 輸入帳列(取 before)
 * @param {Array} units 輸入要寫回之單位(rollbackPlanOf 之 restore)
 * @returns {Object} 回傳 { patch:Object(單位 → before 之值), unset:Array(處置前不存在之單位) }
 * @example
 * console.log(rollbackWriteOf({ before: { status: 'noted' }, after: { status: 'skip', dupOf: 'd1' } }, ['status', 'dupOf']))
 * // => { patch: { status: 'noted' }, unset: [ 'dupOf' ] }
 */
export function rollbackWriteOf(row, units) {
    const before = isobj(row?.before) ? row.before : {}
    const patch = {}
    const unset = []
    for (const k of Array.isArray(units) ? units : []) {
        if (Object.hasOwn(before, k) && before[k] !== undefined) patch[k] = before[k]
        else unset.push(k)
    }
    return { patch, unset }
}

/** 逐件錯誤列之訊息上限(字元;前綴不計) */
const STOCK_ERROR_MAX = 200

/**
 * 存量處置之逐件錯誤列(預演、套用、回退之 errors 同形;見檔頭【逐件錯誤列】)
 *
 * @param {*} id 輸入物件 id(轉字串)
 * @param {*} object 輸入物件種類(轉字串)
 * @param {*} e 輸入所拋之值(錯誤取其 message;字串、物件等取其內容——wsemi getErrorMessage)
 * @param {String} [prefix=''] 輸入訊息之前綴(如出錯之回呼名;不計入上限)
 * @returns {Object} 回傳 { id, object, error(前綴＋訊息之前 200 字,不切開代理對) }
 * @example
 * console.log(stockErrorOf('d1', 'doc', new Error('寫入失敗')), stockErrorOf(null, 'edge', new Error('x'), 'onEdgeFixed：').error)
 * // => { id: 'd1', object: 'doc', error: '寫入失敗' } onEdgeFixed：x
 */
export function stockErrorOf(id, object, e, prefix = '') {
    return { id: s(id), object: s(object), error: `${s(prefix)}${cutAtChar(getErrorMessage(e), STOCK_ERROR_MAX)}` }
}

/**
 * 回退之寫入(扁平記錄;集合之 patch／replace):無須刪鍵者 patch(單次原子寫入);須刪鍵者以 replace 寫整筆(集合之 patch 只取代給了之欄、刪不了鍵;
 *   replace 之原子性屬集合之實作)
 *
 * @param {Object} store 輸入集合(具 patch、replace)
 * @param {Object} cur 輸入現值記錄(含 id)
 * @param {Object} w 輸入 rollbackWriteOf 之產物
 * @param {Object} w.patch 輸入要寫回之欄位值(單位 → before 之值)
 * @param {Array} w.unset 輸入要刪除之欄位名(處置前不存在者)
 * @returns {Promise} 回傳 Promise，resolve 無回傳值(patch 與 unset 皆空則不寫)
 * @example
 * let calls = []
 * let store = { patch: async (id, p) => { calls.push(['patch', id, p]) }, replace: async (r) => { calls.push(['replace', r]) } }
 * let cur = { id: 'd1', status: 'skip', dupOf: 'd0' }
 * await writeRollback(store, cur, { patch: { status: 'noted' }, unset: ['dupOf'] })
 * await writeRollback(store, cur, { patch: { status: 'noted' }, unset: [] })
 * console.log(calls)
 * // => [
 * // =>   [ 'replace', { id: 'd1', status: 'noted' } ],
 * // =>   [ 'patch', 'd1', { status: 'noted' } ]
 * // => ]
 */
export async function writeRollback(store, cur, w) {
    if (w.unset.length) await store.replace(Object.fromEntries(Object.entries({ ...cur, ...w.patch }).filter(([k]) => !w.unset.includes(k))))
    else if (Object.keys(w.patch).length) await store.patch(cur.id, w.patch)
}

export default { STOCK_LEDGER_FILE, STOCK_LEDGER_BAD_LINES, stockLedgerFileOf, stockAtOf, parseStockLedger, stockLedgerRowsOf, rollbackRowsOf, stockLedgerWriter, appendRollbackRow, rollbackPlanOf, rollbackWriteOf, writeRollback, stockErrorOf }
