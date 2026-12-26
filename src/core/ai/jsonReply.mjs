// jsonReply.mjs — 模型回覆之 JSON 抽取:取「最後一段合格」之完整 JSON(合格由呼叫端之 check 判定)
//
// 【為何取最後一段】模型偶會先回一段 JSON,再寫「等等…更正如下」回完整一段(實測:正式調度層 6 次呼叫中 1 次);
//   取第一段(上游 extractJsonLoose 之作法)即拿到被模型自己作廢之那段、其後之項全缺。前言含括號(「依意見 [3]」)、尾隨說明含小片段者,
//   由 check 篩掉——由後往前,取第一段 check(d) === true 者;皆不合格即不合格(換下一家)。
// 【片段之找法】去終端控制序列(色碼、清行、游標移動與顯隱、標題等;node 內建 util.stripVTControlCharacters)與頭尾空白
//   → 整段可解析即唯一一段 → 否則略過字串外之圍欄標記(見下),於頂層自每個 { 或 [ 起以括號配對(字串與跳脫感知)取完整片段:可解析者為一段;
//   閉合而解析失敗者(前言之「[注意]」等)整段略過、自其後續找;未閉合者為截斷之尾段,其後不再找(其內之元素不另當作一段)。只收物件與陣列。
//   圍欄標記(``` 與 ```json)只略過字串外者:一段 JSON 被切成兩個圍欄、或截斷之尾段內夾有標記時,略過後才解析得成、搶救得回;
//   字串值內之標記屬內容(模型回覆之程式碼片段),原樣保留。字串之內外只於括號之內追蹤,前言與片段之間之引號不論配對與否皆不影響。
//   控制序列不只去色碼:序列本身含「[」(如清行之 ESC[2K),留下者之「[」會被當成未閉合之陣列起點,其後合格之 JSON 整段遺失。
//   只去 ESC 起頭者:單一字元之 C1 起始符 U+009B 不含「[」、留下不礙取段,而該函數會連其後之英數字一起刪(字串值「U+009B 2026 年」失去 2026)。
//   已知限制:內建函數不認得無參數或只帶中介字元之少數序列(ESC[!p、ESC[ q、ESC[X、ESC[d、ESC[@),留下者仍使其後之 JSON 遺失;
//   未終止之標題序列(ESC]0;…)會一直去到其後第一個 BEL 或 ST,其間之 JSON 一併遺失。
// 【截斷放行】opt.acceptTruncated 為 true 時,截斷之尾段以上游 salvageTruncatedArray 搶救(只收前段完整之頂層物件元素),救得回即為最後一段
//   ——模型之最終輸出被截時,前段完整之項仍可部分接受(未涵蓋者由呼叫端之批次層處置);未開即不搶救(全有全無之輸出)。
//   搶救自尾段內第一個「[」起讀,故交出前以該處為起點略過字串外之圍欄標記:尾段若起自前言之孤立「{」,自「{」起判定者其後之引號可能錯位。
// 【含鍵物件(pickKeyedJson)】多棒工作流之各棒(如起草、審計、修訂、終審)之輸出契約是「含指定鍵之物件」,片段另一種找法:
//   自每個「{」起以大括號配對(雙引號與單引號皆為字串,跳脫感知)取完整物件;先 JSON.parse,不成則以呼叫端注入之寬鬆解析
//   (opt.looseParse,如 JSON5 之 parse;本套件不依賴寬鬆解析器)再試;為物件(非陣列)且含任一指定鍵(自有屬性)者為一個候選,
//   其內之物件不另列(自其結尾之後續找);不含鍵者往其內找(外包物件 {"result":{…}} 取內層)。
// 【兩種片段來源為何不同】頂層片段服務「輸出即一段 JSON(陣列或物件)」之契約;含鍵物件服務「輸出為帶固定鍵之物件、可能被包一層」之契約:
//   ①只收含鍵之物件——前言之 [3]、{"note":…} 不論位置皆不成候選;②往不含鍵之外包物件內找;③未閉合之「{」不中止掃描,自其下一個「{」續找
//   (截斷之尾段本身不成候選、不搶救);④不去控制序列、不略過圍欄標記——大括號配對不受兩者影響,字串值內之圍欄標記兩種來源皆原樣保留,
//   字串值內之原始控制序列則只有此種來源保留;各棒既有解析之輸出依此而定。代價:被切成兩個圍欄之一個物件,頂層片段可取得,含鍵物件取不到
//   (標記夾在物件之內,JSON.parse 不成;寬鬆解析依注入者而定)。
// 【選取只有一份】兩種來源之候選皆「由後往前,取第一個 judge(值) === true 者」(lastPassing;拋錯視同不合格)——同一規則不各寫一份。

