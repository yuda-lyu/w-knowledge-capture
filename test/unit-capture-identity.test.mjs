// unit-capture-identity.test.mjs — 網址、來源、線索之身分,與以外來字串為鍵之累計;毀損之 feed 之計帳
// 規則(出自 fetchers/articleParse、core/util/records、core/stores/frontierPolicy、stages/collectHelpers 各檔檔頭與 JSDoc、規則帳本 CORE-12):
//   I1 連結之 href:引號成對(值內可含另一種引號),取出後還原 HTML 實體;feed 探測讀 <link> 亦同
//   I2 站點線索之鍵:主機不分大小寫、路徑分大小寫;關鍵詞與主題線索照舊不分大小寫
//   I3 無網址之來源以名稱原樣參與身分:名稱不同即身分不同;名稱不含會被網址正規化改寫之字元者,身分不變
//   I4 來源 id 可為任何字串:與物件內建成員同名者照計,不讀寫內建成員
//   I5 feed 回應毀損且壞處緊鄰代理對者,來源之計帳仍寫得進資料庫(不留孤立代理字元)
// 執行:自套件根 npx mocha test/unit-capture-identity.test.mjs(I1 之探測與 I5 用本機臨時埠之站台,I5 用真實資料庫於 test/_tmp/identity-<pid>,測完即刪;不連外網)

import assert from 'node:assert/strict'
import http from 'node:http'
import { memStore } from './tools/memStore.mjs'
import { rss, rssItem } from './tools/fakeSite.mjs'
import { settingsOf, buildTestCapture, tmpRoot, removeRoots, withStores, quiet } from './tools/captureTestKit.mjs'
import { recLog, sleep } from './tools/testKit.mjs'
import { genClockTZ } from '../src/core/runnerPackage.mjs'
import { extractLinks, discoverFeed } from '../src/fetchers/articleParse.mjs'
import { expandSeeds } from '../src/fetchers/endpoints.mjs'
import { clueKey, saveClues } from '../src/core/stores/frontierPolicy.mjs'
import { sourceId } from '../src/core/util/records.mjs'
import { sha1 } from '../src/core/util/text.mjs'
import { normalizeUrl } from '../src/core/util/web.mjs'
import { judgeFromDocs } from '../src/stages/collectHelpers.mjs'
import { reviveDeadDocs } from '../src/ops/reviveDocs.mjs'
import { rejectListOf } from '../src/rejects.mjs'
import { mwCullSources } from '../src/stages/seedSyncStage.mjs'
import { stageListFetch } from '../src/stages/listFetchStage.mjs'
import { composeChain, makeMsg } from '../src/WKnowledgeCapture.mjs'

/** 於本機臨時埠起一站台執行一段,結束即關 */
const withSite = async (handler, fn) => {
    const srv = http.createServer(handler)
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
    try {
        return await fn(`http://127.0.0.1:${srv.address().port}`)
    }
    finally {
        srv.closeAllConnections()
        await new Promise((resolve) => srv.close(resolve))
    }
}

