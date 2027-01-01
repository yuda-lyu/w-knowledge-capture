// unit-time-order.test.mjs — 時刻之先後以毫秒比較(core/util/values 之 msOfTimeTZ、timeOrderOf,與依時刻欄排序、取件之各站)
// 規則(規則帳本 CAPX-14;出自 values 之 JSDoc):
//   T1 msOfTimeTZ:帶時差之秒或毫秒時刻字串得其毫秒(年份 0000～9999,不依主機時區),其餘一律 NaN(不拋、不為 null)
//   T2 依時刻欄取件或排序者比毫秒:同一時刻可有不同之時區表示,比字面即得錯誤之先後
//   T3 未給或無法解析者不與有效時刻比先後,位置固定:文件取件次序排同層最後,其餘各站排最前
//   T4 記錄之時刻改變後,同一比較器取新值
//   T5 守門:src 不得直接以大小於、cmp、localeCompare、無比較函數之 sort 比時刻字串;新增之時刻欄須登記
// 作法:各站以「晚者在前」之一對為輸入——晚 2026-09-01T01:00:00Z(01:00)、早 2026-09-01T08:30:00+08:00(00:30 UTC):字面之序與時刻之序相反
// 執行:自套件根 npx mocha test/unit-time-order.test.mjs(記憶體集合,不寫檔、不連網)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as values from '../src/core/util/values.mjs'
import { composeChain, makeMsg } from '../src/core/kernel.mjs'
import { byRetryTierFifo } from '../src/core/stores/docPolicy.mjs'
import { cluePriority } from '../src/core/stores/frontierPolicy.mjs'
import { listHolds } from '../src/core/stores/holds.mjs'
import { reprobeAutoAreas } from '../src/stores/areaPolicy.mjs'
import { pickDueSources, reprobeSources } from '../src/stores/sourcePolicy.mjs'
import { GATE_DEAD_CLASSES } from '../src/stores/healthRecheck.mjs'
import { dupPlanOf } from '../src/ops/docStockFix.mjs'
import { reviveDeadDocs } from '../src/ops/reviveDocs.mjs'
import { sameContentGroups } from '../src/standards/sameContent.mjs'
import { mwRecheckHealth, mwFillParaKeys } from '../src/stages/docMaintainStage.mjs'
import { memStore } from './tools/memStore.mjs'
import { nullLogger } from './tools/nullLogger.mjs'
import { PKG_ROOT } from './tools/captureTestKit.mjs'
import { sourceFilesOf } from './tools/sourceScan.mjs'
import { TIME_NAMES, timeCompareSitesOf, timeLikeNamesOf } from './tools/timeCompareScan.mjs'

const { msOfTimeTZ } = values
const NOW = '2026-10-06T12:00:00+08:00'
const LATE = '2026-09-01T01:00:00Z'
const EARLY = '2026-09-01T08:30:00+08:00'
/** 無法解析之時刻值:只給日期、省略時差、非時刻之字、比任何時刻字面都大者、非字串 */
const BAD = ['2026-09-01', '2026-09-01T00:00:00', '昨天', '~', 9e15, null, undefined]

/** 依 id 之兩筆(同時刻者 a 在前) */
const pairOf = (key, [a, b], base = {}) => [{ ...base, id: 'a', [key]: a }, { ...base, id: 'b', [key]: b }]

const TEXT = '黑洞光譜的觀測記錄包含吸積盤與噴流的詳細描述。'.repeat(20)
const PARAS = Array.from({ length: 6 }, (_, i) => `k${i}`)

/** 維護子階段(名額 1)處理到之件 */
const firstPatched = async (mw, rows) => {
    const docs = memStore(rows.map((d) => ({ url: `https://x.example/${d.id}`, title: '黑洞光譜', textFrom: 'article', text: TEXT, fullLength: TEXT.length, ...d })))
    const ids = []
    const patch = docs.patch
    docs.patch = async (id, p) => {
        ids.push(id)
        return patch(id, p)
    }
    const settings = { capture: { standards: {}, articles: { maxTries: 3 } } }
    await composeChain([mw])(makeMsg('maintenance', {}), { deps: { stores: { docs }, settings, clock: { iso8: () => NOW } }, log: nullLogger() })
    return ids[0]
}

