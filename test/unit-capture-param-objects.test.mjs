// unit-capture-param-objects.test.mjs — 參數物件之判型(core/util/paramObj 之 isParamObj)
// 規則(出自 core/util/paramObj 檔頭;規則帳本 GEN-29):
//   P1 帶 Symbol.toStringTag 之一般物件為參數物件:其鍵照用,不當成未給(選項全數失效)亦不拒收
//   P2 不認得之鍵之檢核同以此判:打錯之鍵不得因該標記而不被發現
//   P3 bench 各入口之參數物件、題組、詞彙同以此判
//   P4 原始碼內不得再以 isobj 判參數物件(isobj 只用於資料:記錄、AI 回覆、JSON 讀回之列)
// 執行:自套件根 npx mocha test/unit-capture-param-objects.test.mjs(暫存 test/_tmp/capture-param-objects-<pid>,測完即刪;不連網、不呼叫 AI)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { nullLogger } from './tools/nullLogger.mjs'
import { memStore } from './tools/memStore.mjs'
import { applyTaps, mergeTaps, makeMsg, stageFields, stdReport, runChainOverMsgs, defineMw } from '../src/core/kernel.mjs'
import { unknownKeysProblem, checkKeys } from '../src/core/util/values.mjs'
import { strictReader } from '../src/core/captureOptions.mjs'
import { resolveSettings } from '../src/core/settingsDefault.mjs'
import { runtimeCfgOf } from '../src/core/runtime.mjs'
import { expandDirs } from '../src/core/dirs.mjs'
import { resolveDirsCfg, resolvePromptsCfg, mergeDomains, resolveDataCfg, checkStageConfig, checkOptionalCollections, resolveLmdbCfg, aiEventLoggersOf, assemblyInfoOf, featuresOnOf } from '../src/core/assemblyKit.mjs'
import { resolveVocab } from '../src/core/vocab/vocabDefault.mjs'
import { vocabHeadOf, pickVocabKeys } from '../src/core/vocab/vocabKit.mjs'
import { createNetGuard, netProbeUrlsOf } from '../src/core/util/netGuard.mjs'
import { readJsonlRows } from '../src/core/util/jsonl.mjs'
import { gateDetectorProblems, importGateDetectors, importAdapters } from '../src/core/util/injectables.mjs'
import { captureCallMsOf } from '../src/core/util/stageReserve.mjs'
import { docRecord } from '../src/core/util/records.mjs'
import { createProviderHealth } from '../src/core/ai/providerHealth.mjs'
import { reservedAiCallOf } from '../src/core/ai/reservedCall.mjs'
import { createAiAdapter } from '../src/core/ai/adapter.mjs'
import { slimTerminalDocs } from '../src/core/stores/docPolicy.mjs'
import { archiveDocText } from '../src/core/stores/docTexts.mjs'
import { appendRollbackRow } from '../src/core/stores/stockLedger.mjs'
import { putHold, holdStockUnfixable } from '../src/core/stores/holds.mjs'
import { settleClue } from '../src/core/stores/frontierPolicy.mjs'
import { arxivSearchUrl, expandSeeds } from '../src/fetchers/endpoints.mjs'
import { fetchArticle } from '../src/fetchers/articleParse.mjs'
import { runBrowserLadder } from '../src/fetchers/browserLadder.mjs'
import { createOpenAlexAuth } from '../src/fetchers/openAlexNet.mjs'
import { isMojibakeText, formatNoiseOf, createContentGate, gateVersionOf, gridAbstractCheck } from '../src/stores/contentGate.mjs'
import { createHealthGates } from '../src/stores/healthRecheck.mjs'
import { ladderFor, refetchRequestOf } from '../src/stores/fetchPolicy.mjs'
import { recordSourceChainFail, recordSourceOutcome } from '../src/stores/sourcePolicy.mjs'
import { gridSourceOf, syncSeedAreas, renderAreasMd, areaCountsOf, areaQualityCfgOf } from '../src/stores/areaPolicy.mjs'
import { judgeFromDocs } from '../src/stages/collectHelpers.mjs'
import { stageListFetch } from '../src/stages/listFetchStage.mjs'
import { mwProbe } from '../src/stages/expandStage.mjs'
import { stageAreas } from '../src/stages/areaStage.mjs'
import { rowsToMd, rejectListOf } from '../src/rejects.mjs'
import { standardsCountsOf, auditCaptureStandards } from '../src/standards/audit.mjs'
import { planCs10Fix, applyCs10Fix, verifyCs10Chain, rollbackCs10Fix } from '../src/standards/cs10Fix.mjs'
import { planCs12Fix, applyCs12Fix, verifyCs12Chain, rollbackCs12Fix } from '../src/standards/cs12Fix.mjs'
import { deadMatcher, reviveDeadDocs } from '../src/ops/reviveDocs.mjs'
import { createCaptureObject } from '../src/captureObject.mjs'
import { conceptFoldsOf } from '../src/captureRuntime.mjs'
import { createKnowledgeCapture } from '../src/createKnowledgeCapture.mjs'
import { defineBenchRole, planBench, runBench, runBenchCli, inputVocabProblemsOf } from '../src/bench/benchKit.mjs'
import { defineBenchRoles } from '../src/bench/benchRoles.mjs'
import { createPromptFpCache } from '../src/bench/promptFp.mjs'
import { writeBenchReport, mergeBenchBoard } from '../src/bench/report.mjs'
import { writeAreaBenchReport, mergeAreaBenchBoard } from '../src/bench/areaBench.mjs'

