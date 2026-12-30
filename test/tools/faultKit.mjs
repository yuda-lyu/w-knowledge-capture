// faultKit.mjs — 中斷注入:把一段作業之全部磁碟與集合動作編號,於第 k 個動作拋錯,或於第 k 個動作之前中止行程;並逐格掃過每一個 k(不帶 .test. 中綴:共用層)
//
// 【兩種失敗】throw:第 k 個動作不生效並拋錯(磁碟、集合暫時不可寫),其後照常;kill:第 k 個動作起全部不生效——每一個動作皆拋同一哨兵,
//   被測程式即使攔下,其後之清理、作廢、還原亦一律不落地,與行程於該處結束相同(不需子行程)。
// 【另有 edit】第 k 個動作為集合動作時,先執行給定之回呼再照常做該動作:模擬使用者於作業等待期間改動資料。磁碟動作之間沒有等待,不在此列。
// 【磁碟動作】改寫 node:fs 預設匯出之同步方法;被測程式與自有套件皆以預設匯入取用者才攔得到(以具名匯入取用者不在內)。只計 root 之下之路徑,
//   故模組載入、測試執行器之讀寫不計。以檔案描述子為參數者(readSync、writeSync、closeSync)不計,只計開檔。existsSync 於 throw 時回 false(真實之
//   existsSync 查不到狀態即回 false,不拋)。
// 【集合】deepStore 之 patch 為逐層合併(陣列依索引合併)、replace 為整筆取代;select、get 回複本。正式集合之 patch 是給了之欄整個取代——此處刻意較嚴:
//   以 patch 寫物件或陣列而指望舊內容消失者,在此會留下殘值而使測試轉紅。
// 【逐格掃描】sweepFaults:一次做完者為基準;每一個 k × 每一種失敗 ×（同一計畫再執行｜重新預演再執行｜以帳回退）各一格,各格自全新之環境開始。

import fs from 'node:fs'
import path from 'node:path'
import merge from 'lodash-es/merge.js'

const FS_OPS = ['readFileSync', 'writeFileSync', 'appendFileSync', 'renameSync', 'copyFileSync', 'linkSync', 'unlinkSync', 'rmSync', 'mkdirSync', 'openSync', 'statSync', 'lstatSync', 'existsSync', 'readdirSync']
const STORE_OPS = ['select', 'get', 'patch', 'replace', 'insertNew', 'del', 'count']

/** 中止後每一個動作所拋之哨兵 */
export class KilledError extends Error {
    constructor() {
        super('（行程已中止）')
        this.name = 'KilledError'
    }
}

const clone = (v) => (v === undefined ? undefined : structuredClone(v))

/**
 * 逐層合併之記憶體集合(patch 逐層合併〔較正式集合嚴,見檔頭【集合】〕、id 不存在則插入;replace 整筆取代)
 *
 * @param {Array} [rows=[]] 輸入初始記錄
 * @returns {Object} 回傳集合物件;dump() 回全部記錄之複本(依 id 序;不計動作)
 */
export function deepStore(rows = []) {
    const m = new Map(rows.map((r) => [r.id, clone(r)]))
    const hit = (r, find) => !find || Object.entries(find).every(([k, v]) => r[k] === v)
    return {
        select: async (find) => [...m.values()].filter((r) => hit(r, find)).map(clone),
        get: async (id) => clone(m.get(String(id))) ?? null,
        patch: async (id, fields) => {
            m.set(id, merge({}, m.get(id) ?? {}, clone(fields), { id }))
        },
        replace: async (rec) => {
            m.set(rec.id, clone(rec))
        },
        insertNew: async (items) => {
            const added = items.filter((x) => !m.has(x.id))
            for (const x of added) m.set(x.id, clone(x))
            return { added: added.map(clone), addCount: added.length, dupCount: items.length - added.length }
        },
        del: async (id) => m.delete(String(id)),
        count: async (find) => [...m.values()].filter((r) => hit(r, find)).length,
        dump: () => [...m.values()].map(clone).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    }
}

