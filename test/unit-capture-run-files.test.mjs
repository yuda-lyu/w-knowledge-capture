// unit-capture-run-files.test.mjs — 執行期所寫檔案之名稱與讀法:瀏覽器子行程之設定檔與結果檔、同一秒開工之兩輪、檔首之 BOM
// 規則(出自 fetchers/browserFetcher、core/ops/runSummary、core/util/jsonl、core/util/patterns 各檔檔頭):
//   F1 每次呼叫各有自己之設定檔與結果檔(同一文件之兩次呼叫亦然),讀回即刪;前次強制終止所留者逾 24 小時才清,其他檔不動
//   F2 健全閘之樣式(RegExp 或 { p, f })送到子行程後,與管線內之判定相同
//   F3 同一秒開工之兩輪各有自己之開工標記、日誌、執行摘要,前一輪者不被覆寫;檔尾不變、檔內之 stamp 仍為 14 碼;只有一輪者檔名不變
//   F4 讀入之 JSON、JSONL 檔首有 BOM 者照讀(編輯器存檔所加),內容不變;不改寫檔案
// 執行:自套件根 npx mocha test/unit-capture-run-files.test.mjs(暫存 test/_tmp/run-files-<pid>,測完即刪;子行程以替身代之,不連網、不開瀏覽器)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { settingsOf, tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { readJsonFile } from './tools/testKit.mjs'
import { createLogger, createRoundRunner, readRunSummary, readRunStart, writeRunStart, writeRunSummary, runSeqOf } from '../src/WKnowledgeCapture.mjs'
import { runBrowserCli } from '../src/fetchers/browserFetcher.mjs'
import { createContentGate } from '../src/stores/contentGate.mjs'
import { patternSpecsOf, toPatterns } from '../src/core/util/patterns.mjs'
import { readJsonlRows } from '../src/core/util/jsonl.mjs'
import { openRunOf } from '../src/core/stores/stockRun.mjs'
import { stockLedgerRowsOf } from '../src/core/stores/stockLedger.mjs'
import { readBenchVocabFile, loadBenchCases, defineBenchRole } from '../src/bench/benchKit.mjs'

// 時刻之代號(寫入端拒收非帶時差之時刻字串)
const T1 = '2026-10-05T01:00:00+08:00'
const T2 = '2026-10-05T02:00:00+08:00'

const BOM = String.fromCodePoint(0xFEFF)