describe('unit-capture-identity', function() {

    this.timeout(60_000)

    describe('I1 連結之 href', () => {

        const T = '這是一段足夠長之連結文字,逾二十個字而不被當成樣板連結'
        const urls = (html) => extractLinks(html, 'https://agg.example/p').links.map((x) => x.url)

        it('值內含另一種引號者取全值;&amp; 還原;屬性次序與大小寫不拘;沒有引號成對者不取', () => {
            assert.deepEqual(urls(`<a href="https://en.example.org/wiki/John's_Page">${T}</a>`), ['https://en.example.org/wiki/John\'s_Page'])
            assert.deepEqual(urls(`<a href='https://x.example/a"b'>${T}</a>`).map((u) => decodeURIComponent(u)), ['https://x.example/a"b'])
            assert.deepEqual(urls(`<a href="https://x.example/post?id=1&amp;lang=zh">${T}</a>`), ['https://x.example/post?id=1&lang=zh'])
            assert.deepEqual(urls(`<A class="k" HREF="https://x.example/c" rel='nofollow'><b>${T}</b></A>`), ['https://x.example/c'])
            assert.deepEqual(urls(`<a href="https://x.example/d'>${T}</a>`), [])
        })

        it('同一標籤另有 data-href 者取 href;屬性值含 >、等號前後有空白、值未加引號、同名屬性兩個者,結果同瀏覽器', () => {
            const U = 'https://x.example/real'
            const t = 'https://t.example/track'
            for (const tag of [
                `<a href="${U}" data-href="${t}">`,
                `<a data-href="${t}" href="${U}">`,
                `<a title="a > b" href="${U}">`,
                `<a href = "${U}" >`,
                `<a class=k href=${U}>`,
                `<a href="${U}" href="${t}">`,
                `<a\n  disabled\n  href='${U}'\n>`,
                `<a title=x"y href="${U}">`,
            ]) assert.deepEqual(urls(`<p>${tag}${T}</a></p>`), [U], tag)
        })

        it('沒有 href、只有 data-href、值為空字串者不取,其後之連結照取;連結未結束或標籤未結束者止於該處', () => {
            const U = 'https://x.example/real'
            const L = `<a href="${U}">${T}</a>`
            for (const h of ['<a>x</a>', '<a name="n">x</a>', '<a data-href="https://t.example/t">x</a>', '<a href="">x</a>', '<a href>x</a>', '<abbr href="https://t.example/t">x</abbr>']) assert.deepEqual(urls(`${h}${L}`), [U], h)
            assert.deepEqual(urls(`${L}<a href="https://y.example/z">${T}`), [U])
            assert.deepEqual(urls(`${L}<a href="https://y.example/z"`), [U])
            assert.deepEqual(urls(`<a href="${U}">${T}<a href="https://y.example/z">${T}</a>${L}`), [U, U], '未結束之連結吃到下一個 </a>,其內者不另計')
            assert.deepEqual(urls(`<a title="<a href='https://t.example/t'>">${T}</a>${L}`), [U], '屬性值內之標籤文字不是標籤')
        })

        it('同一連結之兩種寫法(& 與 &amp;)為同一篇,不另立一筆', () => {
            const r = extractLinks(`<a href="https://x.example/p?id=1&lang=zh">${T}</a><a href="https://x.example/p?id=1&amp;lang=zh">${T}</a>`, 'https://agg.example/p')
            assert.deepEqual(r.links.map((x) => x.url), Array(2).fill('https://x.example/p?id=1&lang=zh'))
        })

        it('feed 探測:<link> 之 rel 為多個值、type 於後、值未加引號、另有 data-href 者照樣取得;rel 或 type 不合者不取', async () => {
            const probe = async (links) => {
                const seen = []
                const r = await withSite((req, res) => {
                    seen.push(req.url)
                    const feed = req.url === '/my.xml'
                    res.writeHead(feed || req.url === '/' ? 200 : 404, { 'Content-Type': feed ? 'application/rss+xml' : 'text/html; charset=utf-8' })
                    res.end(feed ? rss('站台', [rssItem('一', 'https://x.example/1', '內文')]) : req.url === '/' ? `<html><head>${links}</head><body></body></html>` : '')
                }, (base) => quiet(() => discoverFeed(`${base}/`)))
                return [r.ok, seen.includes('/my.xml'), seen.includes('/no.xml') || seen.includes('/undefined')]
            }
            assert.deepEqual(await probe('<link href=/my.xml data-href="/no.xml" title="a > b" rel="home Alternate" type = \'application/rss+xml; charset=utf-8\' />'), [true, true, false])
            assert.deepEqual(await probe('<link rel="alternate" type="text/html" href="/no.xml"><link rel="stylesheet" type="application/rss+xml" href="/no.xml"><link rel="alternate" type="application/rss+xml">'), [false, false, false])
        })

        it('feed 探測:首頁 <link> 之 href 含 &amp; 與單引號者取得正確之 feed', async () => {
            const seen = []
            const r = await withSite((req, res) => {
                seen.push(req.url)
                const feed = req.url === '/feed?kind=all&lang=o\'brien' || req.url === '/feed?kind=all&lang=o%27brien'
                res.writeHead(feed ? 200 : req.url === '/' ? 200 : 404, { 'Content-Type': feed ? 'application/rss+xml' : 'text/html; charset=utf-8' })
                res.end(feed ? rss('站台', [rssItem('一', 'https://x.example/1', '內文')]) : req.url === '/' ? '<html><head><title>站台</title><link rel="alternate" type="application/rss+xml" href="/feed?kind=all&amp;lang=o\'brien"></head><body></body></html>' : '')
            }, (base) => quiet(() => discoverFeed(`${base}/`)))
            assert.equal(r.ok, true, `${JSON.stringify(r)} ${seen.join(' ')}`)
            assert.equal(new URL(r.feedUrl).searchParams.get('lang'), 'o\'brien')
        })
    })

    describe('I2 站點線索之鍵', () => {

        it('只差路徑大小寫者各成一筆;只差主機大小寫、協定預設埠者同一筆;關鍵詞照舊不分大小寫', async () => {
            const U = 'https://example.com/Articles/AbCd'
            assert.notEqual(clueKey('site', U), clueKey('site', 'https://example.com/Articles/abcd'))
            assert.equal(clueKey('site', U), clueKey('site', 'https://EXAMPLE.com:443/Articles/AbCd'))
            assert.equal(clueKey('keyword', 'Dark Matter'), clueKey('keyword', 'dark matter'))
            const frontier = memStore()
            await saveClues(frontier, [U, 'https://example.com/Articles/abcd'].map((value) => ({ type: 'site', value })), { nowIso: '2026-10-06T00:00:00Z' })
            assert.equal((await frontier.select()).length, 2)
        })
    })

    describe('I3 無網址之來源', () => {

        it('名稱只差 # 之後、查詢參數、結尾斜線者身分各異;種子展開後各成一個來源', () => {
            const names = ['報告#1', '報告#2', '報告', '報告/', '報告?utm_source=a', '報告?utm_source=b', '報告%20', '報告%2520']
            assert.equal(new Set(names.map((x) => sourceId('memo', `name:${x}`))).size, names.length)
            const seeds = expandSeeds({ seedSources: names.map((name) => ({ kind: 'memo', name })) })
            assert.equal(new Set(seeds.map((x) => x.id)).size, names.length)
        })

        it('對照:名稱不被網址正規化改寫者(含中文、空白、冒號)與有網址之來源,身分同原算法', () => {
            const before = (kind, url) => sha1(`${kind}|${normalizeUrl(url)}`)
            for (const x of ['公告', 'My Source', 'a:b', 'A-1_2.3', '天文 週報', '天文（一）', '50%E5']) assert.equal(sourceId('memo', `name:${x}`), before('memo', `name:${x}`), x)
            for (const u of ['https://x.example/feed', 'https://X.example/a?utm_source=k&b=1#t', 'https://x.example/中文/']) assert.equal(sourceId('rss', u), before('rss', u), u)
        })

        it('兩種前綴不互相碰撞:名稱本身寫成改寫後之形狀者亦各異', () => {
            const names = ['a#b', 'name=a#b', 'a%23b', 'name=a%23b', 'a', 'name=a', 'name:a#b']
            assert.equal(new Set(names.map((x) => sourceId('memo', `name:${x}`))).size, names.length)
        })
    })

    describe('I4 以外來字串為鍵', () => {

        const IDS = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 's1']

        it('judgeFromDocs:與物件內建成員同名之來源 id 照計;不改動內建成員', () => {
            const r = judgeFromDocs(IDS.flatMap((sourceId) => [{ sourceId, status: 'noted' }, { sourceId, status: 'skip' }]))
            assert.deepEqual(Object.keys(r).sort(), [...IDS].sort())
            for (const id of IDS) assert.deepEqual([Object.hasOwn(r, id), Object.getOwnPropertyDescriptor(r, id)?.value.judged, Object.getOwnPropertyDescriptor(r, id)?.value.yielded], [true, 2, 1], id)
            for (const o of [Object, Object.prototype, Object.prototype.toString, Object.prototype.hasOwnProperty]) assert.equal(Object.hasOwn(o, 'judged'), false)
        })

        it('剔除清單與回填之計數:類別、狀態與內建成員同名者照計為數字', async () => {
            const one = (id) => ({ [id]: 1 })
            for (const k of ['constructor', 'toString', 'valueOf']) {
                const docs = memStore([{ id: 'd1', status: 'dead', deadClass: k, url: 'https://x.example/1' }])
                const stores = { docs, sources: memStore([]), frontier: memStore([{ id: 'c1', type: 'keyword', value: 'x', status: k }]), areas: memStore([{ id: 'a1', label: '甲', status: k }]) }
                const r = await rejectListOf(stores, { objects: ['docs', 'clues', 'areas'] })
                assert.deepEqual(r.pending.clues.byStatus, { pending: 0, done: 0, failed: 0, evicted: 0, ...one(k) })
                assert.deepEqual(r.pending.areas.byStatus, one(k))
                assert.deepEqual((await reviveDeadDocs(stores, { match: () => true, nowIso: '2026-10-06T00:00:00Z', dryRun: true })).byClass, one(k))
            }
        })

        it('零產出停用:來源 id 與內建成員同名而沒有任何文件者不停用;確有足夠判定而零產出者照停', async () => {
            const sources = memStore(['constructor', 'toString'].map((id) => ({ id, kind: 'rss', url: `https://${id.toLowerCase()}.example/feed`, enabled: true, origin: 'auto', tier: 3 })))
            const docs = memStore(Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, sourceId: 'toString', status: 'skip' })))
            const settings = settingsOf({ sources: { cullMinJudged: 6, isAutoSource: () => true } })
            await composeChain([mwCullSources()])(makeMsg('sync', {}), { deps: { stores: { sources, docs }, settings, clock: { iso8: () => '2026-10-06T00:00:00Z' } }, log: recLog() })
            assert.deepEqual((await sources.select()).map((s) => [s.id, s.enabled]), [['constructor', true], ['toString', false]])
            // 停用之寫入較慢者:寫完才往下(其後之重探與回報以停用後之現值為準)
            const slow = memStore([{ id: 'toString', kind: 'rss', url: 'https://tostring.example/feed', enabled: true, origin: 'auto', tier: 3 }])
            const { patch } = slow
            slow.patch = async (...a) => {
                await sleep(30)
                return patch(...a)
            }
            await composeChain([mwCullSources()])(makeMsg('sync', {}), { deps: { stores: { sources: slow, docs }, settings, clock: { iso8: () => '2026-10-06T00:00:00Z' } }, log: recLog() })
            assert.equal((await slow.get('toString')).enabled, false)
        })
    })

    describe('I5 毀損之 feed', () => {

        let root = ''
        before(() => {
            root = tmpRoot('identity')
        })
        after(() => {
            removeRoots([root])
        })

        it('解析失敗之說明於各長度切在代理對處:來源照計失敗、所存之說明與日誌皆為合法字串,寫入真實資料庫不失敗', async () => {
            let body = ''
            await withSite((req, res) => {
                res.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8' })
                res.end(body)
            }, async (base) => {
                const { flow } = buildTestCapture(root, { data: { seedSources: [] } })
                await withStores(flow, async (stores) => {
                    for (const [i, len] of [0, 58, 59, 60, 119, 159, 199].entries()) {
                        body = `${'a'.repeat(len)}\u{1F680}維護中${' '.repeat(600)}`
                        const id = `s${i}`
                        await stores.sources.insertNew([{ id, name: id, kind: 'rss', url: `${base}/${id}`, tier: 1, status: 'active' }])
                        const log = recLog()
                        const r = await quiet(() => stageListFetch().run({ deps: { stores, registry: flow.info().registry, settings: settingsOf(), clock: genClockTZ('Asia/Taipei') }, log }))
                        const s = await stores.sources.get(id)
                        assert.deepEqual([r.ok, Boolean(s.lastFetchAt), String(s.lastError ?? '').isWellFormed(), log.lines.every((x) => String(x).isWellFormed())], [true, true, true, true], `${len}：${s.lastError}`)
                    }
                })
            })
        })
    })
})
