// cs10Fix.mjs — 檢定標準 CS10(同一內容只入庫一次)之存量處置:預演(plan)→ 套用(apply;處置帳可回退)→ 連鎖斷言(verify)→ 回退(rollback)
//
// 【目標取自符合度掃描】與管線、掃描同一組判定(standards/audit 之 CS10):只處置現行違反者(已豁免者不在其列)。群之合併與留存者之選定
//   沿用 ops/docStockFix(mergeDupGroups;dupPlanOf——只處置與留存者直接相連者,其餘列 deferred 不動,下輪重掃再依其自身之重疊成群)。
// 【只動文件,不刪筆記】他份之文件改 skip,與新進之 CS10 同一處置欄位(stores/contentIndex.sameContentPatch:skipKind duplicate、
//   skipReason;dupOf 記留存者)。筆記屬下游(摘要)之產物,本模組不碰:套用之回傳列出「這些文件之筆記須由呼叫端處置」(notesToHandle;
//   宜以刪筆記之正規路徑撤除、可還原)——只改文件而筆記仍在,知識庫仍見同一內容兩份。
// 【留存者】給了筆記集合(stores.notes)者依 ①筆記已被下游消化 ②有筆記 ③較早成筆記(文件之 notedAt)④id;未給者只依 ③④
//   (筆記之欄位經 core/stores/noteFields 讀)。
// 【預設以原文補算】無段落雜湊之 noted 文件以原文補算後比對(opt.material 預設 true),與每輪符合度掃描同一口徑——否則掃描報出之群
//   有一部分處置不到。
// 【同一內容索引】改 skip 與回退時同步本行程已建之索引(contentIndexIfBuilt;同維護子階段)——否則同行程之後續入庫仍以已改 skip 者為錨。
// 【處置帳】帳協定(core/stores/stockLedger;四工作與使用端同一本帳):逐件 { at, object:'doc', id, stds:['CS10'], before, after }——after 為寫入之欄位、
//   before 為其處置前之值(處置前不存在之欄位不列);每列帶 seq。給 opt.ledgerFile 者逐件附寫。本模組之列＝文件列且
//   stds 含 CS10(讀帳、連鎖斷言、回退同一判定;他模組之列略過)。讀帳(readCs10Ledger)遇無法解析之列即拋(allowBad 才略過)。
// 【先記帳列、再寫集合、後回讀】(core/stores/stockRun)帳列寫不進即不寫集合;集合寫入未生效者附作廢列,不留沒有發生過之處置。
// 【中斷後重跑】行程中止或某一步失敗後,再執行一次即與一次做完相同(同一計畫或重新預演之計畫皆可):前次已記帳而未寫者作廢後重做;已寫者列入 skipped,
//   其筆記照列於 notesToHandle(不在本次計畫內者 note 為 null,由呼叫端依文件 id 查)。未給處置帳者無從接續。
// 【套用時以現值再判】(standards/sameContent)預演之後兩份可被改為不同之文章、留存者可被刪除或改 skip:逐件確認兩者仍為同一內容、留存者仍為 noted、
//   皆無使用者豁免,不成立者列 stale——不改狀態,其筆記亦不列入 notesToHandle。
// 【回退＝撤銷該次處置之效果】依帳逆序逐列以回退防護(帳協定之 rollbackPlanOf)還原:欄位＝after 者寫回 before(處置前不存在者刪除)、已＝before 者
//   視為已完成;其後被改動之欄位或文件已不在 → 衝突(不覆寫、不記回退列;opt.acceptCurrent 記取代列);缺 after 之列即錯。
//   所給之列於處置帳內已回退、已作廢或已接受現值者不再處置(列 skipped;帳協定之 rollbackRowsOf)。
// 【選項從嚴】(core/captureOptions)範圍(ids、limit、material)、寫入目標(ledgerFile)、讀帳之篩選與 acceptCurrent 給了而無效、或鍵名打錯者一律拋,先於任何讀寫;
//   ids 為空陣列＝一群都不處置(不讀集合),未給(undefined、null)才是全部。
// 【呼叫端負責】取執行鎖、一致備份、使用者同意(正式庫)。本模組不呼叫 AI。