/**
 * 於注入下執行一段作業:作業結束(含拒絕)後才還原 node:fs 並回傳;同一行程同時只能有一段
 *
 * @param {Object} o 輸入設定物件
 * @param {String} o.root 輸入計入磁碟動作之根目錄
 * @param {Object} [o.stores={}] 輸入集合(名稱 → 集合);作業收到者為其計數之外包
 * @param {String} [o.mode=''] 輸入 'throw'|'kill'|'edit',未給只計數
 * @param {Integer} [o.at=0] 輸入第幾個動作(1 起)
 * @param {Function} [o.onEdit] 輸入 edit 之回呼(同步)
 * @param {Function} fn 輸入作業 async (stores) => 結果
 * @returns {Promise} 回傳 Promise,resolve 回傳 { log:Array(字串;動作依序), fired:String(觸發之動作;未觸發為 ''), killed:Boolean, value, error }
 */
export async function withFault(o, fn) {
    const root = path.resolve(o.root).toLowerCase()
    const mode = o.mode || ''
    const st = { log: [], fired: '', dead: false }
    const name = (f) => path.basename(String(f))
    const step = (label, isStore) => {
        if (st.dead) throw new KilledError()
        st.log.push(label)
        if (!mode || st.log.length !== o.at) return ''
        if (mode === 'edit') {
            if (!isStore) return ''
            st.fired = label
            o.onEdit()
            return ''
        }
        st.fired = label
        if (mode === 'kill') {
            st.dead = true
            throw new KilledError()
        }
        return 'throw'
    }
    const boom = (label) => Object.assign(new Error(`注入之失敗：${label}`), { code: 'EIO' })

    const real = Object.fromEntries(FS_OPS.map((k) => [k, fs[k]]))
    let busy = false // 改寫中之方法內部再呼叫者(如 rmSync 之遞迴)不重複計
    for (const k of FS_OPS) {
        fs[k] = function(...a) {
            const f = a[0]
            const inRoot = typeof f === 'string' && path.resolve(f).toLowerCase().startsWith(root)
            if (busy || !inRoot) return real[k].apply(fs, a)
            const label = `${k} ${k === 'renameSync' ? `${name(a[0])}→${name(a[1])}` : name(f)}`.replace(/\.[^.]*\.tmp|~[^→\s]*/g, '.tmp')
            if (step(label, false) === 'throw') {
                if (k === 'existsSync') return false
                throw boom(label)
            }
            busy = true
            try {
                return real[k].apply(fs, a)
            }
            finally {
                busy = false
            }
        }
    }
    const stores = Object.fromEntries(Object.entries(o.stores || {}).map(([cl, base]) => [cl, Object.fromEntries(STORE_OPS.map((k) => [k, async (...a) => {
        const id = typeof a[0] === 'string' ? a[0] : (a[0]?.id ?? '')
        const label = `${cl}.${k} ${id}`.trim()
        if (step(label, true) === 'throw') throw boom(label)
        return base[k](...a)
    }]))]))
    const out = { value: undefined, error: null }
    try {
        out.value = await fn(stores)
    }
    catch (e) {
        out.error = e
    }
    finally {
        for (const k of FS_OPS) fs[k] = real[k]
    }
    return { log: st.log, fired: st.fired, killed: st.dead, ...out }
}

/**
 * 逐格掃描:第 k 個動作拋錯或於該處中止之後,再執行者之結果與通知須等於一次做完者、以帳回退者須回到原狀
 *
 * @param {Object} scene 輸入情境
 * @param {String} scene.name 輸入名稱
 * @param {Function} scene.setup 輸入 async (目錄) => 環境 { dir, stores, … }(不計動作)
 * @param {Function} scene.run 輸入 async (環境, stores, i:第幾次執行〔0 起〕) => 結果
 * @param {Function} scene.snapshotOf 輸入 (環境) => { 名: 字串 }(時刻、序號須已去除)
 * @param {Function} [scene.noticesOf] 輸入 (結果) => 通知之字串陣列(交給呼叫端之結果;未給不比)
 * @param {Function} [scene.errorsOf] 輸入 (結果) => 錯誤陣列
 * @param {Function} [scene.replan] 輸入 async (環境) => void:重新預演(給了即多掃「重新預演再執行」)
 * @param {Function} [scene.undo] 輸入 async (環境) => 錯誤陣列:以帳回退(給了即多掃「以帳回退到原狀」;環境之 original 為 setup 後之快照)
 * @param {String} root 輸入暫存根目錄
 * @returns {Promise} 回傳 Promise,resolve 回傳 { name, actions:Array(動作), points:Integer(中斷點數), cells:Integer(格數), bad:[{ k, mode, way, fired, why }] }
 */
