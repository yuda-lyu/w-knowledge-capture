// cwdScenes.mjs — 「呼叫之後切換工作目錄」之子行程執行器(不帶 .test. 中綴;工作目錄為整個行程共用,故於子行程切換)
//
// 每一情境各有甲、乙兩夾(<base>/<情境>/A、B),內有同名之檔(files;內容依夾而異)。子行程:切到甲夾 → 以相對路徑呼叫被測入口 →
//   不等待即切到乙夾 → 等其完成。由呼叫端斷言:乙夾之檔案清單與內容不變,讀寫皆落在甲夾。
// 各情境之結果寫入 <base>/result.json(標準輸出不用:預設日誌器會寫到標準輸出)。只用替身與本機 127.0.0.1,不連網、不呼叫 AI。

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as W from '../../src/WKnowledgeCapture.mjs'
import { memStore } from './memStore.mjs'
import { stubAdapter } from './testKit.mjs'

const SELF = fileURLToPath(import.meta.url)

export const SCENE_AT = '2026-10-05T10:00:00+08:00'
const AT = SCENE_AT
const clock = { iso8: () => AT, stamp8: () => '20261005100000' }
/** 帳列:某文件由 noted 改為 skip */
const docRow = { at: AT, object: 'doc', id: 'd2', stds: ['CS10'], before: { status: 'noted' }, after: { status: 'skip' } }
const areaRow = { at: AT, object: 'area', id: 'a1', stds: ['CS12'], before: { label: '黑洞光谱' }, after: { label: '黑洞光譜' } }
/** 回溯帳之一列 */
const refetchRow = (id) => `${JSON.stringify({ at: AT, id, method: 'article', outcome: 'fetch-failed', why: '逾時', chars: 0 })}\n`

/**
 * 各情境:{ files:(夾名 'A'|'B') => { 相對路徑: 內容 }, prepare?:async () => 備件, start:(備件) => (async () => 結果) }——start 於甲夾內同步執行,回傳之函數於乙夾內執行
 *
 * @type {Object}
 */
