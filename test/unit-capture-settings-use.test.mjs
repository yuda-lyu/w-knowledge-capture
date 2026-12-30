// unit-capture-settings-use.test.mjs — 子階段所用之設定值於開工時一次檢核(core/settingsUse 與 core/captureOptions 之 settingsReader)
// 規則(出自 core/settingsUse 檔頭、各子階段工廠之 JSDoc;規則帳本 GEN-26):
//   U1 該段會用到之設定值給了而無效 → 於任何集合讀寫、抓取、網路探測與 AI 呼叫之前拋(訊息為設定路徑,不含傳入之值);單一維護訊息之段(種子同步、文件維護)
//      亦是整段拋,不得被逐項隔離吞成失敗計數
//   U2 本表即各段會用到之全部鍵:以記錄讀取之設定跑一次真實資料,所讀到之鍵皆在表內
//   U3 opt 已給之鍵不讀設定;以 tap 換掉之環不驗其設定;自組鏈所含之內建環照驗
//   U4 設定路徑上任一節給了而非一般物件 → 拋並指出該節(只驗末節者,上層給錯時整段之上限即退回預設)
//   U5 經 resolveSettings 之設定一律通過(兩處判準不得互相矛盾)
// 執行:自套件根 npx mocha test/unit-capture-settings-use.test.mjs(暫存 test/_tmp/capture-settings-use-<pid>,測完即刪;記憶體集合,只連本機 127.0.0.1 之替身,不開瀏覽器)

import assert from 'node:assert/strict'
import http from 'node:http'
import W from 'w-data-pipeline/src/WDataPipeline.mjs'
import { composeChain, makeMsg, defineMw } from '../src/core/kernel.mjs'
import { memStore } from './tools/memStore.mjs'
import { nullLogger } from './tools/nullLogger.mjs'
import { tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { settingsReader } from '../src/core/captureOptions.mjs'
import { resolveSettings, CAPTURE_SCHEMA, CAPTURE_DEFAULT } from '../src/core/settingsDefault.mjs'
import { createOpenAlexAuth } from '../src/fetchers/openAlexNet.mjs'
import { stageHygiene } from '../src/stages/hygieneStage.mjs'
import { stageSeedSync, mwCullSources } from '../src/stages/seedSyncStage.mjs'
import { stageListFetch, mwFetchList, mwNormalizeItems, mwAdmitPersist, mwAccountSource } from '../src/stages/listFetchStage.mjs'
import { stageDetailFetch, mwTitleSkip, mwFetchDetail, mwContentGate, mwBrowserRetry, mwTranscodeLinks, mwFeedFallback, mwPersistOutcome } from '../src/stages/detailFetchStage.mjs'
import { stageDocMaintain, mwRecheckHealth, mwFillParaKeys, mwSlim } from '../src/stages/docMaintainStage.mjs'
import { stageExpand, mwProbe, mwSettleClue, probeSearchEndpoints } from '../src/stages/expandStage.mjs'
import { stageAreas, validateAreaQuery } from '../src/stages/areaStage.mjs'
import { admitFeedItems, ingestFeedItems } from '../src/stores/ingestGate.mjs'
import { refetchSources } from '../src/ops/refetchSources.mjs'
import { auditCaptureStandards } from '../src/standards/audit.mjs'

const AT = '2026-10-06T12:00:00+08:00'
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const INVALID = (name, kind) => new RegExp(`^Error: invalid ${esc(name)}: must be ${esc(kind)}$`)
const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : typeof v === 'function' ? 'function' : Number.isNaN(v) || v === Infinity ? String(v) : JSON.stringify(v))

/** 種類 → [無效值, 說明](說明與 core/captureOptions、core/settingsUse 之訊息一致;說明為函數者,依值給名稱之後之全部文字) */
const NOT_NUM = ['abc', '', NaN, Infinity, true, [1], {}]
const KINDS = {
    count1: [[0, -1, 1.5, ...NOT_NUM], 'a positive integer'],
    count0: [[-1, 1.5, ...NOT_NUM], 'a non-negative integer'],
    num0: [[-1, ...NOT_NUM], 'a non-negative number'],
    timer: [[-1, 1.5, 2147483648, ...NOT_NUM], 'a non-negative integer'],
    int1: [[0, -1, 1.5, '3', ...NOT_NUM], 'a positive integer (a number, not a string)'],
    int0: [[-1, 1.5, '3', ...NOT_NUM], 'a non-negative integer (a number, not a string)'],
    port: [[0, -1, 1.5, '3', 65536, ...NOT_NUM], 'a port number (an integer from 1 to 65535)'],
    bool: [['false', 'true', 0, 1, '', [], {}], 'a boolean'],
    fun: [['f', 1, true, {}, []], 'a function'],
    str: [[5, true, [], {}], 'a string'],
    strs: [['cs.LG', 5, true, {}, [1]], 'an array of strings'],
    patterns: [['x', 5, {}, ['a'], [{ p: '' }], [{ p: '(' }], [{ p: 'a', f: 'zz' }]], (v) => (Array.isArray(v) ? /^\[0\] (須為 RegExp 或 \{ p: 樣式字串, f\?: 旗標 \}|樣式不合法：)/ : /^: must be an array of patterns \(RegExp or \{ p, f\? \}\)$/)],
    seat: [['oc:x', 5, [], {}, { use: '' }, { use: 'a', timeout: 1 }], (v) => (v?.timeout ? /^: 含不認得之鍵：timeout/ : v?.use === '' || (v?.constructor === Object && !('use' in v)) ? /^: use 須為非空字串/ : /^: 席位須為物件/)],
    detectors: [['x', {}, [], [{ id: 'a' }]], (v) => (Array.isArray(v) && v.length ? /^: 第 1 項（a）kind.*缺 test 函數$/ : Array.isArray(v) ? /^: 偵測器陣列不可為空/ : /^: 須為偵測器陣列/)],
    timers: [['x', 5, [], { a: 'abc' }, { a: -1 }], 'an object of non-negative integers'],
    objs: [['x', {}, [1]], 'an array of objects'],
}