import { stripVTControlCharacters } from 'util'
import salvageTruncatedArray from 'w-dispatch-ai/src/wkf/salvageTruncatedArray.mjs'
import { cutAtChar } from '../util/text.mjs'
import { errText } from '../util/errText.mjs'

/**
 * 去終端控制序列與頭尾空白(圍欄標記不在此去:此處分不出字串之內外,見 dropOuterFences)
 *
 * @param {*} text 輸入回覆(非字串以 String 轉)
 * @returns {String} 回傳清理後之文字
 */
function cleanReply(text) {
    const c1 = '\u009b'
    return String(text ?? '').split(c1).map((s) => stripVTControlCharacters(s)).join(c1).trim()
}

/**
 * 位置 j 起之圍欄標記(三個反引號,可緊接 json 字樣)之長度
 *
 * @param {String} s 輸入文字
 * @param {Integer} j 輸入位置
 * @returns {Integer} 回傳長度(緊接 json 字樣者 7、否則 3;他種語言名不屬標記)，該處非標記回 0
 */
function fenceLenAt(s, j) {
    if (!s.startsWith('```', j)) return 0
    return s.startsWith('json', j + 3) ? 7 : 3
}

/**
 * 自位置 i 之開括號起找配對之收尾括號(字串與跳脫感知)
 *
 * 預設(頂層片段):「{」與「[」皆計入深度、只有雙引號為字串;opt.loose(含鍵物件):只計大括號、單引號亦為字串(寬鬆 JSON 之字串)
 *
 * @param {String} s 輸入文字
 * @param {Integer} i 輸入起點(該處為開括號)
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Boolean} [opt.loose=false] 輸入是否為含鍵物件之配對(只計大括號、單引號亦為字串)
 * @param {Array} [opt.fences] 輸入收集用陣列，給了即把途經之字串外圍欄標記依序記入 [起點, 迄點之次一位置]
 * @returns {Integer} 回傳收尾括號之位置，未閉合回 -1
 */
function closeOf(s, i, opt = {}) {
    const loose = opt?.loose === true
    const fences = opt?.fences
    let depth = 0
    let quote = ''
    let esc = false
    for (let j = i; j < s.length; j++) {
        const c = s[j]
        if (quote) {
            if (esc) esc = false
            else if (c === '\\') esc = true
            else if (c === quote) quote = ''
            continue
        }
        const n = fences ? fenceLenAt(s, j) : 0
        if (n) {
            fences.push([j, j + n])
            j += n - 1
            continue
        }
        if (c === '"' || (loose && c === '\'')) quote = c
        else if (c === '{' || (!loose && c === '[')) depth++
        else if (c === '}' || (!loose && c === ']')) {
            depth--
            if (depth === 0) return j
        }
    }
    return -1
}

/**
 * 略過字串外之圍欄標記(見檔頭【片段之找法】):括號之內者以 closeOf 之同一配對判字串之內外,括號之外者一律略過;字串值內者原樣保留
 *
 * @param {String} s 輸入文字(已去終端控制序列)
 * @returns {Object} 回傳 { text:略過後之文字, openAt:Integer(未閉合之括號於 s 內之位置，其後全為截斷之尾段;無則 -1) }
 */
function dropOuterFences(s) {
    const fences = []
    let openAt = -1
    let i = 0
    while (i < s.length) {
        const n = fenceLenAt(s, i)
        if (n) {
            fences.push([i, i + n])
            i += n
            continue
        }
        if (s[i] !== '{' && s[i] !== '[') {
            i++
            continue
        }
        const end = closeOf(s, i, { fences })
        if (end < 0) {
            openAt = i
            break
        }
        i = end + 1
    }
    let from = 0
    const kept = fences.map(([a, b]) => {
        const seg = s.slice(from, a)
        from = b
        return seg
    })
    return { text: kept.join('') + s.slice(from), openAt }
}

/**
 * 由後往前,取第一個 judge(值) === true 者(兩種片段來源共用之單一選取規則;見檔頭【選取只有一份】)
 *
 * judge 回其他值即不合格;拋錯亦不合格,其結果記為「check 拋錯：<訊息>」(最多 120 字)。依序呼叫 judge,遇合格者即停
 *
 * @param {Array} values 輸入候選值陣列(依出現之序)
 * @param {Function} judge 輸入判定函數 (值) => true｜不合格之原因
 * @returns {Object} 回傳 { index:合格者之位置(皆不合格為 -1), last:末項之判定結果(末項不合格時為其回傳值或拋錯之說明;否則 undefined) }
 */