export const CWD_SCENES = {

    // 總組裝:工作目錄、目錄覆寫、鎖檔皆為相對路徑;切換後才執行一輪並開集合
    flow: {
        files: (side) => ({ 'kb/.env': `SIDE=${side}\n`, 'kb/knowledge/areas.md': side, 'kb/state/keep.json': `"${side}"`, 'own/tmp/keep.txt': side }),
        start: () => {
            const flow = W.createKnowledgeCapture({
                workDir: './kb',
                dirs: { tmp: 'own/tmp' },
                lock: 'own/run.lock',
                afterRun: false,
                netGuard: null,
                aiAdapter: stubAdapter(() => {
                    throw new Error('抓取不得呼叫 AI')
                }),
                capture: { browser: { hygiene: false, camofox: { enabled: false } } },
            })
            return async () => {
                const r = await flow.run()
                const stores = flow.openStores()
                try {
                    await stores.frontier.insertNew([{ id: 'c1', type: 'site', value: 'https://x.example', status: 'done' }])
                    return { ok: r.ok, summaryFile: r.summaryFile, clues: (await stores.frontier.select()).map((c) => c.id), dirs: flow.info().dirs }
                }
                finally {
                    await flow.closeStores(stores)
                }
            }
        },
    },

    // 一輪之執行器:目錄由呼叫端直接給(不經 expandDirs)
    roundRunner: {
        files: (side) => ({ 'lg/keep.txt': side }),
        start: () => {
            const log = { info() {}, warn() {}, error() {}, now: clock.stamp8(), elapsed: () => '0.0' }
            const run = W.createRoundRunner({
                name: '示範',
                dirs: { log: 'lg', tmp: 'tp' },
                clock,
                mkLog: () => log,
                runtime: { deadlineMs: 60_000, lockFile: null },
                openStores: () => ({}),
                closeStores: async () => {},
                buildDeps: () => ({}),
                stages: [{ name: 'probe', run: () => ({ ok: true }) }],
            })
            return async () => ({ summaryFile: (await run()).summaryFile })
        },
    },

    // 預設日誌工廠:每輪才建檔
    logFactory: {
        files: (side) => ({ 'lg/keep.txt': side }),
        start: () => {
            const mk = W.resolveLogFactory(undefined, { dir: 'lg', clock })
            return async () => {
                const log = mk()
                log.info('一行')
                return { file: log.file }
            }
        },
    },

    // 領域清單之投影:先讀兩個集合才寫檔
    areas: {
        files: (side) => ({ 'kn/areas.md': side }),
        start: () => {
            const stores = { areas: memStore([{ id: 'a1', label: '黑洞光譜', query: 'q', origin: 'seed', status: 'active' }]), sources: memStore() }
            const p = W.writeAreasProjection(stores, { knowledge: 'kn' }, { nowIso: AT })
            return async () => ({ file: (await p).file })
        },
    },

    // 存量處置之執行:記帳與標記檔隔著集合之等待才寫
    stockRun: {
        files: (side) => ({ 'led/l.jsonl': '', 'led/l.jsonl.demo-apply.json': JSON.stringify({ ats: [], rows: [], side }) }),
        start: () => {
            const run = W.stockRunOf('led/l.jsonl', 'demo', AT, () => true)
            return async () => {
                run.log({ object: 'doc', id: 'd1', stds: ['CS10'], before: { status: 'noted' }, after: { status: 'skip' } })
                run.keepOpen(run.rows[0])
                run.end()
                return { n: run.rows.length }
            }
        },
    },

    // 回退:逐件寫集合後附寫回退列
    rollbackCs10: {
        files: () => ({ 'led/l.jsonl': `${JSON.stringify(docRow)}\n` }),
        start: () => {
            const p = W.rollbackCs10Fix({ docs: memStore([{ id: 'd2', status: 'skip' }]) }, [docRow], { at: AT, ledgerFile: 'led/l.jsonl' })
            return async () => p
        },
    },
    rollbackCs12: {
        files: () => ({ 'led/l.jsonl': `${JSON.stringify(areaRow)}\n` }),
        start: () => {
            const p = W.rollbackCs12Fix({ areas: memStore([{ id: 'a1', label: '黑洞光譜' }]) }, [areaRow], { at: AT, ledgerFile: 'led/l.jsonl' })
            return async () => p
        },
    },

    // 剔除清單:各集合讀完後才讀回溯帳
    rejects: {
        files: (side) => ({ 'st/r.jsonl': refetchRow(`d${side}`) }),
        start: () => {
            const p = W.rejectListOf({ docs: memStore([{ id: 'dA', status: 'noted' }, { id: 'dB', status: 'noted' }]) }, { objects: ['refetch'], ledgerFile: 'st/r.jsonl' })
            return async () => ({ ids: (await p).rows.map((r) => r.id) })
        },
    },

    // 原文回溯:抓取後才附寫處置帳
    refetch: {
        files: () => ({ [`st/${W.REFETCH_LEDGER_FILE}`]: refetchRow('d9') }),
        start: () => {
            const docs = memStore([{ id: 'd1', status: 'noted', title: '黑洞光譜的觀測', url: 'https://x.example/1', textFrom: 'article' }])
            const deps = { stores: { docs, docTexts: memStore() }, dirs: { state: 'st' }, clock, settings: { capture: {} }, refetch: { article: async () => ({ ok: false, reason: 'timeout', message: '逾時' }) } }
            const p = W.refetchSources(deps, { apply: true })
            return async () => ({ outcomes: (await p).outcomes })
        },
    },

    // 瀏覽器階梯之子行程:設定檔與結果檔之路徑交給子行程,其後清除(替身執行器,不啟動瀏覽器)
    browser: {
        files: (side) => ({ 'tp/browser/keep.txt': side, 'tmp/browser/keep.txt': side }),
        start: () => {
            const got = []
            const runCli = async ({ args, outputPath }) => {
                await new Promise((resolve) => setImmediate(resolve)) // 其時工作目錄已切換
                got.push({ steps: JSON.parse(fs.readFileSync(args[1], 'utf8')).steps, outputPath })
                fs.writeFileSync(outputPath, '{}') // 結果檔亦由子行程寫、主行程清
                return { status: 'success', method: 'curl', content: 'c', title: 't' }
            }
            // 給相對之暫存夾者,與未給(預設 tmp)者
            const ps = [{ tmpDir: 'tp' }, {}].map((o) => W.runBrowserCli('https://x.example/1', ['curl'], { capture: {}, tag: 'demo', runCli, ...o }))
            return async () => ({ status: (await Promise.all(ps)).map((r) => r.status), got })
        },
    },

    // AI 調度層之工作區:每次派送才建立(本機假伺服器)
    aiWorkspace: {
        files: (side) => ({ 'keep.txt': side }), // 兩夾皆無工作區:建在哪一夾即知
        prepare: async () => {
            const server = http.createServer((req, res) => {
                req.resume()
                req.on('end', () => {
                    res.writeHead(200, { 'Content-Type': 'application/json' })
                    res.end(JSON.stringify({ id: 'x', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: '[1]' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
                })
            })
            await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
            return server
        },
        start: (server) => {
            const ad = W.createAiAdapter({
                ai: W.resolveSettings({}).ai,
                workspace: 'ws',
                env: {},
                catalogue: [{ id: 'fake:ok', kind: 'api-openai-compat', baseURL: `http://127.0.0.1:${server.address().port}/v1`, model: 'ok' }],
            })
            return async () => {
                try {
                    const r = await ad.callJson('回 [1]', (d) => (Array.isArray(d) ? true : '須為陣列'), { spec: { use: 'fake:ok' } })
                    return { ok: r.ok, data: r.data }
                }
                finally {
                    server.closeAllConnections()
                    server.close()
                }
            }
        },
    },
}

/** 一夾之檔案與目錄:{ 相對路徑: 檔案內容或 '<dir>' } */
export function treeOf(root) {
    const out = {}
    for (const d of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
        const p = path.join(d.parentPath, d.name)
        out[path.relative(root, p).replace(/\\/g, '/')] = d.isDirectory() ? '<dir>' : fs.readFileSync(p).toString('latin1')
    }
    return out
}

/**
 * 建各情境之甲、乙兩夾並於一個子行程依序執行
 *
 * @param {String} base 輸入暫存根(絕對路徑;測試自建)
 * @returns {Object} 回傳 { 情境: { ok:Boolean, value?, error?, dir:<甲夾>, a:<甲夾之樹>, b:<乙夾之樹>, before:<乙夾原來之樹> } }
 * @throws {Error} 子行程失敗時拋出
 */
export function runCwdScenes(base) {
    const before = {}
    for (const [name, scene] of Object.entries(CWD_SCENES)) {
        for (const side of ['A', 'B']) {
            for (const [rel, text] of Object.entries(scene.files(side))) {
                const f = path.join(base, name, side, rel)
                fs.mkdirSync(path.dirname(f), { recursive: true })
                fs.writeFileSync(f, text, 'utf8')
            }
        }
        before[name] = treeOf(path.join(base, name, 'B'))
    }
    const r = spawnSync(process.execPath, [SELF, base], { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', windowsHide: true, timeout: 120_000 })
    if (r.status !== 0) throw new Error(`cwdScenes 失敗：status ${r.status} ${String(r.stderr || r.error || '').slice(0, 500)}`)
    const got = JSON.parse(fs.readFileSync(path.join(base, 'result.json'), 'utf8'))
    return Object.fromEntries(Object.keys(CWD_SCENES).map((name) => {
        const dir = path.join(base, name, 'A')
        return [name, { ...got[name], dir: dir.replace(/\\/g, '/'), a: treeOf(dir), b: treeOf(path.join(base, name, 'B')), before: before[name] }]
    }))
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === SELF
if (isMain) {
    const base = path.resolve(process.argv[2])
    const out = {}
    for (const [name, scene] of Object.entries(CWD_SCENES)) {
        try {
            process.chdir(path.join(base, name, 'A'))
            const kit = await scene.prepare?.()
            const finish = scene.start(kit)
            process.chdir(path.join(base, name, 'B'))
            out[name] = { ok: true, value: await finish() }
        }
        catch (e) {
            out[name] = { ok: false, error: String(e?.stack || e).slice(0, 600) }
        }
    }
    process.chdir(base)
    fs.writeFileSync(path.join(base, 'result.json'), JSON.stringify(out), 'utf8')
}
