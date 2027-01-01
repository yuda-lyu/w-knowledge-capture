// unit-capture-interrupt.test.mjs — 中斷後重跑與等待期間之改動:CS10、CS12 之套用與回退、原文回溯、死件回收
// 規則(出自 core/stores/stockRun 檔頭、standards/cs10Fix 與 cs12Fix 檔頭【中斷後重跑】、ops/refetchSources 檔頭【收尾未完者】、ops/reviveDocs 檔頭【逐篇重讀】):
//   N1 第 k 個磁碟或集合動作拋錯、或行程於第 k 個動作之前中止者,再執行一次(同一計畫,或重新預演之計畫)之後:各集合、處置帳之有效列與交給呼叫端之通知,
//      皆與一次做完者相同(時刻、序號除外);改為以帳回退者,回到處置前
//   N2 帳列先於集合之寫入:集合之每一處改動皆有帳
//   N3 正常結束而沒有未完之列者不留標記檔;有未完之列者留下,壞檔即拋(先於任何寫入)
//   N4 等待期間使用者所改之記錄不被覆寫、不被列為已處置
// 注入之作法見 test/tools/faultKit;情境見 test/tools/stockFaultScenes
// 執行:自套件根 npx mocha test/unit-capture-interrupt.test.mjs(暫存 test/_tmp/capture-interrupt-<pid>,測完即刪;記憶體集合與網路層替身,不連網)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { deepStore, withFault, sweepFaults, KilledError } from './tools/faultKit.mjs'
import { STOCK_FAULT_SCENES, foldOn, foldOff } from './tools/stockFaultScenes.mjs'
import { applyCs10Fix, planCs10Fix, readCs10Ledger } from '../src/standards/cs10Fix.mjs'
import { applyCs12Fix, planCs12Fix, readCs12Ledger } from '../src/standards/cs12Fix.mjs'
import { appendRollbackRow, stockLedgerWriter } from '../src/core/stores/stockLedger.mjs'
import { contentIndexOf } from '../src/stores/contentIndex.mjs'
import { reviveDeadDocs } from '../src/ops/reviveDocs.mjs'
import { readJsonlRows } from '../src/core/util/jsonl.mjs'

const AT = '2026-10-06T12:00:00+08:00'

