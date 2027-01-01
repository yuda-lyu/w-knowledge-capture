// unit-core-recovery.test.mjs — 中斷與失敗後之接續所用之共用件(抓取、摘要、關聯、提煉四套件同一份)
// 規則(出自 core/stores/stockLedger、stockRun、holds、resendTarget 與 core/util/pathEntry 各檔檔頭):
//   R1 標記檔(openRunOf):第一次寫入前建立、正常結束而沒有未完之列即刪;中止者下次開工列出;壞檔即拋;未給路徑者不作用
//   R2 標記檔所記而帳上找不到之列以 lost 回報其數;已回退、作廢者不算
//   R3 待判之登錄與結案以時刻加登錄序號辨認:同一時刻登錄、結案、又重開者,先前之列不動現在之登錄
//   R4 帳列附寫失敗者,檔尾新增者恰為該列之前段才截回原大小;有他方寫入者不動;呼叫端得原錯誤
//   R5 回退所給之列已回退、已作廢、已接受現值或重複給者不再處置,列 skipped;同時刻、同物件之兩次處置各自認得
//   R6 onRow 拋錯或拒絕者隔離(rowErrors),處置與帳照常
//   R7 路徑上有無項目:讀不到即拋,不回沒有
//   R8 同名對象之重送:未完成者(時刻最新)→ 判不出者停下 → 已完成者不動 → 主對象;狀態不在清單即拋
// 執行:自套件根 npx mocha test/unit-core-recovery.test.mjs(暫存 test/_tmp/core-recovery-<pid>,測完即刪;不連網)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { memStore } from './tools/memStore.mjs'
import { foldOn, foldOff } from './tools/stockFaultScenes.mjs'
import * as Entry from '../src/WKnowledgeCapture.mjs'
import { stockLedgerWriter, appendRollbackRow, rollbackRowsOf, stockLedgerRowsOf, parseStockLedger } from '../src/core/stores/stockLedger.mjs'
import { openRunOf, stockRunOf, holdStateOf } from '../src/core/stores/stockRun.mjs'
import { putHold, resolveHold, isHoldOfRow, holdKey, holdStockUnfixable, closeStockHold, rollbackStockHold, reopenStockHold } from '../src/core/stores/holds.mjs'
import { RESEND_STATES, resendTargetOf } from '../src/core/stores/resendTarget.mjs'
import { entryExists } from '../src/core/util/pathEntry.mjs'
import { planCs10Fix, applyCs10Fix, rollbackCs10Fix, readCs10Ledger } from '../src/standards/cs10Fix.mjs'
import { planCs12Fix, applyCs12Fix, rollbackCs12Fix, readCs12Ledger } from '../src/standards/cs12Fix.mjs'

// 時刻之代號(寫入端拒收非帶時差之時刻字串)
const T0 = '2026-10-05T00:00:00+08:00'
const T3 = '2026-10-05T03:00:00+08:00'
const T4 = '2026-10-05T04:00:00+08:00'
const T5 = '2026-10-05T05:00:00+08:00'
const T9 = '2026-10-05T09:00:00+08:00'

const T1 = '2026-10-06T12:00:00+08:00'
const T2 = '2026-10-06T13:00:00+08:00'

