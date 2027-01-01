// unit-stock-ledger.test.mjs — 存量處置帳之讀寫協定(core/stores/stockLedger;四工作與使用端同一本帳)
// 規則(出自 core/stores/stockLedger 檔頭與 JSDoc):
//   ①路徑:opt.ledgerFile 優先,其次 dirs.state 下之 STOCK_LEDGER_FILE;皆無即拋,opt.ledgerFile 給了而非非空白字串即拋(不退回預設之帳檔);
//     所回為絕對路徑(相對者以呼叫當下之工作目錄為基準);時刻:opt.at 優先,其次 clock.iso8();給了(opt.at、clock.iso8() 之回傳、寫列器與回退列之時刻)
//     而非帶時差之時刻字串即拋,未給(undefined、null、空字串)才取現在
//   ②寫列:每列 { at, ...列 } 立即附寫;首次寫入時建目錄(無列不建);未給帳檔者只收於記憶體;onRow 每列呼叫
//   ③回退列 { at, rollbackOf, object, id };讀帳排除回退列與已被回退者:每一回退列只抵銷其前尚未抵銷之一列——帶 rollbackOfSeq 者為該序號之列,
//     未帶者為同 at、同物件、同 id 之最後一列(先取未帶 seq 者);寫列器開 seq 時,序號由帳內同一 at 既有之最大序號加 1 起(沒有則 0),帳檔讀不到(非不存在)即拋
//   ④讀帳:keep 只留本工作之列;since 須帶時差、以時刻比較(時區表示可不同;列之 at 無法解析者不與 since 比先後,列於 undated,stockLedgerRowsOf
//     比照壞行即拋、allowBad 才略過);at 字面相等;檔不存在或非字串 → 無列;
//     keep、since、at、allowBad 給了而無效、或含不認得之鍵即拋(先於讀帳)
//   ⑤壞行即拒:無法解析或非物件之列(含檔尾截斷)回報行號;stockLedgerRowsOf 遇之即拋,allowBad 才略過
//   ⑥逐件錯誤列(stockErrorOf):{ id, object, error } 皆字串、訊息上限 200 字(前綴不計);所拋之值不是錯誤物件者照記其內容,截斷不切開代理對
//   ⑦回退防護(回退＝撤銷該次處置之效果):rollbackPlanOf 逐單位比現值——＝before(含處置前不存在而現亦不存在)→ done、＝after → restore、皆不是 → conflict;
//     記錄不在者依各單位之 before 判;缺 after 即拋;rollbackWriteOf 處置前不存在之單位列 unset(刪而非寫 null);writeRollback 無 unset 者 patch、
//     有者 replace 整筆;回退列可附 extra(接受現值之取代列 { accepted:'current', units }),讀帳同樣排除被取代者
//   ⑧值之正規化(core/util/values 之 canonOf):鍵排序、陣列保序;JSON 無法表達之值依 JSON 之規則——陣列內之 undefined、函數、Symbol 與空位記為 null,
//     物件內值為此三者之鍵略去;故存入 JSON 帳檔再讀回者與原值判為相同
//   ⑨一次套用(core/stores/stockRun):值列之現況 done／partial／unwritten／changed(處置前後相同之單位不計;記錄不在為 changed)、待判列之現況以該次之時刻認;
//     標記檔列中止之執行之時刻與未完之列,帳內只取本工作(keep)之此等列、壞行略過,前次未完者於再執行仍中止時照留;正常結束即刪,有未完之列者只留那些列
// 執行:自套件根 npx mocha test/unit-stock-ledger.test.mjs(暫存 test/_tmp/stock-ledger-<pid>,測完即刪)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { memStore } from './tools/memStore.mjs'
import {
    STOCK_LEDGER_FILE, STOCK_LEDGER_BAD_LINES, stockLedgerFileOf, stockAtOf, parseStockLedger, stockLedgerRowsOf, stockLedgerWriter, appendRollbackRow, stockErrorOf,
    rollbackPlanOf, rollbackWriteOf, writeRollback,
} from '../src/core/stores/stockLedger.mjs'
import { valueStateOf, holdStateOf, holdOidOf, rowKeyOf, stockRunOf } from '../src/core/stores/stockRun.mjs'
import { canonOf, sameValue } from '../src/core/util/values.mjs'

// 時刻之代號(寫入端拒收非帶時差之時刻字串)
const T0 = '2026-10-05T00:00:00+08:00'
const T1 = '2026-10-05T01:00:00+08:00'
const T2 = '2026-10-05T02:00:00+08:00'
const T3 = '2026-10-05T03:00:00+08:00'
const T4 = '2026-10-05T04:00:00+08:00'
const T5 = '2026-10-05T05:00:00+08:00'
const T6 = '2026-10-05T06:00:00+08:00'
const T9 = '2026-10-05T09:00:00+08:00'