const GATE = { 'standards.minTextChars': 'int0', 'standards.minFallbackChars': 'int0', 'standards.maxSaneChars': 'int1', 'standards.placeholderPatterns': 'patterns', 'standards.paywallPatterns': 'patterns', 'standards.detectors': 'detectors' }
const BROWSER = { 'browser.perRun': 'int0', 'browser.maxMs': 'int0', 'browser.navTimeoutMs': 'int0', 'browser.camofox.enabled': 'bool', 'browser.camofox.port': 'port' }
const REPROBE = { 'sources.reprobeDays': 'num0', 'sources.reprobePerRun': 'count0' }

/** 各段會用到之設定鍵(capture 下之路徑;'ai.' 起頭者為 settings.ai)→ 種類 */
const USES = {
    hygiene: { 'browser.hygiene': 'bool' },
    seedSync: { 'sources.cullMinJudged': 'count1', ...REPROBE },
    listFetch: {
        'sources.perRun': 'count0',
        'sources.minIntervalMs': 'num0',
        'sources.concurrency': 'count0',
        'sources.itemsPerSource': 'count0',
        'sources.maxConsecFails': 'count0',
        'sources.maxConsecEmpty': 'count0',
        'sources.lowYieldRate': 'num0',
        'sources.cullMinJudged': 'count1',
        'sources.listTimeoutMs': 'timer',
        'sources.isAutoSource': 'fun',
        'sources.extraPatchOf': 'fun',
        'areas.perRun': 'count0',
        'articles.maxTextChars': 'count1',
        'standards.sameContent': 'bool',
    },
    detailFetch: {
        'articles.perRun': 'count0',
        'articles.aggregatorLinksPerDoc': 'count0',
        'articles.timeoutMs': 'timer',
        'articles.maxTextChars': 'count1',
        'articles.maxTries': 'count1',
        'articles.retryBackoffHours': 'num0',
        'articles.archiveText': 'bool',
        'articles.skipTitlePatterns': 'patterns',
        ...BROWSER,
        ...GATE,
        'standards.sameContent': 'bool',
        'standards.titleMismatch': 'bool',
    },
    docMaintain: { ...GATE, 'standards.healthRecheckPerRun': 'count0', 'standards.paraKeysPerRun': 'count0', 'standards.sameContent': 'bool', 'articles.maxTries': 'count1', 'articles.archiveText': 'bool' },
    expand: {
        'expand.perRun': 'count0',
        'expand.maxPending': 'count0',
        'expand.arxivCategories': 'strs',
        ...REPROBE,
        'sources.itemsPerSource': 'count0',
        'articles.retryBackoffHours': 'num0',
        'articles.maxTextChars': 'count1',
        'services.bingNews.base': 'str',
        'services.arxiv.base': 'str',
        'standards.sameContent': 'bool',
    },
    areas: {
        'sources.lowYieldRate': 'num0',
        'sources.cullMinJudged': 'count1',
        ...REPROBE,
        'areas.minFreshRate': 'num0',
        'areas.maxActive': 'count0',
        'areas.openAlexFields': 'str',
        'discover.everyHours': 'num0',
        'discover.newPerDay': 'count0',
        'discover.windowDays': 'count1',
        'discover.minSupport': 'count1',
        'discover.minClueDocs': 'count1',
        'discover.candidatesPerCall': 'count1',
        'discover.minHits': 'num0',
        'discover.rejectCooldownDays': 'num0',
        'discover.ai': 'seat',
        'services.openAlex.base': 'str',
        'services.openAlex.mailto': 'str',
        'ai.timeoutMs': 'timer',
        'ai.providerTimeouts': 'timers',
        'ai.extraProviders': 'objs',
    },
}

const FACTORY = { hygiene: stageHygiene, seedSync: stageSeedSync, listFetch: stageListFetch, detailFetch: stageDetailFetch, docMaintain: stageDocMaintain, expand: stageExpand, areas: stageAreas }

/** 設定路徑(訊息用) */
const pathOf = (key) => (key.startsWith('ai.') ? `settings.${key}` : `settings.capture.${key}`)