function lastPassing(values, judge) {
    let last
    for (let k = values.length - 1; k >= 0; k--) {
        let c
        try {
            c = judge(values[k])
        }
        catch (e) {
            c = `check 拋錯：${cutAtChar(errText(e), 120)}`
        }
        if (c === true) return { index: k, last }
        if (k === values.length - 1) last = c
    }
    return { index: -1, last }
}

/**
 * 回覆中之完整 JSON 片段與截斷之尾段(jsonFragmentsOf 與 pickJsonReply 共用;見檔頭【片段之找法】)
 *
 * @param {*} text 輸入模型回覆
 * @returns {Object} 回傳 { text, fragments, truncatedAt, tail }：前三者見 jsonFragmentsOf，tail 為截斷之尾段之原文(未略過圍欄標記;無則 '')
 */
function scanReply(text) {
    const raw = cleanReply(text)
    const out = { text: raw, fragments: [], truncatedAt: -1, tail: '' }
    if (!raw) return out
    // 整段即 JSON(最常見,最快路徑)
    try {
        const j = JSON.parse(raw)
        if (j !== null && typeof j === 'object') {
            out.fragments.push({ value: j, start: 0, end: raw.length - 1 })
            return out
        }
    }
    catch { /* 進入括號配對 */ }
    const { text: kept, openAt } = dropOuterFences(raw)
    const s = kept.trim()
    out.text = s
    if (openAt >= 0) out.tail = raw.slice(openAt)
    let i = 0
    while (i < s.length) {
        const c = s[i]
        if (c !== '{' && c !== '[') {
            i++
            continue
        }
        const end = closeOf(s, i)
        if (end < 0) {
            out.truncatedAt = i
            break
        }
        try {
            const j = JSON.parse(s.slice(i, end + 1))
            if (j !== null && typeof j === 'object') out.fragments.push({ value: j, start: i, end })
        }
        catch { /* 閉合而非 JSON(前言之括號等):整段略過 */ }
        i = end + 1
    }
    return out
}

/**
 * 回覆中之完整 JSON 片段(頂層;依出現之序;見檔頭【片段之找法】)與截斷之尾段之起點
 *
 * @param {*} text 輸入模型回覆
 * @returns {Object} 回傳 { text:清理後之文字(已去終端控制序列、已略過字串外之圍欄標記), fragments:[{ value, start, end }], truncatedAt:Integer(截斷之尾段之起點;無則 -1) }；
 *   start、end(含)與 truncatedAt 皆為 text 內之位置，text.slice(start, end + 1) 即該段之 JSON 原文
 * @example
 * console.log(jsonFragmentsOf('[{"index":1}]\n等等，更正如下：\n[{"index":1},{"index":2}]').fragments.map((f) => f.value.length))
 * // => [ 1, 2 ]
 *
 * console.log(jsonFragmentsOf('依意見 [3] 修改：{"edits":[]}').fragments.map((f) => JSON.stringify(f.value)))
 * // => [ '[3]', '{"edits":[]}' ]
 *
 * console.log(jsonFragmentsOf('```json\n{"note":"以 ```js 起頭"}\n```').fragments[0].value.note)
 * // => 以 ```js 起頭
 */
export function jsonFragmentsOf(text) {
    const r = scanReply(text)
    return { text: r.text, fragments: r.fragments, truncatedAt: r.truncatedAt }
}

/**
 * 取回覆中「最後一段合格」之 JSON(見檔頭):由後往前,第一段 check(d) === true 者;截斷放行時,截斷之尾段之搶救結果為最後一段
 *
 * @param {*} text 輸入模型回覆
 * @param {Function} check 輸入驗證函數 (data) => true｜不合格原因字串(其他值或拋錯亦不合格)
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Boolean} [opt.acceptTruncated=false] 輸入是否搶救截斷之尾段
 * @returns {Object} 回傳 { ok:Boolean, data(合格之段;不合格為 null), reason:String(不合格之原因;多段時註明段數與末段之原因),
 *   count:Integer(候選段數), truncated:Boolean(合格者為截斷之搶救結果) }
 * @example
 * const check = (d) => (Array.isArray(d) && d.length >= 2 ? true : '須至少 2 項')
 * console.log(pickJsonReply('[{"index":1}]\n等等，更正如下：\n[{"index":1},{"index":2}]', check).data.length)
 * // => 2
 *
 * console.log(pickJsonReply('[{"index":1},{"index":2}] 註：[3]', check).data.length)
 * // => 2
 */
