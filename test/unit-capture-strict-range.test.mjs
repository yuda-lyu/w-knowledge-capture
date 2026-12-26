// unit-capture-strict-range.test.mjs — 決定處理範圍、停止條件、批量與寫入目標之選項:給了而無效一律拋錯(core/captureOptions 與各入口)
// 規則(出自 core/captureOptions 檔頭與各入口之 JSDoc;規則帳本 GEN-26):
//   R1 給了而無效 → 拋錯,訊息「invalid <名稱>: must be <種類>」、不含傳入之值;先於任何讀寫與抓取
//   R2 未給(undefined、null)→ 預設;整數收數字字串(limit:'1' 只處理 1 件)
//   R3 opt 本身給了而非一般物件 → 拋錯(否則全部之鍵皆視為未給,範圍退回預設)
//   R4 空陣列＝一項都不選:不讀集合、不寫、不抓
//   R5 維運入口(存量處置、掃描、回溯、撿回、剔除清單、孤兒瀏覽器)之 opt 含不認得之鍵 → 拋錯(訊息列可用鍵;值為 undefined 者亦算)
//   R6 子階段與內建之環於建構時即驗 opt;設定(未經 resolveSettings 而直接給入者)與 opt 同一判準,於該段開工時驗;opt 給了者不讀設定
//   R7 enabled 給了而非布林 → 拋錯(字串 'false' 不得視為啟用)
//   R8 讀取即拋錯之值(存取器)亦為給了而無效:一律拋錯,不得當成未給(篩選、範圍、寫入目標即靜默消失)
//   R9 對外動作之替身(抓取、探測、AI 調度層工廠)給了而非函數(或物件)→ 拋錯,不改用真實之對外動作
// 執行:自套件根 npx mocha test/unit-capture-strict-range.test.mjs(暫存 test/_tmp/capture-strict-range-<pid>,測完即刪;記憶體集合,不連網、不開瀏覽器)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { composeChain, makeMsg } from '../src/core/kernel.mjs'
import { memStore } from './tools/memStore.mjs'
import { nullLogger } from './tools/nullLogger.mjs'
import { tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { strictReader, settingsReader, countOf, numOf, boolOf, funOf, strListOf, namesOf, oneOfEach, ledgerFileOf } from '../src/core/captureOptions.mjs'
import { planCs10Fix, applyCs10Fix, readCs10Ledger, rollbackCs10Fix } from '../src/standards/cs10Fix.mjs'
import { planCs12Fix, applyCs12Fix, readCs12Ledger, rollbackCs12Fix } from '../src/standards/cs12Fix.mjs'
import { auditCaptureStandards, createStandardsTally } from '../src/standards/audit.mjs'
import { refetchSources } from '../src/ops/refetchSources.mjs'
import { reviveDeadDocs, deadMatcher } from '../src/ops/reviveDocs.mjs'
import { rejectListOf, REJECT_OBJECTS } from '../src/rejects.mjs'
import { sweepOrphanBrowsers } from '../src/core/ops/browserHygiene.mjs'
import { pickDueSources, isLowYield, sourceStopReasonOf, recordSourceOutcome, cullZeroYieldSources, reprobeSources } from '../src/stores/sourcePolicy.mjs'
import { clueRulesOf, saveClues, pickClues, deferClue, reprobeFailedClues, enforceFrontierCap, settleClue } from '../src/core/stores/frontierPolicy.mjs'
import { slimTerminalDocs, docQueuesOf, docQueueStatsOf } from '../src/core/stores/docPolicy.mjs'
import { parseStockLedger, stockLedgerRowsOf } from '../src/core/stores/stockLedger.mjs'
import { createNetGuard } from '../src/core/util/netGuard.mjs'
import { buildAiAdapter } from '../src/core/assemblyKit.mjs'
import { createDefaultFetchers } from '../src/fetchers/defaultFetchers.mjs'
import { fetchArticle } from '../src/fetchers/articleParse.mjs'
import { pickAreaCandidates, reprobeAutoAreas, areaQualityIssue, reviewAutoAreas } from '../src/stores/areaPolicy.mjs'
import { normalizeFeedItems, filterFeedItems, admitFeedItems } from '../src/stores/ingestGate.mjs'
import { runBrowserCli, createBrowserFetcher } from '../src/fetchers/browserFetcher.mjs'
import { stageAreas, validateAreaQuery } from '../src/stages/areaStage.mjs'
import { stageListFetch, mwNormalizeItems, mwFilterItems, mwAdmitPersist, mwAccountSource } from '../src/stages/listFetchStage.mjs'
import { stageDetailFetch, mwTitleSkip, mwFetchDetail, mwBrowserRetry, mwTranscodeLinks } from '../src/stages/detailFetchStage.mjs'
import { stageDocMaintain, mwRecheckHealth, mwFillParaKeys, mwSlim } from '../src/stages/docMaintainStage.mjs'
import { stageExpand, mwProbe, mwSettleClue, probeSearchEndpoints } from '../src/stages/expandStage.mjs'
import { stageSeedSync, mwSyncSeeds, mwCullSources } from '../src/stages/seedSyncStage.mjs'
import { stageHygiene } from '../src/stages/hygieneStage.mjs'
import { createCaptureObject } from '../src/captureObject.mjs'

const AT = '2026-10-06T12:00:00+08:00'

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** R1 之固定字樣 */
const INVALID = (name, kind) => new RegExp(`^Error: invalid ${esc(name)}: must be ${esc(kind)}$`)
const COUNT1 = 'a positive integer'
const COUNT0 = 'a non-negative integer'
const NUM0 = 'a non-negative number'

/** 正整數類之無效值(0 與負數、小數、非十進位寫法、非數字、逾 count 上限) */
const BAD_COUNT = [0, -1, 1.5, 'abc', '', '0', '0x10', NaN, Infinity, 4294967296, true, [1], {}]
/** 非負整數類之無效值 */
const BAD_COUNT0 = [-1, 1.5, 'abc', '', NaN, Infinity, true, [1], {}]
/** 非負有限數之無效值 */
const BAD_NUM0 = [-1, 'abc', '', NaN, Infinity, true, [1], {}]
/** 布林之無效值 */
const BAD_BOOL = ['false', 'true', 0, 1, '', [], {}]
/** 函數之無效值 */
const BAD_FUN = ['f', 1, true, {}, []]
/** 清單之無效值:整體不是陣列者 */
const BAD_LIST = ['n1', 5, true, { 0: 'n1' }, new Set(['n1'])]
/** opt 本身之無效值 */
const BAD_OPT = ['x', 5, true, [], [1], () => {}, new Map()]

const KINDS = {
    count1: [BAD_COUNT, COUNT1],
    count0: [BAD_COUNT0, COUNT0],
    num0: [BAD_NUM0, NUM0],
    bool: [BAD_BOOL, 'a boolean'],
    fun: [BAD_FUN, 'a function'],
    list: [BAD_LIST, 'an array'],
    path: [['', 5, true, ['a.jsonl'], {}], 'a non-empty string'],
    pathBlank: [['  '], 'a non-blank string'],
}

/** 傳入值之標示(訊息用;不依賴被測物) */
const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : v instanceof Set ? 'Set' : v instanceof Map ? 'Map' : typeof v === 'function' ? 'function' : Number.isNaN(v) || v === Infinity ? String(v) : JSON.stringify(v))

/**
 * 記錄讀寫之集合組:calls 記「集合.方法」
 * @param {Object} rowsOf 輸入 { 集合名: 記錄陣列 }
 * @returns {Object} 回傳 { stores, calls }
 */
function spyStores(rowsOf) {
    const calls = []
    const stores = Object.fromEntries(Object.entries(rowsOf).map(([name, rows]) => {
        const s = memStore(rows)
        for (const m of ['select', 'get', 'insertNew', 'patch', 'replace', 'del', 'count']) {
            const f = s[m]
            s[m] = (...a) => {
                calls.push(`${name}.${m}`)
                return f.apply(s, a)
            }
        }
        return [name, s]
    }))
    return { stores, calls }
}