/** 各站:[名稱, 時刻欄, 基本欄位, (rows) => 最先取到之 id] */
const SITES = [
    ['線索優先序', 'addedAt', {}, (rows) => rows.sort(cluePriority)[0].id],
    ['待判登錄之列出', 'since', { status: 'open' }, async (rows) => (await listHolds(memStore(rows), {}))[0].id],
    ['到期之來源', 'lastFetchAt', { url: 'https://x.example' }, async (rows) => (await pickDueSources(memStore(rows), { limit: 1 }))[0].id],
    ['停用來源之重探', 'disabledAt', { url: 'https://x.example', enabled: false }, async (rows) => (await reprobeSources(memStore(rows), { nowIso: NOW, reprobeDays: 1, reprobePerRun: 1 })).reprobed[0]],
    ['自動領域之重探', 'pausedAt', { origin: 'auto', status: 'paused', statusBy: 'auto', reprobes: 0 }, (rows) => reprobeAutoAreas(rows, { nowMs: Date.parse(NOW), reprobeDays: 1, reprobePerRun: 1 })[0].id],
    ['重複群之留存者', 'notedAt', {}, (rows) => dupPlanOf(rows.map((d) => d.id), { docOf: (id) => rows.find((d) => d.id === id), noteOfDoc: () => null }).keeper],
    ['段落重疊群之留存者', 'notedAt', { paraKeys: PARAS }, (rows) => sameContentGroups(rows)[0].ids[0]],
    ['dead 之撿回', 'deadAt', { status: 'dead', url: 'https://x.example' }, async (rows) => {
        const docs = memStore(rows)
        await reviveDeadDocs({ docs }, { match: () => true, nowIso: NOW, limit: 1 })
        return docs._dump().find((d) => d.status === 'new').id
    }],
    ['健全閘重判 raw', 'rawAt', { status: 'raw', healthV: 'old' }, (rows) => firstPatched(mwRecheckHealth({ healthRecheckPerRun: 1 }), rows)],
    ['健全閘重判 dead', 'deadAt', { status: 'dead', healthV: 'old', deadClass: GATE_DEAD_CLASSES[0] }, (rows) => firstPatched(mwRecheckHealth({ healthRecheckPerRun: 1 }), rows)],
    ['段落雜湊補算', 'notedAt', { status: 'noted' }, (rows) => firstPatched(mwFillParaKeys({ paraKeysPerRun: 1 }), rows)],
]
/** 只取已到期者之兩站:時刻無法解析者不到期,不入排序 */
const DUE_ONLY = ['停用來源之重探', '自動領域之重探']