/** 某鍵給了某無效值時之錯誤判定 */
const badOf = (key, kind, v) => {
    const text = KINDS[kind][1]
    if (typeof text === 'string') return INVALID(pathOf(key), text)
    return (e) => {
        const at = [`invalid ${pathOf(key)}`, pathOf(key)].find((x) => e.message.startsWith(x))
        assert.ok(e instanceof Error && at, e.message)
        assert.match(e.message.slice(at.length), text(v))
        return true
    }
}

/** 於一份設定之某鍵放入某值(回傳新物件,不動原物件) */
function withSetting(settings, key, v) {
    const at = key.startsWith('ai.') ? key.split('.') : ['capture', ...key.split('.')]
    const put = (o, [k, ...rest]) => ({ ...(o || {}), [k]: rest.length ? put(o?.[k], rest) : v })
    return put(settings, at)
}

const LONG = (s) => `${s}之觀測記錄包含吸積盤與噴流的詳細描述，並比較不同波段的觀測結果。`.repeat(12)

/** 各段皆有事可做之資料 */
const ROWS = () => ({
    docs: [
        { id: 'n1', status: 'new', kind: 'web', url: 'https://x.example/1', title: '黑洞光譜', fetchTries: 0, collectedAt: AT },
        { id: 'n2', status: 'new', kind: 'web', url: 'https://x.example/2', title: 'Weekly Roundup 12', fetchTries: 0, collectedAt: AT },
        { id: 'n3', status: 'new', kind: 'web', url: 'https://x.example/3', title: '抓不到之頁', fetchTries: 0, collectedAt: AT, feedText: LONG('來源自帶內文') },
        { id: 'n4', status: 'new', kind: 'web', url: 'https://x.example/4', title: '空殼頁', fetchTries: 0, collectedAt: AT },
        { id: 'n5', status: 'new', kind: 'web', url: 'https://x.example/5', title: '逾時頁', fetchTries: 0, collectedAt: AT },
        { id: 'r1', status: 'raw', url: 'https://x.example/r1', title: '存量', text: LONG('存量'), healthV: 'old', textFrom: 'article', rawAt: AT },
        { id: 'k1', status: 'dead', url: 'https://x.example/k1', title: '判死', text: LONG('判死'), healthV: 'old', deadClass: 'paywall', deadAt: AT },
        { id: 'm1', status: 'noted', url: 'https://x.example/m1', title: '已讀', text: LONG('已讀'), notedAt: AT, sourceId: 's1' },
    ],
    docTexts: [],
    sources: [
        { id: 's1', name: '甲源', kind: 'rss', url: 'https://x.example/feed', tier: 1, lastFetchAt: '', failCount: 0, okCount: 0 },
        { id: 's2', name: '乙源', kind: 'grid', url: 'q', tier: 2, lastFetchAt: '', failCount: 0, okCount: 0, judged: 9, yielded: 0, freshHist: [0, 0, 0, 0, 0] },
        { id: 's3', name: '丙源', kind: 'rss', url: 'https://z.example/feed', tier: 1, enabled: false, disabledAt: '2026-01-01T00:00:00Z', failCount: 9 },
    ],
    frontier: [
        { id: 'c1', type: 'keyword', value: 'black hole', status: 'pending', hits: 2, tries: 0, addedAt: AT, fromDocIds: ['m1'] },
        { id: 'c2', type: 'keyword', value: '動量', status: 'failed', hits: 1, addedAt: AT, failedAt: '2026-01-01T00:00:00Z' },
    ],
    areas: [{ id: 'a1', label: '甲領域', query: 'q', origin: 'auto', status: 'active', sourceId: 's2' }],
})

/** 呼叫即記名之物件(指定之方法) */
const spyOf = (calls, name, impl) => Object.fromEntries(Object.entries(impl).map(([m, f]) => [m, (...a) => {
    calls.push(`${name}.${m}`)
    return f(...a)
}]))

