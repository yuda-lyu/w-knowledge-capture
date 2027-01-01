// stockFaultScenes.mjs — 存量處置與維運寫入之中斷情境(供 tools/faultKit 之 sweepFaults 逐格掃描;不帶 .test. 中綴:共用層)
//
// 【情境】CS10 套用、CS10 回退、CS12 套用、CS12 回退、原文回溯、死件回收。每一情境之環境皆自全新之集合與目錄開始;時刻依第幾次執行而異。
// 【快照】集合之全部記錄、處置帳之有效列(未回退、未作廢者)、回溯帳各文件之最後結論;本次執行之時刻與由其推得之期限一律換成代號,帳列不比時刻與序號。
// 【線索折疊】CS12 之情境須先啟用線索折疊(總組裝所為;setConceptFold)——由使用本檔之測試設定與還原。
// 執行(自套件根):node test/tools/stockFaultScenes.mjs [情境名…] 逐一列出動作數、中斷點數、格數與不符之格

import fs from 'node:fs'
import path from 'node:path'
import * as OpenCC from 'opencc-js'
import { isDirectRun } from '../../src/core/util/cli.mjs'
import { deepStore, sweepFaults } from './faultKit.mjs'
import { planCs10Fix, applyCs10Fix, rollbackCs10Fix, readCs10Ledger } from '../../src/standards/cs10Fix.mjs'
import { planCs12Fix, applyCs12Fix, rollbackCs12Fix, readCs12Ledger, CS12_HOLD_DEADLINE_DAYS } from '../../src/standards/cs12Fix.mjs'
import { CS12_HOLD_OBJECT } from '../../src/standards/audit.mjs'
import { clueKey } from '../../src/core/stores/frontierPolicy.mjs'
import { packText } from '../../src/core/stores/docTexts.mjs'
import { readJsonlRows } from '../../src/core/util/jsonl.mjs'
import { setConceptFold } from '../../src/core/util/text.mjs'
import { refetchSources, REFETCH_LEDGER_FILE } from '../../src/ops/refetchSources.mjs'
import { reviveDeadDocs } from '../../src/ops/reviveDocs.mjs'

/** 各次執行之時刻(第 0 次、第 1 次、回退) */
const ATS = ['2026-10-06T12:00:00+08:00', '2026-10-07T12:00:00+08:00', '2026-10-08T12:00:00+08:00']
const LEDGER = 'stock-fix.jsonl'

/** 快照之正規化:各次執行之時刻與由其推得之待判期限換成代號 */
const TIMES = ATS.flatMap((t) => [[t, '<at>'], [new Date(Date.parse(t) + CS12_HOLD_DEADLINE_DAYS * 86400000).toISOString(), '<deadline>']])
const flat = (v) => TIMES.reduce((s, [a, b]) => s.split(a).join(b), JSON.stringify(v))
const storesOf = (stores) => Object.fromEntries(Object.entries(stores).map(([k, s]) => [k, flat(s.dump())]))
const rowsOf = (rows) => flat(rows.map(({ at, seq, ...r }) => r).map((r) => JSON.stringify(r)).sort())