import isarr from 'wsemi/src/isarr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import fsGetAbsPath from 'wsemi/src/fsGetAbsPath.mjs'
import { mergeDupGroups, dupPlanOf } from '../ops/docStockFix.mjs'
import { noteDocIdOf } from '../core/stores/noteFields.mjs'
import { stockAtOf, stockLedgerRowsOf, rollbackRowsOf, appendRollbackRow, rollbackPlanOf, rollbackWriteOf, writeRollback, stockErrorOf } from '../core/stores/stockLedger.mjs'
import { stockRunOf, valueStateOf } from '../core/stores/stockRun.mjs'
import { strOf as str, sameValue } from '../core/util/values.mjs'
import { strictReader, countOf, boolOf, strListOf, valueOf, ledgerFileOf, isParamObj } from '../core/captureOptions.mjs'
import { sameContentPatch, contentIndexIfBuilt } from '../stores/contentIndex.mjs'
import { auditCaptureStandards, GROUP_ID_SEP } from './audit.mjs'
import { sameContentNow } from './sameContent.mjs'

/**
 * 本行程已建之同一內容索引(未建回 null:下次建立即讀到最新記錄)
 *
 * @param {Object} docs 輸入 docs 集合
 * @returns {Promise} 回傳 Promise,resolve 回傳索引或 null
 */
async function builtIndexOf(docs) {
    const p = contentIndexIfBuilt(docs)
    return p ? await p : null
}

/**
 * 是否為本模組之帳列:文件列且 stds 含 CS10(讀帳、連鎖斷言、回退同一判定)
 *
 * @param {*} r 輸入帳列
 * @returns {Boolean} 回傳是否為本模組之列
 */
function isCs10Row(r) {
    return isobj(r) && !r.rollbackOf && r.object === 'doc' && isarr(r.stds) && r.stds.includes('CS10')
}

/**
 * 預演:列出各群之處置(不寫任何東西)
 *
 * @param {Object} stores 輸入集合 { docs(select／get), docTexts?, notes?(select;未給則以文件之 notedAt 定留存者), holds?(使用者豁免) }
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Array} [opt.ids] 輸入只處置含這些文件 id 之群(非空字串之陣列;未給為全部,空陣列為一群都不處置——回空計畫、不讀集合)
 * @param {Integer} [opt.limit] 輸入至多幾群(正整數或其數字字串;未給為全部)
 * @param {Boolean} [opt.material=true] 輸入無段落雜湊之 noted 文件是否以原文補算後比對;false 時該等文件不成群
 * @returns {Promise} 回傳 Promise,resolve 回傳 { std:'CS10', notesRead:Boolean,
 *   groups:[{ id, ids, keeper, keeperNote, others:[{ doc, note, consumed }], skipDocs, deferred }],
 *   counts:{ violations(掃描之違反群數), undetermined(掃描之未能判定數), groups, skipDocs, deferred } }
 * @throws {Error} stores.docs 缺 select／get 方法、opt 非物件或含不認得之鍵、opt 之鍵給了而無效(invalid opt.<鍵>: must be …)時拋出(先於任何讀取)
 * @example
 * need test in nodejs.
 *
 * const plan = await planCs10Fix({ docs, docTexts, notes }, { limit: 50 })
 * console.log(plan.groups.map((g) => [g.keeper, g.skipDocs]))
 */
export async function planCs10Fix(stores, opt = {}) {

    //check
    if (!isParamObj(stores) || !isfun(stores.docs?.select) || !isfun(stores.docs?.get)) {
        throw new Error('planCs10Fix 需要 stores.docs（具 select／get 方法）')
    }
    const rd = strictReader('planCs10Fix', opt, 'opt', ['ids', 'limit', 'material'])
    const ids0 = strListOf(rd, 'ids')
    const limit = countOf(rd, 'limit', Infinity)
    const material = boolOf(rd, 'material', true)

    //空陣列＝一群都不處置:不讀集合
    if (ids0 && !ids0.length) return { std: 'CS10', notesRead: false, groups: [], counts: { violations: 0, undetermined: 0, groups: 0, skipDocs: 0, deferred: 0 } }

    const only = ids0 ? new Set(ids0) : null
    const audit = await auditCaptureStandards({ stores }, { only: ['CS10'], material })
    const cs10 = audit.standards.CS10 || { violation: 0, undetermined: 0, violations: [] }
    // 原始群(網址代稱群、段落配對)保留供「只處置與留存者直接相連者」(ops/docStockFix 檔頭)
    const edges = cs10.violations.map((v) => str(v.id).split(GROUP_ID_SEP))
    const notes = isfun(stores.notes?.select) ? await stores.notes.select() : null
    const byDoc = notes ? new Map(notes.map((n) => [noteDocIdOf(n), n])) : null
    const groups = []
    for (const ids of mergeDupGroups(edges)) {
        if (only && !ids.some((x) => only.has(x))) continue
        if (groups.length >= limit) break
        const docs = new Map()
        for (const id of ids) docs.set(id, await stores.docs.get(id))
        const p = dupPlanOf(ids, { docOf: (id) => docs.get(id) || null, noteOfDoc: (id) => byDoc?.get(id) || null, edges: edges.filter((g) => g.some((x) => ids.includes(x))) })
        groups.push({ id: ids.join(GROUP_ID_SEP), ids, keeper: p.keeper, keeperNote: p.keeperNote, others: p.others, skipDocs: p.others.map((o) => o.doc), deferred: p.deferred })
    }
    return {
        std: 'CS10',
        notesRead: !!notes,
        groups,
        counts: {
            violations: cs10.violation || 0,
            undetermined: cs10.undetermined || 0,
            groups: groups.length,
            skipDocs: groups.reduce((n, g) => n + g.skipDocs.length, 0),
            deferred: groups.reduce((n, g) => n + g.deferred.length, 0),
        },
    }
}

