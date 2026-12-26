// unit-capture-foreign-values.test.mjs — 外來之值(可注入函數所拋、所回者,外部服務之回應,報告內之文字)之處理
// 規則(規則帳本 CORE-14〈所拋之值之文字〉、CORE-15〈外來之數值〉、CORE-12〈入庫文字〉、GEN-27〈使用端函數之等待〉):
//   F1 所拋之值不是 Error(字串、無訊息之物件、空訊息)者:紀錄、日誌與錯誤訊息照記其內容;無訊息可取者記「未知錯誤」,失敗不得因文字為空而當成成功
//   F2 計數、總數、逾時只認整數或其十進位數字字串(wsemi iseint／isenum),逾計時器上限之毫秒不照用;null、''、'0x10'、true 不是數
//   F3 可注入之回傳不能轉為文字或 JSON 者,只使該次失敗,不中斷整次作業
//   F4 使用端給之函數,契約容許 Promise 者一律等待其結果
//   F5 毀損之文字(孤立代理字元)入庫前換成 U+FFFD:儲存層對此類文字整筆拒收,該來源或文件即每輪重抓
//   F6 外來文字放入 Markdown 之值時壓成單行,不得另起標題或列
// 執行:自套件根 npx mocha test/unit-capture-foreign-values.test.mjs(暫存 test/_tmp/capture-foreign-<pid>,測完即刪;只連 127.0.0.1,不呼叫 AI)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import { memStore } from './tools/memStore.mjs'
import { nullLogger } from './tools/nullLogger.mjs'
import { rest, mkAdapter } from './tools/fakeRest.mjs'
import { PKG_ROOT, tmpRoot, removeRoots, settingsOf, buildTestCapture, withStores } from './tools/captureTestKit.mjs'
import { recLog } from './tools/testKit.mjs'
import { lexSource, sourceFilesOf } from './tools/sourceScan.mjs'
import { errText, UNKNOWN_ERROR } from '../src/core/util/errText.mjs'
import { cutAtChar } from '../src/core/util/text.mjs'
import { docRecord } from '../src/core/util/records.mjs'
import { appendJsonlRows, readJsonlRows } from '../src/core/util/jsonl.mjs'
import { MwContractError, defineMw, makeMsg, count, runChainOverMsgs, composeChain } from '../src/core/kernel.mjs'
import { createStoreOpener, resolveLmdbCfg } from '../src/core/assemblyKit.mjs'
import { aiChainStepMsOf, AI_CHAIN_STEP_MS } from '../src/core/ai/reservedCall.mjs'
import { captureCallMsOf } from '../src/core/util/stageReserve.mjs'
import { sweepOrphanBrowsers } from '../src/core/ops/browserHygiene.mjs'
import { genClockTZ } from '../src/core/runnerPackage.mjs'
import { resolveSettings } from '../src/core/settingsDefault.mjs'
import { createDefaultFetchers } from '../src/fetchers/defaultFetchers.mjs'
import { mwFetchList, stageListFetch } from '../src/stages/listFetchStage.mjs'
import { validateAreaQuery, stageAreas } from '../src/stages/areaStage.mjs'
import { mwPersistOutcome, stageDetailFetch } from '../src/stages/detailFetchStage.mjs'
import { probeSearchEndpoints, stageExpand, mwSettleClue } from '../src/stages/expandStage.mjs'
import { runBrowserCli } from '../src/fetchers/browserFetcher.mjs'
import { stockErrorOf } from '../src/core/stores/stockLedger.mjs'
import { pickJsonReply } from '../src/core/ai/jsonReply.mjs'
import { AREA_META_ID } from '../src/stores/areaPolicy.mjs'
import { createAreaDomain } from '../src/domain/areaDomain.mjs'
import { createContentGate } from '../src/stores/contentGate.mjs'
import { runSubStages } from '../src/captureObject.mjs'
import { rowsToMd } from '../src/rejects.mjs'
import { defineBenchRole, planBench, runBench, benchArgPint } from '../src/bench/benchKit.mjs'
import { defineBenchRoles } from '../src/bench/benchRoles.mjs'
import { createPromptFpCache } from '../src/bench/promptFp.mjs'
import { benchMarkdown } from '../src/bench/report.mjs'

const NOW = '2026-10-04T08:00:00+08:00'
const NOW_MS = Date.parse(NOW)
/** 所拋之值與應有之文字 */
const THROWN = [
    ['HTTP 503', 'HTTP 503'],
    [new Error('連線中斷'), '連線中斷'],
    [{ code: 5 }, '{"code":5}'],
    [{ message: '自訂' }, '自訂'],
    [new Error(''), UNKNOWN_ERROR],
    [{ message: '' }, UNKNOWN_ERROR],
    [null, UNKNOWN_ERROR],
    [undefined, UNKNOWN_ERROR],
    ['  ', UNKNOWN_ERROR],
]
/** 孤立代理字元(🚀 之前半) */
const LONE = '🚀'[0]