const P = (s) => `${s}之研究段落內容說明，`.repeat(6)
const TEXT = [P('甲'), P('乙'), P('丙'), P('丁')].join('\n')
const keys = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i}`)

/** CS10 之環境:三群(網址代稱一對、段落重疊之三份、以另存原文補算之一對),各有筆記 */
async function cs10World(dir) {
    const noted = (id, day, o) => ({ id, status: 'noted', notedAt: `2026-09-0${day}T00:00:00Z`, ...o })
    const docs = deepStore([
        noted('a', 1, { url: 'https://arxiv.org/abs/2401.01234', paraKeys: [] }),
        noted('b', 2, { url: 'https://arxiv.org/pdf/2401.01234v2', paraKeys: [], extra: { keep: 1 } }),
        noted('c', 1, { url: 'https://c.example.net/p', paraKeys: keys('P', 6) }),
        noted('d', 2, { url: 'https://d.example.net/p', paraKeys: keys('P', 5) }),
        noted('e', 3, { url: 'https://e.example.net/p', paraKeys: keys('P', 4), skipKind: 'old' }),
        noted('f', 1, { url: 'https://f.example.net/p', text: '' }),
        noted('g', 2, { url: 'https://g.example.net/p', text: '' }),
    ])
    const docTexts = deepStore(['f', 'g'].map((id) => ({ id, gz: packText(TEXT), feedGz: '', sha1: 'h' })))
    const notes = deepStore(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id: `n-${id}`, docId: id })))
    const stores = { docs, docTexts, notes }
    return { stores, plan: await planCs10Fix(stores), ledgerFile: `${dir}/${LEDGER}` }
}

const cs10Snapshot = (w) => ({ ...storesOf(w.stores), 處置帳: rowsOf(readCs10Ledger(w.ledgerFile)) })
const cs10Undo = async (w, stores = w.stores, at = ATS[2]) => {
    const r = await rollbackCs10Fix(stores, readCs10Ledger(w.ledgerFile), { at, ledgerFile: w.ledgerFile })
    return r
}

const hk = (oid) => `${CS12_HOLD_OBJECT}:${oid}:CS12`

/** CS12 之環境:自動領域與線索各一件可修、種子領域兩件修不了(其一有已結案之前次登錄)、兩筆已不再違反之未結登錄 */
async function cs12World(dir) {
    const v = 'GJR-GARCH杠杆效应'
    const hold = (oid, o = {}) => ({ id: hk(oid), object: CS12_HOLD_OBJECT, oid, std: 'CS12', status: 'open', reason: 'r', next: 'n', owner: 'user', deadline: '', since: '2026-08-01T00:00:00Z', at: '2026-08-01T00:00:00Z', tries: 0, ctx: {}, ...o })
    const areas = deepStore([
        { id: 'a1', label: '机器学习因子', origin: 'auto', status: 'active' },
        { id: 'a2', label: '量化数据', origin: 'seed', status: 'active' },
        { id: 'a3', label: '動量策略', origin: 'auto', status: 'active' },
        { id: 'a4', label: '黑洞光谱', origin: 'seed', status: 'active' },
    ])
    const frontier = deepStore([{ id: clueKey('keyword', v), type: 'keyword', value: v, status: 'pending', hits: 1 }])
    const holds = deepStore([hold('a3'), hold('gone'), hold('a4', { status: 'resolved', resolvedAt: '2026-08-02T00:00:00Z', how: '已改' })])
    const stores = { areas, frontier, holds }
    return { stores, plan: await planCs12Fix(stores), ledgerFile: `${dir}/${LEDGER}` }
}

const cs12Snapshot = (w) => ({ ...storesOf(w.stores), 處置帳: rowsOf(readCs12Ledger(w.ledgerFile)) })
const cs12Undo = (w, stores = w.stores, at = ATS[2]) => rollbackCs12Fix(stores, readCs12Ledger(w.ledgerFile), { at, ledgerFile: w.ledgerFile })

/** 待判之回退:登錄前無記錄者為結案而非刪除(登錄不刪)——回到原狀之比對不計此等記錄,已有前次登錄者照比 */
const cs12Original = (w) => ({ ...cs12Snapshot(w), holds: flat(w.stores.holds.dump().filter((h) => h.how !== '存量處置回退')) })

/** 原文回溯之環境:arXiv 兩篇(其一有「無原文」標記)、DOI 一篇、抓不到之網頁一篇;網路層為替身並記每一次請求之文件 */
async function refetchWorld() {
    const abs = 'The observations were consistent across the sampled conditions. '.repeat(6)
    const rows = [
        { id: 'r1', status: 'noted', title: 'A study', textFrom: 'abstract', url: 'https://arxiv.org/abs/2401.01234', paraKeysNoText: true },
        { id: 'r2', status: 'noted', title: 'B study', textFrom: 'abstract', url: 'https://arxiv.org/abs/2401.05678' },
        { id: 'r3', status: 'noted', title: 'C study', textFrom: 'abstract', url: 'https://doi.org/10.1000/c', paraKeysNoText: true },
        { id: 'r4', status: 'noted', title: 'D page', textFrom: 'article', url: 'https://d.example.net/post' },
    ]
    const asked = []
    const batch = (method) => async (ks) => {
        const out = new Map()
        for (const k of ks) {
            const d = rows.find((r) => r.url.toLowerCase().endsWith(k.toLowerCase()))
            asked.push(d.id)
            out.set(k, { title: d.title, abstract: `${method} ${abs}` })
        }
        return out
    }
    const net = {
        arxiv: batch('arxiv'),
        openalexDoi: batch('openalex'),
        openalexTitle: async () => [],
        article: async (url) => {
            asked.push(rows.find((r) => r.url === url).id)
            return { ok: false, reason: 'timeout', message: 'x' }
        },
    }
    return { stores: { docs: deepStore(rows), docTexts: deepStore([]) }, asked, net }
}

/** 全部情境(名稱固定;測試逐一掃描) */
export const STOCK_FAULT_SCENES = [
    {
        name: 'CS10 套用',
        files: [LEDGER],
        setup: cs10World,
        run: (w, stores, i) => applyCs10Fix(stores, w.plan, { at: ATS[i], ledgerFile: w.ledgerFile }),
        snapshotOf: cs10Snapshot,
        noticesOf: (r) => [...r.skipped.map((x) => `改 skip ${x}`), ...r.notesToHandle.map((x) => `筆記 ${x.doc}→${x.keeper}`)],
        errorsOf: (r) => r.errors,
        replan: async (w) => {
            w.plan = await planCs10Fix(w.stores)
        },
        undo: async (w) => {
            const r = await cs10Undo(w)
            return [...r.errors, ...r.conflicts]
        },
    },
    {
        name: 'CS10 回退',
        files: [LEDGER],
        setup: async (dir) => {
            const w = await cs10World(dir)
            await applyCs10Fix(w.stores, w.plan, { at: ATS[0], ledgerFile: w.ledgerFile })
            return w
        },
        run: (w, stores, i) => cs10Undo(w, stores, ATS[i]),
        snapshotOf: cs10Snapshot,
        errorsOf: (r) => [...r.errors, ...r.conflicts],
    },
    {
        name: 'CS12 套用',
        files: [LEDGER],
        setup: cs12World,
        run: (w, stores, i) => applyCs12Fix(stores, w.plan, { at: ATS[i], ledgerFile: w.ledgerFile }),
        snapshotOf: (w) => (w.undone ? cs12Original(w) : cs12Snapshot(w)),
        noticesOf: (r) => [...r.fixed.map((x) => `改寫 ${x}`), ...r.held.map((x) => `登錄 ${x.key}|${x.id}|${x.std}`), ...r.resolved.map((x) => `結案 ${x}`)],
        errorsOf: (r) => r.errors,
        replan: async (w) => {
            w.plan = await planCs12Fix(w.stores)
        },
        undo: async (w) => {
            const r = await cs12Undo(w)
            w.undone = true
            return [...r.errors, ...r.conflicts]
        },
    },
    {
        name: 'CS12 回退',
        files: [LEDGER],
        setup: async (dir) => {
            const w = await cs12World(dir)
            await applyCs12Fix(w.stores, w.plan, { at: ATS[0], ledgerFile: w.ledgerFile })
            return w
        },
        run: (w, stores, i) => cs12Undo(w, stores, ATS[i]),
        snapshotOf: cs12Snapshot,
        errorsOf: (r) => [...r.errors, ...r.conflicts],
    },
    {
        name: '原文回溯',
        files: [REFETCH_LEDGER_FILE],
        setup: refetchWorld,
        run: async (w, stores, i) => {
            const saved = new Set(w.stores.docTexts.dump().map((x) => x.id))
            const n = w.asked.length
            const r = await refetchSources({ stores, dirs: { state: w.dir }, clock: { iso8: () => ATS[i] }, refetch: w.net }, { apply: true, retry: i > 0 })
            return { ...r, again: w.asked.slice(n).filter((id) => saved.has(id)) }
        },
        snapshotOf: (w) => ({ ...storesOf(w.stores), 回溯帳: JSON.stringify([...new Map(readJsonlRows(`${w.dir}/${REFETCH_LEDGER_FILE}`).map((r) => [r.id, [r.id, r.method, r.outcome, r.chars]])).values()].sort()) }),
        errorsOf: (r) => r.again.map((id) => `已另存而再抓取：${id}`),
    },
    {
        name: '死件回收',
        setup: async () => ({ stores: { docs: deepStore(['x', 'y', 'z'].map((id, i) => ({ id, status: 'dead', url: `https://${id}.example.net/`, lastError: `e${i}`, deadAt: `2026-09-0${i + 1}T00:00:00Z`, deadClass: 'http', revives: i }))) } }),
        run: (w, stores, i) => reviveDeadDocs(stores, { match: () => true, nowIso: ATS[i] }),
        snapshotOf: (w) => storesOf(w.stores),
    },
]