/**
 * 套用預演之計畫:各群他份之文件改 skip;逐件以現值確認仍與留存者為同一內容(檔頭【套用時以現值再判】);先記處置帳再寫;不碰筆記。
 *   某一步失敗或行程中止後,再執行一次即完成(檔頭【中斷後重跑】;須給 opt.ledgerFile)
 *
 * notesToHandle:與留存者仍為同一內容而已為 skip 之文件(本次改 skip、或本已為 skip)逐一列出——其筆記須由呼叫端撤除;note 為 null 者係
 * 預演時未給筆記集合、該文件無筆記、或為前次中斷所處置而不在本次計畫者,由呼叫端依文件 id 查。寫入失敗、或以現值已非同一內容(含文件或留存者已不在)者不列:
 * 其筆記須保留。
 *
 * @param {Object} stores 輸入集合 { docs(get／patch), docTexts?(無段落雜湊之文件之原文;預演以原文補算成群者須給), holds?(使用者豁免) }
 * @param {Object} plan 輸入 planCs10Fix 之產物
 * @param {Object} [opt={}] 輸入設定物件
 * @param {String} [opt.at] 輸入處置時刻 ISO(skip 之 notedAt 與帳列之 at;預設現在)
 * @param {String} [opt.ledgerFile] 輸入處置帳(JSONL)絕對路徑(非空白字串);給了即逐件附寫(未給者只收於回傳之 ledger)
 * @returns {Promise} 回傳 Promise,resolve 回傳 { at, applied:{ CS10:群數 }, skipped:Array(本次改 skip 之文件 id,含接續前次中斷而完成者),
 *   stale:Array(已為 skip、已不在、或以現值已不須與留存者合併者), errors:[{ id, object, error }],
 *   ledger:Array(本次之帳列,含接續完成之前次帳列;作廢者不列), ledgerFile, notesToHandle:[{ doc, note, consumed, keeper, keeperNote }] }
 * @throws {Error} stores.docs 缺 get／patch 方法、opt 非物件或含不認得之鍵、opt.at 非字串、opt.ledgerFile 給了而非非空白字串、處置帳或未完之前次執行之標記檔
 *   讀不到時拋出(先於任何寫入)
 * @example
 * need test in nodejs.
 *
 * const r = await applyCs10Fix({ docs }, plan, { at: clock.iso8(), ledgerFile: path.join(dirs.state, STOCK_LEDGER_FILE) })
 * console.log(r.skipped, r.notesToHandle)
 */