describe('unit-capture-settings-use', function() {

    this.timeout(60_000)

    let root = ''
    let server = null
    let base = ''
    before(async () => {
        root = tmpRoot('capture-settings-use')
        const words = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`w${i}`, [i]]))
        const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${[1, 2, 3].map((i) => `<item><title>篇${i}</title><link>https://p.example/${i}</link><description>摘要${i}</description></item>`).join('')}</channel></rss>`
        server = http.createServer((req, res) => {
            const oa = req.url.startsWith('/works')
            res.setHeader('Content-Type', oa ? 'application/json' : 'application/rss+xml')
            res.end(oa ? JSON.stringify({ meta: { count: 999 }, results: Array.from({ length: 8 }, (_, i) => ({ doi: `https://doi.org/10.1/${i}`, abstract_inverted_index: words })) }) : feed)
        })
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
        base = `http://127.0.0.1:${server.address().port}`
    })
    after(async () => {
        removeRoots([root])
        await new Promise((resolve) => server.close(resolve))
    })

    /** 完整設定(瀏覽器分流開;外部服務指向本機替身) */
    const settingsFull = () => resolveSettings({ capture: { services: { openAlex: { base, mailto: 'm@x.example' }, arxiv: { base }, bingNews: { base } }, discover: { minSupport: 1, minClueDocs: 1, minHits: 10 }, browser: { hygiene: true } } })

    /**
     * 一段之執行環境:集合、去重、抓取器登錄、網路判斷、AI 皆記呼叫
     * @param {Object} settings 輸入設定
     * @returns {Object} 回傳 { ctx, calls, opts:各段之外部函數替身 }
     */
    function envOf(settings) {
        const calls = []
        const stores = Object.fromEntries(Object.entries(ROWS()).map(([name, rows]) => {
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
        const seen = W.createSeenStore({ collection: stores.docs, identity: W.createIdentity({ keyOf: 'raw' }) })
        const detail = async (doc) => {
            calls.push('fetch.detail')
            if (doc.id === 'n2') return { ok: true, text: '', links: [{ url: 'https://l.example/1', text: '連結之標題文字甲' }] }
            if (doc.id === 'n1') return { ok: true, text: LONG('黑洞光譜'), title: '黑洞光譜' }
            if (doc.id === 'n4') return { ok: true, text: '空', title: '空殼頁' }
            return { ok: false, reason: 'fetch-error', message: doc.id === 'n5' ? 'HTTP 500' : 'HTTP 403', extra: { httpCode: doc.id === 'n5' ? 500 : 403 } }
        }
        const fetchers = {
            list: W.defineFetcher({
                id: 'rss',
                kinds: ['rss', 'grid'],
                fetch: async () => {
                    calls.push('fetch.list')
                    return [{ url: `https://n.example/${calls.length}`, title: '新篇', summary: '摘要', text: '內文' }]
                }
            }),
            detail: W.defineFetcher({ id: 'article', role: 'detail', kinds: ['web'], fetch: detail }),
        }
        const ctx = {
            deps: {
                stores,
                settings,
                clock: { iso8: () => AT },
                seen: { ...spyOf(calls, 'seen', { admit: (...a) => seen.admit(...a), idOf: (...a) => seen.idOf(...a) }), identity: seen.identity },
                registry: spyOf(calls, 'registry', { resolve: (role) => fetchers[role], label: () => 'x' }),
                netGuard: spyOf(calls, 'netGuard', { check: async () => ({ up: true }), confirmDown: async () => false, isDown: () => false, describe: () => '' }),
                ai: spyOf(calls, 'ai', { callJson: async () => ({ ok: true, data: [{ index: 1, covered: false, label: '黑洞', query: 'black hole spectra', why: 'x' }] }) }),
                data: { seedSources: [], gridTopics: [] },
                dirs: { tmp: `${root}/tmp`, knowledge: `${root}/knowledge`, state: `${root}/state` },
                openAlexAuth: createOpenAlexAuth([]),
            },
            log: nullLogger(),
        }
        /** 記名後回傳 v */
        const noted = (name, v) => {
            calls.push(name)
            return v
        }
        const opts = {
            hygiene: { listProcesses: async () => noted('os.list', []), killTree: async () => calls.push('os.kill') },
            seedSync: {},
            listFetch: { filter: (items) => noted('opt.filter', items) },
            detailFetch: { pick: (docs) => noted('opt.pick', docs), runCli: async () => noted('opt.runCli', { status: 'error', reason: 'http-error', httpCode: 500, message: 'HTTP 500' }) },
            docMaintain: {},
            expand: {},
            areas: { now: () => noted('opt.now', Date.parse(AT)) },
        }
        return { ctx, calls, opts }
    }

    describe('U4 逐節判定(settingsReader)', () => {

        it('路徑上任一節給了而非一般物件 → 拋並指出該節;未給(undefined、null)視為無該節;讀取即拋錯之節亦拋', () => {
            for (const v of ['x', 5, true, [], [1], () => {}, new Map()]) {
                // 規則 U4:指出出錯之節,不是末節
                assert.throws(() => settingsReader('f', v, 'capture.articles'), INVALID('settings', 'a readable object'), show(v))
                assert.throws(() => settingsReader('f', { capture: v }, 'capture.articles'), INVALID('settings.capture', 'a readable object'), show(v))
                assert.throws(() => settingsReader('f', { capture: { articles: v } }, 'capture.articles'), INVALID('settings.capture.articles', 'a readable object'), show(v))
            }
            const bad = {
                get capture() {
                    throw new Error('secret')
                }
            }
            assert.throws(() => settingsReader('f', bad, 'capture.articles'), INVALID('settings.capture', 'a readable object'))
            for (const v of [undefined, null, {}, { capture: null }, { capture: {} }, { capture: { articles: null } }]) assert.equal(settingsReader('f', v, 'capture.articles').status('perRun'), 'absent', show(v))
        })

        it('各段:capture 或所用之節給錯 → 整段拋,未讀寫未對外', async () => {
            for (const name of Object.keys(USES)) {
                const sections = [...new Set(Object.keys(USES[name]).map((k) => k.split('.').slice(0, -1).join('.')))]
                for (const at of [null, ...sections]) {
                    const settings = at === null ? { ...settingsFull(), capture: 'x' } : withSetting(settingsFull(), at === 'ai' ? 'ai.' : at, 'x')
                    if (at === 'ai') settings.ai = 'x'
                    const { ctx, calls, opts } = envOf(settings)
                    await assert.rejects(async () => FACTORY[name](opts[name]).run(ctx), INVALID(at === 'ai' ? 'settings.ai' : `settings.capture${at === null ? '' : `.${at}`}`, 'a readable object'), `${name} ${at}`)
                    assert.deepEqual(calls, [], `${name} ${at}：未讀寫`)
                }
            }
        })
    })

    describe('U1 每一設定鍵 × 給錯值:開工即拋,未讀寫、未抓取、未探測、未呼叫 AI', () => {

        for (const [name, keys] of Object.entries(USES)) {
            it(`${name}：${Object.keys(keys).length} 鍵`, async () => {
                const full = settingsFull()
                for (const [key, kind] of Object.entries(keys)) {
                    for (const v of KINDS[kind][0]) {
                        const { ctx, calls, opts } = envOf(withSetting(full, key, v))
                        await assert.rejects(async () => FACTORY[name](opts[name]).run(ctx), badOf(key, kind, v), `${key}: ${show(v)}`)
                        assert.deepEqual(calls, [], `${key}: ${show(v)}：未讀寫、未對外`)
                    }
                }
            })
        }
    })

    describe('U2 表即全部所用之鍵', () => {

        /**
         * 記錄讀取之設定:葉之讀取記其路徑,直接取值與選項讀取器(只取屬性描述子)皆算;展開複製(…)之讀取不計(其取用另於複製後之物件)
         * @param {Object} o 輸入設定之一節
         * @param {Set} got 輸入收集之路徑
         * @param {String} at 輸入該節之路徑
         * @returns {Object} 回傳代理物件
         */
        const recording = (o, got, at = '') => {
            let listed = new Set() // 列舉後尚未取描述子之鍵(展開＝列舉 → 逐鍵取描述子 → 逐鍵取值)
            let copying = null
            const seen = (k, v, copy) => {
                const p = at ? `${at}.${k}` : k
                const group = v !== null && typeof v === 'object' && !Array.isArray(v) && !['capture.discover.ai', 'ai.providerTimeouts', 'ai.pools', 'ai.providerLimits'].includes(p)
                if (group) return recording(v, got, p)
                if (!copy) got.add(p)
                return v
            }
            return new Proxy(o, {
                ownKeys: (t) => {
                    listed = new Set(Reflect.ownKeys(t))
                    return Reflect.ownKeys(t)
                },
                getOwnPropertyDescriptor: (t, k) => {
                    const d = Reflect.getOwnPropertyDescriptor(t, k)
                    const copy = listed.delete(k)
                    copying = copy ? k : null
                    return copy || !d ? d : { ...d, value: seen(k, d.value, false) }
                },
                get: (t, k) => {
                    const copy = copying === k
                    copying = null
                    return typeof k === 'string' && Object.hasOwn(t, k) ? seen(k, t[k], copy) : t[k]
                },
            })
        }

        for (const [name, keys] of Object.entries(USES)) {
            it(`${name}：以真實資料跑一次,讀到之設定鍵皆在表內`, async () => {
                const got = new Set()
                const { ctx, calls, opts } = envOf(recording(settingsFull(), got))
                const r = await FACTORY[name](opts[name]).run(ctx)
                assert.equal(r.ok, true, JSON.stringify(r))
                if (name !== 'hygiene') assert.ok(calls.some((c) => /\.(patch|insertNew|replace)$/.test(c)), `對照：本段確有寫入（${[...new Set(calls)].join('、')}）`)
                const known = new Set(Object.keys(keys).map((k) => pathOf(k).slice('settings.'.length)))
                assert.deepEqual([...got].filter((p) => !known.has(p)), [], '讀到而表內沒有之鍵(即未於開工時檢核者)')
                assert.ok(got.size > 0, '對照:確有讀到設定')
            })
        }
    })

    describe('U3 opt 已給、環被換掉、自組鏈', () => {

        const run = async (name, opt, key, v) => {
            const { ctx, calls, opts } = envOf(withSetting(settingsFull(), key, v))
            return { r: await FACTORY[name]({ ...opts[name], ...opt }).run(ctx), calls }
        }

        it('opt 已給之鍵:設定給錯亦不拋', async () => {
            const cases = [
                ['seedSync', { cullMinJudged: 6 }, 'sources.cullMinJudged'],
                ['listFetch', { itemsPerSource: 3 }, 'sources.itemsPerSource'],
                ['listFetch', { sourcePolicy: { maxConsecFails: 3 } }, 'sources.maxConsecFails'],
                ['listFetch', { sourcePolicy: { isAutoSource: () => false } }, 'sources.isAutoSource'],
                ['listFetch', { toRecord: (it) => ({ url: it.url, title: it.title, status: 'new' }) }, 'articles.maxTextChars'],
                ['detailFetch', { patterns: [/x/] }, 'articles.skipTitlePatterns'],
                ['detailFetch', { linksPerDoc: 1 }, 'articles.aggregatorLinksPerDoc'],
                ['docMaintain', { healthRecheckPerRun: 1 }, 'standards.healthRecheckPerRun'],
                ['docMaintain', { paraKeysPerRun: 1 }, 'standards.paraKeysPerRun'],
                ['expand', { arxivCategories: [] }, 'expand.arxivCategories'],
                ['expand', { ingest: { itemsPerSource: 1 } }, 'sources.itemsPerSource'],
                ['areas', { validate: async () => ({ ok: false, reason: 'x', transient: true }) }, 'discover.minHits'],
                ['areas', { validate: async () => ({ ok: false, reason: 'x', transient: true }) }, 'services.openAlex.base'],
                ['hygiene', { enabled: true }, 'browser.hygiene'],
            ]
            for (const [name, opt, key] of cases) {
                const bad = KINDS[USES[name][key]][0][0]
                await assert.rejects(run(name, {}, key, bad), badOf(key, USES[name][key], bad), `對照 ${name} ${key}`)
                assert.equal((await run(name, opt, key, bad)).r.ok, true, `${name} ${key}`)
            }
        })

        it('以 tap 換掉之環不驗其設定;自組鏈所含之內建環照驗、未含者不驗', async () => {
            const pass = defineMw({ name: 'pass', handle: (m, c, next) => next(m) })
            assert.equal((await run('seedSync', { tap: { cullSources: { replace: pass } } }, 'sources.cullMinJudged', 'abc')).r.ok, true)
            assert.equal((await run('listFetch', { chain: [pass] }, 'sources.itemsPerSource', 'abc')).r.ok, true)
            const cases = [
                ['seedSync', [mwCullSources()], 'sources.cullMinJudged'],
                ['listFetch', [mwFetchList(), mwAccountSource()], 'sources.maxConsecFails'],
                ['detailFetch', [mwFetchDetail(), mwTranscodeLinks()], 'articles.aggregatorLinksPerDoc'],
                ['docMaintain', [mwRecheckHealth()], 'standards.healthRecheckPerRun'],
                ['expand', [pass, mwSettleClue()], 'articles.retryBackoffHours'],
            ]
            for (const [name, chain, key] of cases) {
                const { ctx, calls, opts } = envOf(withSetting(settingsFull(), key, 'abc'))
                await assert.rejects(async () => FACTORY[name]({ ...opts[name], chain }).run(ctx), badOf(key, USES[name][key], 'abc'), `${name} ${key}`)
                assert.deepEqual(calls, [], `${name} ${key}：未讀寫、未抓取`)
            }
            // 追加候選(add)會複製錨點:複製者仍驗
            const add = { probe: { add: [{ name: 'mine', enforce: 'pre', probe: () => ({ ok: true }) }] } }
            await assert.rejects(run('expand', { tap: add }, 'services.bingNews.base', 5), INVALID('settings.capture.services.bingNews.base', 'a string'))
        })
    })

    describe('單獨使用之環與函數(未經子階段先驗):第一個讀寫或對外請求之前拋', () => {

        it('各環:所用之每一鍵給錯 → 拋,未讀寫', async () => {
            const doc = { id: 'n2', title: 'Weekly Roundup 12', url: 'https://x.example/2', kind: 'web', _titleSkip: true, _tries: 1, _fetched: { ok: true, text: '', links: [], extra: {} } }
            const failed = { ...doc, id: 'n5', _titleSkip: false, _fetcherId: 'article', _class: { action: 'retry', cls: 'other' }, _fetched: { ok: false, reason: 'timeout', message: 'x', extra: {} } }
            const okDoc = { ...doc, id: 'n1', _titleSkip: false, _fetcherId: 'article', _fetched: { ok: true, text: LONG('黑洞光譜'), title: '黑洞光譜', extra: {} } }
            const src = { id: 's1', name: '甲源', kind: 'rss', url: 'https://x.example/feed', _fetcher: { id: 'rss' }, _items: [{ url: 'https://n.example/1', title: 't' }], _outcome: { ok: true, itemCount: 1, freshCount: 1 } }
            const pick = (...ks) => Object.fromEntries(ks.map((k) => [k, Object.values(USES).find((u) => u[k])[k]]))
            const cases = [
                ['mwCullSources', mwCullSources, {}, USES.seedSync],
                ['mwFetchList', mwFetchList, src, pick('sources.listTimeoutMs')],
                // 給錯之設定不得記成來源回傳不合契約(_outcome 之 contract-error)
                ['mwNormalizeItems', mwNormalizeItems, { ...src, _raw: [{ url: 'https://n.example/1', title: 't' }], _outcome: undefined }, pick('sources.itemsPerSource')],
                ['mwAdmitPersist', mwAdmitPersist, src, pick('articles.maxTextChars', 'standards.sameContent')],
                ['mwAccountSource', mwAccountSource, src, pick('sources.maxConsecFails', 'sources.maxConsecEmpty', 'sources.isAutoSource', 'sources.extraPatchOf')],
                ['mwTitleSkip', mwTitleSkip, doc, pick('articles.skipTitlePatterns')],
                ['mwFetchDetail', mwFetchDetail, doc, pick('articles.timeoutMs')],
                ['mwContentGate', mwContentGate, okDoc, { ...GATE, ...pick('standards.titleMismatch') }],
                ['mwBrowserRetry', mwBrowserRetry, failed, { ...GATE, ...BROWSER }],
                // 沒有連結可轉錄者亦先驗(只在有連結時才驗者,給錯之上限平時看不出來)
                ['mwTranscodeLinks', mwTranscodeLinks, doc, pick('articles.aggregatorLinksPerDoc', 'standards.sameContent')],
                ['mwFeedFallback', mwFeedFallback, failed, { ...GATE, ...pick('standards.sameContent', 'articles.archiveText') }],
                ['mwPersistOutcome', mwPersistOutcome, okDoc, { ...GATE, ...pick('articles.maxTextChars', 'articles.maxTries', 'articles.retryBackoffHours', 'articles.archiveText', 'standards.sameContent') }],
                ['mwRecheckHealth', mwRecheckHealth, {}, { ...GATE, ...pick('standards.healthRecheckPerRun', 'articles.maxTries') }],
                ['mwFillParaKeys', mwFillParaKeys, {}, pick('standards.paraKeysPerRun')],
                ['mwSlim', mwSlim, {}, pick('articles.archiveText')],
                ['mwProbe', mwProbe, { id: 'c1', type: 'keyword', value: 'v' }, pick('expand.arxivCategories', 'services.bingNews.base', 'services.arxiv.base', 'sources.itemsPerSource', 'articles.maxTextChars', 'standards.sameContent')],
                ['mwSettleClue', mwSettleClue, { id: 'c1', type: 'keyword', value: 'v', _outcome: { ok: false, error: 'x' } }, pick('articles.retryBackoffHours')],
            ]
            // 內建而用設定之環(usingSettings 所附之符號)皆在表上
            const used = (await Promise.all(['seedSync', 'listFetch', 'detailFetch', 'docMaintain', 'expand', 'hygiene', 'area'].map((x) => import(`../src/stages/${x}Stage.mjs`))))
                .flatMap((m) => Object.entries(m)).filter(([k, make]) => /^mw[A-Z]/.test(k) && Object.getOwnPropertySymbols(make()).some((s) => s.description === 'settingsUse')).map(([k]) => k)
            assert.deepEqual(cases.map(([name]) => name).sort(), used.sort())
            for (const [name, make, data, keys] of cases) {
                for (const [key, kind] of Object.entries(keys)) {
                    const { ctx, calls } = envOf(withSetting(settingsFull(), key, KINDS[kind][0][0]))
                    await assert.rejects(() => composeChain([make()])(makeMsg('x', { ...data }), ctx), badOf(key, kind, KINDS[kind][0][0]), `${name} ${key}`)
                    assert.deepEqual(calls, [], `${name} ${key}`)
                }
            }
        })

        it('admitFeedItems、ingestFeedItems:先於入庫;自訂 toRecord 者不用之鍵不驗', async () => {
            const items = [{ url: 'https://n.example/1', title: 't' }]
            for (const [name, fn] of Object.entries({ admitFeedItems, ingestFeedItems })) {
                for (const key of ['articles.maxTextChars', 'standards.sameContent']) {
                    const [bads] = KINDS[USES.expand[key]]
                    for (const v of bads) {
                        const { ctx, calls } = envOf(withSetting(settingsFull(), key, v))
                        await assert.rejects(() => fn(items, { ctx, source: { id: 's1' }, fetcher: { id: 'rss' } }), badOf(key, USES.expand[key], v), `${name} ${key}: ${show(v)}`)
                        assert.deepEqual(calls, [], `${name} ${key}: ${show(v)}`)
                    }
                }
                const { ctx, calls } = envOf(withSetting(settingsFull(), 'articles.maxTextChars', 'abc'))
                await fn(items, { ctx, source: { id: 's1' }, fetcher: { id: 'rss' }, toRecord: (it) => ({ id: it.url, url: it.url, status: 'new' }) })
                assert.ok(calls.length > 0, name)
            }
        })

        it('validateAreaQuery、probeSearchEndpoints:先於對外請求', async () => {
            let n = 0
            const fetchWebByCurl = async () => {
                n++
                return { status: 'error', message: 'x' }
            }
            for (const key of ['services.openAlex.base', 'services.openAlex.mailto', 'areas.openAlexFields', 'discover.minHits']) {
                for (const v of KINDS[USES.areas[key]][0]) await assert.rejects(() => validateAreaQuery('q', envOf(withSetting(settingsFull(), key, v)).ctx, { fetchWebByCurl }), badOf(key, USES.areas[key], v), `${key}: ${show(v)}`)
            }
            assert.equal(n, 0, '未對外請求')
            for (const key of ['expand.arxivCategories', 'services.bingNews.base', 'services.arxiv.base', 'sources.itemsPerSource', 'articles.maxTextChars', 'standards.sameContent']) {
                const [bads] = KINDS[USES.expand[key]]
                for (const v of bads) {
                    const { ctx, calls } = envOf(withSetting(settingsFull(), key, v))
                    await assert.rejects(() => probeSearchEndpoints({ type: 'keyword', value: 'k' }, ctx), badOf(key, USES.expand[key], v), `${key}: ${show(v)}`)
                    assert.deepEqual(calls, [], key)
                }
            }
        })
    })

    describe('維運入口所用之設定(同一判準)', () => {

        const REFETCH = { ...GATE, 'articles.maxTextChars': 'count1', 'articles.timeoutMs': 'timer', 'services.openAlex.base': 'str', 'services.openAlex.mailto': 'str', 'services.arxiv.base': 'str' }
        const AUDIT = { ...GATE, 'standards.sameContent': 'bool', 'standards.titleMismatch': 'bool', 'sources.cullMinJudged': 'count1', 'sources.maxConsecFails': 'count0', 'sources.maxConsecEmpty': 'count0', 'sources.isAutoSource': 'fun' }

        it('refetchSources:給錯即拋,先於讀集合、讀帳、建目錄與抓取(只統計與 apply 皆然);注入之網路層不用之服務設定不驗', async () => {
            for (const apply of [false, true]) {
                for (const [key, kind] of Object.entries(REFETCH)) {
                    const [bads] = KINDS[kind]
                    for (const v of bads) {
                        const { ctx, calls } = envOf(withSetting(settingsFull(), key, v))
                        await assert.rejects(() => refetchSources({ ...ctx.deps, log: nullLogger() }, { apply }), badOf(key, kind, v), `${key}: ${show(v)}`)
                        assert.deepEqual(calls, [], `${key}: ${show(v)}`)
                    }
                }
            }
            const { ctx } = envOf(withSetting(settingsFull(), 'services.openAlex.base', 5))
            assert.equal((await refetchSources({ ...ctx.deps, log: nullLogger(), refetch: {} })).processed, 0)
        })

        it('auditCaptureStandards:給錯即拋,先於讀集合(否則逐件判成「判定拋錯」);only 所不含之標準之設定不驗', async () => {
            for (const [key, kind] of Object.entries(AUDIT)) {
                const [bads] = KINDS[kind]
                for (const v of bads) {
                    const { ctx, calls } = envOf(withSetting(settingsFull(), key, v))
                    await assert.rejects(() => auditCaptureStandards(ctx.deps), badOf(key, kind, v), `${key}: ${show(v)}`)
                    assert.deepEqual(calls, [], `${key}: ${show(v)}`)
                }
            }
            const { ctx } = envOf(withSetting(settingsFull(), 'sources.maxConsecFails', 'abc'))
            assert.deepEqual(Object.keys((await auditCaptureStandards(ctx.deps, { only: ['CS9'] })).standards), ['CS9'])
        })
    })

    describe('U5 經 resolveSettings 者一律通過', () => {

        /** 各型別之界限值(settingsDefault 之 SETTING_TYPES 所收) */
        const EDGE = {
            pint: [1, 4294967295],
            port: [1, 65535],
            p0int: [0, 4294967295],
            ptimer: [1, 2147483647],
            p0num: [0, 0.5, 1e9],
            ratio: [0, 1],
            bool: [true, false],
            str: ['', 'x'],
            envName: ['', 'A_1'],
            strArr: [[], ['']],
            strArrOrNull: [null, []],
            fn: [() => false],
            patterns: [[], [/x/], [{ p: 'x' }], [{ p: 'x', f: 'i' }]],
            seatOrNull: [null, { use: 'a', fallback: ['b'], timeoutMs: 1 }],
            detectorsOrNull: [null, [{ id: 'a', kind: 'paywall', test: () => null }]],
        }

        it('每一設定鍵 × 界限值:resolveSettings 收者,各段開工不拋設定錯誤', async () => {
            const leaves = (schema, at = []) => Object.entries(schema).flatMap(([k, t]) => (typeof t === 'string' ? [[[...at, k], t]] : leaves(t, [...at, k])))
            let n = 0
            for (const [at, type] of leaves(CAPTURE_SCHEMA)) {
                assert.ok(EDGE[type], `型別 ${type} 須有界限值`)
                const key = at.join('.')
                for (const v of EDGE[type]) {
                    const settings = resolveSettings({ capture: withSetting({}, key, v).capture })
                    for (const name of Object.keys(USES)) {
                        if (!(key in USES[name])) continue
                        n++
                        // 只看開工檢核:以網路不通使各段於檢核後即止(無網路判斷之段照跑);外部服務一律不對外
                        const { ctx, opts } = envOf(settings)
                        ctx.deps.netGuard.check = async () => ({ up: false })
                        ctx.deps.netGuard.isDown = () => true
                        await FACTORY[name](opts[name]).run(ctx).catch((e) => assert.doesNotMatch(String(e), /invalid settings/, `${name} ${key}: ${show(v)}`))
                    }
                }
            }
            assert.ok(n >= 100, `對照:確有逐鍵跑過(${n})`)
            assert.equal(Object.keys(CAPTURE_DEFAULT).length, Object.keys(CAPTURE_SCHEMA).length)
        })
    })
})