const AT = '2026-10-06T12:00:00+08:00'

/** 帶標記之一般物件(標記不可列舉;內容同 o) */
const tagged = (o) => Object.assign(Object.defineProperty({}, Symbol.toStringTag, { value: 'Tagged' }), o)

/** 取結果或錯誤訊息(兩者皆供比對) */
const outcome = async (f) => {
    try {
        return { value: await f() }
    }
    catch (e) {
        return { error: e.message }
    }
}

describe('unit-capture-param-objects', function() {

    this.timeout(60_000)

    let root = ''
    before(() => {
        root = tmpRoot('capture-param-objects')
        fs.mkdirSync(root, { recursive: true })
        fs.writeFileSync(`${root}/bad.jsonl`, '{"a":1}\nnot json\n')
    })
    after(() => removeRoots([root]))

    // 名稱 → [呼叫 (參數物件) => 可比對之結果, 內容]:內容之效果須看得出來(與 {} 之結果不同),帶標記者與不帶者結果相同
    const noop = defineMw({ name: 'a', handle: async (msg, ctx, next) => next(msg) })
    const chain = [noop]
    const clue = { type: 'other', value: 'x' }
    const doc = { status: 'raw', textFrom: 'article' }
    const src = () => ({ id: 's1', name: 'S', chainFails: 1 })
    const TABLE = {
        'applyTaps': [(o) => applyTaps(chain, { nope: { before: noop } }, o), { chainName: '甲鏈' }],
        'mergeTaps 前者': [(o) => Object.keys(mergeTaps(o, undefined, 'x') ?? {}), { a: { before: [noop] } }],
        'mergeTaps 後者': [(o) => Object.keys(mergeTaps(undefined, o, 'x') ?? {}), { a: { before: [noop] } }],
        'makeMsg': [(o) => makeMsg('t', {}, o).meta.stage, { stage: 'x' }],
        'stageFields': [(o) => stageFields(o, { name: 'n' }).enabled, { enabled: false }],
        'stdReport': [(o) => stdReport(o), { ok: false, stats: { in: 2 } }],
        'runChainOverMsgs': [async (o) => runChainOverMsgs({ chain, msgs: [makeMsg('t', {})], ...o, [Symbol.toStringTag]: o[Symbol.toStringTag] }), { ctx: { deps: {}, log: nullLogger() }, msgs: [null] }],
        'resolveSettings': [(o) => resolveSettings(o).capture.sources.perRun, { capture: { sources: { perRun: 3 } } }],
        'runtimeCfgOf': [(o) => runtimeCfgOf(o).scheduleLimitMin, { scheduleLimitMin: 65 }],
        'expandDirs': [(o) => expandDirs('c:/kb', o).notes ?? expandDirs('c:/kb', o).log, { log: 'd:/x/log' }],
        'expandDirs 追加目錄': [(o) => expandDirs('c:/kb', {}, o).notes, { notes: 'knowledge/notes' }],
        'resolveDirsCfg': [(o) => resolveDirsCfg('c:/kb', o, { notes: 'knowledge/notes' }).notes, { notes: 'd:/vault' }],
        'resolvePromptsCfg': [(o) => Object.keys(resolvePromptsCfg(o, { area: { params: '(a)' } })), { area: () => 'p' }],
        'mergeDomains': [(o) => mergeDomains({ a: { buildPrompt: () => 'p', vocab: {} } }, o).a.buildPrompt(), { a: { buildPrompt: () => 'q', vocab: {} } }],
        'resolveDataCfg': [(o) => resolveDataCfg(o).vocab, { vocab: { domain: '天文學' } }],
        'checkStageConfig': [(o) => checkStageConfig(undefined, o, ['listFetch']), { nope: {} }],
        'checkOptionalCollections': [(o) => checkOptionalCollections(o), { notes: { value: true, label: '筆記' } }],
        'resolveLmdbCfg': [(o) => resolveLmdbCfg(o, { db: 'c:/kb/db' }, { keys: ['docs'] }).cls, { cls: { docs: 'myDocs' } }],
        'aiEventLoggersOf': [(o) => {
            const lines = []
            aiEventLoggersOf({ warn: (m) => lines.push(m) }, { timeZone: 'UTC' }, o).onPool({ providerId: 'p', first: 0, last: 0, n: 1, resetUtcHour: 0 })
            return lines
        }, { lang: 'ar-EG' }],
        'assemblyInfoOf': [(o) => assemblyInfoOf(o).collections, { collections: ['docs'], runtime: {} }],
        'resolveVocab': [(o) => resolveVocab(o).domain, { domain: '天文學' }],
        'vocabHeadOf': [(o) => vocabHeadOf(o, ['domain']), { domain: '天文學' }],
        'pickVocabKeys': [(o) => pickVocabKeys(o, ['domain']), { domain: '天文學' }],
        'createNetGuard': [async (o) => createNetGuard(o).confirmDown(), { urls: ['https://a.example'], probe: async () => ({ reachable: false, httpCode: 0, message: 'x' }) }],
        'netProbeUrlsOf': [(o) => netProbeUrlsOf(o), { network: { probeUrls: ['https://p.example/'] } }],
        'readJsonlRows': [(o) => {
            const bad = []
            readJsonlRows(`${root}/bad.jsonl`, { ...o, ...(o.onBad ? { onBad: (x) => bad.push(x.line) } : {}), [Symbol.toStringTag]: o[Symbol.toStringTag] })
            return bad
        }, { onBad: true }],
        'gateDetectorProblems': [(o) => gateDetectorProblems([{ id: 'a', kind: 'paywall', test: () => null }], o).length, { requireModule: true }],
        'docRecord': [(o) => docRecord({ url: 'https://e.example/a', title: 'T' }, src(), o).collectedAt, { nowIso: AT }],
        'createProviderHealth': [(o) => createProviderHealth(o).snapshot().threshold, { threshold: 7 }],
        'reservedAiCallOf': [(o) => reservedAiCallOf((p, c, x) => x, { shouldStop: (ms) => ms > 220000, remainingMs: () => 220000 }, { firstMs: 360000 })('p', () => true, o), { startMs: 120000 }],
        'createAiAdapter 之 callJson': [async (o) => (await createAiAdapter({ ai: resolveSettings({}).ai, workspace: `${root}/ws` }).callJson('p', () => true, o)).error, { spec: { use: 'nope:x' } }],
        'archiveDocText': [async (o) => {
            const st = memStore([])
            await archiveDocText(st, { id: 'd', text: '甲', status: 'raw', textFrom: 'article' }, AT, o)
            return (await st.get('d')).rawFrom
        }, { raw: '原始', rawFrom: 'article' }],
        'slimTerminalDocs': [async (o) => (await slimTerminalDocs(memStore([{ id: 'd', status: 'dead', text: '甲' }]), { ...o, [Symbol.toStringTag]: o[Symbol.toStringTag] })).slimmed, { terminalStatuses: ['dead'] }],
        'appendRollbackRow': [(o) => {
            const f = `${root}/rb-${Math.random()}.jsonl`
            appendRollbackRow(f, { seq: 1, id: 'd', object: 'doc', at: AT, stds: ['CS10'] }, AT, o)
            return readJsonlRows(f)[0].why
        }, { why: '註' }],
        'arxivSearchUrl': [(o) => arxivSearchUrl('k', o), { categories: ['cs.LG'] }],
        'expandSeeds': [(o) => expandSeeds(o, { nowIso: AT }).map((s) => s.name), { gridTopics: [['模型評估', 'model evaluation']] }],
        // 網址為本機之未開埠:替身未被取用時亦不連外
        'fetchArticle': [async (o) => (await fetchArticle('http://127.0.0.1:9/', o)).reason, { _fetchers: { curl: async () => ({ status: 'error', reason: 'stub', message: 'x' }) } }],
        'runBrowserLadder': [async (o) => (await runBrowserLadder('https://e.example/a', ['curl'], o)).status, { fetchWeb: async () => ({ status: 'success', content: '黑洞', title: '黑' }), gate: { assess: () => ({ ok: true }) } }],
        'createOpenAlexAuth': [(o) => {
            const a = createOpenAlexAuth(['k'], o)
            a.reject(0, 401)
            return a.invalid().message
        }, { envName: 'MY_KEYS' }],
        'isMojibakeText': [(o) => isMojibakeText('甲�乙', o), { min: 1, perK: 0 }],
        'formatNoiseOf': [(o) => formatNoiseOf('x'.repeat(50), o), { maxSaneChars: 10 }],
        'createContentGate': [(o) => createContentGate(o).assess({ text: '短文' }).ok, { minTextChars: 1 }],
        'gateVersionOf': [(o) => gateVersionOf(o), { minTextChars: 1 }],
        'createHealthGates': [(o) => createHealthGates(o).version, { minTextChars: 1 }],
        'gridAbstractCheck': [(o) => gridAbstractCheck('甲'.repeat(10), o).ok, { fullLength: 5000 }],
        'ladderFor': [(o) => ladderFor('timeout', o), { camofoxEnabled: false, crossRound: true }],
        'refetchRequestOf': [(o) => refetchRequestOf(doc, o), { capture: { browser: { perRun: 3 } }, nowIso: 'T', note: '亂碼' }],
        'recordSourceChainFail': [async (o) => {
            const st = memStore([src()])
            await recordSourceChainFail(st, src(), o)
            return (await st.get('s1')).lastError
        }, { nowIso: AT, error: '鏈拋錯' }],
        'conceptFoldsOf 之語言設定': [(o) => conceptFoldsOf(undefined, o).fold, { han: false }],
        'recordSourceOutcome 之 outcome': [async (o) => {
            const st = memStore([src()])
            await recordSourceOutcome(st, src(), o, { nowIso: AT })
            return (await st.get('s1')).okCount ?? null
        }, { ok: true, itemCount: 1 }],
        'settleClue 之 outcome': [(o) => settleClue(memStore([]), { id: 'c1' }, o), { ok: true }],
        'putHold 之登錄': [(o) => putHold(memStore([]), o, AT), { object: 'doc', oid: 'd1', std: 'S1', reason: '甲', next: '乙' }],
        'putHold 之 ctx': [async (o) => (await putHold(memStore([]), { object: 'doc', oid: 'd1', std: 'S1', reason: '甲', next: '乙', ctx: o }, AT)).ctx, { v: 1 }],
        'featuresOnOf 之功能': [(o) => featuresOnOf([o, null], {}, { enabled: ['x'] }).length, { key: 'x' }],
        'captureCallMsOf 之席位陣列': [(o) => captureCallMsOf({ ai: {} }, [o, null]), { timeoutMs: 9000 }],
        'importGateDetectors 之規格': [async (o) => (await importGateDetectors([o], [])).map((d) => d.id), { id: 'x', module: 'data:text/javascript,export default { id: "x" }' }],
        'gridSourceOf': [(o) => gridSourceOf({ label: '黑洞', query: 'q', origin: 'seed' }, o).addedAt, { nowIso: AT }],
        'syncSeedAreas': [async (o) => {
            const st = memStore([])
            await syncSeedAreas(st, [['黑洞', 'q']], o)
            return (await st.select()).map((a) => a.createdAt)
        }, { nowIso: AT }],
        'renderAreasMd': [(o) => renderAreasMd([], new Map(), o), { nowIso: AT }],
        'areaCountsOf': [(o) => areaCountsOf([{ id: 'a', origin: 'seed', status: 'active' }], new Map([['a', { id: 'a', judged: 10, yielded: 0 }]]), o).seedWatch.length, { areaQuality: { lowYieldRate: 0.3, minJudged: 6 } }],
        'areaQualityCfgOf': [(o) => areaQualityCfgOf({ capture: { sources: o } }).minJudged, { cullMinJudged: 9 }],
        'judgeFromDocs': [(o) => judgeFromDocs([{ sourceId: 's1', status: 'noted', notedAt: '2026-01-01T00:00:00Z' }], o), { since: new Map([['s1', AT]]) }],
        'rowsToMd': [(o) => rowsToMd([], o), { counts: { a: 3 }, pending: { total: 5 } }],
        'standardsCountsOf': [(o) => standardsCountsOf({ standards: {} }, o).ms, { ms: 5 }],
        'rejectListOf 之 capture': [async (o) => (await rejectListOf({ docs: memStore([]) }, { objects: 'docs', capture: o })).rows?.length ?? 0, null],
        'stageListFetch 之 sourcePolicy': [(o) => stageListFetch({ sourcePolicy: o }), { nope: 1 }],
        'mwProbe 之 ingest': [(o) => mwProbe({ ingest: o }).name, { filter: 5 }],
        'stageAreas 之 domain': [(o) => stageAreas({ domain: o }).name, null],
        'createCaptureObject 之子階段 opt': [(o) => createCaptureObject({ areas: o }).name, { enabled: 'x' }],
    }

    describe('P1 帶標記之參數物件:與不帶標記者同一結果', () => {

        for (const [name, [call, body]] of Object.entries(TABLE)) {
            it(name, async () => {
                const got = await outcome(() => call(tagged(body || {})))
                const plain = await outcome(() => call({ ...(body || {}) }))
                assert.deepEqual(JSON.stringify(got), JSON.stringify(plain))
                // 對照:內容確有作用(否則「當成未給」亦會相同);內容為 null 者只驗不拒收
                if (body) assert.notEqual(JSON.stringify(plain), JSON.stringify(await outcome(() => call({}))), '對照:內容有作用')
            })
        }

        it('holdStockUnfixable:帶標記之登錄亦於呼叫當下取定(等待期間外部改其內容,登錄者不變)', async () => {
            const got = []
            for (const wrap of [tagged, (o) => o]) {
                const h = wrap({ object: 'doc', oid: 'd1', std: 'S1', detail: '原文不可得', next: '重送' })
                const st = memStore([])
                const get = async (id) => {
                    h.next = '已改'
                    return st.get(id)
                }
                await holdStockUnfixable({ ...st, get }, h, { at: AT })
                got.push((await st.get('doc:d1:S1')).next)
            }
            assert.deepEqual(got, ['重送', '重送'])
        })

        it('自訂件之模組匯出帶標記之物件者照收(健全閘偵測器、站台 adapter)', async () => {
            const module = 'data:text/javascript,export default Object.assign(Object.defineProperty({}, Symbol.toStringTag, { value: "T" }), { id: "x" })'
            for (const load of [(l) => importGateDetectors(l, []), importAdapters]) assert.deepEqual((await load([{ id: 'x', module }])).map((d) => d.id), ['x'])
        })

        it('集合物件(stores)帶標記者照收:各存量處置、掃描、匯出、回填', async () => {
            const docs = () => tagged(memStore([{ id: 'd1', status: 'dead', url: 'https://e.example/a' }]))
            const list = {
                auditCaptureStandards: (st) => auditCaptureStandards({ stores: st }),
                planCs10Fix: (st) => planCs10Fix(st),
                applyCs10Fix: (st) => applyCs10Fix(st, { groups: [] }, { at: AT }),
                verifyCs10Chain: (st) => verifyCs10Chain(st, []),
                rollbackCs10Fix: (st) => rollbackCs10Fix(st, [], { at: AT }),
                planCs12Fix: (st) => planCs12Fix(st),
                applyCs12Fix: (st) => applyCs12Fix(st, { clues: [], areas: [], unfixable: [] }, { at: AT }),
                rollbackCs12Fix: (st) => rollbackCs12Fix(st, [], { at: AT }),
                rejectListOf: (st) => rejectListOf(st, { nowMs: 0 }),
                reviveDeadDocs: (st) => reviveDeadDocs(st, { match: () => true, nowIso: AT }),
            }
            for (const [name, call] of Object.entries(list)) {
                const all = () => ({ docs: docs(), areas: memStore([]), frontier: memStore([]), sources: memStore([]), holds: memStore([]) })
                const got = await outcome(() => call(tagged(all())))
                assert.equal(got.error, undefined, `${name}：${got.error}`)
                assert.deepEqual(JSON.stringify(got), JSON.stringify(await outcome(() => call(all()))), name)
            }
            // verifyCs12Chain:非物件時各集合視為未開,帶標記者不得落入該分支
            const row = { object: 'clue', id: 'c1', stds: ['CS12'], before: { type: 'a' }, after: { type: 'b' }, at: AT }
            const st = { frontier: memStore([{ id: 'c1', type: 'b' }]) }
            assert.deepEqual(await verifyCs12Chain(tagged(st), [row]), await verifyCs12Chain(st, [row]))
            assert.notDeepEqual(await verifyCs12Chain({}, [row]), await verifyCs12Chain(st, [row]), '對照:集合有作用')
        })

        it('mwProbe 對無探測器之線索型別照回(對照用之資料物件不受影響)', () => assert.equal(clue.type, 'other'))
    })

    describe('P2 不認得之鍵', () => {

        it('unknownKeysProblem、checkKeys、strictReader、deadMatcher、createKnowledgeCapture:帶標記者之錯鍵照報,訊息同不帶者', () => {
            assert.equal(unknownKeysProblem(tagged({ limti: 1 }), ['limit'], 'opt'), 'opt 含不認得之鍵：limti（可用：limit）')
            assert.throws(() => checkKeys(tagged({ limti: 1 }), ['limit'], 'opt'), /^Error: opt 含不認得之鍵：limti（可用：limit）$/)
            assert.throws(() => strictReader('f', tagged({ limti: 1 }), 'opt', ['limit']), /f 之 opt 含不認得之鍵：limti/)
            assert.throws(() => deadMatcher(tagged({ host: 'example.com', class: 'x' })), /含不認得之鍵：class/)
            for (const cfg of [{ workDir: root, stagse: [] }, { workDir: root, dirs: tagged({ notse: 'x' }) }]) assert.throws(() => createKnowledgeCapture(tagged(cfg)), /含不認得之鍵：(stagse|notse)/)
            assert.equal(unknownKeysProblem(tagged({ limit: 1 }), ['limit']), '')
        })

        it('設定:帶標記之節之錯鍵照報、值照用', () => {
            assert.throws(() => resolveSettings(tagged({ capture: tagged({ sources: tagged({ perRnu: 1 }) }) })), /perRnu/)
            assert.equal(resolveSettings({ capture: { browser: tagged({ camofox: tagged({ enabled: true }) }) } }).capture.browser.camofox.enabled, true)
        })
    })

    describe('P3 bench 各入口', () => {

        const CASES = { std: 'X', v: 1, note: '', cases: [{ id: 'a', input: { text: '甲' }, expect: 'yes', why: 'x' }] }
        const DEF = {
            id: 't',
            name: 't',
            title: 't',
            std: 'X',
            v: 1,
            expectOf: (c) => c.expect,
            domainOf: (vocab) => ({ vocab }),
            vocabOf: (c) => c.input.vocab,
            promptOf: (cases, domain) => `${cases.map((c) => c.input.text).join(',')}｜${domain.vocab?.domain ?? '-'}`,
            verdictOf: () => ({ cls: 'yes', valid: true, problem: '', fields: {} }),
        }
        const ai = { callJson: async () => ({ ok: true, data: 'x', providerId: 'm', attempts: 1 }) }

        it('planBench:參數物件、題組、題組內之詞彙', () => {
            const role = defineBenchRole(DEF)
            assert.equal(planBench(role, tagged({ cases: CASES })).pages[0].prompt, '甲｜-')
            assert.equal(planBench(role, { cases: tagged(CASES) }).pages.length, 1)
            const own = { ...CASES, cases: [{ ...CASES.cases[0], input: { text: '甲', vocab: tagged({ domain: '天文' }) } }] }
            assert.equal(planBench(role, { cases: own }).pages[0].prompt, '甲｜天文', '案自帶之詞彙')
            assert.deepEqual(inputVocabProblemsOf({ input: { vocab: tagged({ domain: '天文' }) } }, () => {}), [])
        })

        it('defineBenchRole、defineBenchRoles:定義物件', () => {
            assert.equal(defineBenchRole(tagged({ ...DEF, callOpt: tagged({ a: 1 }) })).callOpt.a, 1)
            const roles = [defineBenchRole(DEF)]
            const def = { roles, pickVocab: () => ({}), pickName: 'p', vocabPrefix: 'v' }
            assert.deepEqual(Object.keys(defineBenchRoles(tagged(def))), Object.keys(defineBenchRoles(def)))
        })

        it('runBench、writeBenchReport、mergeBenchBoard、runBenchCli:選項照用(不另建調度層)', async () => {
            const role = defineBenchRole(DEF)
            const clock = tagged({ iso8: () => AT, stamp8: () => '20261006120000' })
            const result = await runBench(role, tagged({ models: ['m'], cases: CASES, runs: 1, aiAdapter: tagged(ai), clock }))
            assert.equal(result.models.length, 1)
            assert.equal(result.meta.startedAt ?? result.meta.at, AT, '時鐘為所給者')
            const r = writeBenchReport(tagged(result), `${root}/out`, tagged({ role, name: 'demo' }))
            assert.ok(r.files.md.endsWith('demo.md'))
            assert.equal(mergeBenchBoard(`${root}/board.csv`, result, tagged({ role })).file, path.resolve(`${root}/board.csv`))
            fs.writeFileSync(`${root}/cases.json`, JSON.stringify(CASES))
            const said = []
            const inject = tagged({ aiAdapter: tagged(ai), log: tagged({ info: (m) => said.push(m), error: (m) => said.push(m) }) })
            const cli = await runBenchCli(role, ['--models', 'm', '--cases', `${root}/cases.json`, '--runs', '1', '--out', `${root}/cli`], inject)
            assert.equal(cli.result.models[0].model, 'm')
            assert.ok(said.length > 0, '日誌為所注入者')
        })

        it('writeAreaBenchReport、mergeAreaBenchBoard:選項照用(名稱、工作目錄)', async () => {
            const result = { meta: {}, models: [] }
            for (const f of [(o) => writeAreaBenchReport(result, `${root}/area`, o), (o) => mergeAreaBenchBoard(`${root}/area.csv`, result, o)]) {
                const a = await outcome(() => f(tagged({ name: 'demo', workspace: 'w' })))
                assert.deepEqual(JSON.stringify(a), JSON.stringify(await outcome(() => f({ name: 'demo', workspace: 'w' }))))
            }
        })

        it('createPromptFpCache:onFail 與 promptFpOf 之參數物件', () => {
            const fails = []
            const file = `${root}/fp-cases.json`
            fs.writeFileSync(file, JSON.stringify(CASES))
            const role = defineBenchRole({ ...DEF, casesFile: file })
            const { promptFpOf } = createPromptFpCache(tagged({ onFail: (id) => fails.push(id) }))
            assert.equal(promptFpOf(role, tagged({ vocab: tagged({ domain: '天文' }) })), promptFpOf(role, { vocab: { domain: '天文' } }))
            assert.notEqual(promptFpOf(role, tagged({ vocab: { domain: '天文' } })), promptFpOf(role, {}), '詞彙有作用')
            const bad = defineBenchRole({ ...DEF, id: 'u', casesFile: file, promptOf: () => '' })
            assert.equal(promptFpOf(bad, {}), null)
            assert.deepEqual(fails, ['u'], 'onFail 為所給者')
        })
    })

    // 資料之判型全表(檔 → isobj 之引數):集合之記錄、處置帳列、AI 回覆、JSON 讀回之值、抓取之結果。新增資料判型者於此加一項;參數物件用 isParamObj
    const DATA = {
        'core/ai/adapter.mjs': ['r', 'r.integrateDetail', 's', 'st', 't?.byKey'],
        'core/assemblyKit.mjs': ['ev'],
        'core/ops/runSummary.mjs': ['j', 'st?.sub?.[subName]'],
        'core/stores/docTexts.mjs': ['a', 'doc'],
        'core/stores/holds.mjs': ['cur', 'h', 'r.before', 'r?.before?.hold', 'was'],
        'core/stores/stockLedger.mjs': ['(傳入)', 'o', 'row.before', 'row?.after', 'row?.before'],
        'core/stores/stockRun.mjs': ['row.before', 'v'],
        'core/util/jsonl.mjs': ['r'],
        'core/util/paramObj.mjs': ['v'],
        'core/util/records.mjs': ['fields', 'src'],
        'core/util/values.mjs': ['v'],
        'fetchers/browserFetcher.mjs': ['r', 'r.evidence'],
        'fetchers/defaultFetchers.mjs': ['src'],
        'fetchers/openAlexNet.mjs': ['r'],
        'ops/refetchSources.mjs': ['rec'],
        'rejects.mjs': ['r?.extra', 'row', 'x'],
        'stages/areaStage.mjs': ['a.validation', 'j', 'p?.abstract_inverted_index'],
        'stages/detailFetchStage.mjs': ['counts', 'f?.extra?.evidence', 'r.evidence'],
        'stages/expandStage.mjs': ['clue'],
        'stages/listFetchStage.mjs': ['src._dropped'],
        'standards/audit.mjs': ['a', 'find', 'r.ai', 'r.counts', 'r.standards', 'rep', 's', 'scan?.ai', 'scan?.standards'],
        'standards/cs10Fix.mjs': ['r', 'r.after', 'r.before'],
        'standards/cs12Fix.mjs': ['r', 'r.after', 'r.before'],
        'stores/areaPolicy.mjs': ['src'],
        'stores/fetchPolicy.mjs': ['f'],
        'stores/sourcePolicy.mjs': ['src'],
    }

    it('P4 原始碼:isobj 只用於資料(上表),其餘一律 isParamObj', () => {
        const S = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
        const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
        const usesOf = (text) => [...new Set(text.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)|^import /.test(l))
            .flatMap((l) => [...l.replace(/\s\/\/ .*$/, '').matchAll(/\bisobj\b(?:\(([^()]*(?:\([^()]*\))?[^()]*)\))?/g)].map((m) => m[1] ?? '(傳入)')))].sort()
        assert.deepEqual(usesOf('import isobj from \'x\'\n // isobj(a)\nif (isobj(opt) || isobj(f(1).b)) l.filter(isobj)'), ['(傳入)', 'f(1).b', 'opt'], '判準自檢')
        const got = Object.fromEntries(walk(S).filter((f) => f.endsWith('.mjs')).map((f) => [path.relative(S, f).replace(/\\/g, '/'), usesOf(fs.readFileSync(f, 'utf8'))]).filter(([, l]) => l.length))
        assert.deepEqual(got, DATA)
    })
})