export async function applyCs10Fix(stores, plan, opt = {}) {

    //check
    if (!isParamObj(stores) || !isfun(stores.docs?.get) || !isfun(stores.docs?.patch)) {
        throw new Error('applyCs10Fix 需要 stores.docs（具 get／patch 方法）')
    }
    const rd = strictReader('applyCs10Fix', opt, 'opt', ['at', 'ledgerFile'])
    const at = stockAtOf(null, { at: valueOf(rd, 'at') })
    const ledgerFile = ledgerFileOf(rd)
    const run = stockRunOf(ledgerFile, 'cs10', at, isCs10Row)
    const idx = await builtIndexOf(stores.docs)
    const stateOf = async (r) => valueStateOf(await stores.docs.get(r.id), r).state
    let applied = 0
    const skipped = []
    const stale = []
    const errors = []
    const notesToHandle = []

    // 前次未完之列(檔頭【中斷後重跑】):未寫者作廢,已寫者於下面交付;判定或補寫失敗者本次不再處置該文件
    const resumed = new Map() // 文件 id → 前次之帳列
    const blocked = new Set()
    for (const r of run.open) {
        const did = str(r.id)
        try {
            const { state, rest } = valueStateOf(await stores.docs.get(did), r)
            if (state === 'unwritten') run.drop(r, 'interrupted')
            if (state === 'partial') {
                if (!(await sameContentNow(stores, str(r.after.dupOf), did)).ok) continue
                await stores.docs.patch(did, rest)
                if (await stateOf(r) !== 'done') throw new Error(`文件 ${did} 改 skip 後回驗不符`)
            }
            if (state !== 'done' && state !== 'partial') continue
            idx?.add({ id: did, status: 'skip', skipKind: 'duplicate' })
            run.resumed(r)
            resumed.set(did, r)
        }
        catch (e) {
            blocked.add(did)
            run.keepOpen(r)
            errors.push(stockErrorOf(did, 'doc', e))
        }
    }

    const deliver = (did, now, o) => {
        // 已交付者自 resumed 移除(餘者於結束時留待再執行)
        const was = resumed.delete(did)
        if (!now.ok) return stale.push(did)
        if (now.d.status === 'skip' && !was) stale.push(did)
        else skipped.push(did)
        return notesToHandle.push({ doc: did, ...o })
    }
    const planned = new Set()
    for (const g of isarr(plan?.groups) ? plan.groups : []) {
        const keeper = str(g?.keeper)
        const others = isarr(g?.others) ? g.others : []
        for (const o of others) planned.add(str(o?.doc))
        try {
            for (const o of others) {
                const did = str(o?.doc)
                if (blocked.has(did)) continue
                const now = await sameContentNow(stores, keeper, did)
                if (now.ok && now.d.status !== 'skip') {
                    // 與新進之 CS10 同一處置欄位(skipKind duplicate——來源產出統計不計為已判定);dupOf 記留存者。before 只列處置前存在之欄位(檔頭【處置帳】)
                    const after = { ...sameContentPatch({ why: `${keeper}；檢定標準 CS10 存量合併` }, at), dupOf: keeper }
                    const before = Object.fromEntries(Object.keys(after).filter((k) => Object.hasOwn(now.d, k) && now.d[k] !== undefined).map((k) => [k, now.d[k]]))
                    // 先記帳列、再寫集合:記帳失敗即於此拋出,集合未動
                    const row = run.log({ object: 'doc', id: did, stds: ['CS10'], before, after })
                    try {
                        await stores.docs.patch(did, after)
                        if (await stateOf(row) !== 'done') throw new Error(`文件 ${did} 改 skip 後回驗不符`)
                    }
                    catch (e) {
                        await run.settle(row, stateOf)
                        throw e
                    }
                    idx?.add({ id: did, status: 'skip', skipKind: 'duplicate' })
                }
                deliver(did, now, { note: o?.note || null, consumed: !!o?.consumed, keeper, keeperNote: g.keeperNote || null })
            }
            applied++
        }
        catch (e) {
            errors.push(stockErrorOf(g?.id, 'dup', e))
        }
    }

    // 前次所處置而不在本次計畫者(重新預演即不再成群):照樣交付,否則其筆記無人處置
    const keepers = new Set()
    for (const [did, r] of [...resumed]) {
        if (planned.has(did)) continue
        const keeper = str(r.after.dupOf)
        try {
            deliver(did, await sameContentNow(stores, keeper, did), { note: null, consumed: false, keeper, keeperNote: null })
            keepers.add(keeper)
        }
        catch (e) {
            errors.push(stockErrorOf(did, 'doc', e))
        }
    }
    for (const r of resumed.values()) run.keepOpen(r)
    run.end()
    return { at, applied: { CS10: applied + keepers.size }, skipped, stale, errors, ledger: run.rows, ledgerFile, notesToHandle }
}