describe('unit-time-order', function() {

    this.timeout(60_000)

    describe('msOfTimeTZ', function() {

        /** 依格式逐欄計算之期望值(不經 Date.parse 與被測函數) */
        const expectedOf = ([y, mo, d, h, mi, s, ms], sign, oh, om) => {
            const t = new Date(0)
            t.setUTCFullYear(y, mo - 1, d)
            t.setUTCHours(h, mi, s, ms)
            return t.getTime() - sign * (oh * 60 + om) * 60_000
        }
        const p = (n, w = 2) => String(n).padStart(w, '0')
        const textOf = ([y, mo, d, h, mi, s, ms], withMs, zone) => `${p(y, 4)}-${p(mo)}-${p(d)}T${p(h)}:${p(mi)}:${p(s)}${withMs ? `.${p(ms, 3)}` : ''}${zone}`

        it('有效者得其毫秒:年份 0000～0099 與 9999、閏日、±00:00、±23:59、有無毫秒', () => {
            let n = 0
            for (const y of [0, 1, 50, 99, 100, 1969, 1970, 2026, 9999]) {
                for (const [mo, d] of [[1, 1], [2, 28], [12, 31]]) {
                    for (const [sign, oh, om] of [[1, 0, 0], [-1, 0, 0], [1, 23, 59], [-1, 23, 59], [1, 5, 30]]) {
                        for (const ms of [null, 0, 7, 999]) {
                            const f = [y, mo, d, 23, 59, 58, ms ?? 0]
                            const t = textOf(f, ms !== null, `${sign > 0 ? '+' : '-'}${p(oh)}:${p(om)}`)
                            assert.equal(msOfTimeTZ(t), expectedOf(f, sign, oh, om), t)
                            n++
                        }
                    }
                }
            }
            assert.equal(n, 540)
            assert.equal(msOfTimeTZ('2024-02-29T00:00:00Z'), Date.UTC(2024, 1, 29))
            assert.equal(msOfTimeTZ('1970-01-01T00:00:00Z'), 0)
        })

        it('不合格式者一律 NaN(不為 null:null 比大小時被當成 0),讀取即拋錯之物件亦同', () => {
            const thrower = {
                toString() {
                    throw new Error('不應被轉字串')
                },
            }
            const bad = [
                ...BAD, '', ' ', '2026-02-30T00:00:00Z', '2026-13-01T00:00:00Z', '2026-10-05T24:00:00Z', '2026-10-05T10:60:00Z', '2026-10-05T10:00:60Z',
                '2026-10-05T10:00:00+24:00', '2026-10-05T10:00:00+08:60', '2026-10-05T10:00:00+0800', '2026-10-05T10:00:00+8', '2026-10-05T10:00:00 08:00',
                '2026-10-05T10:00:00.1Z', '2026-10-05T10:00:00.1234Z', '2026-10-05 10:00:00Z', '2026-10-05T10:00Z', ' 2026-10-05T10:00:00Z', '2026-10-05T10:00:00Z\n',
                '10000-01-01T00:00:00Z', '+002026-10-05T10:00:00Z', 0, NaN, true, [], ['2026-10-05T10:00:00Z'], {}, new Date(0), Symbol('t'), 1n, thrower,
            ]
            for (const v of bad) assert.ok(Object.is(msOfTimeTZ(v), NaN), typeof v === 'string' ? v : typeof v)
        })
    })

    it('前提:此對之字面序與時刻序相反(否則以下各案無鑑別力)', () => {
        assert.ok(LATE < EARLY)
        assert.ok(Date.parse(LATE) > Date.parse(EARLY))
    })

    for (const [name, key, base, firstOf] of SITES) {
        it(`${name}:${key} 以時刻比較,輸入次序不影響`, async () => {
            assert.equal(await firstOf(pairOf(key, [LATE, EARLY], base)), 'b')
            assert.equal(await firstOf(pairOf(key, [EARLY, LATE], base)), 'a')
            assert.equal(await firstOf(pairOf(key, [EARLY, LATE], base).reverse()), 'a')
        })
        if (DUE_ONLY.includes(name)) continue
        it(`${name}:${key} 無法解析者排最前(不與有效時刻比字面)`, async () => {
            // dupPlanOf 以字串取用 notedAt,其餘原樣;數字與 null、undefined 皆為無法解析
            for (const bad of BAD) assert.equal(await firstOf(pairOf(key, [EARLY, bad], base)), 'b', String(bad))
        })
    }

    describe('文件取件次序(byRetryTierFifo)', function() {
        const order = (rows, ...o) => rows.sort(byRetryTierFifo(...o)).map((d) => d.id)

        it('collectedAt 以時刻比較;失敗次數與來源層級先比', () => {
            assert.deepEqual(order(pairOf('collectedAt', [LATE, EARLY])), ['b', 'a'])
            assert.deepEqual(order([{ id: 'a', fetchTries: 1, collectedAt: EARLY }, { id: 'b', collectedAt: LATE }]), ['b', 'a'])
            assert.deepEqual(order([{ id: 'a', sourceTier: 3, collectedAt: EARLY }, { id: 'b', sourceTier: 1, collectedAt: LATE }]), ['b', 'a'])
        })

        it('無法解析者排同層最後(不插隊於有效時刻之前),彼此依 id;其後之層仍在其後', () => {
            for (const bad of BAD) assert.deepEqual(order([{ id: 'a', collectedAt: bad }, { id: 'c', collectedAt: LATE }, { id: 'b', collectedAt: EARLY }]), ['b', 'c', 'a'], String(bad))
            assert.deepEqual(order([{ id: 'z' }, { id: 'y', collectedAt: '昨天' }, { id: 'x', collectedAt: '2026-09-01' }]), ['x', 'y', 'z'])
            assert.deepEqual(order([{ id: 'a', fetchTries: 1, collectedAt: EARLY }, { id: 'b' }]), ['b', 'a'])
        })

        it('時刻相同者(含時區表示不同)依 id,不隨輸入次序;id 缺者在前', () => {
            const same = ['2026-09-01T00:30:00Z', EARLY, '2026-09-01T00:30:00.000Z']
            const rows = () => ['c', 'a', 'b'].map((id, i) => ({ id, collectedAt: same[i] }))
            assert.deepEqual(order(rows()), ['a', 'b', 'c'])
            assert.deepEqual(order(rows().reverse()), ['a', 'b', 'c'])
            assert.deepEqual(order([{ id: 'a', collectedAt: EARLY }, { collectedAt: EARLY }]), [undefined, 'a'])
        })
    })

    it('timeOrderOf:升冪、無法解析者之位置(預設最前、last 者最後)、記錄之時刻改變後取新值', () => {
        const rows = [{ id: 'x' }, { id: 'late', at: LATE }, { id: 'early', at: EARLY }]
        const idsBy = (c) => [...rows].sort(c).map((r) => r.id)
        assert.deepEqual(idsBy(values.timeOrderOf('at')), ['x', 'early', 'late'])
        assert.deepEqual(idsBy(values.timeOrderOf('at', { last: true })), ['early', 'late', 'x'])
        const c = values.timeOrderOf('at')
        assert.deepEqual(idsBy(c), ['x', 'early', 'late'])
        rows[2].at = '2026-09-02T00:00:00Z'
        assert.deepEqual(idsBy(c), ['x', 'late', 'early'], '同一比較器:欄值改變即重算')
        assert.equal(c({ at: '昨天' }, { at: null }), 0, '皆無法解析者相等,交由末位鍵')
    })

    describe('守門:src 不直接比時刻字串', function() {

        /** 名稱像時刻而不是時刻字串者(不在 TIME_NAMES):名稱 → 理由 */
        const NOT_TIME = {
            charCodeAt: '字串方法',
            codePointAt: '字串方法',
            fenceLenAt: '取字元位置之函數',
            openAt: '字元位置(數字)',
            truncatedAt: '字元位置(數字)',
            okAt: '鍵 → 毫秒之對照(數字)',
            coolAt: '供應商 → 冷卻事件之對照(其 at 為毫秒)',
            isLocalIso: '判斷函數',
            enforcedAt: '執行處(檔案:函數)之清單',
        }
        /** 依時刻欄之比較器(by<欄名>):其比較在 timeOrderOf 內 */
        const COMPARATOR = /^by(?:[A-Z]\w*At|Since)$/
        const ROOT = `${PKG_ROOT}/src`
        const files = sourceFilesOf(ROOT)
        const srcOf = (rel) => fs.readFileSync(`${ROOT}/${rel}`, 'utf8')
        const count = (s) => timeCompareSitesOf(s).length

        it('自測:各種寫法皆命中', () => {
            const hits = [
                'a.at < b.at', 'x > r.deadline', 'r?.since <= now', 'a["retryAt"] >= b', 'cmp(a.collectedAt, b.collectedAt)', 'a.notedAt.localeCompare(b.notedAt)',
                'x.localeCompare(a.at)', 'cmp(String(a.at || ""), String(b.at || ""))', 'cmp(strOf(a.at), "")', '(a.at ?? "") < b', `\`$${'{a.at}'}\` < b`, '(a.at + "") < b',
                '(ok ? a.at : "") < b', 'a.at.slice(0, 10) < day', 'a.at.trim().toLowerCase() < b',
                'const s = (v) => v; s(a.since) < s(b.since)',
                'const t = a.at; if (t < b) f()', 'let t; t = a.at; t > b', 'let t = ""; t = String(r.failedAt); cmp(t, u)',
                'const f = (at, now) => at < now', 'const f = ({ at }) => at > 1', 'const f = ({ at: x }) => x > 1', 'const { since: x } = r; x < y', 'function f(nowIso = "") { return nowIso < x }',
                'import { cmp as c } from "./v.mjs"\nc(a.at, b.at)',
                'rows.map((r) => r.at).sort()', 'rows.map((r) => { return r.at }).filter(Boolean).sort()', '[...rows.map((r) => r.at)].toSorted()', 'const ats = rows.map((r) => r.at); ats.sort()', '[a.at, b.at].sort()',
                'sortBy(rows, "at")', 'orderBy(rows, ["id", "at"])', 'maxBy(rows, (r) => r.at)', '_.minBy(rows, "since")',
                'const a = 1\r\nif (r.at < b) f()\r\n',
            ]
            for (const s of hits) assert.equal(count(s), 1, s)
            assert.equal(count('a.at < b.at ? -1 : (a.at > b.at ? 1 : 0)'), 2)
            assert.deepEqual(timeCompareSitesOf('const a = 1\r\nif (r.at < b) f()\r\n'), [{ line: 2, code: 'r.at < b' }])
        })

        it('自測:轉為毫秒者、只比是否相同者、非時刻之值、註解與字串不命中', () => {
            const clean = [
                'msOfTimeTZ(a.at) < msOfTimeTZ(b.at)', 'Date.parse(a.at) > now', 'Number(a.at) < 1', 'const at = msOfTimeTZ(h.at); if (at < now) f()', 'const atMs = Date.parse(r.at); atMs > x',
                'a.at === b.at', 'a.at !== b.at', 'rows.sort(timeOrderOf("at"))', 'rows.map((r) => r.at).sort(cmp2)', 'rows.map((r) => r.id).sort()', 'cmp(a.id, b.id)', 'a.length < b.length',
                'sortBy(rows, "id")', 'const at = 1; at < 2', '// a.at < b.at', 'const s = "a.at < b.at"', 'f(a.at) < 1', 'a.at.length < 3',
            ]
            for (const s of clean) assert.equal(count(s), 0, s)
        })

        it('全部原始檔無一處直接比時刻字串(允許之站點:無)', () => {
            assert.ok(files.length > 90, `掃描檔數 ${files.length}`)
            assert.deepEqual(files.flatMap((rel) => timeCompareSitesOf(srcOf(rel)).map((x) => `${rel}:${x.line} ${x.code}`)), [])
        })

        it('欄名之登記:像時刻之名稱皆已列為時刻欄或附理由之非時刻;登記而已不存在者亦紅', () => {
            const seen = new Set(files.flatMap((rel) => [...timeLikeNamesOf(srcOf(rel))]))
            assert.deepEqual([...seen].filter((k) => !TIME_NAMES.has(k) && !Object.hasOwn(NOT_TIME, k) && !COMPARATOR.test(k)), [], '新增之時刻欄須登記於 TIME_NAMES(或附理由列於 NOT_TIME)')
            assert.deepEqual(Object.keys(NOT_TIME).filter((k) => !seen.has(k)), [])
            assert.deepEqual([...TIME_NAMES].filter((k) => /(At|Until|Since|Iso)$/.test(k) && !seen.has(k)), [])
            // 自測:新欄名會被列出
            assert.deepEqual([...timeLikeNamesOf('r.checkedAt = { "seenUntil": nowIso, format: 1, at: 2 }')].sort(), ['checkedAt', 'nowIso', 'seenUntil'])
        })
    })
})