const DOCS = () => [
    { id: 'd1', status: 'noted', url: 'https://arxiv.org/abs/2401.01234', title: '甲篇', notedAt: '2026-09-01T00:00:00Z', paraKeys: [] },
    { id: 'd2', status: 'noted', url: 'https://arxiv.org/pdf/2401.01234v2', title: '乙篇', notedAt: '2026-09-02T00:00:00Z', paraKeys: [] },
    { id: 'd3', status: 'dead', url: 'https://x.example/3', title: '丙篇', lastError: '404', lastErrorClass: 'http-final' },
    { id: 'd4', status: 'new', url: 'https://x.example/4', title: '丁篇', fetchTries: 1 },
]
const ROWS = () => ({
    docs: DOCS(),
    docTexts: [],
    sources: [{ id: 's1', name: '甲源', url: 'https://x.example', tier: 1, failCount: 3 }, { id: 's2', name: '乙源', url: 'https://y.example', tier: 2, enabled: false, disabledAt: '2026-01-01T00:00:00Z' }],
    frontier: [{ id: 'c1', type: 'keyword', value: '杠杆', status: 'pending', hits: 2, addedAt: 'x' }, { id: 'c2', type: 'keyword', value: '動量', status: 'failed', hits: 1, addedAt: 'y', failedAt: '2026-01-01T00:00:00Z' }],
    areas: [{ id: 'a1', label: '机器学习', query: 'ml', origin: 'auto', status: 'active' }],
})