/**
 * 套用後之連鎖斷言:文件列之文件仍在,且帳列 after 之各欄＝現值(未被他處改寫);帳列沒有可比較之 after(手改或舊帳)者無從驗證,列為問題。他模組之列略過
 *
 * @param {Object} stores 輸入集合 { docs(get) }
 * @param {Array} rows 輸入帳列(applyCs10Fix 之 ledger,或 readCs10Ledger 之產物;他模組之列略過)
 * @returns {Promise} 回傳 Promise,resolve 回傳 { checked:Integer(驗過之本模組帳列數), problems:Array(字串) }
 * @throws {Error} stores.docs 缺 get 方法時拋出
 * @example
 * need test in nodejs.
 *
 * const r = await applyCs10Fix({ docs }, plan, { at })
 * console.log((await verifyCs10Chain({ docs }, r.ledger)).problems)
 * // => []
 */
export async function verifyCs10Chain(stores, rows) {

    //check
    if (!isParamObj(stores) || !isfun(stores.docs?.get)) {
        throw new Error('verifyCs10Chain 需要 stores.docs（具 get 方法）')
    }

    let checked = 0
    const problems = []
    for (const r of (isarr(rows) ? rows : []).filter(isCs10Row)) {
        checked++
        const cur = await stores.docs.get(r.id)
        if (!cur) {
            problems.push(`文件 ${r.id}：不在`)
            continue
        }
        if (!isobj(r.after) || !Object.keys(r.after).length) {
            problems.push(`文件 ${r.id}：帳列缺 after（處置後之值），無從驗證`)
            continue
        }
        const diff = Object.keys(r.after).filter((k) => !sameValue(cur[k] ?? null, r.after[k] ?? null))
        if (diff.length) problems.push(`文件 ${r.id}：${diff.join('、')} 與處置後之值不符（被他處改寫？）`)
    }
    return { checked, problems }
}

/**
 * 讀處置帳(JSONL;帳協定):本模組之列(文件列且 stds 含 CS10),排除回退列與已被回退者;檔案不存在回空陣列
 *
 * @param {String} file 輸入處置帳絕對路徑
 * @param {Object} [opt={}] 輸入設定物件
 * @param {String} [opt.since] 輸入只取此時刻起之列(帶時差之時刻字串;給了而不合即拋 invalid opt.since: …)
 * @param {String} [opt.at] 輸入只取此時刻之列(某次套用之列;連鎖斷言用)
 * @param {Boolean} [opt.allowBad=false] 輸入有無法解析之列時是否略過(預設即拋)
 * @returns {Array} 回傳列陣列(依檔內順序)
 * @throws {Error} 帳有無法解析之列而未給 allowBad 時拋出(訊息列行號);opt 非物件或含不認得之鍵、since、at、allowBad 給了而無效時拋出(先於讀帳)
 * @example
 * import fs from 'fs'
 * fs.mkdirSync('./tmp', { recursive: true })
 * const row = { at: '2026-09-01T00:00:00Z', object: 'doc', id: 'd2', stds: ['CS10'], before: { status: 'noted' }, after: { status: 'skip', skipKind: 'duplicate', dupOf: 'd1' } }
 * const other = { at: '2026-09-01T00:00:00Z', object: 'area', id: 'a1', stds: ['CS12'], before: {}, after: {} }
 * fs.writeFileSync('./tmp/ledger.jsonl', [row, other].map((r) => JSON.stringify(r)).join('\n') + '\n')
 * console.log(readCs10Ledger('./tmp/ledger.jsonl').map((r) => [r.id, r.after.status]))
 * // => [ [ 'd2', 'skip' ] ]
 * console.log(readCs10Ledger('./tmp/not-exist.jsonl'))
 * // => []
 */
export function readCs10Ledger(file, opt = {}) {
    const rd = strictReader('readCs10Ledger', opt, 'opt', ['since', 'at', 'allowBad'])
    return stockLedgerRowsOf(file, { since: valueOf(rd, 'since'), at: valueOf(rd, 'at'), allowBad: valueOf(rd, 'allowBad'), keep: isCs10Row })
}