describe('unit-capture-foreign-values', function() {

    this.timeout(120_000)

    let root = ''
    before(() => {
        root = tmpRoot('capture-foreign')
    })
    after(() => {
        removeRoots([root])
    })

    // ══════════════════════════ F1 ══════════════════════════
    describe('所拋之值之文字(F1)', () => {

        it('errText:Error 取訊息、字串原樣、物件取訊息或內容;無訊息可取者為「未知錯誤」,恆非空', () => {
            for (const [v, want] of THROWN) assert.equal(errText(v), want, String(want))
        })

        it('輪抓:抓取器拋字串或空訊息者,來源之失敗文字照記(空白者為「未知錯誤」),日誌同', async () => {
            for (const [v, want] of THROWN) {
                const log = recLog()
                const msg = makeMsg('source', {
                    name: '甲源',
                    url: 'https://x.example',
                    _fetcher: {
                        id: 'f',
                        timeoutMs: 1000,
                        retries: 0,
                        fetch: async () => {
                            throw v
                        }
                    }
                })
                await composeChain([mwFetchList()])(msg, { deps: { settings: settingsOf() }, log })
                assert.deepEqual([msg.data._outcome.ok, msg.data._outcome.error], [false, want])
                assert.ok(log.lines.some((l) => l.includes(`抓取失敗（fetch-error）：${want}`)), log.lines.join('\n'))
            }
        })

        it('鏈之彙整:每筆之錯誤文字照記,截至 160 字而不切開字元', async () => {
            const mw = defineMw({
                name: 'x',
                handle: async (msg) => {
                    throw msg.data.v
                }
            })
            const r = await runChainOverMsgs({ chain: [mw], ctx: {}, msgs: THROWN.slice(0, 5).map(([v]) => makeMsg('t', { v })) })
            assert.deepEqual(r.errors, THROWN.slice(0, 5).map(([, want]) => `t:${want}`))
            const long = await runChainOverMsgs({ chain: [mw], ctx: {}, msgs: [makeMsg('t', { v: new Error(`${'甲'.repeat(159)}🚀`) })] })
            assert.equal(long.errors[0], `t:${'甲'.repeat(159)}`)
        })

        it('領域發現:AI 呼叫拋字串、空訊息或空物件者記為失敗(失敗數 1、記最後失敗時刻、當日窗口不作廢),不得當成成功', async () => {
            for (const [v, want] of THROWN) {
                const areas = memStore([])
                const { deps, run } = areaEnv({
                    areas,
                    callAI: async () => {
                        throw v
                    }
                })
                const r = await run()
                assert.deepEqual([r.stats.fail, r.detail.error, r.detail.added], [1, want, 0], String(want))
                const meta = await deps.stores.areas.get(AREA_META_ID)
                assert.deepEqual([meta.discoverFailAt, meta.lastDiscoverAt, meta.lastResult.error], [NOW, undefined, want])
            }
        })

        it('子階段與孤兒瀏覽器回收:失敗之摘要與殺除失敗之原因照記', async () => {
            const log = recLog()
            const rep = await runSubStages(THROWN.slice(0, 5).map(([v], i) => ({
                name: `s${i}`,
                onError: 'continue',
                run: async () => {
                    throw v
                }
            })), { log })
            assert.deepEqual(Object.values(rep).map((r) => r.summary), THROWN.slice(0, 5).map(([, want]) => `失敗：${want}`))
            const cmd = '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir=C:\\Temp\\playwright_chromiumdev_profile-AbC --remote-debugging-pipe'
            const orphan = { name: 'chrome.exe', pid: 300, ppid: 999, createdMs: Date.parse('2026-10-03T00:00:00Z'), cmd }
            const r = await sweepOrphanBrowsers({
                listProcesses: () => [orphan],
                killTree: async () => {
                    throw 'Access denied' // eslint-disable-line no-throw-literal
                },
                tmpDir: root
            })
            assert.deepEqual(r.failed.map((x) => [x.pid, x.error]), [[300, 'Access denied']])
        })

        it('JSONL 附寫:寫不進者拋固定字樣(只帶檔名,錯誤碼在 code);任一列無法表示為 JSON 者整批不寫', () => {
            const dir = `${root}/jsonl/as-dir.jsonl`
            fs.mkdirSync(dir, { recursive: true })
            assert.throws(() => appendJsonlRows(dir, [{ a: 1 }]), (e) => {
                assert.match(e.message, /^JSONL 帳寫入失敗（as-dir\.jsonl）：/)
                assert.equal(typeof e.code, 'string')
                return true
            })
            const f = `${root}/jsonl/n/x.jsonl`
            appendJsonlRows(f, [{ a: 1 }])
            assert.throws(() => appendJsonlRows(f, [{ b: 2 }, undefined]), /^Error: JSONL 帳寫入失敗（x\.jsonl）：/)
            assert.deepEqual(readJsonlRows(f), [{ a: 1 }], '整批不寫:不留 undefined 之壞行,亦不寫一半')
        })

        it('守門:src 內取所拋之值之文字一律經 errText(getErrorMessage 只由 errText 與處置帳之逐件錯誤列呼叫);直接取 .message 之站點以各檔數釘住', () => {
            const seen = {}
            for (const rel of sourceFilesOf(`${PKG_ROOT}/src`)) {
                const { code } = lexSource(fs.readFileSync(`${PKG_ROOT}/src/${rel}`, 'utf8'))
                // 所拋之值之慣用名 e／err／error 之可選取值:以其可能為空為前提,正是 errText 所處理者
                assert.doesNotMatch(code, /\b(e|err|error)\?\.message\b/, rel)
                const n = [...code.matchAll(/\b(e|err|error)\.message\b/g)].length + (/\bgetErrorMessage\(/.test(code) ? 100 : 0)
                if (n) seen[rel] = n
            }
            // 直接取者皆為本套件或 Node 所拋之 Error(讀檔、解析 JSON、組樣式、時區、席位解析);100＝呼叫 getErrorMessage 者
            assert.deepEqual(seen, {
                'bench/benchKit.mjs': 3,
                'core/ai/adapter.mjs': 2,
                'core/assemblyKit.mjs': 1,
                'core/ops/browserHygiene.mjs': 1,
                'core/stores/stockLedger.mjs': 100,
                'core/util/errText.mjs': 100,
                'core/util/patterns.mjs': 1,
            })
        })
    })

    // ══════════════════════════ F2 ══════════════════════════
    describe('外來之數值(F2)', () => {

        const gridOf = (meta, results = []) => createDefaultFetchers({ fetchWebByCurl: async () => ({ status: 'success', html: JSON.stringify({ meta, results }) }), openAlexBase: 'http://oa.test', arxivApiBase: 'http://ax.test' }).find((f) => f.id === 'grid')

        it('網格之回報總數不是個數(null、空字串、缺、非數字)者視為未回報:來源不得標為已翻完', async () => {
            for (const n of [null, '', undefined, 'abc', -1, 1.5, true]) {
                const src = { kind: 'grid', query: 'q', cursor: 1 }
                await gridOf({ count: n }).fetch(src)
                assert.equal(src._exhausted, undefined, String(n))
            }
            for (const n of [8, '8', 0]) {
                const src = { kind: 'grid', query: 'q', cursor: 1 }
                await gridOf({ count: n }).fetch(src)
                assert.equal(src._exhausted, true, `對照 ${n}`)
            }
        })

        it('領域查詢之驗證:回報總數不是個數者為暫時性失敗(不冷卻),不當成 0 筆而拒收', async () => {
            const { ctx } = areaEnv({})
            for (const n of [null, '', undefined, 'abc', true]) {
                const r = await validateAreaQuery('q', ctx, { fetchWebByCurl: async () => ({ status: 'success', html: JSON.stringify({ meta: { count: n }, results: [] }) }) })
                assert.deepEqual([r.ok, r.transient, r.reason], [false, true, 'OpenAlex 回應缺 results／meta.count'], String(n))
            }
            const zero = await validateAreaQuery('q', ctx, { fetchWebByCurl: async () => ({ status: 'success', html: JSON.stringify({ meta: { count: 0 }, results: [] }) }) })
            assert.deepEqual([zero.ok, zero.transient], [false, undefined], '對照:0 筆即查無')
        })

        it('鏈:maxEmits 為 NaN 等無效值即拋(否則「超過」恆不成立,保險絲失效);concurrency 為 null 視同未給;count 之累加量只認整數', async () => {
            const mw = defineMw({ name: 'x', handle: async (msg, ctx, next) => next(msg) })
            for (const maxEmits of [NaN, Infinity, -1, 1.5, 'x', true]) await assert.rejects(() => runChainOverMsgs({ chain: [mw], ctx: {}, maxEmits }), (e) => e instanceof MwContractError && e.message === 'runChainOverMsgs 之 opt.maxEmits 須為非負整數', String(maxEmits))
            for (const concurrency of [0, 1.5, NaN, 'x', true]) await assert.rejects(() => runChainOverMsgs({ chain: [mw], ctx: {}, concurrency }), /opt\.concurrency 須為正整數/, String(concurrency))
            for (const none of [undefined, null]) assert.equal((await runChainOverMsgs({ chain: [mw], ctx: {}, msgs: [makeMsg('t', {})], maxEmits: none, concurrency: none })).fails, 0)
            const boom = defineMw({
                name: 'boom',
                handle: async (msg, ctx, next) => {
                    ctx.emit('t', {})
                    return next(msg)
                }
            })
            const r = await runChainOverMsgs({ chain: [boom], ctx: {}, msgs: [makeMsg('t', {})], maxEmits: 3 })
            assert.ok(r.fails >= 1 && /emit/.test(r.errors.join('')), r.errors.join('\n'))
            const m = makeMsg('t', {})
            for (const n of [2, '3', -1]) count(m, 'a', n)
            for (const n of [NaN, '0x10', 1.5, null, 'x']) count(m, 'b', n)
            assert.deepEqual(m.stats, { a: 4, b: 5 })
        })

        it('續派門檻與一次 AI 呼叫之估計:十六進位字串與布林不是數;Infinity 之進門門檻照用', () => {
            for (const bad of ['0x10', true, [60_000], '']) {
                assert.equal(aiChainStepMsOf(bad), 0, String(bad))
                assert.equal(aiChainStepMsOf(600_000, { minAttemptMs: bad }), AI_CHAIN_STEP_MS, `席位 ${String(bad)}`)
                assert.equal(captureCallMsOf({ ai: { timeoutMs: 50_000 } }, { use: 'x', timeoutMs: bad }), captureCallMsOf({ ai: { timeoutMs: 50_000 } }, { use: 'x' }), `估計 ${String(bad)}`)
            }
            assert.deepEqual([aiChainStepMsOf(Infinity), aiChainStepMsOf('30000')], [AI_CHAIN_STEP_MS, 30_000])
        })

        it('文章抓取之逾時逾計時器上限者用預設,抓取器自宣告之逾時不得超過計時器上限(超過者 setTimeout 改以 1 毫秒觸發)', () => {
            const msOf = (articleTimeoutMs) => createDefaultFetchers({ articleTimeoutMs }).filter((f) => ['article', 'links'].includes(f.id)).map((f) => f.timeoutMs)
            assert.deepEqual([msOf(3e9), msOf('0x10'), msOf(45_000), msOf('45000'), msOf(2_147_483_647)], [[90_000, 90_000], [90_000, 90_000], [105_000, 105_000], [105_000, 105_000], [2_147_483_647, 2_147_483_647]])
        })

        it('設定:逾時類至多 2147483647、個數類至多 4294967295,啟動時即拒收(否則逾時立即觸發);評比之 timeoutMs 與 --timeout 同', async () => {
            const at = [[{ ai: { timeoutMs: 3e9 } }, 'settings.ai.timeoutMs'], [{ capture: { sources: { listTimeoutMs: 3e9 } } }, 'settings.capture.sources.listTimeoutMs'], [{ capture: { articles: { timeoutMs: 3e9 } } }, 'settings.capture.articles.timeoutMs']]
            for (const [cfg, name] of at) assert.throws(() => resolveSettings(cfg), (e) => e.message.includes(`${name} 須為正整數（毫秒，至多 2147483647）`), name)
            assert.throws(() => resolveSettings({ capture: { articles: { perRun: 4294967296 } } }), /settings\.capture\.articles\.perRun 須為/)
            assert.equal(resolveSettings({ capture: { articles: { perRun: 4294967295 } } }).capture.articles.perRun, 4294967295)
            const base = { models: ['m'], cases: CASES, aiAdapter: okAi() }
            await assert.rejects(() => runBench(role(), { ...base, timeoutMs: 3e9 }), /timeoutMs 須為正整數（毫秒，至多 2147483647）/)
            assert.throws(() => benchArgPint('3000000000', '--timeout', 'timer'), /--timeout 須為正整數（毫秒，至多 2147483647）/)
            assert.equal(benchArgPint('3000000000', '--runs'), 3e9)
        })
    })

    // ══════════════════════════ 集合之關閉、條目之查找 ══════════════════════════
    describe('集合之關閉與 AI 條目之查找', () => {

        it('closeStores:某一集合關閉失敗者續關其餘,最後彙整拋出(訊息列集合名與原因)', async () => {
            const closed = []
            const names = ['docs', 'sources', 'areas', 'frontier']
            const { closeStores } = createStoreOpener(resolveLmdbCfg({}, { db: `${root}/db` }, { keys: names }), names)
            const stores = Object.fromEntries(names.map((name) => [name, {
                close: async () => {
                    closed.push(name)
                    if (name === 'docs') throw 'EBUSY' // eslint-disable-line no-throw-literal
                    if (name === 'areas') throw new Error('已關閉')
                }
            }]))
            await assert.rejects(() => closeStores(stores), (e) => {
                assert.ok(e instanceof AggregateError)
                assert.equal(e.message, '集合關閉失敗：docs（EBUSY）、areas（已關閉）')
                assert.equal(e.errors.length, 2)
                return true
            })
            assert.deepEqual(closed, names, '全部集合皆已呼叫關閉')
        })

        it('chainFor:條目只認自有者,物件原型之名稱(constructor、toString)不是可用條目', () => {
            const ad = mkAdapter(`${root}/ws`, [rest('http://127.0.0.1:9', 'ok')]).ai
            assert.deepEqual(ad.chainFor({ use: 'rest:ok' }).map((x) => x.id), ['rest:ok'])
            for (const n of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
                assert.throws(() => ad.chainFor({ use: 'rest:ok', fallback: [n] }), /席位引用了不可用的條目/, n)
                assert.throws(() => ad.validateSeats({ s: { use: n } }), new RegExp(`席位引用了不可用的條目：${n}`), n)
            }
        })
    })

    // ══════════════════════════ F3、F4:評分核心 ══════════════════════════
    const CASES = { std: 'X1', v: 1, note: '單元測試', cases: ['甲', '乙', '丙'].map((text, i) => ({ id: `t${i}`, input: { text }, expect: { label: 'yes' }, why: '依據' })) }
    const okAi = (over = {}) => {
        const prompts = []
        return {
            prompts,
            callJson: async (prompt) => {
                prompts.push(prompt)
                return { ok: true, data: { label: 'yes' }, providerId: 'p', ...over }
            }
        }
    }
    const DEF = {
        id: 'topic',
        name: '題目(topic)',
        title: '題目評分',
        std: 'X1',
        v: 1,
        expectOf: (c) => c.expect.label,
        domainOf: () => ({}),
        promptOf: (cases) => `判斷：${cases.map((c) => c.input.text).join('、')}`,
        verdictOf: (data) => ({ cls: data?.label ?? null, valid: true, problem: '', fields: {} }),
    }
    const role = (over = {}) => defineBenchRole({ ...DEF, ...over })
    const asyncRole = (over = {}) => role({
        promptOf: async (cases) => {
            await new Promise((resolve) => setImmediate(resolve))
            return DEF.promptOf(cases)
        },
        ...over
    })
    const clock = { ...genClockTZ('Asia/Taipei'), iso8: () => NOW, stamp8: () => '20261004080000' }
    const strip = (r) => JSON.parse(JSON.stringify(r, (k, v) => (/^(ms|avgMs|avgMsAll)$/.test(k) ? undefined : v)))

    describe('評分核心:調度層之回傳無法判讀(F3)', () => {

        it('providerId 無法轉字串、回覆含 BigInt、讀取即拋錯之欄位:整次評比不中斷,其餘案照評', async () => {
            const bads = {
                providerId: { providerId: Object.create(null) },
                bigint: { data: { label: 1n } },
                getter: Object.defineProperty({}, 'data', {
                    enumerable: true,
                    get() {
                        throw new Error('讀不得')
                    }
                }),
            }
            for (const [name, bad] of Object.entries(bads)) {
                let i = 0
                const ai = { callJson: async () => (i++ === 0 ? (name === 'getter' ? Object.defineProperties({ ok: true, providerId: 'p' }, Object.getOwnPropertyDescriptors(bad)) : { ok: true, data: { label: 'yes' }, providerId: 'p', ...bad }) : { ok: true, data: { label: 'yes' }, providerId: 'p' }) }
                const r = await runBench(role(), { models: ['m'], cases: CASES, aiAdapter: ai, clock, runs: 1 })
                const runs = r.models[0].cases.map((c) => c.runs[0])
                assert.equal(runs.length, 3, name)
                assert.deepEqual(runs.slice(1).map((x) => x.cls), ['yes', 'yes'], name)
                assert.ok(typeof runs[0].providerId === 'string' && !runs[0].notRun, name)
                if (name === 'getter') assert.deepEqual([runs[0].callFail, /^調度層之回傳無法判讀：讀不得/.test(runs[0].error)], [true, true])
                assert.doesNotThrow(() => JSON.stringify(r), name)
            }
        })

        it('指紋之參數:帶 Symbol.toStringTag 之一般物件為有效之 vocab 與 roleOpt,不得當成未給', () => {
            const file = `${root}/cases.json`
            fs.writeFileSync(file, JSON.stringify(CASES), 'utf8')
            const r = role({ casesFile: file, domainOf: (vocab) => ({ kb: vocab?.kb || '' }), promptOf: (cases, d, ctx) => `${d.kb}${ctx.roleOpt?.tone || ''}判斷：${cases[0].input.text}` })
            const { promptFpOf } = createPromptFpCache()
            const tagged = (o) => Object.assign(Object.defineProperty({}, Symbol.toStringTag, { value: 'Tagged' }), o)
            assert.equal(promptFpOf(r, { vocab: tagged({ kb: '甲' }) }), promptFpOf(r, { vocab: { kb: '甲' } }))
            assert.notEqual(promptFpOf(r, { vocab: tagged({ kb: '甲' }) }), promptFpOf(r))
            assert.equal(promptFpOf(r, { roleOpt: tagged({ tone: '乙' }) }), promptFpOf(r, { roleOpt: { tone: '乙' } }))
            assert.notEqual(promptFpOf(r, { roleOpt: tagged({ tone: '乙' }) }), promptFpOf(r))
            // 直接呼叫 planBench 者同(promptFpOf 先複製其參數,不經同一判定)
            const fpOf = (o) => planBench(r, { cases: CASES, ...o }).promptFp
            assert.equal(fpOf({ vocab: tagged({ kb: '甲' }), roleOpt: tagged({ tone: '乙' }) }), fpOf({ vocab: { kb: '甲' }, roleOpt: { tone: '乙' } }))
            assert.throws(() => fpOf({ vocab: new Map() }), /vocab 須為物件/)
            assert.throws(() => fpOf({ roleOpt: new Map() }), /roleOpt 須為物件/)
        })
    })

    describe('使用端函數之等待(F4)', () => {

        it('promptOf 可回傳 Promise:送出之提示詞、指紋與評分結果同其同步版;planBench 於此回 Promise,同步角色照舊同步回傳', async () => {
            const a = okAi()
            const b = okAi()
            const sync = await runBench(role(), { models: ['m'], cases: CASES, aiAdapter: a, clock, runs: 1 })
            const got = await runBench(asyncRole(), { models: ['m'], cases: CASES, aiAdapter: b, clock, runs: 1 })
            assert.deepEqual(b.prompts, a.prompts)
            assert.deepEqual(b.prompts, ['判斷：甲', '判斷：乙', '判斷：丙'])
            assert.deepEqual(strip(got), strip(sync))
            const plan = planBench(asyncRole(), { cases: CASES })
            assert.ok(plan instanceof Promise)
            assert.deepEqual((await plan).pages, planBench(role(), { cases: CASES }).pages)
            assert.equal((await plan).promptFp, planBench(role(), { cases: CASES }).promptFp)
        })

        it('promptOf 所回之 Promise 拒絕或 resolve 為空白者:於任何 AI 呼叫之前即失敗(訊息指名頁)', async () => {
            const ai = okAi()
            await assert.rejects(() => runBench(asyncRole({ promptOf: async () => ' ' }), { models: ['m'], cases: CASES, aiAdapter: ai, clock }), /promptOf 須回傳非空字串（頁：t0）/)
            await assert.rejects(() => runBench(asyncRole({
                promptOf: async (cases) => {
                    if (cases[0].id === 't2') throw new Error('查不到')
                    return 'p'
                }
            }), { models: ['m'], cases: CASES, aiAdapter: ai, clock }), /查不到/)
            assert.deepEqual(ai.prompts, [])
        })

        it('命令列之開跑前預檢等待非同步之提示詞:組不出者以錯誤結束,不呼叫 AI', async () => {
            const file = `${root}/cases-cli.json`
            fs.writeFileSync(file, JSON.stringify(CASES), 'utf8')
            const ai = okAi()
            const kitOf = (promptOf) => defineBenchRoles({ roles: [role({ casesFile: file }), asyncRole({ id: 'later', casesFile: file, promptOf })], pickVocab: (v) => v, pickName: 'pick', vocabPrefix: 'x' })
            const run = (kit, out) => kit.runCli(['--models', 'm', '--runs', '1', '--out', `${root}/${out}`], { aiAdapter: ai, log: { info: () => {}, error: () => {} } })
            const unhandled = []
            const onUnhandled = (e) => unhandled.push(e)
            process.on('unhandledRejection', onUnhandled)
            try {
                const bad = kitOf(async () => {
                    throw new Error('詞彙庫連不上')
                })
                await assert.rejects(() => run(bad, 'out-bad'), /詞彙庫連不上/)
                await new Promise((resolve) => setImmediate(resolve))
            }
            finally {
                process.off('unhandledRejection', onUnhandled)
            }
            assert.deepEqual([ai.prompts, unhandled], [[], []], '後面角色組不出者,前面角色亦不開跑')
            await run(kitOf(async (cases) => `後段：${cases[0].input.text}`), 'out-ok')
            assert.deepEqual(ai.prompts, ['判斷：甲', '判斷：乙', '判斷：丙', '後段：甲', '後段：乙', '後段：丙'], '對照:組得出者照評')
        })

        it('提示詞指紋(promptFpOf)為同步契約:非同步角色回 null 並告知 onFail,不留未處理之拒絕', async () => {
            const file = `${root}/cases-fp.json`
            fs.writeFileSync(file, JSON.stringify(CASES), 'utf8')
            const fails = []
            const { promptFpOf } = createPromptFpCache({ onFail: (id, e) => fails.push([id, e.message]) })
            const unhandled = []
            const onUnhandled = (e) => unhandled.push(e)
            process.on('unhandledRejection', onUnhandled)
            try {
                assert.equal(promptFpOf(asyncRole({ casesFile: file })), null)
                assert.equal(promptFpOf(asyncRole({
                    id: 'bad',
                    casesFile: file,
                    promptOf: async () => {
                        throw new Error('x')
                    }
                })), null)
                for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve))
            }
            finally {
                process.off('unhandledRejection', onUnhandled)
            }
            assert.deepEqual(fails, [['topic', '角色之提示詞為非同步組出，指紋須同步取得'], ['bad', '角色之提示詞為非同步組出，指紋須同步取得']])
            assert.deepEqual(unhandled, [])
        })

        it('領域發現:置換之 domain 其 buildPrompt 可回傳 Promise,送給 AI 者為其結果', async () => {
            const prompts = []
            const base = createAreaDomain({})
            const { run } = areaEnv({
                domain: { ...base, buildPrompt: async (...a) => base.buildPrompt(...a) },
                callAI: async (p) => {
                    prompts.push(p)
                    return { ok: true, data: [] }
                },
            })
            await run()
            assert.equal(prompts.length, 1)
            assert.ok(typeof prompts[0] === 'string' && prompts[0].includes('市場情緒'), String(prompts[0]).slice(0, 80))
        })

        it('抓取物件之 run 把管道之 { signal } 交給自寫子階段', async () => {
            const got = []
            const signal = new AbortController().signal
            await runSubStages([{ name: 'a', run: async (ctx, o) => got.push(o.signal) }], { log: nullLogger() }, { signal })
            await runSubStages([{ name: 'a', run: async (ctx, o) => got.push(o.signal) }], { log: nullLogger() })
            assert.deepEqual(got, [signal, undefined], '未給者為 {},解構不拋錯')
        })
    })

    // ══════════════════════════ F5 ══════════════════════════
    describe('毀損之文字入庫(F5)', () => {

        it('docRecord 之標題、作者、feed 內文與健全閘之截段恆不含孤立代理字元;完整字元不動', () => {
            const r = docRecord({ url: 'https://x.example/1', title: `標題${LONE}`, author: `作者${LONE}`, feedText: `內文${LONE}🚀` }, { id: 's' }, { maxTextChars: 100 })
            assert.deepEqual([r.title, r.author, r.feedText], ['標題\uFFFD', '作者\uFFFD', '內文\uFFFD🚀'])
            assert.equal(cutAtChar(`${'甲'.repeat(3)}🚀乙`, 4), '甲甲甲')
            const leads = []
            createContentGate({
                minTextChars: 0,
                detectors: [{
                    id: 'x',
                    kind: 'paywall',
                    test: (c, env) => {
                        leads.push(env.lead(4), env.lead(5))
                        return null
                    }
                }]
            }).assess({ text: '甲甲甲🚀乙' })
            assert.deepEqual(leads, ['甲甲甲', '甲甲甲🚀'])
        })

        it('所拋之文字於入庫或入紀錄前截短者,恆不切開字元(🚀 之前綴長度差一,必有一種使切點落在字元中間)', async () => {
            const got = []
            for (const pad of ['', 'a']) {
                const text = pad + '🚀'.repeat(300)
                const boom = () => {
                    throw new Error(text)
                }
                // 子階段之摘要、處置帳之逐件錯誤、AI 回覆檢查函數之原因、領域發現之失敗文字
                const rep = await runSubStages([{ name: 's', onError: 'continue', run: async () => boom() }], { log: nullLogger() })
                got.push(['子階段', rep.s.summary])
                got.push(['處置帳', stockErrorOf('d', 'doc', new Error(text)).error])
                got.push(['回覆檢查', pickJsonReply('{"a":1}', boom).reason])
                got.push(['領域發現', (await areaEnv({ callAI: async () => boom() }).run()).detail.error])
                // 逐篇鏈異常(入庫)
                const docs = memStore([{ id: 'a', status: 'new', fetchTries: 0 }])
                await stageDetailFetch({ chain: [defineMw({ name: 'boom', handle: async () => boom() })] }).run({ deps: { stores: { docs }, settings: settingsOf(), clock: { iso8: () => NOW } }, log: nullLogger() })
                got.push(['逐篇鏈', (await docs.get('a')).lastError])
                const bad = [defineMw({ name: 'boom', handle: async () => boom() })]
                const sources = memStore([{ id: 's', name: 'S', kind: 'rss', url: 'https://x.example/f', status: 'active' }])
                const frontier = memStore([{ id: 'c', type: 'keyword', value: 'k', status: 'pending', hits: 1, addedAt: NOW }])
                const deps = { stores: { docs, sources, frontier }, settings: settingsOf(), clock: { iso8: () => NOW }, registry: { resolve: () => ({ id: 'f' }), label: () => 'f' } }
                await stageListFetch({ chain: bad }).run({ deps, log: nullLogger() })
                got.push(['逐來源鏈', (await sources.get('s')).lastError])
                await stageExpand({ chain: bad }).run({ deps, log: nullLogger() })
                got.push(['逐線索鏈', (await frontier.get('c')).lastError])
                const msg = makeMsg('source', { name: 'S', url: 'https://x.example', _fetcher: { id: 'f', timeoutMs: 1000, retries: 0, fetch: async () => boom() } })
                const lf = recLog()
                await composeChain([mwFetchList()])(msg, { deps: { settings: settingsOf() }, log: lf })
                got.push(['抓取失敗之日誌', lf.lines.join('\n')])
                for (const outcome of [{ ok: false, endpointFail: true, error: text }, { ok: false, error: text }]) {
                    const log = recLog()
                    await composeChain([mwSettleClue()])(makeMsg('clue', { id: 'c', type: 'keyword', value: 'k', _outcome: outcome }), { deps, log })
                    got.push(['線索日誌', log.lines.join('\n')])
                }
                // 孤兒瀏覽器:殺除失敗、暫存 profile 刪除失敗
                const dir = `${root}/playwright_chromiumdev_profile-AbC`
                const orphan = { name: 'chrome.exe', pid: 300, ppid: 999, createdMs: Date.parse('2026-10-03T00:00:00Z'), cmd: `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir=${dir.replaceAll('/', '\\')} --remote-debugging-pipe` }
                got.push(['殺除', (await sweepOrphanBrowsers({ listProcesses: () => [orphan], killTree: async () => boom(), tmpDir: root })).failed[0]?.error])
                let alive = [orphan]
                const swept = await sweepOrphanBrowsers({
                    listProcesses: () => alive,
                    killTree: async () => {
                        alive = []
                    },
                    removeDir: boom,
                    tmpDir: root
                })
                got.push(['刪 profile', swept.profiles.failed[0]?.error])
                // 瀏覽器子行程之暫存檔寫不進(父路徑為檔案;錯誤訊息含路徑)
                fs.writeFileSync(`${root}/block.txt`, 'x', 'utf8')
                const cli = await runBrowserCli('https://x.example/1', ['curl'], { capture: {}, tmpDir: `${root}/block.txt/${pad}${'🚀'.repeat(110)}`, runCli: async () => assert.fail('暫存檔寫不進者不得起子行程') })
                got.push(['瀏覽器暫存檔', cli.message])
            }
            for (const [at, s] of got) assert.ok(typeof s === 'string' && s.includes('🚀') && s.isWellFormed() && !s.includes('\uFFFD'), `${at}：${String(s).slice(-40)}`) // 原文完好:不得留下殘半或其替代字元
            // 帳檔之壞行:解析器之訊息自帶首字元之前半
            fs.writeFileSync(`${root}/bad.jsonl`, '🚀\n', 'utf8')
            const bad = []
            readJsonlRows(`${root}/bad.jsonl`, { onBad: (b) => bad.push(b) })
            assert.deepEqual(bad.map((b) => [b.line, b.error.length > 0 && b.error.isWellFormed()]), [[1, true]])
        })

        it('線索探測:端點回應毀損者,失敗文字之截短不切開字元', async () => {
            let body = ''
            const srv = http.createServer((q, s) => {
                s.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8' })
                s.end(body)
            })
            await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
            try {
                const base = `http://127.0.0.1:${srv.address().port}`
                const settings = settingsOf({ services: { bingNews: { base } } })
                for (const b of ['維護中', '🚀 維護中']) { // 後者:解析器之錯誤文字只含首字元之前半
                    body = b + ' '.repeat(600)
                    const r = await probeSearchEndpoints({ type: 'keyword', value: '市場情緒' }, { deps: { stores: { sources: memStore([]) }, settings, clock: { iso8: () => NOW } }, log: nullLogger() })
                    assert.deepEqual([r.ok, r.endpointFail], [false, true])
                    assert.ok(/^探測端點皆失敗：Bing News：市場情緒：./.test(r.error) && r.error.isWellFormed(), r.error)
                }
            }
            finally {
                srv.closeAllConnections()
                await new Promise((resolve) => srv.close(resolve))
            }
        })

        it('補全文落庫:頁面標題含孤立代理字元者換成 U+FFFD(整筆不得因此被儲存層拒收)', async () => {
            const docs = memStore([{ id: 'a', status: 'new' }])
            const msg = makeMsg('doc', { id: 'a', _tries: 1, _fetched: { ok: true, text: '內文'.repeat(60), title: `標題${LONE}`, extra: {} } })
            await composeChain([mwPersistOutcome()])(msg, { deps: { stores: { docs }, settings: settingsOf(), clock: { iso8: () => NOW } }, log: nullLogger() })
            const a = await docs.get('a')
            assert.deepEqual([a.status, a.title], ['raw', '標題\uFFFD'])
        })

        it('真實之 LMDB 與本機假站:feed 毀損處緊鄰 emoji 時,來源之計帳寫得進(記為抓取失敗而計連敗),不成為逐來源鏈異常', async () => {
            let body = ''
            const srv = http.createServer((q, s) => {
                s.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8' })
                s.end(body)
            })
            await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
            try {
                const base = `http://127.0.0.1:${srv.address().port}`
                const got = []
                for (const [i, b] of ['維護中', '🚀 維護中'].entries()) {
                    body = b + ' '.repeat(600)
                    const { flow } = buildTestCapture(`${root}/feed${i}`, { data: { seedSources: [] } })
                    const log = recLog()
                    await withStores(flow, async (stores) => {
                        await stores.sources.insertNew([{ id: 's1', name: 'S', kind: 'rss', url: `${base}/feed`, tier: 1, status: 'active' }])
                        await stageListFetch().run({ deps: { stores, registry: flow.info().registry, settings: settingsOf(), clock: genClockTZ('Asia/Taipei') }, log })
                        const s = await stores.sources.get('s1')
                        got.push([s.failCount, s.chainFails ?? 0, typeof s.lastFetchAt, s.lastError.length > 0 && s.lastError.isWellFormed()])
                    })
                }
                assert.deepEqual(got, [[1, 0, 'string', true], [1, 0, 'string', true]], '兩者同一結果')
            }
            finally {
                srv.closeAllConnections()
                await new Promise((resolve) => srv.close(resolve))
            }
        })
    })

    // ══════════════════════════ F6 ══════════════════════════
    describe('Markdown 之值壓成單行(F6)', () => {

        const EVIL = '甲\n# 假章\n| 假 | 列 |'

        it('剔除清單之說明文字:含換行者不另起標題', () => {
            const md = rowsToMd([], { note: EVIL })
            assert.ok(md.includes('甲 # 假章'), md)
            assert.ok(!md.split('\n').some((l) => l.startsWith('# 假章')), md)
        })

        it('評分報告:逐案、時間與限制類之值含換行或直線者不另起標題、不多出表格欄', async () => {
            const r = await runBench(role(), { models: ['m'], cases: CASES, aiAdapter: okAi(), clock, runs: 1 })
            const norm = benchMarkdown(r, role())
            const evil = structuredClone(r)
            Object.assign(evil.meta, Object.fromEntries(['std', 'v', 'cases', 'holdout', 'promptFp', 'startedAt', 'endedAt', 'timeoutMs', 'concurrency', 'stopAfterFails'].map((k) => [k, EVIL])), { models: [EVIL] })
            evil.models[0].score.pass = EVIL
            evil.models[0].general.total = EVIL
            evil.models[0].holdout.pass = EVIL
            evil.models[0].contract.valid = EVIL
            evil.models[0].calls.failed = EVIL
            evil.models[0].stopped = EVIL
            const md = benchMarkdown(evil, role())
            assert.equal(md.split('\n').length, norm.split('\n').length, md)
            evil.models[0].model = EVIL // 模型名亦在標題與表格內
            const renamed = benchMarkdown(evil, role())
            assert.equal(renamed.split('\n').length, norm.split('\n').length, renamed)
            assert.ok(!renamed.split('\n').some((l) => l.startsWith('# 假章')), renamed)
            const cols = (s) => s.split('\n').filter((l) => l.startsWith('| m |')).map((l) => l.replace(/\\\|/g, '').split('|').length)
            assert.deepEqual(cols(md), cols(norm))
        })
    })

    /**
     * 領域子階段之環境(記憶體集合;OpenAlex 與 AI 皆替身)
     * @param {Object} o 輸入 { areas, callAI, domain }
     * @returns {Object} 回傳 { deps, ctx, run }
     */
    function areaEnv(o) {
        const day = new Date(NOW_MS - 3 * 86400_000).toISOString()
        const stores = {
            notes: memStore(Array.from({ length: 25 }, (_, i) => ({ id: `n${i}`, title: `T${i}`, concepts: ['市場情緒'], createdAt: day, docId: `d${i}` }))),
            docs: memStore(Array.from({ length: 25 }, (_, i) => ({ id: `d${i}`, status: 'noted', sourceId: 'rss1' }))),
            areas: o.areas || memStore([]),
            sources: memStore([]),
            frontier: memStore([]),
        }
        const deps = {
            stores,
            settings: resolveSettings({ capture: { services: { openAlex: { base: 'http://oa.test' } }, discover: { everyHours: 24, windowDays: 30, minSupport: 20, minClueDocs: 3, candidatesPerCall: 8, minHits: 200, newPerDay: 2, rejectCooldownDays: 30, ai: { use: 'x:y' } } } }),
            clock: { iso8: () => NOW },
            dirs: { knowledge: `${root}/areas` },
            seen: { idOf: (u) => `id:${u}` },
            data: { vocab: null },
        }
        fs.mkdirSync(`${root}/areas`, { recursive: true })
        const ctx = { deps, log: recLog() }
        const st = stageAreas({ now: () => NOW_MS, fetchWebByCurl: async () => ({ status: 'error', message: 'no net' }), ...(o.callAI ? { callAI: o.callAI } : {}), ...(o.domain ? { domain: o.domain } : {}) })
        return { deps, ctx, run: () => st.run(ctx) }
    }
})
