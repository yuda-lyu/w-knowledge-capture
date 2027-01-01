// unit-capture-cwd.test.mjs — 相對路徑於呼叫當下定案:其後行程切換工作目錄,讀寫仍在原處
// 規則(規則帳本 CAPX-16;出自 core/dirs 檔頭【路徑於呼叫當下定案】):
//   W1 收路徑而隔著等待才讀寫(或下一輪才用)之入口,於呼叫(建立)當下即轉為絕對路徑
//   W2 切換後之目錄有同名之檔者,該檔逐位元組不變,亦不新增任何檔案與目錄
//   W3 對外之目錄與檔名以 / 分隔(Windows 亦同);連線字串不當成路徑
// 作法:tools/cwdScenes 於子行程內「甲夾呼叫 → 立即切到乙夾 → 等其完成」,甲、乙兩夾有同名之檔
// 執行:自套件根 npx mocha test/unit-capture-cwd.test.mjs(暫存 test/_tmp/cwd-<pid>,測完即刪;不連網)

import assert from 'node:assert/strict'
import path from 'node:path'
import { resolveLmdbCfg } from '../src/core/assemblyKit.mjs'
import { resolveRuntime } from '../src/core/runtime.mjs'
import { expandDirs } from '../src/core/dirs.mjs'
import { tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { SCENE_AT, CWD_SCENES, runCwdScenes } from './tools/cwdScenes.mjs'

describe('unit-capture-cwd', function() {

    this.timeout(150_000)

    let root = ''
    let got = {}
    before(() => {
        root = tmpRoot('cwd')
        got = runCwdScenes(root)
    })
    after(() => {
        removeRoots([root])
    })

    /** 某情境之甲夾檔案(latin1 → utf8) */
    const textOf = (name, rel) => Buffer.from(got[name].a[rel] ?? '', 'latin1').toString('utf8')
    const linesOf = (name, rel) => textOf(name, rel).split('\n').filter(Boolean).map((l) => JSON.parse(l))

    for (const name of Object.keys(CWD_SCENES)) {
        it(`${name}:切換後完成而不拋,乙夾之同名檔不變、不多出任何檔案與目錄`, () => {
            const r = got[name]
            assert.ok(r.ok, r.error)
            assert.deepEqual(r.b, r.before)
        })
    }

    it('flow:目錄、鎖檔、資料庫、日誌、摘要皆在甲夾;info().dirs 為以 / 分隔之絕對路徑', () => {
        const { value: v, dir, a } = got.flow
        assert.equal(v.ok, true)
        assert.deepEqual(v.clues, ['c1'])
        assert.deepEqual(v.dirs, { db: `${dir}/kb/db`, log: `${dir}/kb/log`, tmp: `${dir}/own/tmp`, state: `${dir}/kb/state`, knowledge: `${dir}/kb/knowledge` })
        assert.ok(v.summaryFile.replace(/\\/g, '/').startsWith(`${dir}/kb/log/`), v.summaryFile)
        const names = Object.keys(a)
        assert.ok(names.some((f) => f.startsWith('kb/db/')), '資料庫')
        for (const re of [/^kb\/log\/.*-run\.json$/, /^kb\/log\/.*-run\.start\.json$/, /^kb\/log\/.*-run\.log$/]) assert.equal(names.filter((f) => re.test(f)).length, 1, String(re))
        assert.ok(!names.includes('own/run.lock'), '執行鎖已釋放')
    })

    it('roundRunner、logFactory:日誌與摘要在甲夾', () => {
        assert.ok(got.roundRunner.value.summaryFile.replace(/\\/g, '/').startsWith(`${got.roundRunner.dir}/lg/`), got.roundRunner.value.summaryFile)
        assert.ok(got.logFactory.value.file.replace(/\\/g, '/').startsWith(`${got.logFactory.dir}/lg/`), got.logFactory.value.file)
        assert.equal(Object.keys(got.logFactory.a).filter((f) => f.endsWith('.log')).length, 1)
    })

    it('areas:清單寫入甲夾(取代原檔)', () => {
        assert.match(textOf('areas', 'kn/areas.md'), /黑洞光譜/)
        assert.equal(path.resolve(got.areas.value.file), path.resolve(`${got.areas.dir}/kn/areas.md`))
    })

    it('stockRun、rollbackCs10、rollbackCs12:帳列、標記檔、回退列寫入甲夾', () => {
        assert.deepEqual(linesOf('stockRun', 'led/l.jsonl').map((r) => [r.id, r.at]), [['d1', SCENE_AT]])
        assert.deepEqual(JSON.parse(textOf('stockRun', 'led/l.jsonl.demo-apply.json')).rows.length, 1, '未完之列留待再執行')
        for (const [name, id] of [['rollbackCs10', 'd2'], ['rollbackCs12', 'a1']]) {
            assert.deepEqual([got[name].value.restored, got[name].value.errors], [1, []], name)
            const rows = linesOf(name, 'led/l.jsonl')
            assert.deepEqual([rows.length, rows[1].id, !!rows[1].rollbackOf], [2, id, true], name)
        }
    })

    it('rejects、refetch:讀甲夾之帳、結論附寫於甲夾之帳', () => {
        assert.deepEqual(got.rejects.value.ids, ['dA'])
        assert.deepEqual(got.refetch.value.outcomes, { 'fetch-failed': 1 })
        assert.deepEqual(linesOf('refetch', `st/${Object.keys(got.refetch.before).find((f) => f.endsWith('.jsonl')).slice(3)}`).map((r) => r.id), ['d9', 'd1'])
    })

    it('browser:交給子行程之設定檔與結果檔為絕對路徑(暫存夾給相對路徑者、未給而取預設 tmp 者皆然),完成後清除', () => {
        const { value: v, a, dir } = got.browser
        assert.deepEqual([v.status, v.got.map((x) => x.steps)], [['success', 'success'], [['curl'], ['curl']]])
        const outs = v.got.map((x) => x.outputPath)
        assert.ok(outs.every((p) => path.isAbsolute(p)), outs.join('、'))
        assert.deepEqual(outs.map((p) => path.dirname(p).replace(/\\/g, '/')), [`${dir}/tp/browser`, `${dir}/tmp/browser`])
        assert.deepEqual(Object.keys(a).sort(), ['tmp', 'tmp/browser', 'tmp/browser/keep.txt', 'tp', 'tp/browser', 'tp/browser/keep.txt'])
    })

    it('aiWorkspace:派送時才建立之工作區在甲夾', () => {
        assert.deepEqual(got.aiWorkspace.value, { ok: true, data: [1] })
        assert.equal(got.aiWorkspace.a.ws, '<dir>')
    })

    it('resolveLmdbCfg、resolveRuntime:相對者接當下之工作目錄、以 / 分隔;連線字串、false、未給者原樣', () => {
        const cwd = process.cwd().replace(/\\/g, '/')
        const keys = ['docs']
        const at = (p) => resolveLmdbCfg(p ? { path: p } : undefined, { db: 'kb/db' }, { keys }).path
        assert.deepEqual([at(''), at('my/db'), at(`${cwd}/x`)], [`${cwd}/kb/db`, `${cwd}/my/db`, `${cwd}/x`])
        for (const url of ['mongodb://127.0.0.1:27017', 'postgres://127.0.0.1/x']) assert.equal(at(url), url)
        const dirs = expandDirs('kb')
        const r = resolveRuntime({ lock: 'own/run.lock', aiWorkspace: 'ws' }, { workDir: 'kb', dirs })
        assert.deepEqual([r.lockFile, r.aiWorkspace, r.envFile], [`${cwd}/own/run.lock`, `${cwd}/ws`, `${cwd}/kb/.env`])
        const none = resolveRuntime({ lock: false, aiAdapter: {} }, { workDir: 'kb', dirs })
        assert.deepEqual([none.lockFile, none.aiWorkspace], [null, null])
    })
})