describe('unit-core-recovery', function() {

    let root = ''
    let n = 0
    const fileOf = (name = 'stock-fix.jsonl') => {
        const d = `${root}/c${++n}`
        fs.mkdirSync(d, { recursive: true })
        return `${d}/${name}`
    }
    before(() => {
        root = tmpRoot('core-recovery')
    })
    after(() => {
        removeRoots([root])
    })

    /** 改寫 node:fs 之同名方法執行一段,結束即還原 */
    const withFs = async (name, fn, job) => {
        const keep = fs[name]
        fs[name] = fn(keep)
        try {
            return await job()
        }
        finally {
            fs[name] = keep
        }
    }

    describe('R1 標記檔', () => {

        it('中止者下次開工列出其時刻,連續中止者皆在;結束而有未完之列者只留那些列;沒有者刪除', () => {
            const f = fileOf('mark.json')
            const a = openRunOf(f, T1)
            assert.deepEqual([a.ats, a.rows, fs.existsSync(f)], [[], [], false], '開工本身不寫檔')
            a.end([])
            assert.equal(fs.existsSync(f), false, '沒有寫入過者不留檔')
            openRunOf(f, T1).begin()
            const b = openRunOf(f, T2)
            b.begin()
            b.begin()
            assert.deepEqual(openRunOf(f, T3).ats, [T1, T2], '重複 begin 只記一次')
            const c = openRunOf(f, T3)
            c.begin()
            c.end(['k1'])
            const d = openRunOf(f, T4)
            assert.deepEqual([d.ats, d.rows], [[], ['k1']])
            d.begin()
            assert.deepEqual([openRunOf(f, T5).ats, openRunOf(f, T5).rows], [[T4], ['k1']], '其後中止者不丟失未完之列')
            openRunOf(f, T5).end([])
            assert.equal(fs.existsSync(f), false, '前次留下者於正常結束時刪除')
        })

        it('壞檔即拋;未給路徑者不作用;建立失敗即拋(呼叫端不得寫集合)', async () => {
            const f = fileOf('mark.json')
            fs.writeFileSync(f, '{"ats":["T1"')
            assert.throws(() => openRunOf(f, T2))
            assert.throws(() => openRunOf(`${f}/..`, T2), '路徑為資料夾:讀不到')
            const r = openRunOf('', T1)
            r.begin()
            r.end(['x'])
            assert.deepEqual([r.ats, r.rows], [[], []])
            const g = fileOf('mark.json')
            await withFs('renameSync', () => () => {
                throw Object.assign(new Error('磁碟已滿'), { code: 'ENOSPC' })
            }, async () => assert.throws(() => openRunOf(g, T1).begin()))
        })
    })

    describe('R2 帳上找不到之列', () => {

        it('lost 為標記檔所記而帳上沒有之列數;帳檔不在者全數計入;已回退者不算;未記列者為 0', () => {
            const f = fileOf()
            const run = stockRunOf(f, 'w', T1, () => true)
            const [a, b] = ['d1', 'd2'].map((id) => run.log({ object: 'doc', id, before: { v: 0 }, after: { v: 1 } }))
            run.keepOpen(a)
            run.keepOpen(b)
            run.end()
            const again = () => stockRunOf(f, 'w', T2, () => true)
            assert.deepEqual([again().lost, again().open.map((r) => r.id)], [0, ['d1', 'd2']])
            appendRollbackRow(f, a, T2)
            assert.deepEqual([again().lost, again().open.map((r) => r.id)], [0, ['d2']], '已回退者不是遺失')
            const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)
            fs.writeFileSync(f, `${lines.filter((l) => JSON.parse(l).id !== 'd2').join('\n')}\n`)
            assert.deepEqual([again().lost, again().open], [1, []])
            fs.unlinkSync(f)
            assert.equal(again().lost, 2)
            assert.equal(stockRunOf(fileOf(), 'w', T1, () => true).lost, 0)
        })
    })

    describe('R3 同一登錄之辨認', () => {

        const H = { object: 'doc', oid: 'a', std: 'S1', reason: '修不了', next: '使用者', owner: 'user' }
        const key = holdKey('doc', 'a', 'S1')

        it('同一時刻登錄、結案、重開:先前之登錄列與結案列皆不動現在之登錄;現在之列照動', async () => {
            const st = memStore()
            const rows = []
            const log = (r) => rows.push({ at: T1, ...r })
            await holdStockUnfixable(st, H, { at: T1, log })
            await closeStockHold(st, key, 'S1', { at: T1, log })
            await holdStockUnfixable(st, H, { at: T1, log })
            assert.deepEqual(rows.map((r) => r.object), ['hold', 'hold-resolved', 'hold'])
            const now = await st.get(key)
            assert.deepEqual(rows.map((r) => isHoldOfRow(now, r)), [false, false, true])
            assert.deepEqual(rows.map((r) => holdStateOf(now, r)), ['changed', 'changed', 'done'], '中斷之列之現況同一判法')
            assert.equal(await rollbackStockHold(st, rows[0], T2), false)
            assert.equal(await reopenStockHold(st, rows[1]), false)
            assert.deepEqual(await st.get(key), now, '未被改寫')
            assert.equal(await rollbackStockHold(st, rows[2], T2), true, '現在之登錄照回退')
            assert.equal((await st.get(key)).status, 'resolved')
        })

        it('依序逐一回退則回到最初;帳列未記登錄前之記錄者只比狀態與時刻', async () => {
            const st = memStore()
            const rows = []
            const log = (r) => rows.push({ at: T1, ...r })
            const first = await putHold(st, H, '2026-10-01T00:00:00+08:00')
            await closeStockHold(st, key, 'S1', { at: T1, log })
            await holdStockUnfixable(st, H, { at: T1, log })
            assert.equal(await rollbackStockHold(st, rows[1], T2), true)
            assert.equal(await reopenStockHold(st, rows[0]), true)
            assert.deepEqual(await st.get(key), first)
            const open = { status: 'open', since: T1, history: [{ status: 'resolved' }] }
            assert.deepEqual([isHoldOfRow(open, { at: T1, object: 'hold' }), isHoldOfRow(open, { at: T2, object: 'hold' }), isHoldOfRow(null, { at: T1 }), isHoldOfRow({ status: 'waived', since: T1 }, { at: T1, object: 'hold' })], [true, false, false, false])
            const done = await resolveHold(st, key, { at: T2, how: 'x' })
            assert.equal(isHoldOfRow(done, { at: T2, object: 'hold-resolved' }), true)
        })
    })

    describe('R4 附寫失敗即收回', () => {

        const full = () => Object.assign(new Error('磁碟已滿'), { code: 'ENOSPC' })

        /** 附寫時只寫入前 k 個位元組即拋;after 為拋出前之他方動作 */
        const partial = (k, after = () => {}) => (keep) => (fd, buf, off, len) => {
            if (k > 0) keep.call(fs, fd, buf, off, Math.min(k, len), null)
            after()
            throw full()
        }
        const row = { object: 'doc', id: 'd2', before: { 標題: '甲' }, after: { 標題: '乙' } }

        it('落下 0、1、半列、全列而後失敗:拋原錯誤、帳與附寫前逐位元組相同;其後照常附寫', async () => {
            const size = Buffer.byteLength(JSON.stringify({ at: T1, ...row }))
            for (const k of [0, 1, 20, size, size + 1]) {
                const f = fileOf()
                const w = stockLedgerWriter(f, T1)
                w.log({ object: 'doc', id: 'd1' })
                const was = fs.readFileSync(f)
                await withFs('writeSync', partial(k), async () => assert.throws(() => w.log(row), (e) => e.code === 'ENOSPC', `${k}`))
                assert.ok(fs.readFileSync(f).equals(was), `落下 ${k} 位元組後收回`)
                assert.deepEqual(w.rows.map((r) => r.id), ['d1'], '未記成者不在 rows')
                w.log(row)
                assert.deepEqual(parseStockLedger(f).rows.map((r) => r.id), ['d1', 'd2'])
            }
        })

        it('第一筆即失敗(帳檔原不存在):收回為空檔;寫前大小讀不到者不截斷', async () => {
            const f = fileOf()
            const w = stockLedgerWriter(f, T1)
            await withFs('writeSync', partial(20), async () => assert.throws(() => w.log(row), (e) => e.code === 'ENOSPC'))
            assert.equal(fs.statSync(f).size, 0)
            w.log(row)
            assert.deepEqual(parseStockLedger(f).rows.map((r) => r.id), ['d2'])
            const g = fileOf()
            const v = stockLedgerWriter(g, T1)
            let busy = 1 // 只有附寫前之第一次讀不到,附寫本身照常
            const once = (keep) => (p, ...rest) => {
                if (String(p) === g && busy-- > 0) throw Object.assign(new Error('占用中'), { code: 'EBUSY' })
                return keep.call(fs, p, ...rest)
            }
            await withFs('statSync', once, () => withFs('writeSync', partial(20), async () => assert.throws(() => v.log(row), (e) => e.code === 'ENOSPC')))
            assert.ok(busy < 1, '前提:確有一次讀不到')
            assert.equal(fs.statSync(g).size, 20, '原有多少列不明,不猜')
        })

        it('補於半行之後之整列(含前後換行)全數落下而後失敗:收回;收回用畢即關檔;收回時開不了檔者照拋原錯誤', async () => {
            const f = fileOf()
            const w = stockLedgerWriter(f, T1)
            w.log({ object: 'doc', id: 'd1' })
            fs.appendFileSync(f, '{"at":"T0","obj')
            const was = fs.readFileSync(f)
            const size = Buffer.byteLength(JSON.stringify({ at: T1, ...row })) + 2
            const held = new Set()
            const open = (keep) => (...a) => {
                const fd = keep.apply(fs, a)
                held.add(fd)
                return fd
            }
            const close = (keep) => (fd) => {
                held.delete(fd)
                return keep.call(fs, fd)
            }
            const failing = (job) => withFs('writeSync', partial(size), async () => assert.throws(job, (e) => e.code === 'ENOSPC'))
            await withFs('openSync', open, () => withFs('closeSync', close, () => failing(() => w.log(row))))
            assert.ok(fs.readFileSync(f).equals(was))
            assert.equal(held.size, 0, '所開之檔皆已關')
            const busy = (keep) => (p, flags, ...rest) => {
                if (flags === 'r+') throw Object.assign(new Error('占用中'), { code: 'EBUSY' })
                return keep.call(fs, p, flags, ...rest)
            }
            await withFs('openSync', busy, () => failing(() => w.log(row)))
            assert.equal(fs.statSync(f).size, was.length + size, '收不回者留在檔尾')
        })

        it('前次留下之半行(檔尾沒有換行)不動,只收回本次者;回退列亦同', async () => {
            const f = fileOf()
            const w = stockLedgerWriter(f, T1)
            const first = w.log({ object: 'doc', id: 'd1' })
            fs.appendFileSync(f, '{"at":"T0","obj')
            const was = fs.readFileSync(f)
            await withFs('writeSync', partial(9), async () => assert.throws(() => appendRollbackRow(f, first, T2), (e) => e.code === 'ENOSPC'))
            assert.ok(fs.readFileSync(f).equals(was))
        })

        it('檔尾新增者不是本列(他方同時寫入)者不截斷;原錯誤照拋', async () => {
            const f = fileOf()
            const w = stockLedgerWriter(f, T1)
            w.log({ object: 'doc', id: 'd1' })
            const other = `${JSON.stringify({ at: T9, object: 'doc', id: 'x' })}\n`
            let once = false
            await withFs('writeSync', partial(5, () => {
                if (once) return
                once = true
                fs.appendFileSync(f, other)
            }), async () => assert.throws(() => w.log(row)))
            assert.ok(fs.readFileSync(f, 'utf8').includes(other), '他方之列仍在')
        })
    })

    describe('R5 不再處置之列', () => {

        it('已回退、已作廢、已接受現值、重複給者分出;其餘依輸入序;沒有帳者只分出重複', () => {
            const f = fileOf()
            const w = stockLedgerWriter(f, T1, { seq: true })
            const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => w.log({ object: 'doc', id }))
            appendRollbackRow(f, a, T2)
            appendRollbackRow(f, b, T2, { voided: 'write-failed' })
            appendRollbackRow(f, c, T2, { accepted: 'current', units: ['status'] })
            const r = rollbackRowsOf(f, [d, c, b, a, d])
            assert.deepEqual(r.rows, [d])
            assert.deepEqual(r.skipped, [['c', 2, 'accepted'], ['b', 1, 'voided'], ['a', 0, 'rolledBack'], ['d', 3, 'duplicate']].map(([id, seq, kind]) => ({ id, object: 'doc', at: T1, seq, kind })))
            assert.deepEqual(rollbackRowsOf('', [a, a, b]).skipped.map((x) => [x.id, x.kind]), [['a', 'duplicate']])
            const gone = { at: T0, object: 'doc', id: 'z' }
            assert.deepEqual(rollbackRowsOf(f, [gone, 5, null]), { rows: [gone], skipped: [] }, '帳上沒有之列照列須處置;非物件者略過')
            for (const v of [undefined, null, 'x', []]) assert.deepEqual(rollbackRowsOf(f, v), { rows: [], skipped: [] })
        })

        it('同時刻、同物件、同 id 處置兩次而帳列沒有序號:只回退過後一次者,前一次仍須處置(以內容分辨)', () => {
            const f = fileOf()
            const w = stockLedgerWriter(f, T1)
            const one = w.log({ object: 'doc', id: 'a', before: { v: 1 }, after: { v: 2 } })
            const two = w.log({ object: 'doc', id: 'a', before: { v: 2 }, after: { v: 3 } })
            appendRollbackRow(f, two, T2)
            assert.deepEqual([rollbackRowsOf(f, [two, one]).rows, rollbackRowsOf(f, [two, one]).skipped.map((x) => x.kind)], [[one], ['rolledBack']])
        })

        it('內容完全相同而沒有序號之列:幾列未回退即處置幾次;同時刻、同物件、同 id 而序號不同者各自判定', () => {
            const f = fileOf()
            const w = stockLedgerWriter(f, T1)
            const row = { object: 'doc', id: 'a', before: { v: 1 }, after: { v: 2 } }
            const [one, two] = [w.log(row), w.log(row)]
            const kinds = () => rollbackRowsOf(f, [two, one]).skipped.map((x) => x.kind)
            assert.deepEqual([rollbackRowsOf(f, [two, one]).rows, kinds()], [[two, one], []], '兩列皆未回退')
            appendRollbackRow(f, two, T2)
            assert.deepEqual([rollbackRowsOf(f, [two, one]).rows.length, kinds()], [1, ['duplicate']], '尚有一列未回退')
            appendRollbackRow(f, one, T2)
            assert.deepEqual([rollbackRowsOf(f, [two, one]).rows, kinds()], [[], ['rolledBack', 'rolledBack']])
            const g = fileOf()
            const v = stockLedgerWriter(g, T1, { seq: true })
            const [s0, s1] = [v.log({ object: 'doc', id: 'a', before: { status: 'new' } }), v.log({ object: 'doc', id: 'a', before: { title: '甲' } })]
            appendRollbackRow(g, s0, T2)
            assert.deepEqual(rollbackRowsOf(g, [s1, s0]), { rows: [s1], skipped: [{ id: 'a', object: 'doc', at: T1, seq: 0, kind: 'rolledBack' }] })
        })

        it('帳檔讀不到即拋,先於任何寫入', async () => {
            const f = fileOf()
            fs.mkdirSync(f)
            assert.throws(() => rollbackRowsOf(f, [{ at: T1, object: 'doc', id: 'a' }]))
            const docs = memStore([{ id: 'd2', status: 'skip' }])
            const row = { at: T1, object: 'doc', id: 'd2', stds: ['CS10'], before: { status: 'noted' }, after: { status: 'skip' } }
            await assert.rejects(() => rollbackCs10Fix({ docs }, [row], { at: T2, ledgerFile: f }))
            assert.equal((await docs.get('d2')).status, 'skip')
        })

        it('CS10:回退後使用者另改該欄,同一批列重給一次 → 列 skipped,不報衝突、不動、不再記回退列', async () => {
            const f = fileOf()
            const pair = ['abs', 'pdf'].map((k, i) => ({ id: `d${i + 1}`, status: 'noted', url: `https://arxiv.org/${k}/2401.01234`, notedAt: `2026-09-0${i + 1}T00:00:00Z`, paraKeys: [] }))
            const st = { docs: memStore(pair), docTexts: memStore() }
            await applyCs10Fix(st, await planCs10Fix(st), { at: T1, ledgerFile: f })
            const rows = readCs10Ledger(f)
            assert.equal((await rollbackCs10Fix(st, rows, { at: T2, ledgerFile: f })).restored, rows.length)
            await st.docs.patch('d2', { status: 'archived' })
            const size = fs.statSync(f).size
            const again = await rollbackCs10Fix(st, rows, { at: T2, ledgerFile: f, acceptCurrent: true })
            assert.deepEqual([again.restored, again.accepted, again.conflicts, again.errors], [0, 0, [], []])
            assert.deepEqual(again.skipped.map((x) => [x.id, x.kind]), rows.map((r) => [r.id, 'rolledBack']))
            assert.deepEqual([(await st.docs.get('d2')).status, fs.statSync(f).size], ['archived', size])
        })

        it('CS12:接受現值之列重給一次 → 列 skipped(accepted),不再記取代列', async () => {
            foldOn()
            try {
                const f = fileOf()
                const st = { areas: memStore([{ id: 'a1', label: '机器学习', query: 'machine learning', origin: 'auto', status: 'active' }]), frontier: memStore() }
                await applyCs12Fix(st, await planCs12Fix(st), { at: T1, ledgerFile: f })
                const rows = readCs12Ledger(f)
                assert.equal(rows.length, 1)
                await st.areas.patch('a1', { label: '機器學習(改名)' })
                assert.equal((await rollbackCs12Fix(st, rows, { at: T2, ledgerFile: f, acceptCurrent: true })).accepted, 1)
                const size = fs.statSync(f).size
                const again = await rollbackCs12Fix(st, rows, { at: T2, ledgerFile: f, acceptCurrent: true })
                assert.deepEqual([again.accepted, again.conflicts, again.skipped.map((x) => [x.id, x.object, x.kind]), fs.statSync(f).size], [0, [], [['a1', 'area', 'accepted']], size])
            }
            finally {
                foldOff()
            }
        })
    })

    describe('R6 onRow 之失敗', () => {

        it('同步拋錯與拒絕皆收於 rowErrors;列照記、其後照常;正常者不列', async () => {
            const f = fileOf()
            const onRow = (r) => {
                if (r.id === 'a') throw new Error('通知失敗')
                if (r.id === 'b') return Promise.reject(new Error('晚到之失敗'))
                return undefined
            }
            const w = stockLedgerWriter(f, T1, { onRow })
            for (const id of ['a', 'b', 'c']) w.log({ object: 'doc', id })
            await new Promise((resolve) => setImmediate(resolve))
            assert.deepEqual([w.rows.map((r) => r.id), stockLedgerRowsOf(f).map((r) => r.id)], [['a', 'b', 'c'], ['a', 'b', 'c']])
            assert.deepEqual(w.rowErrors, [['a', '通知失敗'], ['b', '晚到之失敗']].map(([id, m]) => ({ id, object: 'doc', error: `onRow 拋錯（帳列已記，處置照常）：${m}` })))
        })
    })

    describe('R7 路徑上有無項目', () => {

        it('檔案、資料夾為有;不存在、上層不存在、非字串、空白為沒有', () => {
            const f = fileOf('a.txt')
            assert.equal(entryExists(f), false)
            fs.writeFileSync(f, '')
            assert.deepEqual([entryExists(f), entryExists(`${f}/..`), entryExists(`${root}/none/x`)], [true, true, false])
            for (const v of [undefined, null, '', '  ', 5, {}]) assert.equal(entryExists(v), false)
        })

        it('讀不到(占用、權限)即拋:訊息帶名稱與原因、不含路徑;錯誤碼與原錯誤附上(fs.existsSync 於此回 false)', async () => {
            const f = fileOf('secret-name.txt')
            fs.writeFileSync(f, '')
            const busy = () => () => {
                throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
            }
            await withFs('lstatSync', busy, async () => {
                assert.throws(() => entryExists(f, '標記檔'), (e) => /^標記檔讀不到（.*EBUSY.*）$/.test(e.message) && !e.message.includes('secret-name') && e.code === 'EBUSY' && e.cause instanceof Error)
                assert.throws(() => entryExists(f), /^Error: 檔案讀不到（/)
            })
        })
    })

    describe('R8 同名對象之重送', () => {

        const A = { id: 'a', state: 'undone', at: '2026-09-01T00:00:00Z' }
        const B = { id: 'b', state: 'undone', at: '2026-09-02T00:00:00+08:00' } // 即 09-01T16:00Z,晚於 A
        const U = { id: 'u', state: 'unknown' }
        const D = { id: 'd', state: 'done', at: '2026-09-09T00:00:00Z' }
        const N = { id: 'n', state: 'none' }

        it('判定之序與回傳之項為原參照;輸入之次序不影響結果', () => {
            const cases = [
                [[N, D, U, A, B], 'resume', B],
                [[N, D, U, A], 'resume', A],
                [[N, D, U], 'blocked', U],
                [[N, D], 'done', D],
                [[N], 'fresh', N],
                [[], 'fresh', N],
            ]
            for (const [list, mode, item] of cases) {
                for (const x of [list, [...list].reverse()]) {
                    const r = resendTargetOf(x, N)
                    assert.equal(r.mode, mode)
                    assert.ok(r.item === item, `${mode} 應取 ${item.id}`)
                }
            }
            assert.equal(resendTargetOf([], null), null)
            assert.equal(resendTargetOf([N], undefined), null)
        })

        it('時刻以時刻比較(時差表示不同);無法解析者排最後;同時刻依 id', () => {
            const bad = { id: 'x', state: 'undone', at: '不是時刻' }
            assert.equal(resendTargetOf([bad, A], null).item.id, 'a')
            const same = { id: '0', state: 'undone', at: '2026-09-01T08:00:00+08:00' }
            for (const l of [[A, same], [same, A]]) assert.equal(resendTargetOf(l, null).item.id, '0')
        })

        it('list 非陣列、項非物件、狀態不在清單即拋(不當成沒有前次之作業)', () => {
            for (const v of [undefined, null, {}, 'x']) assert.throws(() => resendTargetOf(v, N), /^Error: invalid list: must be an array$/)
            for (const x of [null, 'a', {}, { id: 'a' }, { id: 'a', state: 'open' }]) assert.throws(() => resendTargetOf([N, x], N), /^Error: invalid list\[1\]\.state: must be one of undone, unknown, done, none$/)
            assert.deepEqual([...RESEND_STATES], ['undone', 'unknown', 'done', 'none'])
        })
    })

    it('主入口公開各件(下游只經主入口取用)', () => {
        const own = { openRunOf, stockRunOf, holdStateOf, rollbackRowsOf, isHoldOfRow, RESEND_STATES, resendTargetOf, entryExists }
        for (const [k, v] of Object.entries(own)) assert.ok(Entry[k] === v, k)
        for (const k of ['rowKeyOf', 'valueStateOf', 'holdOidOf', 'stageReserveFnOf', 'runSeqOf', 'patternSpecsOf']) assert.equal(typeof Entry[k], 'function', k)
    })
})