export async function sweepFaults(scene, root) {
    let n = 0
    const notices = (rs) => (scene.noticesOf ? [...new Set(rs.filter(Boolean).flatMap((r) => scene.noticesOf(r)))].sort() : [])
    const errorsOf = (r) => (scene.errorsOf ? scene.errorsOf(r) : [])
    const world = async () => {
        const dir = `${root}/${n++}`.replace(/\\/g, '/')
        fs.mkdirSync(dir, { recursive: true })
        const w = await scene.setup(dir)
        return { ...w, dir }
    }
    const turn = (w, i, f = {}) => withFault({ root: w.dir, stores: w.stores, ...f }, (stores) => scene.run(w, stores, i))
    const drop = (w) => fs.rmSync(w.dir, { recursive: true, force: true })
    const diffOf = (want, got) => [...new Set([...Object.keys(want), ...Object.keys(got)])].filter((x) => want[x] !== got[x])

    const w0 = await world()
    const original = scene.snapshotOf(w0)
    const before = new Set(fs.readdirSync(w0.dir))
    const r0 = await turn(w0, 0)
    if (r0.error) throw r0.error
    if (errorsOf(r0.value).length) throw new Error(`${scene.name}：沒有注入之執行即列錯：${JSON.stringify(errorsOf(r0.value))}`)
    const want = scene.snapshotOf(w0)
    const wantNotice = notices([r0.value])
    const bad = []
    if (!diffOf(original, want).length) throw new Error(`${scene.name}：一次做完而沒有任何變化(情境失效)`)
    const extra = fs.readdirSync(w0.dir).filter((f) => !before.has(f) && !(scene.files || []).includes(f))
    if (extra.length) bad.push({ k: 0, mode: '', way: '', fired: '', why: `一次做完而留下他檔：${extra.join('、')}` })
    drop(w0)

    let cells = 0
    let points = 0
    const ways = ['rerun', ...(scene.replan ? ['replan'] : []), ...(scene.undo ? ['undo'] : [])]
    for (let k = 1; k <= r0.log.length; k++) {
        for (const mode of ['throw', 'kill']) {
            points++
            for (const way of ways) {
                const w = await world()
                const r1 = await turn(w, 0, { mode, at: k })
                if (!r1.fired) throw new Error(`${scene.name}：第 ${k} 個動作未觸發`)
                const why = []
                if (way === 'undo') {
                    const errs = await scene.undo(w)
                    if (errs.length) why.push(`回退列錯：${JSON.stringify(errs)}`)
                    const d = diffOf(original, scene.snapshotOf(w))
                    if (d.length) why.push(`未回到原狀：${d.join('、')}`)
                }
                else {
                    if (way === 'replan') await scene.replan(w)
                    const r2 = await turn(w, 1)
                    if (r2.error) why.push(`再執行拋錯：${r2.error.message}`)
                    else if (errorsOf(r2.value).length) why.push(`再執行列錯：${JSON.stringify(errorsOf(r2.value))}`)
                    const d = diffOf(want, scene.snapshotOf(w))
                    if (d.length) why.push(`結果不同：${d.join('、')}`)
                    const got = notices([r1.killed || r1.error ? null : r1.value, r2.value])
                    const lack = wantNotice.filter((x) => !got.includes(x))
                    const more = got.filter((x) => !wantNotice.includes(x))
                    if (lack.length || more.length) why.push(`通知不同：${[...lack.map((x) => `少 ${x}`), ...more.map((x) => `多 ${x}`)].join('、')}`)
                }
                cells++
                if (why.length) bad.push({ k, mode, way, fired: r1.fired, why: why.join('；') })
                drop(w)
            }
        }
    }
    return { name: scene.name, actions: r0.log, points, cells, bad }
}

export default { KilledError, deepStore, withFault, sweepFaults }