/** 線索折疊(總組裝所為;CS12 之線索鍵簡繁同鍵) */
export const foldOn = () => setConceptFold(null, { clueFold: OpenCC.Converter({ from: 'cn', to: 'tw' }) })

/** 還原線索折疊 */
export const foldOff = () => setConceptFold(null)

if (isDirectRun(import.meta.url)) {
    const root = path.resolve(`test/_tmp/stock-fault-${process.pid}`)
    const names = process.argv.slice(2).filter((x) => !x.startsWith('--'))
    foldOn()
    for (const scene of STOCK_FAULT_SCENES.filter((x) => !names.length || names.includes(x.name))) {
        const t = Date.now()
        const r = await sweepFaults(scene, `${root}/${STOCK_FAULT_SCENES.indexOf(scene)}`)
        console.log(`${r.name}：動作 ${r.actions.length}、中斷點 ${r.points}、掃 ${r.cells} 格、不符 ${r.bad.length} 格（${Date.now() - t} ms）`)
        if (process.argv.includes('--actions')) r.actions.forEach((a, i) => console.log(`    ${i + 1} ${a}`))
        for (const b of r.bad.slice(0, process.argv.includes('--all') ? Infinity : 12)) console.log(`  k=${b.k} ${b.mode} ${b.way} [${b.fired}] ${b.why}`)
    }
    foldOff()
    fs.rmSync(root, { recursive: true, force: true })
}

export default { STOCK_FAULT_SCENES, foldOn, foldOff }
