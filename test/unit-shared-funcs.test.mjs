// unit-shared-funcs.test.mjs — 改用共用函數之各站(不撞名路徑、選項清單、正數判定、狀態檔讀取、暫存檔清理、回覆清理、feed 標題、系統程式之路徑)
// 規則(規則帳本 GEN-21、CAPX-16;出自各函數之 JSDoc 與檔頭):
//   F1 uniquePathOf:未占用者用原名,已占用者依序取第一個空號,逾上限即拋;sameAs 認可者沿用;既有之檔有無讀不到時拋(不當成沒有)
//   F2 以時戳命名之報表與詞彙子集:同一時戳寫第二次不覆寫前一份;名稱由呼叫端給者照該名寫
//   F3 清單型之選項與設定:含空位之陣列與含 undefined 者同樣拒收
//   F4 正數判定(瀏覽器佇列、提示詞上限):數字與十進位之數字字串有效;其餘(十六進位字串、布林、陣列、無限大)視為未給
//   F5 標記檔與套件檔讀不到或內容錯時,訊息不帶檔案內容與所在資料夾
//   F6 前次遺留之暫存檔:一檔清不掉不影響其餘各檔
//   F7 模型回覆之控制序列清理:耗時與長度成正比
//   F8 feed 探測之站名:title 帶屬性、CDATA、實體者皆取得其文字;含大量未終止之 CDATA 者耗時與長度成正比
//   F9 列行程所用之系統程式以完整路徑啟動(不受目前資料夾內同名檔影響)
//   F10 空白併為一格之各站(截斷、去重、摘要、查詢、連結文字、arXiv 題名與摘要)只併空白、不截長;來源未載者為空字串
// 執行:自套件根 npx mocha test/unit-shared-funcs.test.mjs(暫存 test/_tmp/shared-funcs-<pid>,測完即刪;只連本機臨時埠之站台,不啟動瀏覽器、不呼叫 AI)

import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import path from 'node:path'
import { mock } from 'node:test'
import * as W from '../src/WKnowledgeCapture.mjs'
import { mwTitleSkip } from '../src/stages/detailFetchStage.mjs'
import { readSettings } from '../src/core/settingsUse.mjs'
import { listProcessesWin } from '../src/core/ops/browserHygiene.mjs'
import { deinvertAbstract } from '../src/fetchers/defaultFetchers.mjs'
import { tmpRoot, removeRoots, quiet } from './tools/captureTestKit.mjs'
import { plainLog } from './tools/testKit.mjs'

