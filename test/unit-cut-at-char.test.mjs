// unit-cut-at-char.test.mjs — 截斷後入庫之文字不切開字元:各截斷站點之接線
// 規則(出自 core/util/text.cutAtChar 檔頭與規則帳本 CORE-12):
//   ①截斷後要入庫之文字一律經 cutAtChar:切點落在代理對中間者少取一個碼元,結果不留孤立代理字元(儲存層會拒收整筆);上限之單位照舊(UTF-16 碼元)
//   ②記長度之欄(textLength)＝實際存入之長度;截斷前之原長(fullLength、feedFullLength)照舊
//   ③切點不在代理對中間者與直接截斷逐字相同
//   ④須先壓成單行者先 oneline(值, null)(只壓行不截斷)再 cutAtChar,不以 oneline 之第二引數截斷(它按碼元切、並補「...」)
// cutAtChar 本身之行為另見 unit-core-text;本檔逐站點以「上限處恰為代理對前半」之輸入驗證
// 執行:自套件根 npx mocha test/unit-cut-at-char.test.mjs(多數為記憶體集合與替身;線索探測與領域發現兩組以真實資料庫,
//   暫存 test/_tmp/cut-at-char-*,測完即刪,站台為本機臨時埠;不連外網、不開瀏覽器)

import assert from 'node:assert/strict'
import http from 'node:http'
import { createRequire } from 'node:module'
import { memStore } from './tools/memStore.mjs'
import { nullLogger } from './tools/nullLogger.mjs'
import { rss, rssItem } from './tools/fakeSite.mjs'
import { settingsOf, buildTestCapture, tmpRoot, removeRoots, withStores } from './tools/captureTestKit.mjs'
import { defineMw } from '../src/core/kernel.mjs'
import { genClockTZ } from '../src/core/runnerPackage.mjs'
import { docRecord } from '../src/core/util/records.mjs'
import { docTextOf } from '../src/core/stores/docTexts.mjs'
import { saveClues, deferClue, settleClue } from '../src/core/stores/frontierPolicy.mjs'
import { holdStockUnfixable } from '../src/core/stores/holds.mjs'
import { extractLinks } from '../src/fetchers/articleParse.mjs'
import { createDefaultFetchers } from '../src/fetchers/defaultFetchers.mjs'
import { judgeArticleRefetch, judgeAbstractRefetch } from '../src/ops/refetchSources.mjs'
import { reviveDeadDocs } from '../src/ops/reviveDocs.mjs'
import { stageAreas } from '../src/stages/areaStage.mjs'
import { stageDetailFetch } from '../src/stages/detailFetchStage.mjs'
import { stageExpand } from '../src/stages/expandStage.mjs'
import { stageListFetch } from '../src/stages/listFetchStage.mjs'
import { AREA_META_ID, syncAreaSources, pickAreaCandidates, setAreaStatus } from '../src/stores/areaPolicy.mjs'
import { createContentGate } from '../src/stores/contentGate.mjs'
import { createHealthGates, planHealthRecheck, planDeadRecheck } from '../src/stores/healthRecheck.mjs'
import { recordSourceOutcome, recordSourceChainFail } from '../src/stores/sourcePolicy.mjs'

/** feed 解析器:取 w-dwdata-hub 所用之同一份(自該套件之位置解析;本套件不直接依賴它),供換掉其解析方法以控制錯誤字樣 */
const RssParser = createRequire(import.meta.resolve('w-dwdata-hub/src/fetchRSS.mjs'))('rss-parser')

const NOW = '2026-09-23T12:00:00+08:00'
const WIDE = '𠮷' // 基本多文種平面以外之字:一字兩個碼元

/**
 * 上限處恰為代理對前半之文字:前 max−1 個碼元為 head(不足者以 x 補),其後為 WIDE
 *
 * @param {Integer} max 輸入上限(碼元數)
 * @param {String} [head=''] 輸入開頭文字
 * @returns {Object} 回傳 { raw(全文), want(應存入者:max−1 個碼元) }
 */