describe('unit-capture-interrupt', function() {

    this.timeout(180_000)

    let root = ''
    let n = 0
    const newDir = () => {
        const d = `${root}/case${++n}`
        fs.mkdirSync(d, { recursive: true })
        return d
    }
    before(() => {
        root = tmpRoot('capture-interrupt')
        foldOn()
    })
    after(() => {
        foldOff()
        removeRoots([root])
    })

    describe('注入工具之鑑別力', () => {

        it('withFault:只計根目錄下之磁碟動作與集合動作;throw 只壞該動作、kill 自該動作起全部不生效、edit 於集合動作之前執行回呼;結束即還原 node:fs', async () => {
            const dir = newDir()
            const keep = fs.writeFileSync
            const job = async ({ docs }) => {
                try {
                    fs.writeFileSync(`${dir}/a`, '1')
                }
                catch {
                    // 作業自行攔下
                }
                await docs.patch('n', { v: 1 })
                fs.writeFileSync(`${dir}/b`, '1')
            }
            const run = async (o) => {
                fs.rmSync(dir, { recursive: true, force: true })
                fs.mkdirSync(dir, { recursive: true })
                const docs = deepStore([{ id: 'n' }])
                const r = await withFault({ root: dir, stores: { docs }, ...o }, job)
                return [r.log.length, r.fired, r.killed, fs.readdirSync(dir), (await docs.get('n')).v ?? null, r.error?.constructor.name ?? '']
            }
            assert.deepEqual(await run({}), [3, '', false, ['a', 'b'], 1, ''])
            assert.deepEqual(await run({ mode: 'throw', at: 1 }), [3, 'writeFileSync a', false, ['b'], 1, ''])
            assert.deepEqual(await run({ mode: 'kill', at: 1 }), [1, 'writeFileSync a', true, [], null, KilledError.name])
            assert.deepEqual((await run({ mode: 'edit', at: 2, onEdit: () => keep(`${dir}/c`, '') })).slice(1, 5), ['docs.patch n', false, ['a', 'b', 'c'], 1])
            assert.equal(fs.writeFileSync, keep)
        })

        it('sweepFaults:植入四種缺陷(先寫後記、只列已合格、作廢漏記、留下他檔)皆列出;先記後寫而能接續者 0 格', async () => {
            // 作業:文件之 v 由 0 改 1,帳記 before／after
            const file = (w) => `${w.dir}/led.jsonl`
            const live = (w) => {
                const rows = readJsonlRows(file(w))
                const off = new Set(rows.filter((r) => r.rollbackOf).map((r) => r.rollbackOfSeq))
                return rows.filter((r) => !r.rollbackOf && !off.has(r.seq))
            }
            const sceneOf = (flaw) => ({
                name: `示意（${flaw || '無缺陷'}）`,
                files: ['led.jsonl'],
                setup: async () => ({ stores: { docs: deepStore([{ id: 'd', v: 0 }]) } }),
                run: async (w, { docs }) => {
                    const open = live(w)
                    const cur = await docs.get('d')
                    if (cur.v === 1) return { done: flaw === '只列已合格' ? [] : ['d'], errors: [] }
                    if (flaw !== '作廢漏記') for (const r of open) appendRollbackRow(file(w), r, AT, { voided: 'interrupted' })
                    const { log } = stockLedgerWriter(file(w), AT, { seq: true })
                    const row = { object: 'doc', id: 'd', before: { v: 0 }, after: { v: 1 } }
                    if (flaw !== '先寫後記') log(row)
                    await docs.patch('d', { v: 1 })
                    if (flaw === '先寫後記') log(row)
                    await docs.get('d') // 回讀
                    if (flaw === '留下他檔') fs.writeFileSync(`${w.dir}/left.json`, '{}')
                    return { done: ['d'], errors: [] }
                },
                snapshotOf: (w) => ({ docs: JSON.stringify(w.stores.docs.dump()), led: JSON.stringify(live(w).map(({ seq, ...r }) => r)) }),
                noticesOf: (r) => r.done,
                errorsOf: (r) => r.errors,
                undo: async (w) => {
                    for (const r of live(w).reverse()) {
                        await w.stores.docs.patch('d', r.before)
                        appendRollbackRow(file(w), r, AT)
                    }
                    return []
                },
            })
            const got = {}
            for (const flaw of ['', '先寫後記', '只列已合格', '作廢漏記', '留下他檔']) got[flaw] = (await sweepFaults(sceneOf(flaw), newDir())).bad.map((b) => `${b.mode} ${b.way}@${b.fired}:${b.why}`)
            assert.deepEqual(got[''], [])
            assert.ok(got['先寫後記'].some((x) => /^kill undo@.*未回到原狀：docs/.test(x)), got['先寫後記'].join('\n'))
            assert.ok(got['只列已合格'].some((x) => /^(throw|kill) rerun@docs\.get d:通知不同：少 d/.test(x)), got['只列已合格'].join('\n'))
            assert.ok(got['作廢漏記'].some((x) => /^(throw|kill) rerun@docs\.patch d:結果不同：led/.test(x)), got['作廢漏記'].join('\n'))
            assert.ok(got['留下他檔'].some((x) => /一次做完而留下他檔：left\.json/.test(x)), got['留下他檔'].join('\n'))
        })
    })

    describe('逐格掃描(每一個動作 × 拋錯、中止 × 再執行、重新預演、以帳回退)', () => {

        // 各情境之動作數下限(情境或注入失效時低於此值)
        const MIN = { 'CS10 套用': 40, 'CS10 回退': 20, 'CS12 套用': 45, 'CS12 回退': 30, '原文回溯': 35, '死件回收': 7 }

        it('情境齊備', () => {
            assert.deepEqual(STOCK_FAULT_SCENES.map((x) => x.name).sort(), Object.keys(MIN).sort())
        })

        for (const scene of STOCK_FAULT_SCENES) {
            it(`${scene.name}:中斷後再執行即與一次做完相同,或能以帳回到處置前`, async () => {
                // N1、N2、N3
                const r = await sweepFaults(scene, newDir())
                assert.ok(r.actions.length >= MIN[scene.name], `動作過少(情境或注入失效):${r.actions.length}`)
                assert.equal(r.points, r.actions.length * 2)
                assert.deepEqual(r.bad.map((b) => `k=${b.k} ${b.mode} ${b.way} [${b.fired}] ${b.why}`), [])
            })
        }
    })

    describe('標記檔(core/stores/stockRun)', () => {

        const URLS = ['https://arxiv.org/abs/2401.01234', 'https://arxiv.org/pdf/2401.01234v2']
        const pair = () => deepStore(URLS.map((url, i) => ({ id: `d${i + 1}`, status: 'noted', url, notedAt: `2026-09-0${i + 1}T00:00:00Z`, paraKeys: [] })))

        it('正常結束不留;寫入後回讀失敗者留下未完之列,再執行時接續並刪除;沒有處置帳者不建', async () => {
            // N3
            const dir = newDir()
            const ledgerFile = `${dir}/led.jsonl`
            const docs = pair()
            const plan = await planCs10Fix({ docs })
            let reads = 0
            const flaky = {
                ...docs,
                get: async (id) => {
                    const written = (await docs.get('d2')).status === 'skip'
                    if (written && ++reads <= 2) throw new Error('暫時讀不到')
                    return docs.get(id)
                },
            }
            const r1 = await applyCs10Fix({ docs: flaky }, plan, { at: AT, ledgerFile })
            assert.deepEqual([r1.skipped, r1.notesToHandle, r1.errors.length, r1.ledger.length], [[], [], 1, 1], '寫入後無從確認:不交付、帳列照留')
            assert.deepEqual(fs.readdirSync(dir).sort(), ['led.jsonl', 'led.jsonl.cs10-apply.json'])
            const r2 = await applyCs10Fix({ docs }, plan, { at: '2026-10-07T00:00:00Z', ledgerFile })
            assert.deepEqual([r2.skipped, r2.stale, r2.notesToHandle.map((x) => x.doc), r2.errors], [['d2'], [], ['d2'], []], '接續者列為本次處置,不得只列 stale')
            assert.deepEqual([r2.ledger, readCs10Ledger(ledgerFile)], [r1.ledger, r1.ledger], '不重複記帳')
            assert.deepEqual(fs.readdirSync(dir), ['led.jsonl'])
            const r3 = await applyCs10Fix({ docs }, plan, { at: '2026-10-08T00:00:00Z', ledgerFile })
            assert.deepEqual([r3.skipped, r3.stale], [[], ['d2']], '已交付者不再交付')
            const only = newDir()
            await applyCs10Fix({ docs: pair() }, plan, { at: AT })
            assert.deepEqual(fs.readdirSync(only), [])
        })

        it('讀不到或形狀不符之標記檔即拋,先於任何寫入;CS10 與 CS12 各用各檔、互不影響', async () => {
            // N3
            for (const bad of ['{', '[]', '{"ats":1,"rows":[]}', '{"ats":[]}']) {
                const dir = newDir()
                const docs = pair()
                const plan = await planCs10Fix({ docs })
                fs.writeFileSync(`${dir}/led.jsonl.cs10-apply.json`, bad)
                await assert.rejects(() => applyCs10Fix({ docs }, plan, { at: AT, ledgerFile: `${dir}/led.jsonl` }), /未完之存量處置之標記檔讀不到或無法解析/, bad)
                assert.equal((await docs.get('d2')).status, 'noted')
                assert.deepEqual(fs.readdirSync(dir), ['led.jsonl.cs10-apply.json'])
                const areas = deepStore([{ id: 'a1', label: '机器学习因子', origin: 'auto', status: 'active' }])
                const r = await applyCs12Fix({ areas }, await planCs12Fix({ areas }), { at: AT, ledgerFile: `${dir}/led.jsonl` })
                assert.deepEqual([r.fixed, fs.readdirSync(dir).sort()], [['a1'], ['led.jsonl', 'led.jsonl.cs10-apply.json']])
            }
        })

        it('他次執行中止後,該文件又由他處改動者:不覆寫、不作廢、不交付;帳列照留(回退時報衝突)', async () => {
            const dir = newDir()
            const ledgerFile = `${dir}/led.jsonl`
            const docs = pair()
            const plan = await planCs10Fix({ docs })
            const all = await withFault({ root: dir, stores: { docs: pair() } }, (st) => applyCs10Fix(st, plan, { at: AT, ledgerFile }))
            const k = all.log.indexOf('docs.patch d2')
            assert.ok(k > 0, '前提:有寫入之動作')
            fs.rmSync(ledgerFile)
            const cut = await withFault({ root: dir, stores: { docs }, mode: 'kill', at: k + 1 }, (st) => applyCs10Fix(st, plan, { at: AT, ledgerFile }))
            assert.deepEqual([cut.killed, readCs10Ledger(ledgerFile).length, (await docs.get('d2')).status], [true, 1, 'noted'], '前提:已記帳而未寫')
            await docs.patch('d2', { status: 'archived' })
            const r = await applyCs10Fix({ docs }, plan, { at: '2026-10-07T00:00:00Z', ledgerFile })
            assert.deepEqual([r.skipped, r.stale, r.notesToHandle, r.errors], [[], ['d2'], [], []])
            assert.equal((await docs.get('d2')).status, 'archived')
            assert.equal(readCs10Ledger(ledgerFile).length, 1)
        })
    })

    describe('CS10 接續前次之各分支(core/stores/stockRun 檔頭【中斷之列之判定】)', () => {

        const url = (v) => `https://arxiv.org/pdf/2401.01234${v}`
        const docsOf = (n) => deepStore(Array.from({ length: n }, (_, i) => ({ id: `d${i + 1}`, status: 'noted', url: url(`v${i + 1}`), notedAt: `2026-09-0${i + 1}T00:00:00Z`, paraKeys: [] })))
        const AT2 = '2026-10-07T00:00:00Z'
        const AT3 = '2026-10-08T00:00:00Z'
        const markOf = (ledgerFile) => JSON.parse(fs.readFileSync(`${ledgerFile}.cs10-apply.json`, 'utf8'))

        /** 執行到某動作為止即中止(after 為真者於該動作之後) */
        const cutAt = async (dir, docs, plan, ledgerFile, action, after = false) => {
            const all = await withFault({ root: dir, stores: { docs: docsOf((await docs.select()).length) } }, (st) => applyCs10Fix(st, plan, { at: AT, ledgerFile }))
            const k = all.log.indexOf(action)
            assert.ok(k >= 0, `前提:有動作 ${action}`)
            fs.rmSync(ledgerFile)
            const cut = await withFault({ root: dir, stores: { docs }, mode: 'kill', at: k + 1 + (after ? 1 : 0) }, (st) => applyCs10Fix(st, plan, { at: AT, ledgerFile }))
            assert.equal(cut.killed, true)
        }
        /** 記了帳而只寫了一部分欄位之狀態 */
        const partial = async () => {
            const dir = newDir()
            const ledgerFile = `${dir}/led.jsonl`
            const docs = docsOf(2)
            const plan = await planCs10Fix({ docs })
            await cutAt(dir, docs, plan, ledgerFile, 'docs.patch d2')
            const [row] = readCs10Ledger(ledgerFile)
            await docs.patch('d2', { skipKind: row.after.skipKind })
            return { docs, plan, ledgerFile, row }
        }

        it('只寫了一部分:補寫其餘、照樣交付,不另記帳;兩份已不是同一內容者不補寫,列 stale,帳列照留', async () => {
            const a = await partial()
            const r = await applyCs10Fix({ docs: a.docs }, a.plan, { at: AT2, ledgerFile: a.ledgerFile })
            assert.deepEqual([r.skipped, r.stale, r.errors, r.ledger, readCs10Ledger(a.ledgerFile)], [['d2'], [], [], [a.row], [a.row]])
            const d = await a.docs.get('d2')
            assert.deepEqual(Object.fromEntries(Object.keys(a.row.after).map((k) => [k, d[k]])), a.row.after)

            const b = await partial()
            await b.docs.patch('d2', { url: 'https://other.example/a' })
            const s = await applyCs10Fix({ docs: b.docs }, b.plan, { at: AT2, ledgerFile: b.ledgerFile })
            assert.deepEqual([s.skipped, s.stale, s.notesToHandle, s.errors], [[], ['d2'], [], []])
            assert.deepEqual([(await b.docs.get('d2')).status, readCs10Ledger(b.ledgerFile).length], ['noted', 1])
        })

        it('補寫失敗或補寫後讀回不符:列入 errors,本次不再處置該文件、不交付,留待再執行;再執行即完成', async () => {
            for (const [name, patch] of Object.entries({
                拋錯: (docs) => {
                    let n = 0
                    return async (...x) => {
                        if (n++ === 0) throw new Error('暫時寫不進')
                        return docs.patch(...x)
                    }
                },
                未生效: () => async () => {},
            })) {
                const a = await partial()
                const r = await applyCs10Fix({ docs: { ...a.docs, patch: patch(a.docs) } }, a.plan, { at: AT2, ledgerFile: a.ledgerFile })
                assert.deepEqual([r.errors.map((x) => x.id), r.skipped, r.stale, r.notesToHandle, r.ledger], [['d2'], [], [], [], []], name)
                assert.equal((await a.docs.get('d2')).status, 'noted', name)
                assert.deepEqual([readCs10Ledger(a.ledgerFile), markOf(a.ledgerFile).rows.length], [[a.row], 1], name)
                const again = await applyCs10Fix({ docs: a.docs }, a.plan, { at: AT3, ledgerFile: a.ledgerFile })
                assert.deepEqual([again.skipped, again.errors, readCs10Ledger(a.ledgerFile)], [['d2'], [], [a.row]], name)
            }
        })

        it('前次已寫而本次計畫內同群之他件失敗:不以缺筆記之形狀交付,留待再執行;再執行時照計畫交付', async () => {
            const dir = newDir()
            const ledgerFile = `${dir}/led.jsonl`
            const docs = docsOf(3)
            const plan = await planCs10Fix({ docs })
            const d3 = { doc: 'd3', note: 'n3' }
            const only = { groups: [{ ...plan.groups[0], others: [d3] }] }
            await cutAt(dir, docs, only, ledgerFile, 'docs.patch d3', true)
            const both = { groups: [{ ...plan.groups[0], others: [{ doc: 'd2' }, d3] }] }
            const flaky = { ...docs, get: async (id) => (id === 'd2' ? Promise.reject(new Error('暫時讀不到')) : docs.get(id)) }
            const r = await applyCs10Fix({ docs: flaky }, both, { at: AT2, ledgerFile })
            assert.deepEqual([r.errors.length, r.skipped, r.notesToHandle, markOf(ledgerFile).rows.length], [1, [], [], 1])
            const s = await applyCs10Fix({ docs }, both, { at: AT3, ledgerFile })
            assert.deepEqual([s.errors, s.skipped, s.notesToHandle.map((x) => [x.doc, x.note])], [[], ['d2', 'd3'], [['d2', null], ['d3', 'n3']]])
        })

        it('前次已寫而重新預演已不成群者:照樣交付並計入群數', async () => {
            const dir = newDir()
            const ledgerFile = `${dir}/led.jsonl`
            const docs = docsOf(2)
            await cutAt(dir, docs, await planCs10Fix({ docs }), ledgerFile, 'docs.patch d2', true)
            const plan = await planCs10Fix({ docs })
            assert.deepEqual(plan.groups, [], '前提')
            const r = await applyCs10Fix({ docs }, plan, { at: AT2, ledgerFile })
            assert.deepEqual([r.applied, r.skipped, r.notesToHandle.map((x) => [x.doc, x.keeper, x.note])], [{ CS10: 1 }, ['d2'], [['d2', 'd1', null]]])
        })

        it('前次已寫者接續時同步本行程已建之同一內容索引:不再當錨', async () => {
            const dir = newDir()
            const ledgerFile = `${dir}/led.jsonl`
            const docs = docsOf(2)
            const plan = await planCs10Fix({ docs })
            const idx = await contentIndexOf(docs)
            await cutAt(dir, docs, plan, ledgerFile, 'docs.patch d2', true)
            assert.equal((await docs.get('d2')).status, 'skip', '前提:已寫')
            assert.equal(idx.matchUrl(url('v9'), 'd1')?.id, 'd2', '前提:索引尚未同步')
            await applyCs10Fix({ docs }, plan, { at: AT2, ledgerFile })
            assert.equal(idx.matchUrl(url('v9'), 'd1'), null)
        })
    })

    describe('CS12 接續前次之各分支', () => {

        const AT2 = '2026-10-07T00:00:00Z'
        const AT3 = '2026-10-08T00:00:00Z'
        const make = () => ({
            areas: deepStore([{ id: 'a1', label: '机器学习因子', origin: 'auto', status: 'active' }, { id: 'a2', label: '机器学习', origin: 'seed', status: 'active' }]),
            holds: deepStore([]),
        })
        /** 於某動作之後中止 */
        const cutAfter = async (action) => {
            const dir = newDir()
            const ledgerFile = `${dir}/led.jsonl`
            const plan = await planCs12Fix(make())
            assert.deepEqual([plan.items.map((x) => x.id), plan.unfixable.map((x) => x.id)], [['a1'], ['a2']], '前提')
            const all = await withFault({ root: dir, stores: make() }, (st) => applyCs12Fix(st, plan, { at: AT, ledgerFile }))
            const k = all.log.findIndex((x) => x.startsWith(action))
            assert.ok(k >= 0, `前提:有動作 ${action}:${all.log.join('、')}`)
            fs.rmSync(ledgerFile)
            const st = make()
            const cut = await withFault({ root: dir, stores: st, mode: 'kill', at: k + 2 }, (x) => applyCs12Fix(x, plan, { at: AT, ledgerFile }))
            assert.equal(cut.killed, true)
            return { st, plan, ledgerFile }
        }
        /** 某集合之第一次 get 拋錯 */
        const flaky = (store) => {
            let n = 0
            return { ...store, get: async (id) => (n++ === 0 ? Promise.reject(new Error('暫時讀不到')) : store.get(id)) }
        }

        it('已寫而現值一時讀不到:列入 errors,本次不處置該件亦不列 stale,留待再執行;再執行即列為本次處置,不重複記帳', async () => {
            const { st, plan, ledgerFile } = await cutAfter('areas.patch a1')
            const rows = readCs12Ledger(ledgerFile)
            const r = await applyCs12Fix({ ...st, areas: flaky(st.areas) }, plan, { at: AT2, ledgerFile })
            assert.deepEqual([r.errors.map((x) => [x.id, x.object]), r.fixed, r.stale, r.held.map((x) => x.id)], [[['a1', 'area']], [], [], ['a2']], '他件照常')
            const s = await applyCs12Fix(st, plan, { at: AT3, ledgerFile })
            assert.deepEqual([s.errors, s.fixed, s.stale, s.held, s.ledger], [[], ['a1'], [], [], rows], '接續完成之列在本次之帳列內')
            assert.deepEqual(readCs12Ledger(ledgerFile).filter((x) => x.object === 'area'), rows)
        })

        it('待判已登錄而一時讀不到:同上;已登錄者列為本次登錄,不列 alreadyHeld', async () => {
            const { st, plan, ledgerFile } = await cutAfter('holds.replace')
            const r = await applyCs12Fix({ ...st, holds: flaky(st.holds) }, plan, { at: AT2, ledgerFile })
            const key = st.holds.dump()[0].id
            assert.deepEqual([r.errors.map((x) => x.id), r.held, r.alreadyHeld], [[key], [], []])
            const s = await applyCs12Fix(st, plan, { at: AT3, ledgerFile })
            assert.deepEqual([s.errors, s.held.map((x) => [x.key, x.id]), s.alreadyHeld], [[], [[key, 'a2']], []])
            assert.equal(readCs12Ledger(ledgerFile).filter((x) => x.object === 'hold').length, 1)
        })

        it('待判之登錄寫不進:帳列作廢、列入 errors;未寫成者於再執行時重登', async () => {
            const dir = newDir()
            const ledgerFile = `${dir}/led.jsonl`
            const st = make()
            const plan = await planCs12Fix(st)
            const r = await applyCs12Fix({ ...st, holds: { ...st.holds, replace: async () => Promise.reject(new Error('寫不進')) } }, plan, { at: AT, ledgerFile })
            assert.deepEqual([r.errors.map((x) => x.id), r.held, readCs12Ledger(ledgerFile).map((x) => x.object), fs.readdirSync(dir)], [['a2'], [], ['area'], ['led.jsonl']])
            const s = await applyCs12Fix(st, plan, { at: AT2, ledgerFile })
            assert.deepEqual([s.errors, s.held.map((x) => x.id)], [[], ['a2']])
        })
    })

    describe('等待期間之改動(於每一個集合動作之前由他處改動)', () => {

        /** 於每一個集合動作之前改動一次,逐一檢查;寫入該記錄之動作本身不計(讀後至寫入之間沒有等待) */
        const sweepEdits = async (make, act, edit, check, writes) => {
            const base = await make()
            const all = await withFault({ root, stores: base }, act)
            assert.equal(all.error, null)
            let cells = 0
            for (let k = 1; k <= all.log.length; k++) {
                if (writes.includes(all.log[k - 1]) || !/^\w+\.\w+/.test(all.log[k - 1])) continue
                const stores = await make()
                const r = await withFault({ root, stores, mode: 'edit', at: k, onEdit: () => edit(stores) }, act)
                if (!r.fired) continue
                cells++
                check(r, stores, `k=${k} ${r.fired}`, all.log.indexOf(writes[0]) >= k)
            }
            return cells
        }

        it('CS10 套用:文件改為另一篇、留存者改 skip、使用者豁免者,於寫入之前任一時刻發生皆不改狀態,列 stale 而不交筆記', async () => {
            // N4
            const make = async () => ({
                docs: deepStore([
                    { id: 'k', status: 'noted', url: 'https://arxiv.org/abs/2401.01234', notedAt: '2026-09-01T00:00:00Z', paraKeys: [] },
                    { id: 'd', status: 'noted', url: 'https://arxiv.org/pdf/2401.01234v2', notedAt: '2026-09-02T00:00:00Z', paraKeys: [] },
                ]),
                holds: deepStore([]),
            })
            const plan = await planCs10Fix(await make())
            assert.deepEqual(plan.groups.map((g) => [g.keeper, g.skipDocs]), [['k', ['d']]])
            const edits = {
                文件改為另一篇: (s) => s.docs.patch('d', { url: 'https://other.example.net/p' }),
                文件由他處移除: (s) => s.docs.del('d'),
            }
            for (const [name, edit] of Object.entries(edits)) {
                const cells = await sweepEdits(make, (st) => applyCs10Fix(st, plan, { at: AT }), edit, (r, s, at, before) => {
                    if (!before) return
                    assert.deepEqual([r.value.skipped, r.value.stale, r.value.notesToHandle, r.value.ledger], [[], ['d'], [], []], `${name} ${at}`)
                }, ['docs.patch d'])
                assert.ok(cells >= 4, `${name}：格數 ${cells}`)
            }
            // 套用前即已改動者:留存者改 skip、已不在、已豁免
            for (const [name, edit] of Object.entries({
                留存者改skip: (s) => s.docs.patch('k', { status: 'skip' }),
                留存者已不在: (s) => s.docs.del('k'),
                文件已豁免: (s) => s.holds.patch('doc:d:CS10', { status: 'waived' }),
                留存者已豁免: (s) => s.holds.patch('doc:k:CS10', { status: 'waived' }),
            })) {
                const s = await make()
                await edit(s)
                const before = JSON.stringify(s.docs.dump())
                const r = await applyCs10Fix(s, plan, { at: AT })
                assert.deepEqual([r.skipped, r.stale, r.notesToHandle, r.ledger, r.errors], [[], ['d'], [], [], []], name)
                assert.equal(JSON.stringify(s.docs.dump()), before, name)
            }
        })

        it('CS12 套用:標籤於寫入之前任一時刻由使用者改名者,不被覆寫、不記帳', async () => {
            // N4
            const make = async () => ({ areas: deepStore([{ id: 'a1', label: '机器学习因子', origin: 'auto', status: 'active' }]), holds: deepStore([]) })
            const plan = await planCs12Fix(await make())
            assert.equal(plan.items.length, 1)
            const cells = await sweepEdits(make, (st) => applyCs12Fix(st, plan, { at: AT }), (s) => s.areas.patch('a1', { label: '使用者所改之名' }), (r, s, at, before) => {
                assert.equal(s.areas.dump()[0].label, '使用者所改之名', at)
                if (before) assert.deepEqual([r.value.fixed, r.value.stale, r.value.ledger], [[], ['a1'], []], at)
            }, ['areas.patch a1'])
            assert.ok(cells >= 2, `格數 ${cells}`)
        })

        it('死件回收:挑選之後由他處救回或改判者略過並計入 skipped,不蓋掉其內容', async () => {
            // N4
            const make = async () => ({ docs: deepStore(['x', 'y'].map((id, i) => ({ id, status: 'dead', url: `https://${id}.example.net/`, lastError: 'e', deadAt: `2026-09-0${i + 1}` }))) })
            const act = (st) => reviveDeadDocs(st, { match: (d) => d.lastError === 'e', nowIso: AT })
            for (const [name, patch] of [['救回', { status: 'raw', text: '新正文' }], ['改判而不再符合', { lastError: 'f' }]]) {
                const cells = await sweepEdits(make, act, (s) => s.docs.patch('y', patch), (r, s, at, before) => {
                    if (!before) return
                    const y = s.docs.dump().find((d) => d.id === 'y')
                    for (const [k, v] of Object.entries(patch)) assert.equal(y[k], v, `${name} ${at}`)
                    if (at.startsWith('k=1 ')) return // 挑選之前已改動:不在挑選之列
                    assert.deepEqual([r.value.picked, r.value.revived, r.value.skipped], [2, 1, 1], `${name} ${at}`)
                }, ['docs.patch y'])
                assert.ok(cells >= 4, `${name}：格數 ${cells}`)
            }
        })
    })
})