describe('unit-capture-strict-range', function() {

    this.timeout(60_000)

    let root = ''
    before(() => {
        root = tmpRoot('capture-strict-range')
    })
    after(() => {
        removeRoots([root])
    })

    // ══════════════════════════ 共用小件 ══════════════════════════
    describe('共用小件(core/captureOptions)', () => {

        const rd = (o) => strictReader('f', o)

        it('countOf／numOf／boolOf／funOf:未給取預設、有效取其值(整數收數字字串)、無效拋錯且不含傳入之值', () => {
            for (const v of [undefined, null]) assert.deepEqual([countOf(rd({ k: v }), 'k', Infinity), numOf(rd({ k: v }), 'k', 7), boolOf(rd({ k: v }), 'k', true), funOf(rd({ k: v }), 'k')], [Infinity, 7, true, null])
            for (const [v, want] of [[1, 1], ['1', 1], [' 2 ', 2], [4294967295, 4294967295]]) assert.equal(countOf(rd({ k: v }), 'k', 9), want)
            assert.deepEqual([countOf(rd({ k: 0 }), 'k', 9, 0), countOf(rd({ k: '0' }), 'k', 9, 0), numOf(rd({ k: 0 }), 'k', 9), numOf(rd({ k: 1.5 }), 'k', 9)], [0, 0, 0, 1.5])
            const readers = { count1: (o) => countOf(o, 'k', 9), count0: (o) => countOf(o, 'k', 9, 0), num0: (o) => numOf(o, 'k', 9), bool: (o) => boolOf(o, 'k', true), fun: (o) => funOf(o, 'k'), list: (o) => strListOf(o, 'k') }
            for (const [kind, read] of Object.entries(readers)) {
                for (const v of KINDS[kind][0]) assert.throws(() => read(rd({ k: v })), INVALID('opt.k', KINDS[kind][1]), `${kind} ${show(v)}`)
            }
            // 讀取即拋錯者亦為給了而無效
            const hostile = Object.defineProperty({}, 'k', {
                enumerable: true,
                get() {
                    throw new Error('x')
                }
            })
            assert.throws(() => countOf(rd(hostile), 'k', 9), INVALID('opt.k', COUNT1))
        })

        it('strListOf:未給 undefined、空陣列照回、回新陣列;元素須為非空字串(訊息帶索引)', () => {
            const src = ['a', 'b']
            const got = strListOf(rd({ ids: src }), 'ids')
            assert.deepEqual(got, src)
            assert.notEqual(got, src)
            assert.deepEqual([strListOf(rd({}), 'ids'), strListOf(rd({ ids: null }), 'ids'), strListOf(rd({ ids: [] }), 'ids')], [undefined, undefined, []])
            assert.throws(() => strListOf(strictReader('f', { ids: ['a', 5] }, 'cfg'), 'ids', 'cfg'), INVALID('cfg.ids[1]', 'a non-empty string'))
            assert.throws(() => strListOf(rd({ ids: [''] }), 'ids'), INVALID('opt.ids[0]', 'a non-empty string'))
        })

        it('namesOf／oneOfEach:陣列或逗號分隔字串,各項去頭尾空白;空陣列照回;空字串與只有逗號、空白項、不在可用值內者拋錯', () => {
            assert.deepEqual([namesOf(rd({ k: 'a, b,' }), 'k'), namesOf(rd({ k: [' a '] }), 'k'), namesOf(rd({ k: [] }), 'k'), namesOf(rd({}), 'k')], [['a', 'b'], ['a'], [], undefined])
            for (const v of ['', ' ', ',', 5, true, {}]) assert.throws(() => namesOf(rd({ k: v }), 'k'), INVALID('opt.k', 'an array or a comma-separated string'), show(v))
            assert.throws(() => namesOf(rd({ k: ['a', ' '] }), 'k'), INVALID('opt.k[1]', 'a non-blank string'))
            assert.deepEqual([oneOfEach(['a'], ['a', 'b'], 'opt.k'), oneOfEach(undefined, ['a'], 'opt.k'), oneOfEach([], ['a'], 'opt.k')], [['a'], undefined, []])
            assert.throws(() => oneOfEach(['a', 'x'], ['a', 'b'], 'opt.k'), INVALID('opt.k[1]', 'one of \'a\', \'b\''))
        })

        it('strictReader／settingsReader／ledgerFileOf:opt 未給照常、給了而非一般物件即拋;keys 給了者含其他鍵即拋(值為 undefined 者亦算)', () => {
            for (const v of [undefined, null, {}, Object.create(null)]) assert.equal(countOf(strictReader('f', v), 'k', 7), 7)
            for (const v of BAD_OPT) assert.throws(() => strictReader('f', v), INVALID('opt', 'a readable object'), show(v))
            assert.throws(() => strictReader('f', { limits: undefined }, 'opt', ['limit', 'ids']), /^Error: f 之 opt 含不認得之鍵：limits（可用：limit、ids）$/)
            assert.equal(countOf(settingsReader('f', undefined, 'capture.x'), 'perRun', 3), 3, '設定未給')
            assert.throws(() => countOf(settingsReader('f', { capture: { x: { perRun: 'abc' } } }, 'capture.x'), 'perRun', 3), INVALID('settings.capture.x.perRun', COUNT1))
            assert.throws(() => settingsReader('f', { capture: { x: 5 } }, 'capture.x'), INVALID('settings.capture.x', 'a readable object'))
            assert.deepEqual([ledgerFileOf(rd({})), ledgerFileOf(rd({ ledgerFile: 'a.jsonl' }))], ['', 'a.jsonl'])
            for (const v of KINDS.path[0]) assert.throws(() => ledgerFileOf(rd({ ledgerFile: v })), INVALID('opt.ledgerFile', 'a non-empty string'), show(v))
            assert.throws(() => ledgerFileOf(rd({ ledgerFile: '  ' })), INVALID('opt.ledgerFile', 'a non-blank string'))
        })
    })

    // ══════════════════════════ 維運入口:R1、R3、R5 之全表 ══════════════════════════
    // 每列:入口、以 (stores, opt) 呼叫、其可用鍵與種類(種類＝KINDS 之鍵;陣列＝[無效值, 種類之說明])。
    // 鍵表另與「不認得之鍵」之訊息所列者比對,新增選項而未列於此即轉紅。
    const REFETCH_DEPS = (stores) => ({ stores, dirs: { state: `${root}/none` }, clock: { iso8: () => AT }, settings: { capture: {} }, refetch: noNet() })
    let netCalls = []
    const noNet = () => Object.fromEntries(['arxiv', 'openalexDoi', 'openalexTitle', 'article'].map((k) => [k, async () => {
        netCalls.push(k)
        return k === 'openalexTitle' ? [] : k === 'article' ? { ok: false, reason: 'timeout', message: '' } : new Map()
    }]))
    const TIME_TEXT = 'a time string with timezone: YYYY-MM-DDTHH:mm:ss[.sss] followed by Z or ±hh:mm'
    const AT_BAD = [[5, true, {}, ['x']], 'a non-empty string']
    const AT12_BAD = [[5, true, {}, ['x'], '2026-10-06', '2026-10-06T00:00:00'], TIME_TEXT] // 處置時刻另為待判期限之起點
    const LEDGER_ROWS10 = [{ at: AT, object: 'doc', id: 'd2', stds: ['CS10'], before: { status: 'noted' }, after: { status: 'noted' } }]
    const PLAN10 = { groups: [{ id: 'g', keeper: 'd1', others: [{ doc: 'd2' }] }] }
    const PLAN12 = { items: [{ object: 'area', id: 'a1', field: 'label', before: '机器学习', after: '機器學習' }] }
    const NAMES_BAD = [['', ',', 5, true, {}], 'an array or a comma-separated string']
    const ENTRIES = [
        ['planCs10Fix', (st, opt) => planCs10Fix(st, opt), { ids: 'list', limit: 'count1', material: 'bool' }],
        ['applyCs10Fix', (st, opt) => applyCs10Fix(st, PLAN10, opt), { at: AT_BAD, ledgerFile: 'path' }],
        ['rollbackCs10Fix', (st, opt) => rollbackCs10Fix(st, LEDGER_ROWS10, opt), { at: AT_BAD, ledgerFile: 'path', acceptCurrent: 'bool' }],
        ['planCs12Fix', (st, opt) => planCs12Fix(st, opt), { ids: 'list', limit: 'count1', locale: null }],
        ['applyCs12Fix', (st, opt) => applyCs12Fix(st, PLAN12, opt), { at: AT12_BAD, ledgerFile: 'path', locale: null }],
        ['rollbackCs12Fix', (st, opt) => rollbackCs12Fix(st, [], opt), { at: AT_BAD, ledgerFile: 'path', acceptCurrent: 'bool' }],
        ['auditCaptureStandards', (st, opt) => auditCaptureStandards({ stores: st }, opt), { material: 'bool', only: 'list', maxIds: 'count0', clueTypes: 'list' }],
        ['refetchSources', (st, opt) => refetchSources(REFETCH_DEPS(st), opt), { apply: 'bool', limit: 'count1', ids: 'list', methods: 'list', retry: [['ALL', 'true', 1, 0, [], {}], 'a boolean or \'all\''] }],
        ['reviveDeadDocs', (st, opt) => reviveDeadDocs(st, opt && typeof opt === 'object' && !Array.isArray(opt) && !(opt instanceof Map) ? { match: () => true, nowIso: AT, ...opt } : opt), { match: null, nowIso: null, dryRun: 'bool', fetchTries: 'count0', limit: 'count1', capture: [['x', 5, []], 'an object'], patchOf: null }, 'cfg', /^Error: (reviveDeadDocs 需要 match\(doc\) 函數|invalid cfg: must be a readable object)$/],
        ['rejectListOf', (st, opt) => rejectListOf(st, opt), { objects: NAMES_BAD, status: NAMES_BAD, class: NAMES_BAD, host: [['', 5, '*.', {}], 'a host name'], since: null, limit: 'count1', nowMs: 'num0', capture: [['x', 5, []], 'an object'], ledgerFile: 'path' }],
    ]

    describe('維運入口:給了而無效即拋,先於任何讀寫與抓取(R1、R3、R5)', () => {

        for (const [name, call, keys, optName = 'opt', optErr = INVALID(optName, 'a readable object')] of ENTRIES) {
            it(`${name}：${Object.keys(keys).join('、')}`, async () => {
                const { stores, calls } = spyStores(ROWS())
                netCalls = []
                for (const [key, kind] of Object.entries(keys)) {
                    if (!kind) continue
                    for (const [bads, text] of kind === 'path' ? [KINDS.path, KINDS.pathBlank] : [Array.isArray(kind) ? kind : KINDS[kind]]) {
                        for (const v of bads) await assert.rejects(async () => call(stores, { [key]: v }), INVALID(`${optName}.${key}`, text), `${key}: ${show(v)}`)
                    }
                }
                // R3(reviveDeadDocs 之 cfg 必填:先以缺 match 拋出)
                for (const v of BAD_OPT) await assert.rejects(async () => call(stores, v), optErr, show(v))
                // R5:鍵名打錯者,訊息所列之可用鍵即本表之全部鍵
                for (const v of [1, undefined]) {
                    await assert.rejects(async () => call(stores, { limitt: v }), new RegExp(`${name} 之 ${optName} 含不認得之鍵：limitt（可用：${Object.keys(keys).join('、')}）$`), `值 ${v}`)
                }
                assert.deepEqual([calls, netCalls, fs.existsSync(`${root}/none`)], [[], [], false], '拋錯前未讀寫任何集合、未抓取、未建目錄')
            })
        }

        it('對照:同一組集合給有效選項者確會讀寫(上列「未讀寫」非因入口本就不讀)', async () => {
            for (const [name, call] of ENTRIES) {
                const { stores, calls } = spyStores(ROWS())
                await call(stores, {})
                if (name !== 'rollbackCs12Fix') assert.ok(calls.length > 0, name) // 該列之帳列為空,有效選項亦不讀
            }
        })

        it('時刻類:rejectListOf 之 since、readCs10Ledger／readCs12Ledger 之 since 與 at、allowBad;讀帳前即拋(帳檔不存在亦拋)', async () => {
            const { stores, calls } = spyStores(ROWS())
            for (const v of ['garbage', '2026-10-06', '2026-10-06T00:00:00', 5]) {
                await assert.rejects(() => rejectListOf(stores, { since: v }), INVALID('opt.since', TIME_TEXT), show(v))
            }
            assert.deepEqual(calls, [])
            for (const read of [readCs10Ledger, readCs12Ledger]) {
                for (const v of BAD_BOOL) assert.throws(() => read(`${root}/no.jsonl`, { allowBad: v }), INVALID('opt.allowBad', 'a boolean'), show(v))
                for (const v of [5, true, {}]) assert.throws(() => read(`${root}/no.jsonl`, { since: v }), /^Error: invalid opt\.since: must be /, show(v))
                assert.throws(() => read(`${root}/no.jsonl`, { sinc: AT }), /之 opt 含不認得之鍵：sinc（可用：since、at、allowBad）/)
                for (const v of BAD_OPT) assert.throws(() => read(`${root}/no.jsonl`, v), INVALID('opt', 'a readable object'), show(v))
                assert.deepEqual(read(`${root}/no.jsonl`), [], '未給照常:帳檔不存在＝無帳')
            }
        })

        it('清單之元素與封閉值域:ids 含非字串、methods 與 objects 含不認得之名稱者拋錯(帶索引)', async () => {
            const { stores, calls } = spyStores(ROWS())
            await assert.rejects(() => planCs10Fix(stores, { ids: ['d1', 5] }), INVALID('opt.ids[1]', 'a non-empty string'))
            await assert.rejects(() => refetchSources(REFETCH_DEPS(stores), { methods: ['arxiv', 'bogus'] }), INVALID('opt.methods[1]', 'one of \'arxiv\', \'openalex-doi\', \'openalex-title\', \'article\''))
            await assert.rejects(() => rejectListOf(stores, { objects: 'docs,bogus' }), INVALID('opt.objects[1]', `one of ${REJECT_OBJECTS.map((x) => `'${x}'`).join(', ')}`))
            assert.deepEqual(calls, [])
        })

        it('createStandardsTally:o 之 only(陣列或 Set)、maxIds(可為 Infinity)、waivedKeyOf、detailOf;不認得之鍵拋錯', () => {
            const REG = [{ id: 'A1', scan: true, title: '甲', kind: 'code', v: 1 }, { id: 'A2', scan: true, title: '乙', kind: 'code', v: 1 }]
            assert.deepEqual([Object.keys(createStandardsTally(REG, { only: new Set(['A2']) }).std), Object.keys(createStandardsTally(REG, { only: new Set() }).std), Object.keys(createStandardsTally(REG, { maxIds: Infinity }).std)], [['A2'], [], ['A1', 'A2']])
            for (const v of BAD_OPT) assert.throws(() => createStandardsTally(REG, v), INVALID('o', 'a readable object'), show(v))
            for (const v of ['A1', 5, true, {}]) assert.throws(() => createStandardsTally(REG, { only: v }), INVALID('o.only', 'an array'), show(v))
            for (const v of BAD_COUNT0.filter((x) => x !== Infinity)) assert.throws(() => createStandardsTally(REG, { maxIds: v }), INVALID('o.maxIds', COUNT0), show(v))
            for (const k of ['waivedKeyOf', 'detailOf']) for (const v of BAD_FUN) assert.throws(() => createStandardsTally(REG, { [k]: v }), INVALID(`o.${k}`, 'a function'), `${k} ${show(v)}`)
            assert.throws(() => createStandardsTally(REG, { maxId: 1 }), /createStandardsTally 之 o 含不認得之鍵：maxId（可用：module、only、holds、maxIds、waivedKeyOf、detailOf）/)
        })
    })

    describe('空陣列＝一項都不選(R4)、未給＝全部、數字字串照收(R2)', () => {

        it('planCs10Fix／planCs12Fix:ids 為空陣列 → 空計畫而不讀集合;limit 收數字字串', async () => {
            for (const [plan, field] of [[planCs10Fix, 'groups'], [planCs12Fix, 'items']]) {
                const { stores, calls } = spyStores(ROWS())
                const none = await plan(stores, { ids: [] })
                assert.deepEqual([none[field], calls], [[], []], field)
                assert.deepEqual(Object.keys(none).sort(), Object.keys(await plan(stores, {})).sort(), '形狀同一般之計畫')
            }
            const { stores } = spyStores({ docs: ['a', 'b', 'c', 'd'].map((id, i) => ({ id, status: 'noted', url: `https://arxiv.org/abs/2401.0000${Math.floor(i / 2)}`, notedAt: '2026-09-01', paraKeys: [] })) })
            assert.deepEqual([(await planCs10Fix(stores, { limit: '1' })).groups.length, (await planCs10Fix(stores)).groups.length], [1, 2])
        })

        it('選取為空陣列而他鍵無效者仍拋(不因無事可做而略過檢核)', async () => {
            const { stores, calls } = spyStores(ROWS())
            for (const [name, call, none, bad, re] of [
                ['planCs10Fix', planCs10Fix, { ids: [] }, { material: 'false' }, INVALID('opt.material', 'a boolean')],
                ['planCs12Fix', planCs12Fix, { ids: [] }, { limit: 0 }, INVALID('opt.limit', COUNT1)],
                ['auditCaptureStandards', (st, o) => auditCaptureStandards({ stores: st }, o), { only: [] }, { material: 'false' }, INVALID('opt.material', 'a boolean')],
                ['refetchSources', (st, o) => refetchSources(REFETCH_DEPS(st), o), { ids: [] }, { apply: 'true' }, INVALID('opt.apply', 'a boolean')],
                ['rejectListOf', rejectListOf, { objects: [] }, { limit: 0 }, INVALID('opt.limit', COUNT1)],
            ]) await assert.rejects(async () => call(stores, { ...none, ...bad }), re, name)
            assert.deepEqual(calls, [])
        })

        it('auditCaptureStandards:only 為空陣列 → 不讀集合、標準清單為空;clueTypes 為空陣列 → 沒有任何允許之型別', async () => {
            const { stores, calls } = spyStores(ROWS())
            const rep = await auditCaptureStandards({ stores }, { only: [] })
            assert.deepEqual([rep.standards, calls], [{}, []])
            const all = await auditCaptureStandards({ stores }, { only: ['CS9'], clueTypes: [] })
            assert.equal(all.standards.CS9.violation, 2, '兩條線索之型別一律不在清單內')
            assert.equal((await auditCaptureStandards({ stores }, { only: ['CS9'] })).standards.CS9.violation, 0, '未給用預設之型別清單')
        })

        it('refetchSources:ids 或 methods 為空陣列 → 不讀集合與帳、不抓、不寫(apply 亦同)', async () => {
            for (const opt of [{ ids: [] }, { methods: [] }]) {
                const { stores, calls } = spyStores(ROWS())
                netCalls = []
                const r = await refetchSources(REFETCH_DEPS(stores), { ...opt, apply: true })
                assert.deepEqual([r.candidates, r.finishing, r.byMethod, r.processed, r.outcomes, r.sample, calls, netCalls, fs.existsSync(`${root}/none`)], [0, 0, {}, 0, {}, [], [], [], false])
            }
        })

        it('refetchSources:settings.capture.articles.maxTextChars 給了而無效 → 拋,先於讀集合與抓取', async () => {
            const { stores, calls } = spyStores(ROWS())
            netCalls = []
            for (const v of BAD_COUNT) await assert.rejects(() => refetchSources({ ...REFETCH_DEPS(stores), settings: { capture: { articles: { maxTextChars: v } } } }, { apply: true }), INVALID('settings.capture.articles.maxTextChars', COUNT1), show(v))
            assert.deepEqual([calls, netCalls], [[], []])
        })

        it('rejectListOf:capture 之 browser 節與其 perRun 給了而無效即拋,先於讀集合(當成未給即以佇列停用分法計待辦)', async () => {
            const { stores, calls } = spyStores(ROWS())
            for (const v of [-1, 1.5, 'x', NaN]) await assert.rejects(() => rejectListOf(stores, { capture: { browser: { perRun: v } } }), INVALID('opt.capture.browser.perRun', COUNT0), show(v))
            for (const v of ['x', 5, []]) await assert.rejects(() => rejectListOf(stores, { capture: { browser: v } }), INVALID('opt.capture.browser', 'a readable object'), show(v))
            assert.deepEqual(calls, [])
            for (const capture of [{}, { browser: {} }, { browser: { perRun: 0 } }, { browser: { perRun: '3' } }]) assert.ok((await rejectListOf(stores, { capture })).pending.docs, JSON.stringify(capture))
        })

        it('rejectListOf:objects、status、class 為空陣列 → 一列都不列', async () => {
            const { stores } = spyStores(ROWS())
            assert.ok((await rejectListOf(stores, {})).rows.length > 0)
            for (const k of ['objects', 'status', 'class']) assert.deepEqual((await rejectListOf(stores, { [k]: [] })).rows, [], k)
        })

        it('deadMatcher:cls 為空陣列 → 一篇都不符;其他鍵給了而無效即拋、不認得之鍵拋錯', () => {
            const doc = { status: 'dead', url: 'https://x.example/3', lastError: '404', deadClass: 'http-final' }
            assert.deepEqual([deadMatcher({ cls: ['http-final'] })(doc), deadMatcher({ cls: [] })(doc), deadMatcher({ cls: 'http-final, x' })(doc)], [true, false, true])
            for (const v of BAD_BOOL) assert.throws(() => deadMatcher({ untriedBrowser: v }), INVALID('opt.untriedBrowser', 'a boolean'), show(v))
            for (const v of ['', ',', 5, {}]) assert.throws(() => deadMatcher({ cls: v }), INVALID('opt.cls', 'an array or a comma-separated string'), show(v))
            for (const k of ['host', 'error']) assert.throws(() => deadMatcher({ [k]: 5 }), new RegExp(`^Error: invalid opt\\.${k}: must be `), k)
            for (const v of BAD_OPT) assert.throws(() => deadMatcher(v), INVALID('opt', 'a readable object'), show(v))
            assert.throws(() => deadMatcher({ class: 'x' }), /deadMatcher 之 opt 含不認得之鍵：class（可用：host、error、cls、untriedBrowser）/)
        })
    })

    // ══════════════════════════ 政策層:R1、R3 ══════════════════════════
    describe('政策層函數:給了而無效即拋,先於讀寫(R1、R3)', () => {

        const src = { id: 's1', failCount: 7, emptyCount: 4, origin: 'auto' }
        const clue = { id: 'c1', type: 'keyword', value: 'k' }
        const CTX = () => ({ deps: { stores: {}, settings: { capture: { sources: { itemsPerSource: 5 } } }, clock: { iso8: () => AT } }, log: nullLogger() })
        // 每列:名稱、呼叫(stores, cfg)、鍵與種類、訊息之物件名
        const ROWS_P = [
            ['pickDueSources', (st, o) => pickDueSources(st.sources, o), { limit: 'count0', minIntervalMs: 'num0', filter: 'fun', minJudged: 'count1' }, 'opt'],
            ['isLowYield', (st, o) => isLowYield(src, o), { minJudged: 'count1', lowYieldRate: 'num0' }, 'opt'],
            ['sourceStopReasonOf', (st, o) => sourceStopReasonOf(src, o), { maxConsecFails: 'count0', maxConsecEmpty: 'count0', isAutoSource: 'fun' }, 'cfg'],
            ['recordSourceOutcome', (st, o) => recordSourceOutcome(st.sources, src, { ok: false, error: 'x' }, o), { maxConsecFails: 'count0', isAutoSource: 'fun' }, 'cfg'],
            ['cullZeroYieldSources', (st, o) => cullZeroYieldSources(st.sources, () => null, o), { minJudged: 'count1' }, 'cfg'],
            ['reprobeSources', (st, o) => reprobeSources(st.sources, o), { reprobeDays: 'num0', reprobePerRun: 'count0' }, 'cfg'],
            ['clueRulesOf', (st, o) => clueRulesOf(o), { types: 'list', maxValueLen: 'count1' }, 'cfg'],
            ['saveClues', (st, o) => saveClues(st.frontier, [clue], o), { types: 'list', maxValueLen: 'count1' }, 'cfg'],
            ['pickClues', (st, o) => pickClues(st.frontier, 1, o), { nowMs: 'num0' }, 'opt'],
            ['deferClue', (st, o) => deferClue(st.frontier, clue, o), { backoffHours: 'num0' }, 'cfg'],
            ['reprobeFailedClues', (st, o) => reprobeFailedClues(st.frontier, o), { reprobeDays: 'num0', perRun: 'count0', nowMs: 'num0' }, 'cfg'],
            ['enforceFrontierCap', (st, o) => enforceFrontierCap(st.frontier, o), { maxPending: 'count0' }, 'cfg'],
            ['settleClue', (st, o) => settleClue(st.frontier, clue, { ok: false }, o), { maxTries: 'count1', backoffHours: 'num0' }, 'cfg'],
            ['slimTerminalDocs', (st, o) => slimTerminalDocs(st.docs, o && Object.getPrototypeOf(o) === Object.prototype && !Array.isArray(o) ? { terminalStatuses: ['noted'], ...o } : o), { textFields: 'list', archiveStatuses: 'list' }, 'cfg'],
            ['docQueuesOf', (st, o) => docQueuesOf(DOCS(), o), { browserOn: 'bool', nowMs: 'num0' }, 'opt'],
            ['docQueueStatsOf', (st, o) => docQueueStatsOf(DOCS(), o), { browserOn: 'bool', nowMs: 'num0' }, 'opt'],
            ['pickAreaCandidates', (st, o) => pickAreaCandidates({}, o), { nowMs: 'num0', windowDays: 'count1', minSupport: 'count1', minClueDocs: 'count1', limit: 'count1' }, 'cfg'],
            ['reprobeAutoAreas', (st, o) => reprobeAutoAreas([], o), { reprobePerRun: 'count0', reprobeDays: 'num0', nowMs: 'num0' }, 'cfg'],
            ['normalizeFeedItems', (st, o) => normalizeFeedItems([], { ctx: CTX(), ...o }), { itemsPerSource: 'count0' }, 'o', false],
            ['filterFeedItems', (st, o) => filterFeedItems([{ url: 'https://x.example/9' }], { ctx: CTX(), ...o }), { filter: 'fun' }, 'o', false],
            ['admitFeedItems', (st, o) => admitFeedItems([{ url: 'https://x.example/9' }], { ctx: CTX(), ...o }), { toRecord: 'fun' }, 'o', false],
        ]
        for (const [name, call, keys, optName, checkOpt = true] of ROWS_P) {
            it(`${name}：${Object.keys(keys).join('、')}`, async () => {
                const { stores, calls } = spyStores(ROWS())
                for (const [key, kind] of Object.entries(keys)) {
                    const [bads, text] = KINDS[kind]
                    for (const v of bads) await assert.rejects(async () => call(stores, { [key]: v }), INVALID(`${optName}.${key}`, text), `${key}: ${show(v)}`)
                }
                if (checkOpt) for (const v of BAD_OPT) await assert.rejects(async () => call(stores, v), INVALID(optName, 'a readable object'), show(v))
                assert.deepEqual(calls, [], '拋錯前未讀寫任何集合')
            })
        }

        it('pickClues 之 limit(位置參數)同一判準', async () => {
            const { stores, calls } = spyStores(ROWS())
            for (const v of BAD_COUNT0) await assert.rejects(() => pickClues(stores.frontier, v), INVALID('limit', COUNT0), show(v))
            assert.deepEqual(calls, [])
            assert.equal((await pickClues(stores.frontier, '1')).length, 1)
        })

        it('slimTerminalDocs:terminalStatuses 之元素、archive 無效即拋,先於讀集合', async () => {
            const { stores, calls } = spyStores(ROWS())
            for (const v of [[1], ['noted', ''], [null]]) await assert.rejects(() => slimTerminalDocs(stores.docs, { terminalStatuses: v }), /^Error: invalid cfg\.terminalStatuses\[\d\]: must be a non-empty string$/, show(v))
            for (const v of ['x', 5, true, []]) await assert.rejects(() => slimTerminalDocs(stores.docs, { terminalStatuses: ['noted'], archive: v }), INVALID('cfg.archive', 'a collection object'), show(v))
            assert.deepEqual(calls, [])
        })

        it('清單之空陣列＝一項都不選:slimTerminalDocs 之 terminalStatuses／textFields、clueRulesOf 之 types', async () => {
            const docs = memStore([{ id: '1', status: 'noted', text: 'AAAA', feedText: 'BB' }])
            for (const cfg of [{ terminalStatuses: [] }, { terminalStatuses: ['noted'], textFields: [] }]) {
                await slimTerminalDocs(docs, cfg)
                assert.equal((await docs.get('1')).text, 'AAAA', JSON.stringify(cfg))
            }
            assert.deepEqual(clueRulesOf({ types: [] }).types, [])
        })
    })

    // ══════════════════════════ 讀取即拋錯之值(R8) ══════════════════════════
    describe('讀取即拋錯之值一律拒絕,不當成未給(R8)', () => {

        /** base 之各鍵照帶,另有一鍵讀取即拋錯 */
        const trap = (key, base = {}) => Object.defineProperty({ ...base }, key, {
            enumerable: true,
            configurable: true,
            get() {
                throw new Error('讀取之原錯')
            },
        })
        const REG = [{ id: 'A1', scan: true, title: '甲', kind: 'code', v: 1 }]
        const REVIVE = { match: () => true, nowIso: AT }
        // 每列:名稱、呼叫(集合組, opt)、訊息之物件名、鍵、同時須給之鍵
        const TRAPS = [
            ['planCs10Fix', (st, o) => planCs10Fix(st, o), 'opt', ['ids', 'limit', 'material']],
            ['applyCs10Fix', (st, o) => applyCs10Fix(st, PLAN10, o), 'opt', ['at', 'ledgerFile']],
            ['rollbackCs10Fix', (st, o) => rollbackCs10Fix(st, LEDGER_ROWS10, o), 'opt', ['at', 'ledgerFile', 'acceptCurrent']],
            ['planCs12Fix', (st, o) => planCs12Fix(st, o), 'opt', ['ids', 'limit', 'locale']],
            ['applyCs12Fix', (st, o) => applyCs12Fix(st, PLAN12, o), 'opt', ['at', 'ledgerFile', 'locale']],
            ['rollbackCs12Fix', (st, o) => rollbackCs12Fix(st, [], o), 'opt', ['at', 'ledgerFile', 'acceptCurrent']],
            ['auditCaptureStandards', (st, o) => auditCaptureStandards({ stores: st }, o), 'opt', ['material', 'only', 'maxIds', 'clueTypes']],
            ['refetchSources', (st, o) => refetchSources(REFETCH_DEPS(st), o), 'opt', ['apply', 'limit', 'ids', 'methods', 'retry']],
            ['reviveDeadDocs', (st, o) => reviveDeadDocs(st, o), 'cfg', ['match', 'nowIso', 'dryRun', 'fetchTries', 'limit', 'capture', 'patchOf'], REVIVE],
            ['reviveDeadDocs capture', (st, o) => reviveDeadDocs(st, { ...REVIVE, capture: o }), 'cfg.capture', ['browser', 'articles']],
            ['deadMatcher', (st, o) => deadMatcher(o), 'opt', ['host', 'error', 'cls', 'untriedBrowser']],
            ['rejectListOf', (st, o) => rejectListOf(st, o), 'opt', ['objects', 'status', 'class', 'host', 'since', 'limit', 'nowMs', 'capture', 'ledgerFile']],
            ['rejectListOf capture', (st, o) => rejectListOf(st, { capture: o }), 'opt.capture', ['browser']],
            ['createStandardsTally', (st, o) => createStandardsTally(REG, o), 'o', ['module', 'only', 'holds', 'maxIds', 'waivedKeyOf', 'detailOf']],
            ['readCs10Ledger', (st, o) => readCs10Ledger(`${root}/no.jsonl`, o), 'opt', ['since', 'at', 'allowBad']],
            ['readCs12Ledger', (st, o) => readCs12Ledger(`${root}/no.jsonl`, o), 'opt', ['since', 'at', 'allowBad']],
            ['parseStockLedger', (st, o) => parseStockLedger(`${root}/no.jsonl`, o), 'opt', ['keep', 'since', 'at']],
            ['stockLedgerRowsOf', (st, o) => stockLedgerRowsOf(`${root}/no.jsonl`, o), 'opt', ['keep', 'since', 'at', 'allowBad']],
            ['slimTerminalDocs', (st, o) => slimTerminalDocs(st.docs, o), 'cfg', ['textFields', 'archive', 'archiveStatuses'], { terminalStatuses: ['noted'] }],
            ['slimTerminalDocs 狀態', (st, o) => slimTerminalDocs(st.docs, o), 'cfg', ['terminalStatuses']],
            ['clueRulesOf', (st, o) => clueRulesOf(o), 'cfg', ['types', 'maxValueLen', 'groundText']],
            ['saveClues', (st, o) => saveClues(st.frontier, [{ type: 'keyword', value: 'k' }], o), 'cfg', ['types', 'maxValueLen', 'groundText']],
            ['docQueuesOf', (st, o) => docQueuesOf(DOCS(), o), 'opt', ['nowMs', 'browserOn']],
            ['docQueueStatsOf', (st, o) => docQueueStatsOf(DOCS(), o), 'opt', ['nowMs', 'browserOn']],
            ['pickDueSources', (st, o) => pickDueSources(st.sources, o), 'opt', ['limit', 'minIntervalMs', 'filter', 'minJudged']],
            ['cullZeroYieldSources', (st, o) => cullZeroYieldSources(st.sources, () => null, o), 'cfg', ['minJudged']],
            ['reprobeSources', (st, o) => reprobeSources(st.sources, o), 'cfg', ['reprobeDays', 'reprobePerRun']],
            ['reprobeFailedClues', (st, o) => reprobeFailedClues(st.frontier, o), 'cfg', ['reprobeDays', 'perRun', 'nowMs']],
            ['enforceFrontierCap', (st, o) => enforceFrontierCap(st.frontier, o), 'cfg', ['maxPending']],
            ['pickAreaCandidates', (st, o) => pickAreaCandidates({}, o), 'cfg', ['nowMs', 'windowDays', 'minSupport', 'minClueDocs', 'limit']],
            ['sweepOrphanBrowsers', (st, o) => sweepOrphanBrowsers(o), 'opt', ['dryRun', 'targets', 'killTree'], { listProcesses: () => assert.fail('不得列行程') }],
        ]
        for (const [name, call, optName, keys, base] of TRAPS) {
            it(`${name}：${keys.join('、')}`, async () => {
                const { stores, calls } = spyStores(ROWS())
                netCalls = []
                for (const key of keys) {
                    await assert.rejects(async () => call(stores, trap(key, base)), new RegExp(`^Error: invalid ${esc(optName)}\\.${key}: must be (?!.*讀取之原錯)`), key)
                }
                assert.deepEqual([calls, netCalls], [[], []], '拋錯前未讀寫任何集合、未抓取')
            })
        }

        it('清單鍵讀取即拋錯者之訊息為「無法讀取」,不說成型別不合', () => {
            assert.throws(() => deadMatcher(trap('cls')), INVALID('opt.cls', 'a readable value'))
            assert.throws(() => strListOf(strictReader('f', trap('ids')), 'ids'), INVALID('opt.ids', 'a readable value'))
        })

        it('同步與給了而型別不合:createStandardsTally 之 holds(豁免不得靜默消失)、clueRulesOf 之 groundText(接地檢核不得靜默停用)', () => {
            for (const v of [{}, 'x', 5, true, new Map()]) assert.throws(() => createStandardsTally(REG, { holds: v }), INVALID('o.holds', 'an array'), show(v))
            for (const v of [['a'], 5, true, {}]) assert.throws(() => clueRulesOf({ groundText: v }), INVALID('cfg.groundText', 'a string'), show(v))
            // 對照:未給者照常;空字串為有效值(沒有任何材料,site 線索一律不接地)
            assert.deepEqual([clueRulesOf({}).siteGrounded('https://x.example'), clueRulesOf({ groundText: '' }).siteGrounded('https://x.example')], [true, false])
            assert.deepEqual(Object.keys(createStandardsTally(REG, { holds: null, module: 'm' }).std), ['A1'])
        })
    })

    // ══════════════════════════ 對外動作之替身(R9) ══════════════════════════
    describe('對外動作之替身給了而無效即拋,不改用真實之對外動作(R9)', () => {

        it('createNetGuard 之 probe、createDefaultFetchers 之 fetchWebByCurl、buildAiAdapter 之 createAdapter:建構時即拋', () => {
            for (const v of BAD_FUN) {
                assert.throws(() => createNetGuard({ urls: ['http://127.0.0.1:9/'], probe: v }), INVALID('opt.probe', 'a function'), show(v))
                assert.throws(() => createDefaultFetchers({ fetchWebByCurl: v }), INVALID('opt.fetchWebByCurl', 'a function'), show(v))
                assert.throws(() => buildAiAdapter({ ai: { extraProviders: [] }, workspace: `${root}/ai`, createAdapter: v }), INVALID('p.createAdapter', 'a function'), show(v))
            }
        })

        it('refetchSources 之 deps.refetch、deps.fetchWebByCurl:先於讀集合與帳', async () => {
            const { stores, calls } = spyStores({ ...ROWS(), docs: [] })
            const deps = (o) => ({ stores, dirs: { state: `${root}/none` }, clock: { iso8: () => AT }, settings: { capture: {} }, ...o })
            for (const v of ['x', 5, true, [], () => {}]) await assert.rejects(() => refetchSources(deps({ refetch: v })), INVALID('deps.refetch', 'an object'), show(v))
            for (const v of BAD_FUN) await assert.rejects(() => refetchSources(deps({ fetchWebByCurl: v })), INVALID('deps.fetchWebByCurl', 'a function'), show(v))
            assert.deepEqual(calls, [])
        })

        it('fetchArticle 之 _fetchers:不抓取', async () => {
            for (const v of ['x', 5, true, [], () => {}]) await assert.rejects(() => fetchArticle('http://127.0.0.1:9/', { _fetchers: v }), INVALID('options._fetchers', 'an object'), show(v))
        })

        it('對照:替身未給者用內建,有效者照用', async () => {
            let n = 0
            const g = createNetGuard({
                urls: ['http://127.0.0.1:9/'],
                probe: async () => {
                    n++
                    return { reachable: true, httpCode: 200 }
                }
            })
            assert.deepEqual([(await g.check()).up, n], [true, 1])
            for (const o of [{}, { probe: null }, undefined, null, 'x']) assert.equal(typeof createNetGuard(o).check, 'function', show(o ?? null))
            assert.equal(createDefaultFetchers({ fetchWebByCurl: null }).length, 5)
        })
    })

    // ══════════════════════════ 領域品質門檻:給錯者取預設 ══════════════════════════
    describe('areaQualityIssue:門檻給了而無效者維持取預設(判定不中斷;與 isLowYield 之直接呼叫不同)', () => {

        const LOW = { judged: 10, yielded: 0 }

        it('lowYieldRate 之預設 0(不判低產出)、minJudged 之預設 6、minFreshRate 之預設 0.2', () => {
            for (const v of ['abc', -1, NaN, '', {}, [], true]) {
                assert.equal(areaQualityIssue(LOW, { lowYieldRate: v, minJudged: 6 }), '', `lowYieldRate ${show(v)}`)
                const by = (judged) => areaQualityIssue({ judged, yielded: 0 }, { lowYieldRate: 0.3, minJudged: v })
                assert.deepEqual([by(5), by(6)], ['', '低產出（已判定 6、產出 0）'], `minJudged ${show(v)}`)
                const fresh = (x) => areaQualityIssue({ judged: 1, yielded: 1, freshHist: [x, x, x, x, x] }, { minFreshRate: v })
                assert.deepEqual([fresh(0.19), fresh(0.2)], ['冗餘（近 5 次新件率均值 0.19）', ''], `minFreshRate ${show(v)}`)
            }
            for (const v of [0, 1.5]) assert.equal(areaQualityIssue({ judged: 5, yielded: 0 }, { lowYieldRate: 0.3, minJudged: v }), '', `minJudged ${v}`)
        })

        it('cfg 非物件、為 null 者亦取預設;reviewAutoAreas 照跑其餘領域', () => {
            for (const v of [undefined, null, 'x', 5, []]) assert.equal(areaQualityIssue(LOW, v), '', show(v ?? null))
            const areas = [{ id: 'a1', origin: 'auto', status: 'active' }]
            assert.deepEqual(reviewAutoAreas(areas, new Map([['a1', LOW]]), { lowYieldRate: 'abc', minJudged: 'abc' }), [])
            assert.deepEqual(reviewAutoAreas(areas, new Map([['a1', LOW]]), { lowYieldRate: 0.3, minJudged: 'abc' }), [{ id: 'a1', reason: '低產出（已判定 10、產出 0）' }])
        })

        it('對照:有效值(含數字字串之個數)照用', () => {
            assert.equal(areaQualityIssue({ judged: 3, yielded: 0 }, { lowYieldRate: 0.3, minJudged: '3' }), '低產出（已判定 3、產出 0）')
            assert.equal(areaQualityIssue({ judged: 1, yielded: 1, freshHist: [0.3, 0.3, 0.3, 0.3, 0.3] }, { minFreshRate: 0.5 }), '冗餘（近 5 次新件率均值 0.30）')
        })
    })

    // ══════════════════════════ 孤兒瀏覽器、瀏覽器子行程 ══════════════════════════
    describe('孤兒瀏覽器清理與瀏覽器子行程(R1、R3、R5)', () => {

        it('sweepOrphanBrowsers:任一鍵無效即拋,先於列行程與殺除(dryRun 給 \'true\' 不得當成未給而真的殺)', async () => {
            const seen = []
            const base = {
                listProcesses: () => {
                    seen.push('list')
                    return []
                },
                killTree: () => seen.push('kill'),
            }
            const keys = { listProcesses: 'fun', killTree: 'fun', targets: 'list', dryRun: 'bool', filter: 'fun', tmpDir: 'path', removeDir: 'fun' }
            for (const [key, kind] of Object.entries(keys)) {
                for (const v of KINDS[kind][0]) await assert.rejects(() => sweepOrphanBrowsers({ ...base, [key]: v }), INVALID(`opt.${key}`, KINDS[kind][1]), `${key}: ${show(v)}`)
            }
            await assert.rejects(() => sweepOrphanBrowsers({ ...base, dryrun: true }), new RegExp(`含不認得之鍵：dryrun（可用：${Object.keys(keys).join('、')}）`))
            for (const v of BAD_OPT) await assert.rejects(() => sweepOrphanBrowsers(v), INVALID('opt', 'a readable object'), show(v))
            assert.deepEqual(seen, [])
            await sweepOrphanBrowsers({ ...base, dryRun: true })
            assert.deepEqual(seen, ['list'], '對照:有效選項確會列行程')
        })

        it('stageHygiene:listProcesses、killTree、targets、enabled 於建構時即驗', () => {
            for (const [key, kind] of Object.entries({ listProcesses: 'fun', killTree: 'fun', targets: 'list', enabled: 'bool' })) {
                for (const v of KINDS[kind][0]) assert.throws(() => stageHygiene({ [key]: v }), INVALID(`opt.${key}`, KINDS[kind][1]), `${key}: ${show(v)}`)
            }
            for (const v of BAD_OPT) assert.throws(() => stageHygiene(v), INVALID('opt', 'a readable object'), show(v))
        })

        it('runBrowserCli／createBrowserFetcher:runCli 給了而非函數即拋(當成未給即啟動真實瀏覽器);未寫任何暫存檔', async () => {
            for (const v of BAD_FUN) {
                await assert.rejects(() => runBrowserCli('http://127.0.0.1:9/1', ['curl'], { capture: {}, tmpDir: `${root}/bw`, runCli: v }), INVALID('opt.runCli', 'a function'), show(v))
                assert.throws(() => createBrowserFetcher({ runCli: v }), INVALID('opt.runCli', 'a function'), show(v))
            }
            for (const v of BAD_OPT) {
                await assert.rejects(() => runBrowserCli('http://127.0.0.1:9/1', [], v), INVALID('opt', 'a readable object'), show(v))
                assert.throws(() => createBrowserFetcher(v), INVALID('opt', 'a readable object'), show(v))
            }
            assert.equal(fs.existsSync(`${root}/bw`), false)
        })
    })

    // ══════════════════════════ 子階段:R6、R7 ══════════════════════════
    describe('子階段與內建之環:建構時即驗(R6、R7)', () => {

        const FACTORIES = [
            ['createCaptureObject', createCaptureObject, { enabled: 'bool' }],
            ['stageAreas', stageAreas, { enabled: 'bool', callAI: 'fun', fetchWebByCurl: 'fun', validate: 'fun', now: 'fun' }],
            ['stageListFetch', stageListFetch, { enabled: 'bool', minSourceIntervalMs: 'num0', gridPerRun: 'count0', sourcesPerRun: 'count0', concurrency: 'count0', collectIds: 'bool', itemsPerSource: 'count0', filter: 'fun', toRecord: 'fun', onAdmitted: 'fun' }],
            ['mwNormalizeItems', mwNormalizeItems, { itemsPerSource: 'count0' }],
            ['mwFilterItems', mwFilterItems, { filter: 'fun' }],
            ['mwAdmitPersist', mwAdmitPersist, { toRecord: 'fun', onAdmitted: 'fun' }],
            ['mwAccountSource', mwAccountSource, { sourcePolicy: [['x', 5, []], 'an object'] }],
            ['stageDetailFetch', stageDetailFetch, { enabled: 'bool', articlesPerRun: 'count0', pick: 'fun', linksPerDoc: 'count0', toLinkedRecord: 'fun', runCli: 'fun', timeoutMsOf: 'fun' }],
            ['mwFetchDetail', mwFetchDetail, { timeoutMsOf: 'fun' }],
            ['mwBrowserRetry', mwBrowserRetry, { runCli: 'fun' }],
            ['mwTranscodeLinks', mwTranscodeLinks, { linksPerDoc: 'count0', toLinkedRecord: 'fun' }],
            ['mwTitleSkip', mwTitleSkip, { patterns: [['x', [1], ['a'], {}], 'an array of RegExp'] }],
            ['stageDocMaintain', stageDocMaintain, { enabled: 'bool', healthRecheckPerRun: 'count0', paraKeysPerRun: 'count0', terminalStatuses: 'list' }],
            ['mwRecheckHealth', mwRecheckHealth, { healthRecheckPerRun: 'count0' }],
            ['mwFillParaKeys', mwFillParaKeys, { paraKeysPerRun: 'count0' }],
            ['mwSlim', mwSlim, { terminalStatuses: 'list' }],
            ['stageExpand', stageExpand, { enabled: 'bool', perRun: 'count0', maxPending: 'count0', maxTries: 'count1', arxivCategories: 'list' }],
            ['mwProbe', mwProbe, { arxivCategories: 'list', ingest: [['x', 5, []], 'an object'] }],
            ['mwSettleClue', mwSettleClue, { maxTries: 'count1' }],
            ['stageSeedSync', stageSeedSync, { enabled: 'bool', seeds: 'list', cullMinJudged: 'count1' }],
            ['mwSyncSeeds', mwSyncSeeds, { seeds: 'list' }],
            ['mwCullSources', mwCullSources, { cullMinJudged: 'count1' }],
        ]
        for (const [name, make, keys] of FACTORIES) {
            it(`${name}：${Object.keys(keys).join('、')}`, () => {
                for (const [key, kind] of Object.entries(keys)) {
                    const [bads, text] = Array.isArray(kind) ? kind : KINDS[kind]
                    for (const v of bads) assert.throws(() => make({ [key]: v }), INVALID(`opt.${key}`, text), `${key}: ${show(v)}`)
                    for (const none of [undefined, null]) assert.doesNotThrow(() => make({ [key]: none }), `${key} 未給`)
                }
                for (const v of BAD_OPT) assert.throws(() => make(v), INVALID('opt', 'a readable object'), show(v))
                for (const none of [undefined, null, {}]) assert.doesNotThrow(() => make(none))
            })
        }

        // 規格:給了 chain 或 stages 時,其餘選項不起作用而仍於建構時檢核(README〈參數檢核〉);chain 須為非空陣列
        const CHAINED = FACTORIES.filter(([name]) => ['stageSeedSync', 'stageListFetch', 'stageDetailFetch', 'stageDocMaintain', 'stageExpand'].includes(name))
        const one = [{ name: 'mine', handle: async (msg, ctx, next) => next(msg) }]
        for (const [name, make, keys] of CHAINED) {
            it(`${name}:給了 chain 時其餘選項照驗;chain 給了而非非空陣列即拋`, () => {
                for (const [key, kind] of Object.entries(keys)) {
                    const [bads, text] = Array.isArray(kind) ? kind : KINDS[kind]
                    for (const v of bads) assert.throws(() => make({ chain: one, [key]: v }), INVALID(`opt.${key}`, text), `${key}: ${show(v)}`)
                }
                assert.throws(() => make({ chain: one, tap: { nope: { before: one[0] } } }), /nope/, 'tap 指向不存在之錨點')
                for (const v of [false, '', 0, [], 'x', {}, true]) assert.throws(() => make({ chain: v }), INVALID('opt.chain', 'a non-empty array'), show(v))
                for (const none of [undefined, null, one]) assert.doesNotThrow(() => make({ chain: none }))
            })
        }

        it('createCaptureObject:給了 stages 時各子階段之 opt 照驗;實際執行者仍為 stages', async () => {
            const ran = []
            const stages = [{
                name: 'mine',
                run: async () => {
                    ran.push('mine')
                    return { ok: true }
                }
            }]
            const bad = {
                hygiene: ['enabled', 'x', 'a boolean'],
                seedSync: ['cullMinJudged', 0, 'a positive integer'],
                listFetch: ['sourcesPerRun', 'abc', 'a non-negative integer'],
                detailFetch: ['pick', 5, 'a function'],
                docMaintain: ['paraKeysPerRun', -1, 'a non-negative integer'],
                expand: ['maxTries', 0, 'a positive integer'],
                areas: ['now', 'x', 'a function'],
            }
            for (const [sub, [key, v, text]] of Object.entries(bad)) assert.throws(() => createCaptureObject({ stages, [sub]: { [key]: v } }), INVALID(`opt.${key}`, text), sub)
            const r = await createCaptureObject({ stages, listFetch: { sourcesPerRun: 1 } }).run({ deps: {}, log: nullLogger() })
            assert.deepEqual([ran, Object.keys(r.detail)], [['mine'], ['mine']])
        })

        it('createCaptureObject:各子階段之 opt 給了而非物件即拋(areas:false 不得當成未給而照跑)', () => {
            for (const key of ['hygiene', 'seedSync', 'listFetch', 'detailFetch', 'docMaintain', 'expand', 'areas']) {
                for (const v of [false, true, 'x', 5, []]) assert.throws(() => createCaptureObject({ [key]: v }), INVALID(`opt.${key}`, 'an object'), `${key}: ${show(v)}`)
                for (const none of [undefined, null, {}]) assert.doesNotThrow(() => createCaptureObject({ [key]: none }), key)
            }
        })

        it('sourcePolicy:各鍵同一判準、不認得之鍵拋錯(stageListFetch 與 mwAccountSource)', () => {
            const keys = { maxConsecFails: 'count0', maxConsecEmpty: 'count0', isAutoSource: 'fun', extraPatchOf: 'fun', lowYieldRate: 'num0', cullMinJudged: 'count1' }
            for (const make of [stageListFetch, mwAccountSource]) {
                for (const [key, kind] of Object.entries(keys)) {
                    for (const v of KINDS[kind][0]) assert.throws(() => make({ sourcePolicy: { [key]: v } }), INVALID(`opt.sourcePolicy.${key}`, KINDS[kind][1]), `${key}: ${show(v)}`)
                }
                assert.throws(() => make({ sourcePolicy: { maxFails: 3 } }), new RegExp(`opt\\.sourcePolicy 含不認得之鍵：maxFails（可用：${Object.keys(keys).join('、')}）`))
                for (const v of ['x', 5, []]) assert.throws(() => make({ sourcePolicy: v }), /^Error: invalid opt\.sourcePolicy: must be /, show(v))
            }
        })

        it('mwProbe／probeSearchEndpoints 之 ingest:filter、toRecord、itemsPerSource 無效即拋(先於任何網路請求)', async () => {
            for (const [key, kind] of Object.entries({ filter: 'fun', toRecord: 'fun', itemsPerSource: 'count0' })) {
                for (const v of KINDS[kind][0]) {
                    assert.throws(() => mwProbe({ ingest: { [key]: v } }), INVALID(`opt.ingest.${key}`, KINDS[kind][1]), `${key}: ${show(v)}`)
                    await assert.rejects(() => probeSearchEndpoints({ type: 'keyword', value: 'k' }, {}, { ingest: { [key]: v } }), INVALID(`opt.ingest.${key}`, KINDS[kind][1]), `${key}: ${show(v)}`)
                }
            }
        })

        it('validateAreaQuery:fetchWebByCurl 給了而非函數即拋,不改用真實抓取', async () => {
            for (const v of BAD_FUN) await assert.rejects(() => validateAreaQuery('ml', { deps: { settings: { capture: {} } } }, { fetchWebByCurl: v }), INVALID('opt.fetchWebByCurl', 'a function'), show(v))
            for (const v of BAD_OPT) await assert.rejects(() => validateAreaQuery('ml', { deps: { settings: { capture: {} } } }, v), INVALID('opt', 'a readable object'), show(v))
        })

        it('未經解析而直接給入之設定:與 opt 同一判準、於開工時驗(先於讀集合);opt 給了者不讀該設定', async () => {
            const iso = { iso8: () => AT }
            const cases = [
                ['stageDetailFetch', (o) => stageDetailFetch(o), { capture: { articles: { perRun: 'abc' } } }, 'settings.capture.articles.perRun', { articlesPerRun: 0 }],
                ['stageExpand', (o) => stageExpand(o), { capture: { expand: { perRun: 1.5, maxPending: 0 } } }, 'settings.capture.expand.perRun', { perRun: 0, maxPending: 0 }],
                ['stageExpand maxPending', (o) => stageExpand(o), { capture: { expand: { perRun: 0, maxPending: -1 } } }, 'settings.capture.expand.maxPending', { perRun: 0, maxPending: 0 }],
                ['stageDetailFetch 連結上限', (o) => stageDetailFetch(o), { capture: { articles: { perRun: 0, aggregatorLinksPerDoc: 'abc' } } }, 'settings.capture.articles.aggregatorLinksPerDoc', null],
                ...Object.entries({ perRun: { sourcesPerRun: 0 }, concurrency: { concurrency: 0 }, itemsPerSource: null, maxConsecFails: null, maxConsecEmpty: null })
                    .map(([key, own]) => [`stageListFetch ${key}`, (o) => stageListFetch(o), { capture: { sources: { perRun: 0, [key]: 'abc' } } }, `settings.capture.sources.${key}`, own]),
            ]
            cases.push(
                ['stageListFetch 領域名額', (o) => stageListFetch(o), { capture: { sources: { perRun: 0 }, areas: { perRun: 'abc' } } }, 'settings.capture.areas.perRun', { gridPerRun: 0 }],
                ['stageListFetch 間隔', (o) => stageListFetch(o), { capture: { sources: { perRun: 0, minIntervalMs: 'abc' } } }, 'settings.capture.sources.minIntervalMs', { minSourceIntervalMs: 0 }, NUM0],
            )
            for (const [name, make, settings, path, own, kind = COUNT0] of cases) {
                const { stores, calls } = spyStores(ROWS())
                const ctx = { deps: { stores, settings, clock: iso, seen: null, registry: { resolve: () => null, label: () => '' } }, log: nullLogger() }
                await assert.rejects(async () => make({}).run(ctx), INVALID(path, kind), name)
                assert.deepEqual(calls, [], `${name}：未讀寫`)
                if (own) await assert.doesNotReject(async () => make(own).run(ctx), `${name}：opt 給了者不讀設定`)
            }
        })

        it('單獨使用之環(未經子階段先驗):設定給了而無效亦拋,先於讀寫', async () => {
            const cases = [
                ['mwTranscodeLinks', mwTranscodeLinks, { articles: { aggregatorLinksPerDoc: 'abc' } }, 'settings.capture.articles.aggregatorLinksPerDoc', { id: 'd4', _titleSkip: true, _fetched: { ok: true, links: [{ url: 'https://x.example/l' }] } }],
                ['mwRecheckHealth', mwRecheckHealth, { standards: { healthRecheckPerRun: 1.5 } }, 'settings.capture.standards.healthRecheckPerRun', {}],
                ['mwFillParaKeys', mwFillParaKeys, { standards: { paraKeysPerRun: -1 } }, 'settings.capture.standards.paraKeysPerRun', {}],
            ]
            assert.throws(() => normalizeFeedItems([], { ctx: { deps: { settings: { capture: { sources: { itemsPerSource: 'abc' } } } } } }), INVALID('settings.capture.sources.itemsPerSource', COUNT0))
            for (const [name, make, capture, path, data] of cases) {
                const { stores, calls } = spyStores(ROWS())
                const ctx = { deps: { stores, settings: { capture }, clock: { iso8: () => AT }, seen: { admit: async () => assert.fail('不得入庫') } }, log: nullLogger() }
                await assert.rejects(() => composeChain([make()])(makeMsg('x', data), ctx), INVALID(path, COUNT0), name)
                assert.deepEqual(calls, [], name)
            }
        })

        it('有效值照用:mwNormalizeItems 之 itemsPerSource 收數字字串、0 為不截斷', async () => {
            const run = async (itemsPerSource) => {
                const msg = makeMsg('source', { name: 'S', url: 'https://s.example', _fetcher: { id: 'rss' }, _raw: [1, 2, 3].map((i) => ({ url: `https://e.example/${i}`, title: `t${i}` })) })
                await composeChain([mwNormalizeItems({ itemsPerSource })])(msg, { deps: { settings: { capture: { sources: { itemsPerSource: 9 } } }, seen: null }, log: nullLogger() })
                return msg.data._items.length
            }
            assert.deepEqual([await run('1'), await run(2), await run(0), await run(null)], [1, 2, 3, 3])
        })
    })
})