describe('unit-shared-funcs', function() {

    this.timeout(60_000)

    let root = ''
    before(() => {
        root = tmpRoot('shared-funcs')
    })
    after(() => {
        removeRoots([root])
    })

    describe('F1 uniquePathOf', function() {

        const { uniquePathOf } = W
        const baseIn = (dir) => {
            fs.mkdirSync(`${root}/${dir}`, { recursive: true })
            return `${root}/${dir}/a.T1`
        }

        it('未占用者用原名;已占用者依序取第一個空號;資料夾不存在者用原名', () => {
            const base = baseIn('uniq')
            for (const [ext, want] of [['.md', ['.md', '-1.md', '-2.md']], ['', ['', '-1', '-2']]]) {
                for (const w of want) {
                    assert.equal(uniquePathOf(base, ext), `${base}${w}`)
                    fs.writeFileSync(`${base}${w}`, 'x')
                }
            }
            fs.rmSync(`${base}-1.md`)
            assert.equal(uniquePathOf(base, '.md'), `${base}-1.md`)
            assert.equal(uniquePathOf(`${root}/no/such/b`, '.md'), `${root}/no/such/b.md`)
            assert.equal(uniquePathOf(`${root}/no/such/b`), `${root}/no/such/b`, '未給副檔名者不加字')
        })

        it('序號至 999 為止;再撞名即拋並寫明路徑(不覆寫、不無限找)', () => {
            const base = baseIn('uniq-full')
            for (let n = 0; n < 999; n++) fs.writeFileSync(`${base}${n ? `-${n}` : ''}.md`, '')
            assert.equal(uniquePathOf(base, '.md'), `${base}-999.md`)
            fs.writeFileSync(`${base}-999.md`, '')
            assert.throws(() => uniquePathOf(base, '.md'), { message: `封存檔撞名逾 1000 份：${base}.md` })
        })

        it('sameAs:既有之檔為同一份者沿用其路徑,不同者續找', () => {
            const base = baseIn('uniq-same')
            fs.writeFileSync(`${base}.md`, '甲')
            fs.writeFileSync(`${base}-1.md`, '乙')
            const sameAs = (text) => (f) => fs.readFileSync(f, 'utf8') === text
            assert.deepEqual(['甲', '乙', '丙'].map((t) => uniquePathOf(base, '.md', sameAs(t))), [`${base}.md`, `${base}-1.md`, `${base}-2.md`])
        })

        it('既有之檔有無讀不到(非不存在)時拋,不當成沒有而覆寫', () => {
            const base = baseIn('uniq-eio')
            const orig = fs.lstatSync
            fs.lstatSync = (f, ...o) => {
                if (String(f).includes('uniq-eio')) throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' })
                return orig(f, ...o)
            }
            try {
                assert.throws(() => uniquePathOf(base, '.md'), /同名之封存檔/)
            }
            finally {
                fs.lstatSync = orig
            }
            assert.equal(uniquePathOf(base, '.md'), `${base}.md`, '對照:未注入時照常')
        })
    })

    describe('F2 以時戳命名者', function() {

        /** 一題之角色(def 覆寫其定義)與替身調度層 */
        const roleOf = (def = {}) => W.defineBenchRole({
            id: 'topic',
            name: '題目分類(topic)',
            expectOf: (c) => c.expect.label,
            domainOf: () => ({}),
            promptOf: (cases) => cases.map((c) => c.input.text).join('；'),
            verdictOf: (data) => ({ cls: data?.label ?? null, valid: true, problem: '', fields: {} }),
            ...def,
        })
        const aiOf = (label) => ({ callJson: async () => ({ ok: true, data: { label }, error: '', providerId: 'stub', attempts: 1, skipped: false, errors: [] }) })
        const cases = [{ id: 't1', input: { text: '黑洞光譜' }, expect: { label: 'astro' }, why: '天文題' }]
        const clock = { iso8: () => '2031-03-04T05:06:07+08:00', stamp8: () => '20310304050607' }

        it('writeBenchReport:同一時戳之第二次另成一組檔名,前一組逐位元組不變;四檔同一主幹;給 name 者照該名寫', async () => {
            const role = roleOf()
            const [a, b] = [await W.runBench(role, { models: ['m1'], cases, runs: 1, aiAdapter: aiOf('astro'), clock }), await W.runBench(role, { models: ['m1'], cases, runs: 1, aiAdapter: aiOf('food'), clock })]
            const dir = `${root}/rep`
            const first = W.writeBenchReport(a, dir, { role }).files
            const bytes = Object.values(first).map((f) => fs.readFileSync(f, 'utf8'))
            const second = W.writeBenchReport(b, dir, { role }).files
            assert.deepEqual(Object.values(first).map((f) => path.basename(f)), ['-models.csv', '-cases.csv', '.md', '.json'].map((x) => `topic-bench-20310304050607${x}`))
            assert.deepEqual(Object.values(second).map((f) => path.basename(f)), ['-models.csv', '-cases.csv', '.md', '.json'].map((x) => `topic-bench-20310304050607-1${x}`))
            assert.deepEqual(Object.values(first).map((f) => fs.readFileSync(f, 'utf8')), bytes)
            assert.deepEqual([first, second].map((f) => JSON.parse(fs.readFileSync(f.json, 'utf8')).models[0].score.pass), [1, 0])
            const named = [W.writeBenchReport(a, dir, { role, name: 'demo' }), W.writeBenchReport(b, dir, { role, name: 'demo' })].map((r) => path.basename(r.files.json))
            assert.deepEqual(named, ['demo.json', 'demo.json'])
            const none = { ...a, meta: { ...a.meta, stamp: '' } }
            assert.deepEqual([1, 2].map(() => path.basename(W.writeBenchReport(none, dir, { role }).files.json)), ['topic-bench-result.json', 'topic-bench-result-1.json'], '結果無時戳者以 result 為名,亦不覆寫')
        })

        it('--vocab-pick 之詞彙子集:同一時刻之第二次另存一檔,前一檔不變', async () => {
            const role = roleOf({ promptOf: (cs, d) => `${d.kb ?? ''}${cs.length}`, domainOf: (v) => ({ kb: v?.kbLabel }) })
            const cli = W.defineBenchRoles({ roles: [role], pickVocab: (v) => ({ kbLabel: v.kbLabel }), pickName: 'pickTopicVocab', vocabPrefix: 'topic' })
            const casesFile = `${root}/cases.json`
            fs.writeFileSync(casesFile, JSON.stringify({ cases }), 'utf8')
            const out = `${root}/pick`
            const runWith = async (kbLabel) => {
                const vocab = `${root}/vocab.json`
                fs.writeFileSync(vocab, JSON.stringify({ kbLabel, other: 1 }), 'utf8')
                await cli.runCli(['--role', 'topic', '--models', 'm1', '--runs', '1', '--cases', casesFile, '--out', out, '--vocab', vocab, '--vocab-pick'], { aiAdapter: aiOf('astro'), log: plainLog() })
            }
            const saved = () => fs.readdirSync(out).filter((f) => f.startsWith('topic-vocab-')).sort().map((f) => JSON.parse(fs.readFileSync(`${out}/${f}`, 'utf8')).kbLabel).sort()
            mock.timers.enable({ apis: ['Date'], now: Date.UTC(2031, 2, 4) })
            try {
                await runWith('甲')
                assert.deepEqual(saved(), ['甲'])
                await runWith('乙')
            }
            finally {
                mock.timers.reset()
            }
            assert.deepEqual(saved(), ['乙', '甲'].sort())
        })
    })

    it('F3 清單型之選項與設定:含空位者與含 undefined 者同樣拒收;合格者照收', () => {
        const hole = (x) => {
            const a = [x, x]
            delete a[0]
            return a
        }
        for (const bad of [hole(/a/), [undefined, /a/], ['a'], /a/]) assert.throws(() => mwTitleSkip({ patterns: bad }), /invalid opt\.patterns: must be an array of RegExp/)
        for (const ok of [[], [/a/, /b/i], undefined, null]) assert.doesNotThrow(() => mwTitleSkip({ patterns: ok }))
        const read = (kind, v) => readSettings('f', { capture: { expand: { x: v } } }, { expand: { x: kind } }).expand.x
        for (const [kind, x, msg] of [['strs', 'cs.LG', 'an array of strings'], ['objs', { id: 'a' }, 'an array of objects']]) {
            assert.deepEqual(read(kind, [x]), [x])
            assert.equal(read(kind, undefined), undefined)
            for (const bad of [hole(x), [undefined, x], [5], x]) assert.throws(() => read(kind, bad), new RegExp(`must be ${msg}`), kind)
        }
    })

    it('F4 正數判定:數字與十進位數字字串有效;十六進位字串、布林、陣列、無限大、零、負數視為未給', () => {
        const yes = [1, 0.5, '12', ' 12 ', '1.5']
        const no = [0, -1, '0', '-3', '0x10', true, [5], Infinity, 'Infinity', NaN, '', 'x', null, undefined, {}]
        for (const v of yes) assert.equal(W.browserQueueOn({ browser: { perRun: v } }), true, String(v))
        for (const v of no) assert.equal(W.browserQueueOn({ browser: { perRun: v } }), false, String(v))
        const entry = { id: 'e', kind: 'k', maxPromptChars: '300' }
        assert.equal(W.maxPromptCharsOf(entry), 300)
        assert.equal(W.maxPromptCharsOf(entry, { e: '200' }), 200, '逐 id 覆寫之數字字串亦為數字')
        for (const v of no) assert.equal(W.maxPromptCharsOf(entry, { e: v }), Infinity, `覆寫 ${String(v)}`)
        for (const v of no.filter((x) => x !== null && x !== undefined)) assert.equal(W.maxPromptCharsOf({ ...entry, maxPromptChars: v }), Infinity, `自帶 ${String(v)}`)
    })

    it('F5 標記檔:內容錯、形狀不符、讀不到者皆拋,訊息只帶檔名與原因之種類;不存在與帶 BOM 者照常', () => {
        const AT = '2026-10-05T10:00:00+08:00'
        const file = `${root}/mark/m.json`
        const put = (s) => {
            fs.mkdirSync(path.dirname(file), { recursive: true })
            fs.writeFileSync(file, s, 'utf8')
        }
        assert.deepEqual(W.openRunOf(file, AT).ats, [], '不存在')
        put(`\ufeff${JSON.stringify({ ats: [AT], rows: [] })}`)
        assert.deepEqual(W.openRunOf(file, AT).ats, [AT], 'BOM')
        const why = () => {
            try {
                W.openRunOf(file, AT)
            }
            catch (e) {
                return e.message
            }
            return ''
        }
        put('{"ats": [機密')
        assert.equal(why(), '未完之存量處置之標記檔讀不到或無法解析（m.json）：內容不是合法之 JSON')
        for (const v of ['[]', '{"ats":[]}', '{"ats":1,"rows":[]}', 'null']) {
            put(v)
            assert.equal(why(), '未完之存量處置之標記檔讀不到或無法解析（m.json）：形狀不符', v)
        }
        fs.rmSync(file)
        fs.mkdirSync(file)
        assert.match(why(), /^未完之存量處置之標記檔讀不到或無法解析（m\.json）：讀不到（[A-Z]+）$/, '為資料夾')
    })

    it('F6 前次遺留之暫存檔:其中一項清不掉(為資料夾),其餘逾期者照清、未逾期者與他名者照留', async () => {
        const dir = `${root}/tp/browser`
        fs.mkdirSync(`${dir}/a.opts.json/x`, { recursive: true })
        for (const f of ['b.opts.json', 'c.out.json', 'd.opts.json', 'e.txt']) fs.writeFileSync(`${dir}/${f}`, '{}')
        const old = new Date(Date.now() - 48 * 3_600_000)
        for (const f of ['a.opts.json', 'b.opts.json', 'c.out.json', 'e.txt']) fs.utimesSync(`${dir}/${f}`, old, old)
        const r = await W.runBrowserCli('https://x.example/1', ['curl'], { capture: {}, tmpDir: `${root}/tp`, tag: 't', runCli: async () => ({ status: 'success', method: 'curl', content: 'c', title: 't' }) })
        assert.equal(r.status, 'success')
        assert.deepEqual(fs.readdirSync(dir).sort(), ['a.opts.json', 'd.opts.json', 'e.txt'])
    })

    it('F7 回覆含大量未終止之標題序列:耗時與長度成正比(不隨長度平方增加);一般控制序列照去、其後之 JSON 照取', () => {
        const msOf = (n) => {
            const s = '\u001b]0;t'.repeat(n)
            const t = process.hrtime.bigint()
            W.pickJsonReply(s, () => true)
            return Number(process.hrtime.bigint() - t) / 1e6
        }
        msOf(1000) // 暖機
        const ms = msOf(40_000) // 平方增加者約需 6 秒以上,成正比者數十毫秒
        assert.ok(ms < 2000, `${ms} 毫秒`)
        assert.deepEqual(W.pickJsonReply('\u001b[32m\u001b[2K[1, 2]\u001b[0m', () => true).data, [1, 2])
    })

    it('F8 feed 探測之站名:title 無屬性、帶屬性、CDATA(內含小於符號)、實體、跨行者皆取得文字;沒有者為空字串;大量未終止之 CDATA 不拖慢', async () => {
        const titles = [
            ['<title>觀測站</title>', '觀測站'],
            ['<title type="text">觀測站</title>', '觀測站'],
            ['<title><![CDATA[觀測站 A<B]]></title>', '觀測站 A<B'],
            ['<title>光譜 &amp; 噴流</title>', '光譜 & 噴流'],
            ['<title>\n  觀測站\n  日誌\n</title>', '觀測站 日誌'],
            ['', ''],
            ['<title><![CDATA[甲<乙]]></title><generator><![CDATA[丙]]></generator>', '甲<乙'],
            [`<title>觀測站</title>${'<![CDATA['.repeat(120_000)}`, '觀測站'], // 平方增加者約需 12 秒,成正比者數毫秒
        ]
        let i = 0
        const srv = http.createServer((req, res) => {
            const feed = req.url === '/f.xml'
            res.writeHead(feed || req.url === '/' ? 200 : 404, { 'Content-Type': feed ? 'application/rss+xml; charset=utf-8' : 'text/html; charset=utf-8' })
            res.end(feed ? `<?xml version="1.0"?><rss version="2.0"><channel>${titles[i][0]}<link>https://x.example</link><description>${'觀測紀錄 '.repeat(60)}</description></channel></rss>` : '<html><head><link rel="alternate" type="application/rss+xml" href="/f.xml"></head><body></body></html>')
        })
        await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
        try {
            for (i = 0; i < titles.length; i++) {
                const t = process.hrtime.bigint()
                const r = await quiet(() => W.discoverFeed(`http://127.0.0.1:${srv.address().port}/`))
                const ms = Number(process.hrtime.bigint() - t) / 1e6
                assert.ok(ms < 6000, `${titles[i][0].slice(0, 40)}:${ms} 毫秒`)
                assert.deepEqual([r.ok, r.siteTitle, new URL(r.feedUrl).pathname], [true, titles[i][1], '/f.xml'], titles[i][0].slice(0, 80))
            }
        }
        finally {
            srv.closeAllConnections()
            await new Promise((resolve) => srv.close(resolve))
        }
    })

    it('F10 空白併為一格:只併空白、不截長(逾 200 字者全留);來源未載題名者為空字串', async () => {
        const long = '觀測紀錄'.repeat(60) // 240 字
        assert.deepEqual(W.cutAtBoundary(`${long}  甲`, 300), { text: `${long} 甲`, cut: false, from: 242 })
        assert.deepEqual([W.dedupeText(`${long}甲\n${long}乙`).removed, W.dedupeText(`${long}甲\n${long}甲`).removed > 0], [0, true], '前段相同而其後不同者不是重複段落')
        assert.equal(deinvertAbstract({ Black: [0], holes: [1], emit: [2], light: [3] }), 'Black holes emit light')
        assert.equal(deinvertAbstract({ [long]: [0], x: [1] }), `${long} x`)
        assert.deepEqual(['graph  #neural\n networks', null].map((q) => W.sanitizeAreaQuery(q)), ['graph neural networks', ''])
        assert.deepEqual(W.extractLinks('<a href="https://x.example/a"><b>A long</b>\n enough &amp; readable anchor text</a>', 'https://agg.example/p').links, [{ url: 'https://x.example/a', text: 'A long enough & readable anchor text' }])
        // 網格之 arXiv 遞補(替身抓取:OpenAlex 失敗、arXiv 回三筆——題名與摘要跨行、無題名、無摘要)
        const body = 'We measure spectra of distant galaxies and report line widths. '.repeat(6).trim()
        const entry = (n, xml) => `<entry><id>http://arxiv.org/abs/2401.0000${n}v1</id>${xml}</entry>`
        const feed = `<feed>${entry(1, `<title>A &amp;\n  B</title><summary>\n  ${body}\n  second  line </summary>`)}${entry(2, `<summary>${body}</summary>`)}${entry(3, '<title>C</title>')}</feed>`
        const fetchWebByCurl = async (u) => (u.includes('/api/query') ? { status: 'success', html: feed } : { status: 'error', reason: 'http-error', httpCode: 500, message: 'HTTP 500' })
        const grid = W.createDefaultFetchers({ openAlexBase: 'http://127.0.0.1:9', arxivApiBase: 'http://127.0.0.1:9', fetchWebByCurl }).find((f) => f.id === 'grid')
        const items = await grid.fetch({ query: 'distant galaxies', name: '星系', cursor: 1 }, { log: { info: () => {}, warn: () => {} } })
        assert.deepEqual(items.map((x) => [x.url, x.title, x.text]), [
            ['https://arxiv.org/abs/2401.00001', 'A & B', `${body} second line`],
            ['https://arxiv.org/abs/2401.00002', '', body],
        ], '無摘要者不列')
    })

    it('F9 列行程:所啟動者為系統資料夾下之完整路徑,依環境變數 SystemRoot(不只給程式名;以只記錄之替身取代 execFile,不起任何行程)', async function() {
        if (process.platform !== 'win32') return this.skip()
        this.timeout(10_000)
        const saved = process.env.SystemRoot
        const started = []
        const opts = []
        const stub = mock.method(childProcess, 'execFile', (file, args, opt, cb) => {
            started.push(file)
            opts.push([args.slice(0, 3), opt])
            cb(null, '[]')
        })
        syncBuiltinESMExports()
        try {
            for (const dir of [saved, 'd:\\sys']) {
                process.env.SystemRoot = dir
                assert.deepEqual(await listProcessesWin(), [])
            }
            delete process.env.SystemRoot
            assert.deepEqual(await listProcessesWin(), [])
        }
        finally {
            process.env.SystemRoot = saved
            stub.mock.restore()
            syncBuiltinESMExports()
        }
        assert.deepEqual(started, [saved, 'd:\\sys', 'C:/Windows'].map((dir) => path.join(dir, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')), '環境變數不在者取 C:/Windows')
        const want = [['-NoProfile', '-NonInteractive', '-Command'], { encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 32 * 1024 * 1024 }]
        assert.deepEqual(opts, [want, want, want], '不開視窗、有時限、輸出上限 32 MB')
    })
})