describe('unit-capture-run-files', function() {

    let root = ''
    let n = 0
    const newDir = () => {
        const d = `${root}/c${++n}`
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    before(() => {
        root = tmpRoot('run-files')
    })
    after(() => {
        removeRoots([root])
    })

    describe('F1 瀏覽器子行程之設定檔與結果檔', () => {

        it('同一文件之兩次呼叫重疊:各讀到自己之結果,用畢全部刪除', async () => {
            const dir = newDir()
            const files = []
            let releaseA
            const bWritten = new Promise((resolve) => {
                releaseA = resolve
            })
            const write = (o, content) => {
                files.push(path.basename(o.args[1]), path.basename(o.outputPath))
                fs.writeFileSync(o.outputPath, JSON.stringify({ status: 'success', content }))
            }
            const opt = { capture: {}, tmpDir: dir, tag: 'd1' }
            const runA = async (o) => {
                write(o, '甲')
                await bWritten // 乙亦已寫出其結果,甲才讀
                return readJsonFile(o.outputPath)
            }
            const a = runBrowserCli('https://a.example/', ['curl'], { ...opt, runCli: runA })
            const runB = async (o) => {
                write(o, '乙')
                releaseA()
                await a // 甲已收尾(刪其檔),乙才讀
                return readJsonFile(o.outputPath)
            }
            const b = runBrowserCli('https://b.example/', ['curl'], { ...opt, runCli: runB })
            assert.deepEqual((await Promise.all([a, b])).map((r) => [r.status, r.content]), [['success', '甲'], ['success', '乙']])
            assert.equal(new Set(files).size, 4, '四個檔名各異')
            assert.ok(files.every((f) => /^d1\..+\.(opts|out)\.json$/.test(f)), files.join(' '))
            assert.deepEqual(fs.readdirSync(`${dir}/browser`), [])
        })

        it('前次留下之設定檔與結果檔:逾 24 小時者於下次呼叫清除;未逾者、其他檔照留', async () => {
            const dir = newDir()
            const D = `${dir}/browser`
            fs.mkdirSync(D)
            const old = new Date(Date.now() - 25 * 3_600_000)
            const recent = new Date(Date.now() - 23 * 3_600_000)
            for (const [f, t] of [['x.1.a.opts.json', old], ['x.1.a.out.json', old], ['y.2.b.opts.json', recent], ['keep.json', old], ['note.txt', old]]) {
                fs.writeFileSync(`${D}/${f}`, '{}')
                fs.utimesSync(`${D}/${f}`, t, t)
            }
            await runBrowserCli('https://a.example/', ['curl'], { capture: {}, tmpDir: dir, runCli: async () => ({ status: 'success', content: 'x' }) })
            assert.deepEqual(fs.readdirSync(D).sort(), ['keep.json', 'note.txt', 'y.2.b.opts.json'])
            // 界線:恰滿 24 小時者仍留,超過者清除(時刻固定)
            const now = Date.now
            const T = Math.floor(now() / 1000) * 1000
            for (const [f, ms] of [['z.3.c.opts.json', 86_400_000], ['z.3.c.out.json', 86_401_000]]) {
                fs.writeFileSync(`${D}/${f}`, '{}')
                fs.utimesSync(`${D}/${f}`, new Date(T - ms), new Date(T - ms))
            }
            try {
                Date.now = () => T
                await runBrowserCli('https://a.example/', ['curl'], { capture: {}, tmpDir: dir, runCli: async () => ({ status: 'success', content: 'x' }) })
            }
            finally {
                Date.now = now
            }
            assert.deepEqual(fs.readdirSync(D).filter((f) => f.startsWith('z.')), ['z.3.c.opts.json'])
        })
    })

    describe('F2 健全閘之樣式送子行程', () => {

        it('RegExp 與 { p, f } 混用:設定檔讀回後可建閘,對同一批文字之判定與管線內相同', async () => {
            const dir = newDir()
            const standards = settingsOf({ standards: { minTextChars: 10, placeholderPatterns: [/site under maintenance/i, { p: '本站維護中' }], paywallPatterns: [/subscribe\s+to read/i] } }).capture.standards
            let gate = null
            const runCli = async (o) => {
                gate = readJsonFile(o.args[1]).gate
                return { status: 'success', content: 'x' }
            }
            const r = await runBrowserCli('https://a.example/', ['playwright'], { capture: { standards }, tmpDir: dir, runCli })
            assert.equal(r.status, 'success')
            assert.deepEqual(gate.placeholderPatterns, [{ p: 'site under maintenance', f: 'i' }, { p: '本站維護中' }])
            const [inPipe, inChild] = [standards, gate].map((s) => createContentGate({ minTextChars: s.minTextChars, placeholderPatterns: s.placeholderPatterns, paywallPatterns: s.paywallPatterns, maxSaneChars: s.maxSaneChars }))
            const texts = ['SITE UNDER MAINTENANCE', '本站維護中,請稍後再來', 'Please Subscribe  to read this article', '行星大氣之觀測紀錄,內容正常而完整。']
            const judge = (g) => texts.map((t) => JSON.stringify(g.assess({ text: t })))
            assert.deepEqual(judge(inChild), judge(inPipe))
            assert.ok(new Set(judge(inPipe)).size > 1, '對照：各文字之判定不全同')
        })

        it('patternSpecsOf:RegExp 轉為 { p, f },其餘原樣;還原後樣式與旗標不變;非陣列原樣', () => {
            const list = [/a\/b/gi, { p: 'x', f: 'u' }, { p: 'y' }]
            const back = toPatterns(JSON.parse(JSON.stringify(patternSpecsOf(list))))
            assert.deepEqual(back.map(String), toPatterns(list).map(String))
            assert.equal(list[0] instanceof RegExp, true, '不改動輸入')
            for (const v of [undefined, null, 'x']) assert.equal(patternSpecsOf(v), v)
        })
    })

    describe('F3 同一秒開工之兩輪', () => {

        const STAMP = '20261006120000'
        const clock = { iso8: () => '2026-10-06T12:00:00+08:00', stamp8: () => STAMP }

        /** 建一個執行器;各輪之子階段回報其序號,並於日誌寫一行 */
        const runnerOf = (dir, o = {}) => {
            let i = 0
            const run = (ctx) => {
                i++
                ctx.log.info(`第 ${i} 輪之內容`)
                return { ok: true, detail: { i } }
            }
            return createRoundRunner({
                name: '同秒',
                dirs: { log: dir },
                clock,
                mkLog: o.mkLog || (() => createLogger('run', { dir, clock, echo: false })),
                runtime: { deadlineMs: 60_000, lockFile: null },
                openStores: () => ({}),
                closeStores: async () => {},
                buildDeps: () => ({}),
                stages: [{ name: 'probe', run }],
            })
        }

        it('三輪各有自己之開工標記與摘要,先前各輪之內容不變;首輪檔名不變、其後帶序號', async () => {
            const dir = newDir()
            const run = runnerOf(dir)
            const files = []
            for (let k = 1; k <= 3; k++) {
                files.push((await run()).summaryFile)
                assert.deepEqual(files.map((f) => readRunSummary(f).stages[0].sub.i), Array.from({ length: k }, (_, j) => j + 1), `第 ${k} 輪之後`)
            }
            assert.deepEqual(files.map((f) => path.basename(f)), [`${STAMP}-run.json`, `${STAMP}-2-run.json`, `${STAMP}-3-run.json`])
            const day = path.dirname(files[0])
            const names = fs.readdirSync(day)
            for (const s of ['', '-2', '-3']) {
                assert.ok(names.includes(`${STAMP}${s}-run.start.json`), names.join(' '))
                assert.equal(readRunStart(`${day}/${STAMP}${s}-run.start.json`).stamp, STAMP)
            }
            // 日誌:各輪一檔,不混寫
            const logs = ['', '-2', '-3'].map((s) => `${STAMP}${s}-run.log`)
            assert.deepEqual(names.filter((f) => f.endsWith('.log')).sort(), [...logs].sort())
            assert.deepEqual(logs.map((f) => fs.readFileSync(`${day}/${f}`, 'utf8').match(/第 \d 輪之內容/g)), [['第 1 輪之內容'], ['第 2 輪之內容'], ['第 3 輪之內容']])
        })

        it('自訂日誌(沒有 open 或檔名不同)不受影響,摘要仍各自一檔', async () => {
            const dir = newDir()
            const lines = []
            const log = { info: (m) => lines.push(m), warn: (m) => lines.push(`WARN ${m}`), error: (m) => lines.push(`ERROR ${m}`), now: STAMP, elapsed: () => '0.0' }
            const run = runnerOf(dir, { mkLog: () => log })
            const [a, b] = [await run(), await run()]
            assert.notEqual(a.summaryFile, b.summaryFile)
            assert.deepEqual([a, b].map((r) => readRunSummary(r.summaryFile).stages[0].sub.i), [1, 2])
            assert.equal(lines.some((l) => /WARN|ERROR/.test(l)), false, lines.join('\n'))
            // 只有檔名而沒有 open、只有 open 而沒有檔名、檔名非以本輪之 stamp 起首:皆不改檔,亦不警告
            const opened = []
            const open = (...v) => opened.push(v)
            for (const own of [{ file: `${dir}/${STAMP}-run.log` }, { open }, { open, file: `${dir}/run.log` }]) {
                lines.length = 0
                const r = await runnerOf(dir, { mkLog: () => ({ ...log, ...own }) })()
                assert.equal(readRunSummary(r.summaryFile).stages[0].sub.i, 1)
                assert.equal(lines.some((l) => /WARN|ERROR/.test(l)), false, `${Object.keys(own)}：${lines.join('\n')}`)
            }
            assert.deepEqual(opened, [])
        })

        it('日誌無法另開新檔者:沿用原檔並以警告指出,該輪照跑、摘要仍各自一檔', async () => {
            const dir = newDir()
            const mkLog = () => {
                const log = createLogger('run', { dir, clock, echo: false })
                log.open = () => {
                    throw new Error('無法開檔')
                }
                return log
            }
            const run = runnerOf(dir, { mkLog })
            const [a, b] = [await run(), await run()]
            assert.notEqual(a.summaryFile, b.summaryFile)
            const text = fs.readFileSync(path.join(path.dirname(a.summaryFile), `${STAMP}-run.log`), 'utf8')
            assert.deepEqual(text.match(/第 \d 輪之內容/g), ['第 1 輪之內容', '第 2 輪之內容'])
            assert.equal(text.match(/同一秒已有另一輪開工，本輪無法另開日誌檔/g).length, 1)
        })

        it('直接呼叫:開工標記不覆寫既有者;摘要之序號只取自同一 stamp 之開工標記', () => {
            const dir = newDir()
            const first = writeRunStart({ dir, stamp: STAMP, start: { who: '甲' } })
            const second = writeRunStart({ dir, stamp: STAMP, start: { who: '乙' } })
            assert.deepEqual([first, second].map((f) => [path.basename(f), readRunStart(f).who]), [[`${STAMP}-run.start.json`, '甲'], [`${STAMP}-2-run.start.json`, '乙']])
            const other = '20261006120001'
            assert.deepEqual([runSeqOf(first, STAMP), runSeqOf(second, STAMP), runSeqOf(second, other), runSeqOf(null, STAMP), runSeqOf(`${dir}/${STAMP}-x-run.start.json`, STAMP), runSeqOf(`${dir}/${STAMP}-2-run.json`, STAMP)], ['', '-2', '', '', '', ''])
            const sum = (o) => path.basename(writeRunSummary({ dir, stamp: STAMP, summary: { version: 1, stages: [] }, ...o }))
            assert.deepEqual([sum({}), sum({ startFile: first }), sum({ startFile: second })], [`${STAMP}-run.json`, `${STAMP}-run.json`, `${STAMP}-2-run.json`])
        })
    })

    describe('F3 開工標記之序號上限與寫入失敗', () => {

        const STAMP = '20261007120000'

        it('序號至 100 為止:第 100 個照寫,其後回 null 而不覆寫既有者', () => {
            const dir = newDir()
            const day = `${dir}/${STAMP.slice(0, 8)}`
            fs.mkdirSync(day)
            for (let k = 1; k <= 99; k++) fs.writeFileSync(`${day}/${STAMP}${k > 1 ? `-${k}` : ''}-run.start.json`, '{}')
            const write = () => writeRunStart({ dir, stamp: STAMP, start: { who: '丙' } })
            assert.equal(path.basename(write()), `${STAMP}-100-run.start.json`)
            assert.equal(write(), null)
            assert.equal(fs.readdirSync(day).length, 100)
            assert.equal(fs.readFileSync(`${day}/${STAMP}-99-run.start.json`, 'utf8'), '{}')
        })

        it('因檔名已被用以外之原因寫不進去:回 null,不逐一改試其他序號', () => {
            const dir = newDir()
            const write = fs.writeFileSync
            const tried = []
            try {
                fs.writeFileSync = (f, ...rest) => {
                    if (!String(f).endsWith('-run.start.json')) return write(f, ...rest)
                    tried.push(path.basename(String(f)))
                    throw Object.assign(new Error('no space'), { code: 'ENOSPC' })
                }
                assert.equal(writeRunStart({ dir, stamp: STAMP, start: {} }), null)
            }
            finally {
                fs.writeFileSync = write
            }
            assert.deepEqual(tried, [`${STAMP}-run.start.json`])
        })
    })

    describe('F4 檔首之 BOM', () => {

        it('JSONL、執行摘要、開工標記、處置帳、標記檔、評比之題組與詞彙檔:加上 BOM 前後讀得相同;檔案不被改寫', () => {
            const dir = newDir()
            const role = defineBenchRole({
                id: 't',
                name: 't',
                title: 't',
                std: 'X',
                v: 1,
                expectOf: (c) => c.expect,
                domainOf: () => ({}),
                promptOf: () => 'p',
                verdictOf: () => ({ cls: 'yes', valid: true, problem: '', fields: {} }),
            })
            const row = { at: T1, object: 'doc', id: 'd1' }
            const cases = [
                ['a.jsonl', `${JSON.stringify({ id: 'd1' })}\n${JSON.stringify({ id: 'd2' })}\n`, (f) => {
                    const bad = []
                    const rows = readJsonlRows(f, { onBad: (b) => bad.push(b) })
                    assert.deepEqual(bad, [])
                    return rows
                }],
                ['led.jsonl', `${JSON.stringify(row)}\n`, (f) => stockLedgerRowsOf(f)],
                ['run.json', JSON.stringify({ version: 1, stages: [{ name: 's' }] }), (f) => readRunSummary(f)],
                ['start.json', JSON.stringify({ version: 1, stamp: '20261006120000' }), (f) => readRunStart(f)],
                ['mark.json', JSON.stringify({ ats: [T1], rows: [`${T1}||doc|d1`] }), (f) => {
                    const r = openRunOf(f, T2)
                    return [r.ats, r.rows]
                }],
                ['vocab.json', JSON.stringify({ domain: '天文' }), (f) => readBenchVocabFile(f)],
                ['cases.json', JSON.stringify({ std: 'X', v: 1, note: '', cases: [{ id: 'c1', input: { text: '甲' }, expect: 'yes', why: 'x' }] }), (f) => loadBenchCases(role, f)],
            ]
            for (const [name, text, read] of cases) {
                const f = `${dir}/${name}`
                fs.writeFileSync(f, text)
                const plain = JSON.stringify(read(f))
                assert.ok(plain && plain !== 'null' && plain !== '[]', `前提：${name} 讀得到（${plain}）`)
                fs.writeFileSync(f, BOM + text)
                assert.equal(JSON.stringify(read(f)), plain, name)
                assert.equal(fs.readFileSync(f, 'utf8'), BOM + text, `${name} 未被改寫`)
            }
        })
    })
})
