// unit-time-params.test.mjs — 公開入口之時刻字串須帶時差:剔除清單、待判、處置帳、線索退避、來源重探與記錄形狀
// 規則(依本套件規格 sgud/rule/rulebook_package.md〈時刻字串須帶時差〉):
//   ①時刻參數給了(非 undefined／null／空字串)即須為帶時差之時刻字串——YYYY-MM-DDTHH:mm:ss[.sss] 後接 Z 或 ±hh:mm;
//     省略偏移、只給日期、寬鬆寫法、非原始字串一律拋 `invalid <名稱>: must be …`(不回顯輸入值),且先於任何讀寫;未給者行為不變
//   ②持久化資料中非帶時差之舊值不依主機時區解讀、亦不比字面:各讀取處走既有之「無法解析」處置(不列並列出、時刻不明、記為形狀違反)
//   ③同一輸入之結果與主機時區無關
// 執行:自套件根 npx mocha test/unit-time-params.test.mjs(暫存 test/_tmp/time-params-<pid>,測完即刪;不連網、不呼叫 AI)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import * as Entry from '../src/WKnowledgeCapture.mjs'
import { tmpRoot } from './tools/captureTestKit.mjs'
import { removeRoots } from './tools/testKit.mjs'
import { memStore } from './tools/memStore.mjs'
import { runInZone } from './tools/tzRunner.mjs'

// 以命名空間取用:未實作時各案各自失敗,而非整檔載入失敗
const { msOfTimeTZ, rejectListOf, overdueHolds, holdDeadlineOf, putHold, holdStockUnfixable, retryRequestedOf, parseStockLedger, stockLedgerRowsOf, readCs10Ledger, readCs12Ledger, applyCs12Fix, deferClue, settleClue, reprobeSources, sourceRecordProblems, resolveClockCfg } = Entry

const KIND = 'a time string with timezone: YYYY-MM-DDTHH:mm:ss[.sss] followed by Z or ±hh:mm'
const msg = (name) => `invalid ${name}: must be ${KIND}`

/** 同一時刻(2026-10-05T02:00:00Z)之四種帶時差寫法 */
const SAME = ['2026-10-05T10:00:00+08:00', '2026-10-05T02:00:00Z', '2026-10-05T02:00:00.000Z', '2026-10-04T22:00:00.000-04:00']
const AT = SAME[0]

/** 給了而不合者:省略偏移、只給日期、寬鬆寫法、偏移越界、非原始字串 */
const BAD = ['2026-10-05T10:00:00', '2026-10-05', '2026/1/1', '1', 'garbage', 'Mon Oct 05 2026 10:00:00 GMT+0800', '2026-10-05T10:00+08:00',
    '2026-10-05T10:00:00+0800', '2026-10-05T10:00:00.1+08:00', '2026-10-05T10:00:00+24:00', '2026-02-30T10:00:00+08:00',
    1759629600000, 0, false, true, new Date(0), Object(AT), {}, []]

/** 非字串者之案例標籤(不以 JSON.stringify 對任意值組字) */
const label = (v) => (typeof v === 'string' ? JSON.stringify(v) : Object.prototype.toString.call(v))

/** 記錄呼叫次數之集合替身 */
const spyStore = (rows = []) => {
    const mem = memStore(rows)
    const calls = []
    const wrap = (name) => async (...a) => {
        calls.push(name)
        return mem[name](...a)
    }
    return { calls, get: wrap('get'), replace: wrap('replace'), select: wrap('select'), patch: wrap('patch') }
}