/**
 * 回退(檔頭【回退＝撤銷該次處置之效果】):依帳逆序逐列以回退防護還原(本模組之列;他模組之列略過——restored 0、不報錯);逐件回驗;
 *   給 opt.ledgerFile 者附寫回退列(接受現值者附寫取代列)
 *
 * @param {Object} stores 輸入集合 { docs(get／patch／replace) }
 * @param {Array} rows 輸入帳列(applyCs10Fix 之 ledger,或 readCs10Ledger 之產物)
 * @param {Object} [opt={}] 輸入設定物件
 * @param {String} [opt.at] 輸入回退列之時刻 ISO(預設現在)
 * @param {String} [opt.ledgerFile] 輸入處置帳(JSONL)絕對路徑;給了即逐件附寫回退列
 * @param {Boolean} [opt.acceptCurrent=false] 輸入衝突之列是否接受現值(記取代列 { accepted:'current', units }、不寫值)
 * @returns {Promise} 回傳 Promise,resolve 回傳 { restored:Integer, accepted:Integer(接受現值之列數), conflicts:[{ id, object:'doc', units }](其後被改動之欄位;
 *   文件已不在者 units 為 ['（記錄不在）']), skipped:[{ id, object, at, seq?, kind }](不再處置之列;rollbackRowsOf), errors:[{ id, object, error }] }
 * @throws {Error} stores.docs 缺 get／patch／replace 方法、opt 非物件或含不認得之鍵、opt.at 非字串、opt.ledgerFile 給了而非非空白字串、opt.acceptCurrent 給了而非布林、
 *   處置帳讀不到(不存在者視為空帳)時拋出(先於任何寫入)
 * @example
 * const map = new Map([['d2', { id: 'd2', status: 'skip', skipKind: 'duplicate', dupOf: 'd1' }]])
 * const docs = {
 *     get: async (id) => (map.has(id) ? { ...map.get(id) } : null),
 *     patch: async (id, fields) => { Object.assign(map.get(id), fields) },
 *     replace: async (rec) => { map.set(rec.id, { ...rec }) },
 * }
 * const rows = [{ at: '2026-09-01T00:00:00Z', object: 'doc', id: 'd2', stds: ['CS10'], before: { status: 'noted' }, after: { status: 'skip', skipKind: 'duplicate', dupOf: 'd1' } }]
 * const r = await rollbackCs10Fix({ docs }, rows, { at: '2026-09-02T00:00:00Z' })
 * console.log(r)
 * // => { restored: 1, accepted: 0, conflicts: [], skipped: [], errors: [] }
 * console.log(map.get('d2'))
 * // => { id: 'd2', status: 'noted' }
 */
export async function rollbackCs10Fix(stores, rows, opt = {}) {

    //check
    if (!isParamObj(stores) || !isfun(stores.docs?.get) || !isfun(stores.docs?.patch) || !isfun(stores.docs?.replace)) {
        throw new Error('rollbackCs10Fix 需要 stores.docs（具 get／patch／replace 方法）')
    }
    const rd = strictReader('rollbackCs10Fix', opt, 'opt', ['at', 'ledgerFile', 'acceptCurrent'])
    const at = stockAtOf(null, { at: valueOf(rd, 'at') })
    const ledgerFile = fsGetAbsPath(ledgerFileOf(rd)) // 附寫隔著集合之等待
    const acceptCurrent = boolOf(rd, 'acceptCurrent', false)
    const { rows: mine, skipped } = rollbackRowsOf(ledgerFile, (isarr(rows) ? rows : []).filter(isCs10Row).reverse())
    const idx = await builtIndexOf(stores.docs)
    let restored = 0
    let accepted = 0
    const conflicts = []
    const errors = []
    for (const r of mine) {
        try {
            if (!isobj(r.before)) throw new Error(`文件 ${r.id} 之帳列缺 before（處置前之欄位），無從還原`)
            const cur = await stores.docs.get(r.id)
            const plan = rollbackPlanOf(cur, r)
            if (!cur || plan.conflict.length) {
                const units = cur ? plan.conflict : ['（記錄不在）']
                if (acceptCurrent) {
                    appendRollbackRow(ledgerFile, r, at, { accepted: 'current', units })
                    accepted++
                }
                else conflicts.push({ id: r.id, object: 'doc', units })
                continue
            }
            if (plan.restore.length) {
                await writeRollback(stores.docs, cur, rollbackWriteOf(r, plan.restore))
                const back = rollbackPlanOf(await stores.docs.get(r.id), r)
                if (back.restore.length || back.conflict.length) throw new Error(`文件 ${r.id} 還原後回驗不符`)
            }
            idx?.add({ id: r.id, status: str(r.before.status), skipKind: str(r.before.skipKind) })
            appendRollbackRow(ledgerFile, r, at)
            restored++
        }
        catch (e) {
            errors.push(stockErrorOf(r.id, 'doc', e))
        }
    }
    return { restored, accepted, conflicts, skipped, errors }
}

export default { planCs10Fix, applyCs10Fix, verifyCs10Chain, readCs10Ledger, rollbackCs10Fix }