export function pickJsonReply(text, check, opt = {}) {
    const fr = scanReply(text)
    const cands = fr.fragments.map((f) => ({ value: f.value, truncated: false }))
    const at = fr.tail.indexOf('[')
    if (opt?.acceptTruncated === true && at >= 0) {
        let t = null
        try {
            t = salvageTruncatedArray(dropOuterFences(fr.tail.slice(at)).text)
        }
        catch {
            t = null
        }
        if (t) cands.push({ value: t, truncated: true })
    }
    if (!cands.length) return { ok: false, data: null, reason: '非 JSON（或輸出截斷）', count: 0, truncated: false }
    const { index, last } = lastPassing(cands.map((c) => c.value), check)
    if (index >= 0) return { ok: true, data: cands[index].value, reason: '', count: cands.length, truncated: cands[index].truncated }
    const lastWhy = typeof last === 'string' && last ? last.slice(0, 200) : '未通過 check'
    return { ok: false, data: null, reason: cands.length > 1 ? `回覆含 ${cands.length} 段 JSON，皆未通過（末段：${lastWhy}）` : lastWhy, count: cands.length, truncated: false }
}

/**
 * 回覆中「含任一指定鍵」之物件(依出現之序;見檔頭【含鍵物件】)
 *
 * @param {*} text 輸入模型回覆(非字串以 String 轉)
 * @param {Array} keys 輸入須含之鍵(任一即可)，非陣列視為 [](即無候選)
 * @param {Function} [looseParse] 輸入 JSON.parse 不成時之寬鬆解析 (片段) => 值，非函數即不再試
 * @returns {Array} 回傳候選物件陣列
 */
function keyedObjectsOf(text, keys, looseParse) {
    const s = String(text ?? '')
    const want = Array.isArray(keys) ? keys : []
    const loose = typeof looseParse === 'function' ? looseParse : null
    const parse = (raw) => {
        try {
            return JSON.parse(raw)
        }
        catch {
            if (!loose) return null
            try {
                return loose(raw)
            }
            catch {
                return null
            }
        }
    }
    const found = []
    let i = s.indexOf('{')
    while (i >= 0) {
        const end = closeOf(s, i, { loose: true })
        const obj = end < 0 ? null : parse(s.slice(i, end + 1))
        if (obj && typeof obj === 'object' && !Array.isArray(obj) && want.some((k) => Object.prototype.hasOwnProperty.call(obj, k))) {
            found.push(obj)
            i = s.indexOf('{', end + 1)
            continue
        }
        i = s.indexOf('{', i + 1)
    }
    return found
}

/**
 * 取回覆中「含指定鍵」之物件之最後一個合格者(見檔頭【含鍵物件】【兩種片段來源為何不同】):由後往前取第一個 accept(物件) === true 者;
 *   未給 accept 或皆不合格時取最後一個含鍵者(交呼叫端之 check 判不合格);無含鍵者回 null
 *
 * @param {*} text 輸入模型回覆(非字串以 String 轉)
 * @param {Array} keys 輸入須含之鍵(任一即可，如 ['edits', 'adds', 'removes'])，非陣列視為 []
 * @param {Function} [accept] 輸入合格判定函數 (obj) => Boolean，嚴格 true 才合格(拋錯視同不合格)
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Function} [opt.looseParse] 輸入寬鬆解析函數 (片段) => 值(如 JSON5 之 parse;尾逗號、單引號等)，JSON.parse 不成時以之再試，未給即只認標準 JSON
 * @returns {Object|null} 回傳選中之物件，無含鍵者回 null
 * @example
 * console.log(pickKeyedJson('依意見 [3] 修改如下：{"edits":[]}', ['edits']).edits.length)
 * // => 0
 *
 * console.log(pickKeyedJson('{"ops":[1]}\n等等，更正如下：\n{"ops":[1,2]}', ['ops'], (j) => Array.isArray(j.ops)).ops.length)
 * // => 2
 *
 * console.log(pickKeyedJson('{"result":{"verdicts":[]}}', ['verdicts']))
 * // => { verdicts: [] }
 */
export function pickKeyedJson(text, keys, accept, opt = {}) {
    const found = keyedObjectsOf(text, keys, opt?.looseParse)
    if (!found.length) return null
    if (typeof accept === 'function') {
        const { index } = lastPassing(found, accept)
        if (index >= 0) return found[index]
    }
    return found[found.length - 1]
}

export default { jsonFragmentsOf, pickJsonReply, pickKeyedJson }