describe('unit-time-params', function() {

    this.timeout(60_000)

    let root = ''
    let ledger = ''
    before(() => {
        root = tmpRoot('time-params')
        ledger = path.join(root, 'ledger.jsonl')
        // 前二列帶時差(恰為界線、界線前一秒),第三列為省略偏移之舊值
        fs.writeFileSync(ledger, [
            { at: '2026-10-05T10:00:00+08:00', object: 'note', id: 'on', stds: ['CS10'] },
            { at: '2026-10-05T09:59:59+08:00', object: 'note', id: 'before', stds: ['CS10'] },
            { at: '2026-10-05T05:00:00', object: 'note', id: 'legacy', stds: ['CS10'] },
        ].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
    })
    after(() => {
        removeRoots([root])
    })

    describe('msOfTimeTZ', function() {

        it('帶時差之秒或毫秒時刻 → 毫秒(四種寫法同一時刻);其餘 NaN', () => {
            for (const v of SAME) assert.equal(msOfTimeTZ(v), Date.UTC(2026, 9, 5, 2), v)
            for (const v of [...BAD, '', null, undefined]) assert.ok(Number.isNaN(msOfTimeTZ(v)), label(v))
        })
    })

    describe('rejectListOf 之 since', function() {

        // 決定時刻:恰為界線、界線前一秒、省略偏移之舊值(台北解讀在界線前、UTC 解讀在界線後)
        const docs = memStore([
            { id: 'on', status: 'dead', deadAt: '2026-10-05T10:00:00+08:00' },
            { id: 'before', status: 'dead', deadAt: '2026-10-05T09:59:59+08:00' },
            { id: 'legacy', status: 'dead', deadAt: '2026-10-05T05:00:00' },
        ])
        const ids = async (opt) => (await rejectListOf({ docs }, { objects: ['docs'], ...opt })).rows.map((r) => r.id)

        it('帶時差之 since(各寫法同一界線,含邊界)只列決定時刻不早於它者;決定時刻省略偏移者視為時刻不明而不列', async () => {
            for (const since of [...SAME, `  ${AT}  `]) assert.deepEqual(await ids({ since }), ['on'], since)
        })

        it('未給(undefined／null／空字串／空白)不篩;決定時刻省略偏移者排在帶時差者之後', async () => {
            for (const since of [undefined, null, '', '   ']) assert.deepEqual(await ids({ since }), ['on', 'before', 'legacy'], label(since))
        })

        it('界線恰為紀元起點(毫秒 0)亦照篩', async () => {
            const st = memStore([{ id: 'after', status: 'dead', deadAt: '1970-01-01T00:00:00Z' }, { id: 'pre', status: 'dead', deadAt: '1969-12-31T23:59:59Z' }, { id: 'legacy', status: 'dead', deadAt: '2026-10-05' }])
            const got = (await rejectListOf({ docs: st }, { objects: ['docs'], since: '1970-01-01T00:00:00Z' })).rows.map((r) => r.id)
            assert.deepEqual(got, ['after'])
        })

        it('給了而非帶時差之時刻字串(含只給日期)即拋,訊息不回顯值,且未讀任何集合', async () => {
            for (const since of BAD) {
                const st = spyStore([])
                await assert.rejects(() => rejectListOf({ docs: st }, { objects: ['docs'], since }), { message: msg('opt.since') }, label(since))
                assert.deepEqual(st.calls, [], label(since))
            }
        })
    })

    describe('處置帳之 since', function() {

        it('帶時差之 since 以時刻比較(含邊界),各寫法同一結果;列之 at 省略偏移者不比先後:不列於 rows、列於 undated', () => {
            for (const since of SAME) {
                const r = parseStockLedger(ledger, { since })
                assert.deepEqual([r.rows.map((x) => x.id), r.undated.map((x) => x.id)], [['on'], ['legacy']], since)
            }
        })

        it('未給(undefined／null／空字串)回全部列', () => {
            for (const since of [undefined, null, '']) assert.equal(parseStockLedger(ledger, { since }).rows.length, 3, label(since))
        })

        it('給了而非帶時差者即拋(帳檔不存在亦拋;不得因而回全部列):parseStockLedger、stockLedgerRowsOf、readCs10Ledger、readCs12Ledger', () => {
            const none = path.join(root, 'none.jsonl')
            for (const since of BAD) {
                for (const [name, read] of Object.entries({ parseStockLedger, stockLedgerRowsOf, readCs10Ledger, readCs12Ledger })) {
                    for (const f of [ledger, none]) assert.throws(() => read(f, { since }), { message: msg('opt.since') }, `${name} ${label(since)}`)
                }
            }
        })

        it('since 先於讀帳檢核(讀取會失敗之路徑亦先得時刻之錯);篩選用驗過的值,不因呼叫端回呼改了 opt 而放寬', () => {
            // root 為資料夾:讀它會失敗,先得時刻之錯即證明未讀
            assert.throws(() => parseStockLedger(root, { since: '2026-10-05' }), { message: msg('opt.since') })
            const opt = {
                since: AT,
                keep: () => {
                    delete opt.since
                    return true
                }
            }
            assert.deepEqual(parseStockLedger(ledger, opt).rows.map((r) => r.id), ['on'])
        })

        it('applyCs12Fix 之處置時刻(待判期限之起點):給了而非帶時差即拋,且未讀寫任何集合、不改寫;未給照常', async () => {
            const plan = { items: [{ object: 'area', id: 'a1' }], unfixable: [{ std: 'CS12', id: 'a2', detail: 'x' }] }
            for (const at of ['2026-10-05T10:00:00', '2026-10-05', new Date(0)]) {
                const st = { areas: spyStore([{ id: 'a1', label: 'x' }]), holds: spyStore([]) }
                await assert.rejects(() => applyCs12Fix(st, plan, { at }), { message: msg('opt.at') }, label(at))
                assert.deepEqual([st.areas.calls, st.holds.calls], [[], []], label(at))
            }
            for (const at of [undefined, '', AT]) assert.deepEqual((await applyCs12Fix({ areas: spyStore([]), holds: spyStore([]) }, { unfixable: plan.unfixable }, { at })).errors, [], label(at))
        })
    })

    describe('待判登錄', function() {

        const held = [
            { oid: 'due', status: 'open', deadline: '2026-10-05T09:59:59+08:00' },
            { oid: 'not-yet', status: 'open', deadline: '2026-10-05T10:00:00+08:00' },
            { oid: 'legacy', status: 'open', deadline: '2026-10-05T05:00:00' },
            { oid: 'date-only', status: 'open', deadline: '2026-10-01' },
        ]

        it('overdueHolds:帶時差之現在時刻列出逾期者;期限非帶時差之舊值不列', () => {
            for (const now of SAME) assert.deepEqual(overdueHolds(held, now).map((h) => h.oid), ['due'], now)
        })

        it('overdueHolds:現在時刻為必給——未給或非帶時差即拋 RangeError(不得靜默回 [])', () => {
            for (const now of [...BAD, undefined, null, '']) assert.throws(() => overdueHolds(held, now), { name: 'RangeError', message: msg('nowIso') }, label(now))
        })

        it('holdDeadlineOf:帶時差者回 UTC 期限;未給或非帶時差即拋 RangeError(訊息不回顯值)', () => {
            for (const now of SAME) assert.equal(holdDeadlineOf(now, 1), '2026-10-06T02:00:00.000Z', now)
            for (const now of [...BAD, '', null, undefined]) assert.throws(() => holdDeadlineOf(now, 1), { name: 'RangeError', message: msg('nowIso') }, label(now))
        })

        it('retryRequestedOf:以時刻比較;要求時刻非帶時差者不算要求,登錄之時刻非帶時差而有要求者算(皆不比字面)', () => {
            assert.equal(retryRequestedOf({ at: '2026-10-05T02:00:00Z', retryRequestedAt: '2026-10-05T10:00:01+08:00' }), true, '時刻較晚')
            assert.equal(retryRequestedOf({ at: '2026-10-05T02:00:00Z', retryRequestedAt: '2026-10-05T09:59:59+08:00' }), false, '時刻較早而字面較大')
            // 舊值省略偏移:字面較大(03 對 02)亦不算要求;登錄側者字面較大(03 對 02)仍算
            assert.equal(retryRequestedOf({ at: '2026-10-05T02:00:00Z', retryRequestedAt: '2026-10-05T03:00:00' }), false)
            assert.equal(retryRequestedOf({ at: '2026-10-05T03:00:00', retryRequestedAt: '2026-10-05T02:00:00Z' }), true)
        })

        const H = (deadline) => ({ object: 'note', oid: 'n1', std: 'SS2', reason: 'r', next: 'n', owner: 'user', deadline })

        it('putHold 之期限:未給或帶時差者照存;給了而非帶時差即拋,且未讀寫集合', async () => {
            for (const deadline of [...SAME, undefined, null, '']) {
                const st = spyStore([])
                const rec = await putHold(st, H(deadline), AT)
                assert.equal(rec.deadline, deadline ?? '', label(deadline))
            }
            for (const deadline of BAD) {
                const st = spyStore([])
                await assert.rejects(() => putHold(st, H(deadline), AT), { name: 'RangeError', message: msg('h.deadline') }, label(deadline))
                assert.deepEqual(st.calls, [], label(deadline))
            }
        })

        it('holdStockUnfixable 之期限不合即拋,且不先記帳列、未讀寫集合(否則帳上有未發生之登錄)', async () => {
            const st = spyStore([])
            const rows = []
            await assert.rejects(() => holdStockUnfixable(st, { ...H('2026-10-05'), detail: 'x' }, { at: AT, log: (r) => rows.push(r) }), { name: 'RangeError', message: msg('h.deadline') })
            assert.deepEqual([rows, st.calls], [[], []])
        })

        it('驗過的期限即登錄的期限:集合讀取期間呼叫端改了 h.deadline,不寫入未驗之值', async () => {
            for (const put of [(st, h) => putHold(st, h, AT), (st, h) => holdStockUnfixable(st, h, { at: AT })]) {
                const h = { ...H(AT), detail: 'x' }
                const st = spyStore([])
                const get = st.get
                st.get = async (id) => {
                    h.deadline = '2026-10-05'
                    return get(id)
                }
                await put(st, h)
                assert.deepEqual((await st.select()).map((r) => r.deadline), [AT])
            }
        })

        it('holdDeadlineOf 不交出超出年份 0000～9999 之期限(登錄端不收者)', () => {
            assert.throws(() => holdDeadlineOf('9999-12-31T23:59:59Z', 1), { name: 'RangeError', message: 'invalid days: must keep the deadline within years 0000-9999' })
            assert.equal(holdDeadlineOf('9999-12-30T00:00:00Z', 1), '9999-12-31T00:00:00.000Z')
        })
    })

    describe('線索退避與來源重探之現在時刻', function() {

        const spyFrontier = () => {
            const patches = []
            return { patches, patch: async (id, p) => patches.push(p) }
        }

        it('deferClue／settleClue:帶時差者自該時刻起退避;未給不退避(行為不變)', async () => {
            for (const nowIso of SAME) {
                assert.equal((await deferClue(spyFrontier(), { id: 'c' }, { nowIso, backoffHours: 6 })).retryAt, '2026-10-05T08:00:00.000Z', nowIso)
                const f = spyFrontier()
                await settleClue(f, { id: 'c' }, { ok: false }, { nowIso, maxTries: 3, backoffHours: 6 })
                assert.equal(f.patches[0].retryAt, '2026-10-05T08:00:00.000Z', nowIso)
            }
            for (const nowIso of [undefined, null, '']) assert.equal((await deferClue(spyFrontier(), { id: 'c' }, { nowIso })).retryAt, '', label(nowIso))
        })

        it('deferClue／settleClue:給了而非帶時差即拋,且未寫入', async () => {
            for (const nowIso of BAD) {
                const a = spyFrontier()
                await assert.rejects(() => deferClue(a, { id: 'c' }, { nowIso }), { message: msg('cfg.nowIso') }, label(nowIso))
                const b = spyFrontier()
                // 三個分支:成功、失敗留 pending、失敗達上限轉 failed
                for (const [clue, outcome] of [[{ id: 'c' }, { ok: true }], [{ id: 'c' }, { ok: false }], [{ id: 'c', tries: 1 }, { ok: false }]]) {
                    await assert.rejects(() => settleClue(b, clue, outcome, { nowIso, maxTries: 2 }), { message: msg('cfg.nowIso') }, label(nowIso))
                }
                assert.deepEqual([a.patches, b.patches], [[], []], label(nowIso))
            }
        })

        it('reprobeSources:帶時差者照常重探;未給回空結果;給了而非帶時差即拋且未讀集合', async () => {
            const rows = () => [{ id: 's1', enabled: false, disabledAt: '2026-01-01T00:00:00Z' }]
            for (const nowIso of SAME) assert.deepEqual((await reprobeSources(spyStore(rows()), { nowIso, reprobeDays: 30, reprobePerRun: 1 })).reprobed, ['s1'], nowIso)
            for (const nowIso of [undefined, null, '']) assert.deepEqual((await reprobeSources(spyStore(rows()), { nowIso, reprobeDays: 30, reprobePerRun: 1 })).reprobed, [], label(nowIso))
            for (const nowIso of BAD) {
                for (const reprobeDays of [30, 0]) {
                    const st = spyStore(rows())
                    await assert.rejects(() => reprobeSources(st, { nowIso, reprobeDays, reprobePerRun: 1 }), { message: msg('cfg.nowIso') }, label(nowIso))
                    assert.deepEqual(st.calls, [], label(nowIso))
                }
            }
        })
    })

    describe('自訂時鐘與值只讀一次', function() {

        it('resolveClockCfg:自訂時鐘之 iso8() 須帶時差,不合於建構期即拋(不致執行中途才拋)', () => {
            const clockOf = (v) => ({ iso8: () => v, stamp8: () => '', date8: () => '' })
            for (const v of ['2026-10-05T10:00:00', '2026-10-05', '', undefined]) assert.throws(() => resolveClockCfg(clockOf(v)), { message: msg('cfg.clock.iso8()') }, label(v))
            for (const v of SAME) {
                const c = clockOf(v)
                assert.equal(resolveClockCfg(c), c, v)
            }
        })

        it('reprobeSources:讀集合期間呼叫端改了 cfg.nowIso,寫入者仍為驗過的值', async () => {
            const cfg = { nowIso: AT, reprobeDays: 30, reprobePerRun: 2 }
            const st = spyStore([{ id: 's1', enabled: false, disabledAt: '2026-01-01T00:00:00Z' }, { id: 's2', enabled: false }])
            const select = st.select
            st.select = async (find) => {
                cfg.nowIso = '2026-10-05'
                return select(find)
            }
            await reprobeSources(st, cfg)
            const rows = await select()
            assert.deepEqual([rows[0].reprobedAt, rows[0].windowFrom, rows[1].disabledAt], [AT, AT, AT])
        })
    })

    describe('來源記錄之時刻欄', function() {

        const FIELDS = ['lastFetchAt', 'disabledAt', 'windowFrom', 'reprobedAt']

        it('帶時差之秒或毫秒時刻合格;未給與空字串不判;其餘(含省略偏移、只給日期之舊值)記為形狀違反', () => {
            for (const k of FIELDS) {
                for (const v of [...SAME, undefined, null, '']) assert.deepEqual(sourceRecordProblems({ id: 'a', [k]: v }), [], `${k} ${label(v)}`)
                for (const v of BAD) assert.deepEqual(sourceRecordProblems({ id: 'a', [k]: v }), [`${k} 非時刻字串`], `${k} ${label(v)}`)
            }
        })
    })

    describe('與主機時區無關', function() {

        it('各時區子行程(偏移已確認生效)對同一組輸入(含省略偏移之舊值與參數)結果全同', () => {
            const probeMs = Date.UTC(2026, 0, 15, 12)
            const want = {
                rejectsSince: ['on'],
                rejectsAll: ['on', 'before', 'legacy'],
                rejectsBad: msg('opt.since'),
                ledgerSince: ['on'],
                ledgerUndated: ['legacy'],
                ledgerBad: msg('opt.since'),
                overdue: ['due'],
                overdueBad: msg('nowIso'),
                deadlineBad: msg('nowIso'),
                putBad: msg('h.deadline'),
                retry: false,
                source: ['disabledAt 非時刻字串'],
                deferBad: msg('cfg.nowIso'),
                reprobeBad: msg('cfg.nowIso'),
            }
            for (const [zone, offset] of [['UTC', 0], ['Asia/Taipei', 480], ['America/New_York', -300], ['Pacific/Apia', 780]]) {
                const r = runInZone(zone, 'time-params', { probeMs, ledger })
                assert.equal(r.probeOffset, offset, `前提：子行程時區 ${zone} 之偏移須已生效`)
                assert.deepEqual(r.got, want, zone)
            }
        })
    })
})