describe('unit-stock-ledger', function() {

    let root = ''
    let seq = 0
    const fileOf = () => `${root}/c${++seq}/state/${STOCK_LEDGER_FILE}`
    before(() => {
        root = tmpRoot('stock-ledger')
    })
    after(() => {
        removeRoots([root])
    })

    it('路徑:opt.ledgerFile 優先,其次 dirs.state;皆無即拋(寫入須可回退與稽核);時刻:opt.at 優先,其次 clock.iso8()', () => {
        const state = path.resolve('/s')
        const own = path.resolve('/x.jsonl')
        assert.equal(stockLedgerFileOf({ dirs: { state } }, { ledgerFile: own }, 'w'), own, '已為完整路徑者原樣')
        assert.equal(stockLedgerFileOf({ dirs: { state } }, {}, 'w'), path.join(state, 'stock-fix.jsonl'))
        assert.deepEqual([stockLedgerFileOf({ dirs: { state } }, { ledgerFile: 'a/b.jsonl' }, 'w'), stockLedgerFileOf({ dirs: { state: 'kb/state' } }, {}, 'w')].map((p) => path.normalize(p)),
            [path.resolve('a/b.jsonl'), path.resolve('kb/state/stock-fix.jsonl')], '相對者以呼叫當下之工作目錄為基準')
        assert.throws(() => stockLedgerFileOf({}, {}, 'applyX'), /applyX 需要處置帳之路徑/)
        const C = '2026-10-05T04:00:00+08:00'
        assert.equal(stockAtOf({ clock: { iso8: () => C } }, { at: T1 }), T1)
        assert.equal(stockAtOf({ clock: { iso8: () => C } }, {}), C)
        assert.ok(Date.parse(stockAtOf({}, {})) > 0, '皆無 → 現在')
    })

    it('路徑:opt.ledgerFile 給了而非非空白字串即拋,不退回 dirs.state 下之預設帳檔;未給(undefined、null)照用預設', () => {
        const deps = { dirs: { state: path.resolve('/s') } }
        for (const v of [undefined, null]) assert.equal(stockLedgerFileOf(deps, { ledgerFile: v }, 'w'), path.join(deps.dirs.state, 'stock-fix.jsonl'))
        for (const v of ['', 5, true, ['a.jsonl'], {}]) assert.throws(() => stockLedgerFileOf(deps, { ledgerFile: v }, 'w'), /^Error: invalid opt\.ledgerFile: must be a non-empty string$/)
        assert.throws(() => stockLedgerFileOf(deps, { ledgerFile: '  ' }, 'w'), /^Error: invalid opt\.ledgerFile: must be a non-blank string$/)
        assert.throws(() => stockLedgerFileOf(deps, 'x.jsonl', 'w'), /^Error: invalid opt: must be a readable object$/)
    })

    it('時刻:clock.iso8() 回 undefined、null、空字串才取現在;回 0、false、NaN、物件、無時差之字串者即拋(固定訊息,不改取主機之時間);opt.at 給了而不合者同拋,未給(含空字串)取時鐘', () => {
        for (const v of [undefined, null, '']) {
            const t0 = Date.now()
            const got = Date.parse(stockAtOf({ clock: { iso8: () => v } }, {}))
            assert.ok(got >= t0 - 1 && got <= Date.now() + 1, '取現在')
        }
        for (const v of [0, false, NaN, true, {}, [], 1700000000000, new Date(0), 'C', '2026-10-05', '2026-10-05T04:00:00', '  ']) {
            assert.throws(() => stockAtOf({ clock: { iso8: () => v } }, {}), /^Error: invalid deps\.clock\.iso8\(\): must be a time string with timezone: YYYY-MM-DDTHH:mm:ss\[\.sss\] followed by Z or ±hh:mm$/, String(v))
        }
        const C = '2026-10-05T04:00:00+08:00'
        const deps = { clock: { iso8: () => C } }
        for (const v of [undefined, null, '']) assert.equal(stockAtOf(deps, { at: v }), C)
        for (const v of [0, 5, false, true, {}, [T1], new Date(0), '昨天', 'T1', '2026-10-05', '2026-10-05T04:00:00', '  ']) {
            assert.throws(() => stockAtOf(deps, { at: v }), /^Error: invalid opt\.at: must be a time string with timezone: YYYY-MM-DDTHH:mm:ss\[\.sss\] followed by Z or ±hh:mm$/, String(v))
        }
        assert.equal(stockAtOf({ clock: { iso8: () => 0 } }, { at: C }), C, 'opt.at 給了即不讀時鐘')
    })

    it('寫列器、回退列與標記檔之時刻:給了而不合即拋、先於任何寫入(不建目錄、不留檔);未給補現在', () => {
        const KIND = /^Error: invalid at: must be a time string with timezone: YYYY-MM-DDTHH:mm:ss\[\.sss\] followed by Z or ±hh:mm$/
        for (const v of ['昨天', 'T1', '2026-10-05', '2026-10-05T04:00:00', ' ', 5, true, {}, [T1], new Date(0)]) {
            const f = fileOf()
            assert.throws(() => stockLedgerWriter(f, v), KIND, String(v))
            assert.throws(() => appendRollbackRow(f, { at: T1, object: 'doc', id: 'd1' }, v), KIND, String(v))
            assert.throws(() => stockRunOf(f, 'w1', v, () => true), KIND, String(v))
            assert.equal(fs.existsSync(path.dirname(f)), false, '未建目錄')
        }
        for (const v of [undefined, null, '']) {
            const f = fileOf()
            const t0 = Date.now()
            const near = (at) => Date.parse(at) >= t0 - 1 && Date.parse(at) <= Date.now() + 1
            const row = stockLedgerWriter(f, v).log({ object: 'doc', id: 'd1' })
            appendRollbackRow(f, row, v)
            const back = JSON.parse(fs.readFileSync(f, 'utf8').trim().split('\n').at(-1))
            const run = stockRunOf(fileOf(), 'w1', v, () => true).log({ object: 'doc', id: 'd1' })
            assert.deepEqual([near(row.at), near(back.at), back.rollbackOf, near(run.at)], [true, true, row.at, true], String(v))
        }
    })

    it('寫列:立即附寫 { at, ...列 };首次寫入時建目錄(無列不建);onRow 每列呼叫;未給帳檔者只收於記憶體', () => {
        const f = fileOf()
        const seen = []
        const w = stockLedgerWriter(f, T1, { onRow: (r) => seen.push(r.id) })
        assert.equal(fs.existsSync(path.dirname(f)), false, '無列不建目錄')
        w.log({ object: 'doc', id: 'd1', stds: ['CS10'] })
        w.log({ object: 'doc', id: 'd2', stds: ['CS10'] })
        assert.deepEqual(fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), [{ at: T1, object: 'doc', id: 'd1', stds: ['CS10'] }, { at: T1, object: 'doc', id: 'd2', stds: ['CS10'] }])
        assert.deepEqual([w.rows.length, seen], [2, ['d1', 'd2']])
        const mem = stockLedgerWriter('', T1)
        mem.log({ object: 'doc', id: 'd3' })
        assert.deepEqual(mem.rows, [{ at: T1, object: 'doc', id: 'd3' }])
    })

    it('回退列與讀帳:排除回退列與已被回退者;keep 只留本工作之列;since 以時刻比較、at 字面相等;檔不存在 → 無列;給了 since 而列之時刻無法解析者不列於 rows、列於 undated', () => {
        const f = fileOf()
        const w = stockLedgerWriter(f, '2026-10-05T04:00:00+08:00')
        w.log({ object: 'note', id: 'n1', stds: ['SS3'] })
        w.log({ object: 'edge', id: 'e1', stds: ['RS3'] })
        w.log({ object: 'note', id: 'n2', stds: ['SS3'] })
        appendRollbackRow(f, w.rows[0], '2026-10-05T05:00:00+08:00')
        const w2 = stockLedgerWriter(f, '2026-10-05T06:00:00Z')
        w2.log({ object: 'note', id: 'n3', stds: ['SS3'] })
        const { rows, bad } = parseStockLedger(f, { keep: (r) => r.object === 'note' })
        assert.deepEqual([rows.map((r) => r.id), bad], [['n2', 'n3'], []], '回退列與已被回退之 n1 不列;他工作之列不列')
        assert.deepEqual(parseStockLedger(f, { since: '2026-10-05T13:00:00+08:00' }).rows.map((r) => r.id), ['n3'], '06:00Z＝14:00+08:00(字面比較會漏判)')
        assert.deepEqual(parseStockLedger(f, { at: '2026-10-05T04:00:00+08:00' }).rows.map((r) => r.id), ['e1', 'n2'])
        assert.deepEqual(parseStockLedger(`${root}/none.jsonl`), { rows: [], bad: [], undated: [] })
        assert.deepEqual(parseStockLedger(null), { rows: [], bad: [], undated: [] })
        appendRollbackRow('', w.rows[1], T9)
        assert.equal(parseStockLedger(f).rows.length, 3, '未給帳檔者不寫回退列')
        // 已存之舊值:字面大於、小於 since 者各一(比字面會各得一種結果),另一列無 at
        const old = ['昨天', '2026-10-05T01:00:00', undefined].map((at, i) => ({ at, object: 'note', id: `o${i}`, stds: ['SS3'] }))
        fs.appendFileSync(f, old.map((r) => `${JSON.stringify(r)}\n`).join(''), 'utf8')
        const since = '2026-10-05T13:00:00+08:00'
        const got = parseStockLedger(f, { since })
        assert.deepEqual([got.rows.map((r) => r.id), got.undated.map((r) => r.id)], [['n3'], ['o0', 'o1', 'o2']])
        assert.deepEqual([parseStockLedger(f).undated, parseStockLedger(f).rows.length], [[], 6], '未給 since 者不比先後,全列')
        assert.deepEqual(parseStockLedger(f, { since, keep: (r) => r.id !== 'o1' }).undated.map((r) => r.id), ['o0', 'o2'], '只計本工作之列')
        assert.throws(() => stockLedgerRowsOf(f, { since }), (e) => e.code === STOCK_LEDGER_BAD_LINES && e.bad.length === 0 && e.undated.map((r) => r.id).join(',') === 'o0,o1,o2' &&
            /^處置帳 .* 有 3 列之時刻無法解析（note:o0、note:o1、note:o2）——無從判定是否在 since 之後.*allowBad 略過）$/.test(e.message))
        assert.deepEqual(stockLedgerRowsOf(f, { since, allowBad: true }).map((r) => r.id), ['n3'])
        assert.equal(stockLedgerRowsOf(f).length, 6, '未給 since 者照讀')
    })

    it('seq:寫列器開 seq 者每列帶本次序號;回退列與作廢列帶 rollbackOfSeq 精確對應那一列(同一次套用對同一物件可有多列);未開者列形狀不變、仍以 at|object|id 對應', () => {
        const f = fileOf()
        const w = stockLedgerWriter(f, T1, { seq: true })
        w.log({ object: 'core', id: 'k', stds: ['ES3'] })
        w.log({ object: 'hold', id: 'core:k:ES3', stds: ['ES3'] })
        w.log({ object: 'core', id: 'k', stds: ['ES5'] })
        assert.deepEqual(w.rows.map((r) => [r.seq, r.object, r.id]), [[0, 'core', 'k'], [1, 'hold', 'core:k:ES3'], [2, 'core', 'k']], '「每列 { at, seq, … }」')
        // 作廢第一列(先記後寫而寫入失敗):只排除 seq 0,同物件同 id 之 seq 2 仍列
        appendRollbackRow(f, w.rows[0], T2, { voided: 'write-failed' })
        const lines = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
        assert.deepEqual(lines.at(-1), { voided: 'write-failed', at: T2, rollbackOf: T1, rollbackOfSeq: 0, object: 'core', id: 'k' })
        assert.deepEqual(parseStockLedger(f).rows.map((r) => r.seq), [1, 2], '「帶 rollbackOfSeq 者精確對應該 at 之第 seq 列」')
        // 未開 seq 之寫列器:列無 seq;其回退列無 rollbackOfSeq,以 at|object|id 對應(同物件同 id 皆排除——舊協定)
        const w2 = stockLedgerWriter(f, T3)
        w2.log({ object: 'doc', id: 'd', stds: ['CS10'] })
        assert.equal('seq' in w2.rows[0], false)
        appendRollbackRow(f, w2.rows[0], T4)
        assert.deepEqual(parseStockLedger(f).rows.map((r) => [r.at, r.seq]), [[T1, 1], [T1, 2]])
    })

    it('回退列之 extra 不得改變所抵銷之列:原列沒有 seq 而 extra 帶 rollbackOfSeq 者不寫入該鍵;原列有 seq 者以其 seq 為準;其餘附帶欄位照寫', () => {
        const f = fileOf()
        const plain = stockLedgerWriter(f, T1).log({ object: 'doc', id: 'd1', before: {}, after: { v: 1 } })
        const seqd = stockLedgerWriter(f, T1, { seq: true }).log({ object: 'doc', id: 'd1', before: {}, after: { v: 2 } })
        assert.equal(seqd.seq, 0, '前提:同一時刻同一件,一列無 seq、一列 seq 0')
        appendRollbackRow(f, plain, T2, { rollbackOfSeq: 0, accepted: 'current' })
        assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8').trim().split('\n').at(-1)), { accepted: 'current', at: T2, rollbackOf: T1, object: 'doc', id: 'd1' })
        assert.deepEqual(stockLedgerRowsOf(f), [seqd], '抵銷者為無 seq 之列,他次處置仍列於帳')
        appendRollbackRow(f, seqd, T3, { rollbackOfSeq: 9 })
        assert.deepEqual(stockLedgerRowsOf(f), [])
    })

    it('seq 之起始:由帳內同一 at 既有之最大序號加 1 起算(沒有則 0;他 at 之序號不計),故同一時刻多次套用之列仍精確對應;帳檔讀不到(非不存在)即拋、不寫任何列', () => {
        const f = fileOf()
        const w1 = stockLedgerWriter(f, T1, { seq: true })
        w1.log({ object: 'core', id: 'k', before: '甲', after: '乙' })
        w1.log({ object: 'core', id: 'j' })
        const w2 = stockLedgerWriter(f, T1, { seq: true })
        w2.log({ object: 'core', id: 'k', before: '乙', after: '丙' })
        assert.deepEqual(w2.rows.map((r) => r.seq), [2], '「由帳內同一 at 既有之最大序號加 1 起算」')
        const one = fileOf()
        stockLedgerWriter(one, T1, { seq: true }).log({ object: 'doc', id: 'd1' })
        assert.equal(stockLedgerWriter(one, T1, { seq: true }).log({ object: 'doc', id: 'd1' }).seq, 1, '帳內只有序號 0 者亦加 1')
        const other = stockLedgerWriter(f, T2, { seq: true })
        other.log({ object: 'core', id: 'k' })
        assert.deepEqual(other.rows.map((r) => r.seq), [0], '同一 at 沒有既有之列 → 0')
        fs.appendFileSync(f, `${JSON.stringify({ at: T5, seq: 7, object: 'core', id: 'z' })}\n${JSON.stringify({ at: T5, seq: 3, object: 'core', id: 'z' })}\n`, 'utf8')
        assert.equal(stockLedgerWriter(f, T5, { seq: true }).log({ object: 'core', id: 'z' }).seq, 8, '取最大者,不是最後一列者')
        // 回退後一次套用之列:前一次套用之列仍列於帳(精確對應)
        appendRollbackRow(f, w2.rows[0], T3)
        assert.deepEqual(parseStockLedger(f, { at: T1, keep: (r) => r.id === 'k' }).rows.map((r) => [r.seq, r.before, r.after]), [[0, '甲', '乙']])
        // 讀不到(路徑為資料夾):建立寫列器時即拋;未開 seq 者不讀帳(列形狀不變)
        const dir = `${root}/dir${++seq}`
        fs.mkdirSync(dir, { recursive: true })
        assert.throws(() => stockLedgerWriter(dir, T1, { seq: true }), /^Error: JSONL 帳讀取失敗/)
        assert.deepEqual([fs.readdirSync(dir), stockLedgerWriter(dir, T1).rows, stockLedgerWriter('', T1, { seq: true }).log({ id: 'x' }).seq], [[], [], 0])
    })

    it('一列回退列只抵銷一列:同 at、同物件、同 id 之兩列(甲→乙、乙→丙)回退後一列者,仍餘前一列;再回退一次才全數排除;他件不受影響', () => {
        const f = fileOf()
        const w = stockLedgerWriter(f, T1)
        w.log({ object: 'note', id: 'n1', before: '甲', after: '乙' })
        w.log({ object: 'note', id: 'n2', before: '子', after: '丑' })
        w.log({ object: 'note', id: 'n1', before: '乙', after: '丙' })
        const left = () => parseStockLedger(f).rows.map((r) => [r.id, r.before, r.after])
        appendRollbackRow(f, w.rows[2], T2)
        assert.deepEqual(left(), [['n1', '甲', '乙'], ['n2', '子', '丑']], '「只抵銷同 at、同物件、同 id 之一列(由檔內最後一列起)」')
        appendRollbackRow(f, w.rows[0], T3)
        assert.deepEqual(left(), [['n2', '子', '丑']], '逐一抵銷')
        appendRollbackRow(f, w.rows[0], T4)
        assert.deepEqual(left(), [['n2', '子', '丑']], '多出之回退列無可抵銷者,略過')
        // 回退之後以同一 at 再套用者:回退列只抵銷其前之列
        w.log({ object: 'note', id: 'n1', before: '甲', after: '丁' })
        assert.deepEqual(left(), [['n2', '子', '丑'], ['n1', '甲', '丁']])
    })

    it('舊帳照讀:未帶 seq 之列與其回退列之結果不變;未帶 rollbackOfSeq 之回退列先抵銷未帶 seq 之列,沒有才取帶 seq 者;帶 rollbackOfSeq 者只抵銷該序號', () => {
        const f = fileOf()
        const put = (...rows) => {
            fs.mkdirSync(path.dirname(f), { recursive: true })
            fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
        }
        const seen = () => parseStockLedger(f).rows.map((r) => [r.at, r.id, r.seq ?? null])
        put({ at: T1, object: 'doc', id: 'a' }, { at: T1, object: 'doc', id: 'b' }, { at: T2, rollbackOf: T1, object: 'doc', id: 'a' }, { at: T3, object: 'doc', id: 'a' })
        assert.deepEqual(seen(), [[T1, 'b', null], [T3, 'a', null]], '每件一列之舊帳:同改前')
        put({ at: T1, object: 'doc', id: 'a' }, { at: T1, seq: 0, object: 'doc', id: 'a' }, { at: T2, rollbackOf: T1, object: 'doc', id: 'a' })
        assert.deepEqual(seen(), [[T1, 'a', 0]])
        put({ at: T1, seq: 0, object: 'doc', id: 'a' }, { at: T1, seq: 1, object: 'doc', id: 'a' }, { at: T2, rollbackOf: T1, object: 'doc', id: 'a' })
        assert.deepEqual(seen(), [[T1, 'a', 0]])
        put({ at: T1, object: 'doc', id: 'a' }, { at: T1, seq: 1, object: 'doc', id: 'a' }, { at: T2, rollbackOf: T1, rollbackOfSeq: 1, object: 'doc', id: 'a' }, { at: T2, rollbackOf: T1, rollbackOfSeq: 7, object: 'doc', id: 'a' })
        assert.deepEqual(seen(), [[T1, 'a', null]], '不存在之序號不抵銷他列')
        // 同 id 而時刻或物件不同之列(各在被回退之列之後)不得代為抵銷
        put({ at: T1, object: 'doc', id: 'a' }, { at: T2, object: 'doc', id: 'a' }, { at: T1, object: 'note', id: 'a' }, { at: T3, rollbackOf: T1, object: 'doc', id: 'a' })
        assert.deepEqual(parseStockLedger(f).rows.map((r) => [r.at, r.object]), [[T2, 'doc'], [T1, 'note']])
    })

    it('讀帳之篩選給錯即拋、先於讀帳(不當成未給而回全部列):since、at、keep、allowBad 無效、opt 非物件、鍵名打錯;未給照常', () => {
        const f = fileOf()
        stockLedgerWriter(f, T1).log({ object: 'doc', id: 'a' })
        fs.appendFileSync(f, '{壞行\n')
        for (const read of [parseStockLedger, stockLedgerRowsOf]) {
            for (const v of [5, true, {}, [T1], '2026-10-05']) assert.throws(() => read(f, { since: v }), /^Error: invalid opt\.since: must be a time string with timezone/)
            for (const v of ['', 5, true, {}, [T1]]) assert.throws(() => read(f, { at: v }), /^Error: invalid opt\.at: must be a non-empty string$/)
            for (const v of ['note', 1, {}, true]) assert.throws(() => read(f, { keep: v }), /^Error: invalid opt\.keep: must be a function$/)
            for (const v of [T1, 5, [], () => true]) assert.throws(() => read(f, v), /^Error: invalid opt: must be a readable object$/)
            assert.throws(() => read(f, { sinse: '2026-10-05T04:00:00Z' }), /opt 含不認得之鍵：sinse（可用：keep、since、at/)
        }
        for (const v of ['true', 1, 0, '', {}]) assert.throws(() => stockLedgerRowsOf(f, { allowBad: v }), /^Error: invalid opt\.allowBad: must be a boolean$/)
        for (const o of [undefined, null, {}, { since: null, at: undefined, keep: null }]) assert.equal(parseStockLedger(f, o).rows.length, 1)
        assert.equal(stockLedgerRowsOf(f, { since: '', at: null, allowBad: true }).length, 1)
    })

    it('壞行即拒:無法解析與非物件之列(含檔尾截斷)回報行號;stockLedgerRowsOf 遇之即拋,allowBad 才略過', () => {
        const f = fileOf()
        const w = stockLedgerWriter(f, T1)
        w.log({ object: 'note', id: 'n1' })
        fs.appendFileSync(f, 'null\n[1,2]\n{"at":"T1","object":"note","id":"n2"}\n{"at":"截', 'utf8')
        const { rows, bad } = parseStockLedger(f)
        assert.deepEqual(rows.map((r) => r.id), ['n1', 'n2'])
        assert.deepEqual(bad.map((b) => b.line), [2, 3, 5])
        assert.match(bad[0].error, /不是物件/)
        assert.throws(() => stockLedgerRowsOf(f), /處置帳 .* 有 3 行無法解析（第 2 行：不是物件；第 3 行：不是物件；第 5 行：.*）.*allowBad/)
        assert.throws(() => stockLedgerRowsOf(f), (e) => e.code === STOCK_LEDGER_BAD_LINES && e.bad.map((b) => b.line).join(',') === '2,3,5', 'code 供呼叫端提示其略過之開關')
        assert.deepEqual(stockLedgerRowsOf(f, { allowBad: true }).map((r) => r.id), ['n1', 'n2'])
        assert.deepEqual(stockLedgerRowsOf(`${root}/none.jsonl`), [])
    })

    it('拒收之訊息只列前 5 筆而計全部;全數仍在 e.bad、e.undated', () => {
        const f = fileOf()
        stockLedgerWriter(f, T1).log({ object: 'note', id: 'n1' })
        for (let i = 1; i <= 6; i++) fs.appendFileSync(f, `{"at":"昨天","object":"note","id":"o${i}"}\n`, 'utf8')
        assert.throws(() => stockLedgerRowsOf(f, { since: T1 }), (e) => e.undated.length === 6 && e.message.includes('有 6 列之時刻無法解析（note:o1、note:o2、note:o3、note:o4、note:o5）'))
        fs.appendFileSync(f, 'null\n'.repeat(6), 'utf8')
        assert.throws(() => stockLedgerRowsOf(f), (e) => e.bad.length === 6 && e.message.includes(`有 6 行無法解析（${[8, 9, 10, 11, 12].map((n) => `第 ${n} 行：不是物件`).join('；')}）`))
    })

    it('⑦回退防護:三態(done／restore／conflict)、記錄不在、缺 after 即拋;寫回刪處置前不存在之單位(replace)、否則 patch;取代列附 extra 而讀帳排除被取代者;值之正規化比較', async () => {
        const row = { at: T1, object: 'doc', id: 'd1', before: { status: 'noted', notedAt: 'N0' }, after: { status: 'skip', notedAt: 'N0', dupOf: 'd0' } }
        assert.deepEqual(rollbackPlanOf({ id: 'd1', status: 'skip', notedAt: 'N0', dupOf: 'd0', other: 1 }, row), { restore: ['status', 'dupOf'], done: ['notedAt'], conflict: [] }, '處置後未被動:可寫回(未改之單位為 done)')
        assert.deepEqual(rollbackPlanOf({ id: 'd1', status: 'noted', notedAt: 'N0' }, row), { restore: [], done: ['status', 'notedAt', 'dupOf'], conflict: [] }, '已回到處置前(冪等;處置前不存在而現亦不存在＝done)')
        assert.deepEqual(rollbackPlanOf({ id: 'd1', status: 'noted', notedAt: 'N0', dupOf: 'd0' }, row), { restore: ['dupOf'], done: ['status', 'notedAt'], conflict: [] }, '半途:只剩未回者')
        assert.deepEqual(rollbackPlanOf({ id: 'd1', status: 'archived', notedAt: 'N0', dupOf: 'd0' }, row).conflict, ['status'], '其後被改動 → 衝突')
        assert.deepEqual(rollbackPlanOf({ id: 'd1', status: 'skip', notedAt: 'N0', dupOf: null }, row).conflict, ['dupOf'], 'null 不等於不存在(不把殘留之 null 當處置前)')
        assert.deepEqual(rollbackPlanOf(null, row), { restore: [], done: ['dupOf'], conflict: ['status', 'notedAt'] }, '記錄不在:處置前存在之單位皆衝突(不復活)')
        assert.throws(() => rollbackPlanOf({}, { before: {} }), /帳列缺 after（處置後之值），無從判定其後是否被改動/)
        assert.deepEqual(rollbackWriteOf(row, ['status', 'dupOf']), { patch: { status: 'noted' }, unset: ['dupOf'] })
        const st = memStore([{ id: 'd1', status: 'skip', notedAt: 'N0', dupOf: 'd0', other: 1 }])
        let replaced = 0
        const real = st.replace
        st.replace = async (rec) => {
            replaced++
            return real(rec)
        }
        await writeRollback(st, await st.get('d1'), rollbackWriteOf(row, ['status', 'dupOf']))
        assert.deepEqual([await st.get('d1'), replaced], [{ id: 'd1', status: 'noted', notedAt: 'N0', other: 1 }, 1], '刪鍵以 replace 寫整筆(不留 null)')
        await writeRollback(st, await st.get('d1'), { patch: { status: 'x' }, unset: [] })
        assert.deepEqual([(await st.get('d1')).status, replaced], ['x', 1], '無須刪鍵者 patch')
        const f = fileOf()
        const w = stockLedgerWriter(f, T1)
        w.log({ object: 'doc', id: 'd1', stds: ['CS10'] })
        appendRollbackRow(f, w.rows[0], T2, { accepted: 'current', units: ['status'], at: 'X', rollbackOf: 'X' })
        const lines = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
        assert.deepEqual(lines[1], { accepted: 'current', units: ['status'], at: T2, rollbackOf: T1, object: 'doc', id: 'd1' }, 'extra 不覆寫回退列之鍵')
        assert.deepEqual(parseStockLedger(f).rows, [], '被取代者讀帳排除')
        assert.equal(canonOf({ b: [2, 1], a: 'x', c: undefined }), '{"a":"x","b":[2,1]}')
        assert.deepEqual([sameValue({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 }), sameValue([1, 2], [2, 1]), sameValue(undefined, null)], [true, false, false])
    })

    it('⑧值之正規化:陣列內之 undefined、函數、Symbol 與空位記為 null,物件內值為此三者之鍵略去(同 JSON.stringify);JSON 值之結果為鍵排序之 JSON 字串', () => {
        const f = () => 1
        const s = Symbol('s')
        // 期望值依 JSON 之規則(ECMA-262 之 SerializeJSONArray、SerializeJSONObject)逐列寫出,並以 JSON.stringify 對照(各列之鍵已依序排)
        const hole = new Array(3)
        hole[1] = 1
        for (const [v, want] of [
            [[undefined], '[null]'], [[undefined, 1], '[null,1]'], [[1, undefined, 2], '[1,null,2]'], [[f], '[null]'], [[s], '[null]'],
            [hole, '[null,1,null]'], [new Array(2), '[null,null]'], [{ a: [undefined] }, '{"a":[null]}'], [[[undefined], [hole]], '[[null],[[null,1,null]]]'],
            [{ a: undefined, b: 1 }, '{"b":1}'], [{ a: f, b: 1 }, '{"b":1}'], [{ a: s, b: 1 }, '{"b":1}'], [{ a: f }, '{}'], [[{ a: f }], '[{}]'],
            [[], '[]'], [{}, '{}'], [null, 'null'], ['甲"乙\n', '"甲\\"乙\\n"'], [1.5, '1.5'], [[null, NaN, Infinity], '[null,null,null]'],
        ]) {
            assert.equal(canonOf(v), want)
            assert.equal(canonOf(v), JSON.stringify(v), want)
        }
        assert.equal(canonOf({ c: [{ z: 1, y: [2, null] }], a: { d: true, b: '甲' }, b: null }), '{"a":{"b":"甲","d":true},"b":null,"c":[{"y":[2,null],"z":1}]}', '各層之鍵排序')
        for (const v of [undefined, f, s]) assert.equal(canonOf(v), undefined, '頂層即為此三者:無對應之 JSON,回 undefined')
        // 陣列之長度與位置仍有別:不得把「有一個 undefined」與「空陣列」判為相同
        assert.deepEqual([sameValue([undefined], [null]), sameValue([undefined], []), sameValue([undefined, 1], [1]), sameValue([undefined, 1], [1, undefined])], [true, false, false, false])
        assert.deepEqual([sameValue({ a: undefined }, {}), sameValue({ a: null }, {})], [true, false], '物件內之 undefined 視同無此鍵,null 則否')
    })

    it('⑧帳檔往返:處置前後之值含 undefined 之陣列者,寫入帳檔(JSON)再讀回後仍判得出現值＝處置後(restore)與＝處置前(done),不誤判為衝突', () => {
        const f = fileOf()
        const w = stockLedgerWriter(f, T1)
        const before = { tags: ['a', undefined], note: 'x' }
        const after = { tags: [undefined, 'b'], note: 'x' }
        w.log({ object: 'doc', id: 'd1', before, after })
        const [row] = stockLedgerRowsOf(f)
        assert.deepEqual([row.before.tags, row.after.tags], [['a', null], [null, 'b']], '前提:JSON 帳檔內 undefined 已成 null')
        assert.deepEqual(rollbackPlanOf({ id: 'd1', ...after }, row), { restore: ['tags'], done: ['note'], conflict: [] }, '記憶體內之現值仍含 undefined:＝處置後 → 可寫回')
        assert.deepEqual(rollbackPlanOf({ id: 'd1', ...before }, row), { restore: [], done: ['tags', 'note'], conflict: [] }, '＝處置前 → 已回退')
        assert.deepEqual(rollbackPlanOf({ id: 'd1', tags: [undefined, 'c'], note: 'x' }, row).conflict, ['tags'], '對照:其後被改動者仍為衝突')
    })

    it('⑨值列與待判列之現況:處置前後相同之單位不計;待判列以該次之時刻認(他次之登錄或結案為 changed)', () => {
        const row = { before: { a: 1, b: 1, c: 1 }, after: { a: 1, b: 2, c: 2 } }
        const of = (cur) => valueStateOf(cur, row)
        assert.deepEqual(of({ a: 1, b: 2, c: 2 }), { state: 'done', rest: {} })
        assert.deepEqual(of({ a: 1, b: 1, c: 1 }), { state: 'unwritten', rest: {} })
        assert.deepEqual(of({ a: 1, b: 2, c: 1 }), { state: 'partial', rest: { c: 2 } })
        assert.deepEqual([of({ a: 1, b: 9, c: 2 }).state, of({ a: 9, b: 2, c: 2 }).state, of(null).state, of(undefined).state], ['changed', 'changed', 'changed', 'changed'])
        assert.equal(valueStateOf(null, { before: {}, after: { a: 1 } }).state, 'changed', '記錄不在者不當成「仍為處置前」(處置前即無此欄)')
        const open = { at: T1, object: 'hold', before: { hold: null } }
        assert.deepEqual([{ status: 'open', since: T1 }, null, { status: 'open', since: T0 }, { status: 'waived', since: T1 }].map((c) => holdStateOf(c, open)), ['done', 'unwritten', 'changed', 'changed'])
        const was = { status: 'open', since: T0 }
        const closed = { at: T1, object: 'hold-resolved', before: { hold: was } }
        assert.deepEqual([{ status: 'resolved', resolvedAt: T1 }, { ...was }, { status: 'resolved', resolvedAt: T0 }, null].map((c) => holdStateOf(c, closed)), ['done', 'unwritten', 'changed', 'changed'])
        assert.deepEqual([holdOidOf('label:a:b:CS12'), holdOidOf('clue:c1:CS12'), rowKeyOf({ at: 'T', seq: 0, object: 'doc', id: 'd' })], ['a:b', 'c1', 'T|0|doc|d'])
    })

    it('⑨標記檔:中止之執行與未完之列於再執行時皆在 open;只取本工作之列、壞行略過;連續中止者各次之列皆在;正常結束即刪、有未完之列者只留那些列', () => {
        const f = fileOf()
        const mark = `${f}.w1-apply.json`
        const keep = (r) => r.std === 'A'
        const run = (at) => stockRunOf(f, 'w1', at, keep)
        const add = (r, id) => r.log({ object: 'doc', id, std: 'A', before: { v: 0 }, after: { v: 1 } })
        // 正常結束:沒有標記檔
        const r1 = run(T1)
        add(r1, 'd1')
        assert.ok(fs.existsSync(mark), '第一次記帳前已建立')
        r1.end()
        assert.equal(fs.existsSync(mark), false)
        // 同一帳檔、同一時刻另有他工作之列與壞行;第二、三次皆中止(不呼叫 end)
        add(run(T2), 'd2')
        fs.appendFileSync(f, `${JSON.stringify({ at: T2, object: 'doc', id: 'x', std: 'B' })}\n{"at":"T2","obj\n`)
        const r3 = run(T3)
        assert.deepEqual(r3.open.map((r) => r.id), ['d2'], '已正常結束者(d1)、他工作者(x)不在內')
        add(r3, 'd3')
        const r4 = run(T4)
        assert.deepEqual(r4.open.map((r) => r.id), ['d2', 'd3'])
        // 第四次正常結束而 d2 仍未完:只留該列;其後中止者不丟失它
        r4.keepOpen(r4.open[0])
        r4.resumed(r4.open[1])
        assert.deepEqual(r4.rows.map((r) => r.id), ['d3'], '接續完成者列於本次之帳列')
        r4.end()
        assert.deepEqual(JSON.parse(fs.readFileSync(mark, 'utf8')), { ats: [], rows: [`${T2}|0|doc|d2`] })
        add(run(T5), 'd5')
        assert.deepEqual(run(T6).open.map((r) => r.id), ['d2', 'd5'])
    })

    it('⑨記帳後失敗之列(settle):未寫入者作廢、其餘留待再執行;現值讀不到者亦留;作廢者不在 rows、不在讀帳結果', async () => {
        const f = fileOf()
        const r = stockRunOf(f, 'w1', T1, () => true)
        const add = (id) => r.log({ object: 'doc', id, before: { v: 0 }, after: { v: 1 } })
        await r.settle(add('u'), async () => 'unwritten')
        await r.settle(add('p'), async () => 'partial')
        await r.settle(add('e'), async () => {
            throw new Error('讀不到')
        })
        r.end()
        assert.deepEqual([r.rows.map((x) => x.id), stockLedgerRowsOf(f).map((x) => x.id)], [['p', 'e'], ['p', 'e']])
        assert.deepEqual(stockRunOf(f, 'w1', T2, () => true).open.map((x) => x.id), ['p', 'e'])
    })

    it('⑨未給處置帳:照常處置、不留標記檔、無從接續', () => {
        const r = stockRunOf('', 'w1', T1, () => true)
        r.log({ object: 'doc', id: 'd1' })
        r.end()
        assert.deepEqual([r.open, r.rows.map((x) => x.id), fs.existsSync('.w1-apply.json')], [[], ['d1'], false])
    })

    it('逐件錯誤列:{ id, object, error } 皆字串;訊息取錯誤之 message、上限 200 字(前綴不計、不切開代理對);所拋之值不是錯誤物件者照記其內容,null 為空', () => {
        assert.deepEqual(stockErrorOf('d1', 'doc', new Error('寫入失敗')), { id: 'd1', object: 'doc', error: '寫入失敗' })
        assert.deepEqual(stockErrorOf(undefined, null, new Error('x')), { id: '', object: '', error: 'x' })
        const long = stockErrorOf('e1', 'edge', new Error('甲'.repeat(300)), 'onEdgeFixed：')
        assert.deepEqual([long.error.startsWith('onEdgeFixed：甲'), long.error.length], [true, 'onEdgeFixed：'.length + 200])
        assert.deepEqual([stockErrorOf('n', 'note', '字串').error, stockErrorOf('n', 'note', { message: '物件' }).error, stockErrorOf('n', 'note', null).error], ['字串', '物件', ''])
        const cut = stockErrorOf('n', 'note', new Error(`${'甲'.repeat(199)}😀尾`)).error
        assert.deepEqual([cut, cut.isWellFormed()], ['甲'.repeat(199), true])
    })
})