const splitAt = (max, head = '') => {
    const want = `${head}${'x'.repeat(max - 1 - head.length)}`
    return { raw: `${want}${WIDE}後段`, want }
}

/** 句句相異之內文(正文入庫前之無損去重只動完全相同之句)*/
const bodyOf = (chars) => Array.from({ length: Math.ceil(chars / 20) }, (_, i) => `第${String(i).padStart(4, '0')}句說明觀測設計與儀器誤差之假設。`).join('').slice(0, chars)

describe('unit-cut-at-char', function() {

    it('來源輪抓入庫(docRecord):feedText 不留孤立代理字元、feedFullLength 為截斷前原長;切點不在代理對中間者與直接截斷相同', () => {
        const { raw, want } = splitAt(50)
        const src = { id: 's', name: 'S', url: 'https://s.example/feed' }
        const d = docRecord({ id: 'a', url: 'https://e.com/a', title: 't', feedText: raw }, src, { maxTextChars: 50 })
        assert.deepEqual([d.feedText, d.feedFullLength], [want, raw.length])
        const even = docRecord({ id: 'a', url: 'https://e.com/a', title: 't', feedText: raw }, src, { maxTextChars: 51 })
        assert.equal(even.feedText, raw.slice(0, 51))
        assert.ok(even.feedText.endsWith(WIDE), '整字恰在上限之內者照留')
    })

    describe('補全文落庫', function() {

        const MAX = 400

        /**
         * 跑一篇補全文(瀏覽器分流關閉)
         *
         * @param {Object} fetched 輸入抓取結果
         * @param {Object} [doc={}] 輸入文件欄位覆寫
         * @returns {Promise} 回傳 Promise,resolve 回傳 { doc:落庫後之記錄, archived:另存之庫內形態原文(無則 null) }
         */
        const runOne = async (fetched, doc = {}) => {
            const docs = memStore([{ id: 'a', status: 'new', title: '觀測設計與儀器誤差', url: 'https://site.example/a', fetchTries: 0, sourceTier: 2, collectedAt: '2026-06-01', ...doc }])
            const docTexts = memStore()
            const fetcher = { id: 'article', retries: 0, retryDelayMs: 0, timeoutMs: 5000, fetch: async () => fetched }
            const deps = { stores: { docs, docTexts }, registry: { resolve: () => fetcher, label: () => 'article' }, seen: { idOf: () => 'zz' }, settings: settingsOf({ articles: { perRun: 5, maxTries: 3, maxTextChars: MAX }, standards: { titleMismatch: false }, browser: { perRun: 0 } }), clock: genClockTZ('Asia/Taipei') }
            const r = await stageDetailFetch().run({ deps, log: nullLogger() })
            assert.equal(r.ok, true)
            const saved = await docTexts.get('a')
            return { doc: await docs.get('a'), archived: saved ? (await docTextOf({ docs: memStore(), docTexts }, 'a')).text : null }
        }

        it('正文:text 不留孤立代理字元,textLength＝實際存入之長度(少於上限一個碼元)、fullLength 為原長;另存之原文與庫內相同;切點不在代理對中間者 textLength＝上限', async () => {
            const body = bodyOf(MAX - 1)
            const r = await runOne({ ok: true, text: `${body}${WIDE}${bodyOf(100)}` })
            assert.equal(r.doc.status, 'raw', r.doc.lastError)
            assert.deepEqual([r.doc.text, r.doc.textLength, r.archived], [body, MAX - 1, body])
            assert.ok(r.doc.fullLength > MAX)
            const plain = await runOne({ ok: true, text: bodyOf(MAX + 100) })
            assert.deepEqual([plain.doc.text, plain.doc.textLength], [bodyOf(MAX + 100).slice(0, MAX), MAX])
        })

        it('失敗:lastReason(40)、lastError(200)、curlReason(40)皆不留孤立代理字元;feed 退路成立者之 lastReason 亦同', async () => {
            const reason = splitAt(40)
            const message = splitAt(200)
            const curl = splitAt(40, 'curl')
            const fail = { ok: false, reason: reason.raw, message: message.raw, extra: { curlReason: curl.raw } }
            const r = await runOne(fail)
            assert.deepEqual([r.doc.status, r.doc.lastReason, r.doc.lastError, r.doc.curlReason], ['new', reason.want, message.want, curl.want])
            const feed = await runOne(fail, { feedText: bodyOf(380), fetchTries: 2 })
            assert.deepEqual([feed.doc.status, feed.doc.textFrom, feed.doc.lastReason], ['raw', 'feed', reason.want])
        })

        it('內容類判死:另存之判定依據不留孤立代理字元', async () => {
            const body = `404 Not Found。${bodyOf(MAX)}`.slice(0, MAX - 1)
            const r = await runOne({ ok: true, title: '404 Not Found', text: `${body}${WIDE}${bodyOf(100)}` })
            assert.deepEqual([r.doc.status, r.doc.deadClass], ['dead', 'not-found'], r.doc.lastError)
            assert.equal(r.archived, body)
        })
    })

    it('延後至瀏覽器佇列:lastReason(40)、lastError(200)不留孤立代理字元', async () => {
        const reason = splitAt(40)
        const message = splitAt(200)
        const docs = memStore([{ id: 'a', status: 'new', title: 'T', url: 'https://site.example/a', fetchTries: 0, sourceTier: 2, collectedAt: '2026-06-01' }])
        const fetcher = { id: 'article', retries: 0, retryDelayMs: 0, timeoutMs: 5000, fetch: async () => ({ ok: false, reason: reason.raw, message: message.raw, extra: { httpCode: 403 } }) }
        // 瀏覽器本輪之名額為 1、時間上限小於一次作業:可轉瀏覽器者延後,不起瀏覽器
        const deps = { stores: { docs }, registry: { resolve: () => fetcher, label: () => 'article' }, seen: { idOf: () => 'zz' }, settings: settingsOf({ articles: { perRun: 5, maxTries: 3 }, browser: { perRun: 1, maxMs: 1 } }), clock: genClockTZ('Asia/Taipei') }
        await stageDetailFetch({ runCli: async () => assert.fail('不得起瀏覽器') }).run({ deps, log: nullLogger() })
        const d = await docs.get('a')
        assert.deepEqual([d.status, d.fetcher, d.deferrals, d.lastReason, d.lastError], ['new', 'browser', 1, reason.want, message.want])
    })

    it('原文回溯:網頁重取(上限 maxTextChars)與 API 摘要重取(上限 4,000)之 text 不留孤立代理字元,fullLength 為原長', () => {
        const title = '觀測設計與儀器誤差'
        const body = `${title}。${bodyOf(500)}`.slice(0, 399)
        const content = `${body}${WIDE}${bodyOf(100)}`
        const a = judgeArticleRefetch({ title, url: 'https://e.com/a' }, { ok: true, title, content }, { gates: createHealthGates({ minTextChars: 300 }), maxTextChars: 400 })
        assert.deepEqual([a.outcome, a.text, a.fullLength], ['archived', body, content.length])
        const abs = `${bodyOf(3999)}${WIDE}後段`
        const b = judgeAbstractRefetch({ title }, { title, abstract: abs })
        assert.deepEqual([b.outcome, b.text, b.fullLength], ['archived', bodyOf(3999), abs.length])
    })

    it('網格抓取(OpenAlex 與遞補之 arXiv):summary(300)、text(4,000)不留孤立代理字元,原長經 extra 帶出', async () => {
        // 空白分詞之摘要:第 300 與第 4,000 個碼元恰為代理對前半
        const head = `${'a'.repeat(98)} ${'b'.repeat(99)} ${'c'.repeat(99)}x`.slice(0, 299)
        const mid = `${head}${WIDE}`
        const words = []
        for (let n = mid.length; n < 3999;) {
            const w = Math.min(99, 3999 - n - 1)
            words.push('d'.repeat(w))
            n += w + 1
        }
        const abstract = `${mid} ${words.join(' ')}${WIDE} 結尾`
        assert.deepEqual([abstract.codePointAt(299), abstract.codePointAt(3999)], [WIDE.codePointAt(0), WIDE.codePointAt(0)], '前提:兩個上限處皆為代理對前半')
        const inverted = {}
        abstract.split(' ').forEach((w, i) => (inverted[w] = [...(inverted[w] || []), i]))
        const works = { meta: { count: 1 }, results: [{ title: 'T', publication_year: 2026, doi: 'https://doi.org/10.1/x', abstract_inverted_index: inverted }] }
        const atom = `<feed><entry><id>http://arxiv.org/abs/2609.00001v1</id><title>T</title><published>2026-09-01T00:00:00Z</published><summary>${abstract}</summary></entry></feed>`
        const gridOf = (oa) => createDefaultFetchers({ openAlexBase: 'http://oa.test', arxivApiBase: 'http://ax.test', fetchWebByCurl: async (u) => (u.startsWith('http://oa.test') ? oa : { status: 'success', html: atom }) }).find((f) => f.id === 'grid')
        for (const [name, oa] of [['OpenAlex', { status: 'success', html: JSON.stringify(works) }], ['arXiv', { status: 'error', reason: 'http-error', message: 'HTTP 503' }]]) {
            const items = await gridOf(oa).fetch({ name: 'G', query: 'q', cursor: 1 }, { log: nullLogger() })
            assert.equal(items.length, 1, name)
            assert.deepEqual([items[0].summary, items[0].text, items[0].extra.fullLength], [abstract.slice(0, 299), abstract.slice(0, 3999), abstract.length], name)
        }
    })

    it('彙整頁轉錄之連結文字(200;成為轉錄文件之標題)不留孤立代理字元', () => {
        const { raw, want } = splitAt(200)
        const r = extractLinks(`<a href="https://other.example/p">${raw}</a>`, 'https://agg.example/post')
        assert.deepEqual(r.links, [{ url: 'https://other.example/p', text: want }])
    })

    it('線索:why(200)、延後與結算之 lastError(150)不留孤立代理字元', async () => {
        const why = splitAt(200)
        const err = splitAt(150)
        const f = memStore()
        await saveClues(f, [{ type: 'keyword', value: 'black hole', why: why.raw }], { nowIso: NOW })
        const [c] = await f.select()
        assert.equal(c.why, why.want)
        await deferClue(f, c, { nowIso: NOW, error: err.raw })
        assert.equal((await f.get(c.id)).lastError, err.want)
        await f.patch(c.id, { lastError: '' })
        await settleClue(f, await f.get(c.id), { ok: false, error: err.raw }, { nowIso: NOW, maxTries: 3 })
        assert.equal((await f.get(c.id)).lastError, err.want)
    })

    it('存量待判之登錄理由:明細截至 300 不留孤立代理字元', async () => {
        const detail = splitAt(300)
        const store = memStore()
        const r = await holdStockUnfixable(store, { object: 'doc', oid: 'd1', std: 'S1', detail: detail.raw, next: '來源恢復後重送', deadline: '2026-10-01T00:00:00.000Z' }, { at: NOW })
        assert.equal((await store.get(r.key)).reason, `存量修不了（S1）：${detail.want}`)
    })

    it('來源:一般失敗與鏈異常之 lastError(200)不留孤立代理字元', async () => {
        const err = splitAt(200)
        const sources = memStore([{ id: 's1', name: 'S1', kind: 'rss', url: 'https://s1.example/feed', failCount: 0 }])
        await recordSourceOutcome(sources, await sources.get('s1'), { ok: false, error: err.raw }, { nowIso: NOW, maxConsecFails: 8 })
        assert.equal((await sources.get('s1')).lastError, err.want)
        await sources.patch('s1', { lastError: '' })
        await recordSourceChainFail(sources, await sources.get('s1'), { nowIso: NOW, error: err.raw })
        assert.equal((await sources.get('s1')).lastError, err.want)
    })

    it('領域:來源同步之 pauseReason、手動暫停之 reason 與 pauseReason(120)、候選樣本之標題(80)皆不留孤立代理字元', async () => {
        const auto = splitAt(120, '領域paused：')
        const mkStores = (reason) => ({ areas: memStore([{ id: 'a1', label: '甲', query: 'q', status: 'paused', reason }]), sources: memStore([{ id: 'a1', kind: 'grid', enabled: true }]) })
        const s1 = mkStores(auto.raw.slice('領域paused：'.length))
        await syncAreaSources(s1.sources, s1.areas, { nowIso: NOW })
        assert.equal((await s1.sources.get('a1')).pauseReason, auto.want)

        const manual = splitAt(120)
        const s2 = mkStores('')
        await setAreaStatus(s2, 'a1', 'paused', { reason: manual.raw, nowIso: NOW })
        assert.equal((await s2.areas.get('a1')).reason, manual.want)
        await setAreaStatus(s2, 'a1', 'paused', { reason: auto.raw.slice('領域paused：'.length), nowIso: NOW })
        assert.equal((await s2.sources.get('a1')).pauseReason, auto.want)

        const title = splitAt(80)
        const nowMs = Date.parse(NOW)
        const notes = [{ id: 'n1', title: title.raw, concepts: ['恆星光譜'], createdAt: new Date(nowMs - 86400_000).toISOString(), docId: 'd1' }]
        const [cand] = pickAreaCandidates({ notes, clues: [], areas: [] }, { nowMs, windowDays: 30, minSupport: 1, limit: 5 })
        assert.deepEqual(cand.samples, [{ noteId: 'n1', title: title.want }])
    })

    it('健全閘之命中字樣:軟 404 之網址(120)、找不到／佔位／付費牆之樣式命中(80)皆不留孤立代理字元', () => {
        const words = splitAt(80, '牆')
        const wall = [{ p: `牆x+${WIDE}後段`, f: 'u' }]
        const text = `${words.raw}。${bodyOf(400)}`
        const hitOf = (opt, c) => {
            const g = createContentGate({ minTextChars: 300, ...opt }).assess({ title: '', url: 'https://e.com/a', finalUrl: '', ...c })
            return [g.kind, g.hit]
        }
        assert.deepEqual(hitOf({ placeholderPatterns: wall }, { text }), ['placeholder', words.want])
        assert.deepEqual(hitOf({ paywallPatterns: wall }, { text }), ['paywall', words.want])
        // 找不到頁面之樣式不可注入;內建樣式容許「404」之前有任意非英數字元,故以之湊到上限
        assert.deepEqual(hitOf({}, { title: `${'。'.repeat(79)}${WIDE}404`, text: bodyOf(400) }), ['not-found', '。'.repeat(79)])
        const home = splitAt(120, 'https://e.com/#')
        assert.deepEqual(hitOf({}, { text: bodyOf(400), url: 'https://e.com/news/2026/a.html', finalUrl: home.raw }), ['soft-404', `轉址至站台首頁：${home.want}`])
    })

    it('存量重判與死件回收:lastReason(40)、lastError(200)、revivedFrom(120)不留孤立代理字元', async () => {
        const kind = splitAt(40)
        const from = splitAt(120)
        const hitHead = '健全閘重判（版本 v9）：'
        const hit = splitAt(200, hitHead)
        const bad = { version: 'v9', main: { assess: () => ({ ok: false, kind: kind.raw, hit: hit.raw.slice(hitHead.length) }) }, feed: { assess: () => ({ ok: true }) } }
        const p = planHealthRecheck({ id: 'x', status: 'raw', textFrom: 'article', text: '甲', healthV: 'old' }, bad, { nowIso: NOW, maxFetchTries: 3 })
        assert.deepEqual([p.patch.lastReason, p.patch.lastError], [kind.want, hit.want])

        const good = { version: 'v9', main: { assess: () => ({ ok: true }) } }
        const clsHead = '健全閘改版（v9）後判定依據已合格，重抓（原判 '
        const cls = splitAt(200, clsHead)
        const q = planDeadRecheck({ deadClass: cls.raw.slice(clsHead.length), healthV: 'old', lastError: from.raw }, bodyOf(400), good, { nowIso: NOW, maxFetchTries: 3 })
        assert.deepEqual([q.patch.lastError, q.patch.revivedFrom], [cls.want, from.want])

        const docs = memStore([{ id: 'd', status: 'dead', url: 'https://s.example/d', deadClass: 'http-final', lastError: from.raw, deadAt: '2026-08-01' }])
        await reviveDeadDocs({ docs }, { match: () => true, nowIso: NOW, fetchTries: 2 })
        assert.equal((await docs.get('d')).revivedFrom, from.want)
    })

    // ── 先壓成單行再截(④):修前以 oneline(值, 上限) 截斷而切開代理對,儲存層拒收整筆 ──
    describe('壓行後入庫之說明與錯誤字樣', function() {
        const roots = []
        after(() => removeRoots(roots))

        /** 上限處恰為代理對前半,且上限內含換行(壓成一個空白,碼元數不變)之文字 */
        const linesAt = (max) => {
            const { raw, want } = splitAt(max, '甲\n乙')
            return { raw, want: want.replace('\n', ' ') }
        }
        const clock = genClockTZ('Asia/Taipei')
        /** 逐筆鏈恆拋 raw 之環 */
        const boomOf = (raw) => [defineMw({
            name: 'boom',
            handle: async () => {
                throw new Error(raw)
            }
        })]

        describe('線索探測(真實資料庫;站台為本機臨時埠)', () => {
            let srv = null
            let feedTitle = ''
            before(async () => {
                srv = http.createServer((req, res) => {
                    const feed = req.url.startsWith('/feed')
                    res.writeHead(200, { 'content-type': `${feed ? 'application/rss+xml' : 'text/html'}; charset=utf-8` })
                    res.end(feed
                        ? rss(feedTitle, [1, 2, 3].map((i) => rssItem(`第 ${i} 篇`, `https://e.com/${i}`, '內容說明')))
                        : `<!doctype html><html><head><title>站台</title><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head><body>${'<p>hello world content</p>'.repeat(20)}</body></html>`)
                })
                await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
            })
            after(async () => {
                srv.closeAllConnections()
                await new Promise((resolve) => srv.close(resolve))
            })

            /**
             * 於真實資料庫對一條線索跑擴充子階段
             *
             * @param {Object} clue 輸入線索欄位
             * @param {Object} [opt={}] 輸入子階段 opts
             * @returns {Promise} 回傳 Promise,resolve 回傳 { clue:落帳後之線索, sources:來源記錄陣列, detail }
             */
            const expandOne = async (clue, opt = {}) => {
                const root = tmpRoot(`cut-at-char-expand${roots.length}`)
                roots.push(root)
                const { flow } = buildTestCapture(root, { data: { seedSources: [] } })
                return withStores(flow, async (stores) => {
                    await stores.frontier.insertNew([{ id: 'c1', hits: 9, status: 'pending', tries: 0, addedAt: '2026-01-01T00:00:00+08:00', ...clue }])
                    const base = `http://127.0.0.1:${srv.address().port}`
                    const r = await stageExpand(opt).run({ deps: { stores, settings: settingsOf({ services: { bingNews: { base }, arxiv: { base } } }), clock }, log: nullLogger() })
                    return { clue: await stores.frontier.get('c1'), sources: await stores.sources.select(), detail: r.detail }
                })
            }

            it('登錄之來源:名稱(60;取自 feed 標題)與說明(120;取自線索之 why)不留孤立代理字元,整筆寫得進資料庫、線索結為 done;切點不在代理對中間者逐字照留', async () => {
                const name = splitAt(60)
                const why = linesAt(120)
                feedTitle = name.raw
                const r = await expandOne({ type: 'site', value: `http://127.0.0.1:${srv.address().port}/`, why: why.raw })
                assert.deepEqual([r.clue.status, r.clue.chainFails, r.clue.lastError], ['done', undefined, undefined], '來源寫入被拒時為逐線索鏈異常')
                assert.deepEqual(r.sources.map((s) => [s.name, s.note]), [[name.want, why.want]])
                // 對照:代理對整個落在上限內者照留
                const fits = (max) => `${'y'.repeat(max - 2)}${WIDE}`
                feedTitle = `${fits(60)}後段`
                const even = await expandOne({ type: 'site', value: `http://127.0.0.1:${srv.address().port}/`, why: `${fits(120)}後段` })
                assert.deepEqual(even.sources.map((s) => [s.name, s.note]), [[fits(60), fits(120)]])
            })

            it('線索之 lastError:逐線索鏈異常(120)與探測端點皆失敗(逐端點 80)不留孤立代理字元', async () => {
                const chain = linesAt(120)
                const r = await expandOne({ type: 'site', value: 'https://site.example/' }, { chain: boomOf(chain.raw) })
                assert.deepEqual([r.clue.status, r.clue.chainFails, r.clue.lastError], ['pending', 1, `逐線索鏈異常：${chain.want}`])

                // 端點回應之解析錯誤:以拋錯之解析器代替(字樣可控)
                const parse = linesAt(80)
                const orig = RssParser.prototype.parseString
                RssParser.prototype.parseString = async () => {
                    throw new Error(parse.raw)
                }
                try {
                    // 中日韓文字之關鍵詞只探測一個端點
                    const e = await expandOne({ type: 'keyword', value: '恆星光譜' })
                    assert.deepEqual([e.detail.endpointDeferred, e.clue.status, e.clue.lastError], [1, 'pending', `探測端點皆失敗：Bing News：恆星光譜：${parse.want}`])
                }
                finally {
                    RssParser.prototype.parseString = orig
                }
            })
        })

        describe('領域發現(真實資料庫;AI 與驗證器為替身)', () => {

            /**
             * 於真實資料庫跑一次領域發現(一個候選)
             *
             * @param {Function} callAI 輸入 AI 呼叫之替身
             * @returns {Promise} 回傳 Promise,resolve 回傳 { area:候選落帳之領域記錄(無則 undefined), last:中繼記錄之 lastResult, detail }
             */
            const discoverOne = async (callAI) => {
                const root = tmpRoot(`cut-at-char-area${roots.length}`)
                roots.push(root)
                const { flow, dirs } = buildTestCapture(root, { data: { seedSources: [] } })
                return withStores(flow, async (stores) => {
                    await stores.frontier.insertNew([{ id: 'c1', type: 'keyword', value: 'stellar spectra', distinctDocs: 9, refs: ['a'], hits: 9, status: 'done', addedAt: '2026-01-01T00:00:00+08:00' }])
                    const validate = async () => ({ ok: true, count: 100, abstracts: 8, overlap: 0, reason: '' })
                    const r = await stageAreas({ callAI, validate }).run({ deps: { stores, settings: settingsOf({ discover: { everyHours: 24 } }), clock, dirs, data: {} }, log: nullLogger(), remainingMs: () => 3_600_000 })
                    const rows = await stores.areas.select()
                    return { area: rows.find((a) => a.id !== AREA_META_ID), last: rows.find((a) => a.id === AREA_META_ID)?.lastResult, detail: r.detail }
                })
            }

            it('判為已涵蓋之理由(80)與啟用領域之依據(evidence.why;160)不留孤立代理字元,記錄寫得進資料庫而不使整次發現失敗', async () => {
                const why = linesAt(80)
                const rejected = await discoverOne(async () => ({ ok: true, data: [{ index: 1, covered: true, why: why.raw }] }))
                assert.deepEqual([rejected.detail.rejected, rejected.last.error], [1, ''], '寫入被拒時整次發現失敗')
                assert.deepEqual([rejected.area.status, rejected.area.reason], ['rejected', `已涵蓋或不宜：${why.want}`])

                const long = linesAt(160)
                const added = await discoverOne(async () => ({ ok: true, data: [{ index: 1, covered: false, why: long.raw, label: '恆星光譜', query: 'stellar spectra' }] }))
                assert.deepEqual([added.detail.added, added.last.error], [1, ''])
                assert.deepEqual([added.area.status, added.area.evidence.why], ['active', long.want])
            })

            it('發現失敗之字樣(中繼記錄之 lastResult.error):AI 判定失敗(120)與拋錯(160)不留孤立代理字元,失敗時刻照記', async () => {
                const ai = linesAt(120)
                const failed = await discoverOne(async () => ({ ok: false, error: ai.raw }))
                assert.equal(failed.last.error, `AI 判定失敗：${ai.want}`)
                const thrown = linesAt(160)
                const r = await discoverOne(async () => {
                    throw new Error(thrown.raw)
                })
                assert.equal(r.last.error, thrown.want)
            })
        })

        it('逐篇與逐來源鏈異常之 lastError(180)不留孤立代理字元', async () => {
            const { raw, want } = linesAt(180)
            const docs = memStore([{ id: 'a', status: 'new', title: 'T', url: 'https://site.example/a', fetchTries: 0, collectedAt: '2026-06-01' }])
            await stageDetailFetch({ chain: boomOf(raw) }).run({ deps: { stores: { docs }, settings: settingsOf({ articles: { perRun: 5 } }), clock }, log: nullLogger() })
            const d = await docs.get('a')
            assert.deepEqual([d.fetchChainFails, d.lastError], [1, `逐篇鏈異常：${want}`])

            const sources = memStore([{ id: 's1', name: 'S1', kind: 'rss', url: 'https://s1.example/feed', tier: 1, lastFetchAt: '', failCount: 0 }])
            const registry = { resolve: () => ({ id: 'rss', timeoutMs: 0 }), label: () => 'rss' }
            await stageListFetch({ chain: boomOf(raw) }).run({ deps: { stores: { sources }, registry, settings: settingsOf({ sources: { perRun: 5, minIntervalMs: 0 } }), clock }, log: nullLogger() })
            const s = await sources.get('s1')
            assert.deepEqual([s.chainFails, s.lastError], [1, `逐來源鏈異常：${want}`])
        })

        it('轉址至既有文件之略過理由:網址(120)不留孤立代理字元', async () => {
            const to = splitAt(120, 'https://site.example/')
            const docs = memStore([
                { id: 'a', status: 'new', title: '觀測設計與儀器誤差', url: 'https://short.example/a', fetchTries: 0, sourceTier: 2, collectedAt: '2026-06-01' },
                { id: 'old', status: 'raw', title: '既有', url: to.raw, text: bodyOf(400), textLength: 400 },
            ])
            const fetcher = { id: 'article', retries: 0, retryDelayMs: 0, timeoutMs: 5000, fetch: async () => ({ ok: true, text: bodyOf(500), extra: { finalUrl: to.raw } }) }
            const deps = { stores: { docs }, registry: { resolve: () => fetcher, label: () => 'article' }, seen: { idOf: () => 'old' }, settings: settingsOf({ articles: { perRun: 5, maxTries: 3 }, standards: { titleMismatch: false }, browser: { perRun: 0 } }), clock }
            await stageDetailFetch().run({ deps, log: nullLogger() })
            const d = await docs.get('a')
            assert.deepEqual([d.status, d.dupOf, d.skipReason], ['skip', 'old', `與既有文件重複（轉址至 ${to.want}，文件 old）（未進 AI）`])
        })

        it('網格抓取雙供應商皆失敗之錯誤(成為來源之 lastError):OpenAlex 回應內容之摘錄(80)不留孤立代理字元', async () => {
            const head = '{"error":"'
            const part = splitAt(80, head)
            const html = `${part.raw}"}`
            assert.equal(JSON.stringify(JSON.parse(html)), html, '前提:摘錄之內容即回應本文')
            const grid = createDefaultFetchers({ openAlexBase: 'http://oa.test', arxivApiBase: 'http://ax.test', fetchWebByCurl: async (u) => (u.startsWith('http://oa.test') ? { status: 'success', html } : { status: 'error', reason: 'http-error', message: 'HTTP 503' }) }).find((f) => f.id === 'grid')
            await assert.rejects(() => grid.fetch({ name: 'G', query: 'q', cursor: 1 }, { log: nullLogger() }), (e) => {
                assert.equal(e.message, `網格雙供應商皆失敗：OpenAlex 回應缺 results（${part.want}）；arXiv HTTP 503`)
                return true
            })
        })
    })
})
