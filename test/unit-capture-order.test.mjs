// unit-capture-order.test.mjs — 排序取碼元序(core/util/values 之 cmp)
// 規則(規則帳本 CORE-16;出自 values.cmp 之 JSDoc):
//   O1 取件、處置與產出之次序以碼元序比較字串(時刻、id、名稱),不用 localeCompare:後者隨主機地區與 ICU 版本而異,同一批資料在兩台主機上
//      名額內取到之件、留存之份與產出檔即不同
// 作法:各站以「大寫 B 與小寫 a」為一對——碼元序 B 在前,localeCompare 之 a 在前;排序之每一層鍵各驗一次(先比之鍵不同、先比之鍵相同而比 id)
// 執行:自套件根 npx mocha test/unit-capture-order.test.mjs(記憶體集合,不寫檔、不連網)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { composeChain, makeMsg } from '../src/core/kernel.mjs'
import { memStore } from './tools/memStore.mjs'
import { nullLogger } from './tools/nullLogger.mjs'
import { PKG_ROOT, tmpRoot, removeRoots } from './tools/captureTestKit.mjs'
import { lexSource, sourceFilesOf } from './tools/sourceScan.mjs'
import { byRetryTierFifo } from '../src/core/stores/docPolicy.mjs'
import { cluePriority } from '../src/core/stores/frontierPolicy.mjs'
import { pickAreaCandidates, reprobeAutoAreas, renderAreasMd } from '../src/stores/areaPolicy.mjs'
import { pickDueSources, reprobeSources } from '../src/stores/sourcePolicy.mjs'
import { GATE_DEAD_CLASSES } from '../src/stores/healthRecheck.mjs'
import { dupPlanOf } from '../src/ops/docStockFix.mjs'
import { reviveDeadDocs } from '../src/ops/reviveDocs.mjs'
import { refetchSources } from '../src/ops/refetchSources.mjs'
import { auditCaptureStandards, GROUP_ID_SEP } from '../src/standards/audit.mjs'
import { mwRecheckHealth, mwFillParaKeys } from '../src/stages/docMaintainStage.mjs'

const NOW = '2026-10-06T12:00:00+08:00'
const NOW_MS = Date.parse(NOW)
const DAY = 86_400_000

/** 比對用之一對:碼元序 [B, a],localeCompare 為 [a, B] */
const PAIR = ['a', 'B']
const EXPECTED = ['B', 'a']

/** 兩筆:指定欄位取 a／B;id 與之相反(1／2),使次序只由該欄位決定 */
const byField = (key, base = {}) => PAIR.map((v, i) => ({ ...base, id: `${i + 1}`, [key]: v }))
/** 兩筆:id 取 a／B,其餘相同 */
const byId = (base = {}) => PAIR.map((id) => ({ ...base, id }))

describe('unit-capture-order', function() {

    this.timeout(60_000)

    let root = ''
    before(() => {
        root = tmpRoot('capture-order')
    })
    after(() => {
        removeRoots([root])
    })

    it('前提:本機之 localeCompare 與碼元序對此對次序相反(否則以下各案無鑑別力)', () => {
        assert.deepEqual([...PAIR].sort((x, y) => x.localeCompare(y)), ['a', 'B'])
        assert.deepEqual([...PAIR].sort(), EXPECTED)
    })

    it('文件之取件次序(collectedAt)與線索優先序(addedAt)', () => {
        assert.deepEqual(byField('collectedAt').sort(byRetryTierFifo()).map((d) => d.collectedAt), EXPECTED)
        assert.deepEqual(byField('addedAt').sort(cluePriority).map((c) => c.addedAt), EXPECTED)
    })

    it('來源:到期者依 lastFetchAt;停用重探依 disabledAt 再依 id(名額 1 取到之件)', async () => {
        const due = await pickDueSources(memStore(byField('lastFetchAt', { url: 'https://x.example' })), { nowMs: NOW_MS, limit: 1 })
        assert.deepEqual(due.map((s) => s.lastFetchAt), ['B'])
        const off = { url: 'https://x.example', enabled: false }
        const run = async (rows) => (await reprobeSources(memStore(rows), { nowIso: NOW, reprobeDays: 1, reprobePerRun: 1 })).reprobed
        // disabledAt 須為可解析之時刻方會到期:Date.parse 收大小寫之月份名,同一時刻之兩種寫法
        assert.deepEqual(await run([{ ...off, id: '1', disabledAt: 'jan 1 2026' }, { ...off, id: '2', disabledAt: 'JAN 1 2026' }]), ['2'])
        assert.deepEqual(await run(byId({ ...off, disabledAt: '2026-01-01T00:00:00Z' })), ['B'])
    })

    it('領域:候選之同分者依鍵、自動領域之重探依 pausedAt 再依 id、清單投影依來源再依名稱', () => {
        const cfg = { nowMs: NOW_MS, windowDays: 30, minSupport: 1, minClueDocs: 1, limit: 2 }
        // 鍵為正規化後之名稱(小寫、去符號),以中英混合取得次序相反之一對:碼元序 z < 丙,localeCompare(ICU)之次序由前提斷言
        const [x, y] = ['丙', 'z']
        const loc = [x, y].sort((p, q) => p.localeCompare(q))
        const names = loc[0] === y ? ['乙', '丙'].sort((p, q) => q.localeCompare(p)) : [x, y]
        const want = [...names].sort()
        assert.notDeepEqual([...names].sort((p, q) => p.localeCompare(q)), want, '前提:此對之 localeCompare 次序與碼元序相反')
        const clues = names.map((value) => ({ type: 'keyword', value, status: 'pending', distinctDocs: 5 }))
        assert.deepEqual(pickAreaCandidates({ notes: [], clues, areas: [] }, cfg).map((c) => c.label), want)
        const notes = names.map((c, i) => ({ id: `n${i}`, docId: `d${i}`, title: 't', createdAt: new Date(NOW_MS - DAY).toISOString(), concepts: [c] }))
        assert.deepEqual(pickAreaCandidates({ notes, clues: [], areas: [] }, cfg).map((c) => c.label), want)

        const auto = { origin: 'auto', status: 'paused', statusBy: 'auto', reprobes: 0 }
        const re = (rows) => reprobeAutoAreas(rows, { nowMs: NOW_MS, reprobeDays: 1, reprobePerRun: 1 }).map((a) => a.id)
        assert.deepEqual(re([{ ...auto, id: '1', pausedAt: 'jan 1 2026' }, { ...auto, id: '2', pausedAt: 'JAN 1 2026' }]), ['2'])
        assert.deepEqual(re(byId({ ...auto, pausedAt: '2026-01-01T00:00:00Z' })), ['B'])

        const labels = (rows) => renderAreasMd(rows, new Map()).split('\n').filter((l) => /^\| L/.test(l)).map((l) => l.split('|')[1].trim())
        const row = { query: 'q', status: 'active' }
        assert.deepEqual(labels([{ ...row, id: '1', label: 'L1', origin: 'a' }, { ...row, id: '2', label: 'L2', origin: 'B' }]), ['L2', 'L1'], '來源')
        assert.deepEqual(labels(PAIR.map((s, i) => ({ ...row, id: `${i}`, label: `L${s}`, origin: 'seed' }))), ['LB', 'La'], '名稱')
    })

    it('存量處置與回溯:重複群之留存者、撿回之名額、回溯之名額', async () => {
        const notedAt = { 1: 'a', 2: 'B' }
        assert.equal(dupPlanOf(['1', '2'], { docOf: (id) => ({ notedAt: notedAt[id] }), noteOfDoc: () => null }).keeper, '2')

        const revive = async (rows) => {
            const docs = memStore(rows.map((d) => ({ status: 'dead', url: 'https://x.example', ...d })))
            await reviveDeadDocs({ docs }, { match: () => true, nowIso: NOW, limit: 1 })
            return docs._dump().filter((d) => d.status === 'new').map((d) => d.id)
        }
        assert.deepEqual(await revive(byField('deadAt')), ['2'], 'deadAt')
        assert.deepEqual(await revive(byId({ deadAt: 'x' })), ['B'], 'id')

        const docs = memStore(byId({ status: 'noted', url: 'https://arxiv.org/abs/2401.01234', title: '甲' }))
        const r = await refetchSources({ stores: { docs, docTexts: memStore() }, settings: { capture: {} }, dirs: { state: root }, clock: { iso8: () => NOW } }, { limit: 1 })
        assert.deepEqual(r.sample.map((x) => x.split('｜')[0]), ['B'])
    })

    it('檢定 CS10 之段落重疊群:先入庫者依 notedAt 再依 id', async () => {
        const text = Array.from({ length: 6 }, (_, i) => `第${i}段：${'內容相同之長段落，用以比對段落重疊。'.repeat(6)}${i}`).join('\n\n')
        const groupOf = async (rows) => {
            const docs = memStore(rows.map((d) => ({ status: 'noted', title: `t${d.id}`, url: `https://x.example/${d.id}`, text, ...d })))
            return (await auditCaptureStandards({ stores: { docs } }, { only: ['CS10'] })).standards.CS10.violations.map((v) => v.id)
        }
        assert.deepEqual(await groupOf(byField('notedAt')), [`2${GROUP_ID_SEP}1`], 'notedAt')
        assert.deepEqual(await groupOf(byId({ notedAt: 'x' })), [`B${GROUP_ID_SEP}a`], 'id')
    })

    it('文件維護:健全閘重判(raw 依 rawAt、內容類 dead 依 deadAt)與段落雜湊補算(依 notedAt),再依 id(名額 1 處理到之件)', async () => {
        const text = '黑洞光譜的觀測記錄包含吸積盤與噴流的詳細描述。'.repeat(20)
        const settings = { capture: { standards: {}, articles: { maxTries: 3 } } }
        const firstPatched = async (mw, rows) => {
            const docs = memStore(rows.map((d) => ({ url: `https://x.example/${d.id}`, title: '黑洞光譜', textFrom: 'article', text, fullLength: text.length, ...d })))
            const ids = []
            const patch = docs.patch
            docs.patch = async (id, p) => {
                ids.push(id)
                return patch(id, p)
            }
            await composeChain([mw])(makeMsg('maintenance', {}), { deps: { stores: { docs }, settings, clock: { iso8: () => NOW } }, log: nullLogger() })
            return ids
        }
        const cases = [
            ['raw', () => mwRecheckHealth({ healthRecheckPerRun: 1 }), 'rawAt', { status: 'raw', healthV: 'old' }],
            ['dead', () => mwRecheckHealth({ healthRecheckPerRun: 1 }), 'deadAt', { status: 'dead', healthV: 'old', deadClass: GATE_DEAD_CLASSES[0] }],
            ['noted', () => mwFillParaKeys({ paraKeysPerRun: 1 }), 'notedAt', { status: 'noted' }],
        ]
        for (const [name, make, key, base] of cases) {
            assert.deepEqual(await firstPatched(make(), byField(key, base)), ['2'], `${name}：${key}`)
            assert.deepEqual(await firstPatched(make(), byId({ ...base, [key]: 'x' })), ['B'], `${name}：id`)
        }
    })

    it('守門:src 之程式碼不用 localeCompare 與 Intl.Collator(註解除外)', () => {
        const files = sourceFilesOf(`${PKG_ROOT}/src`)
        assert.ok(files.length > 50, `掃描檔數 ${files.length}`)
        // 自測:掃描器對程式碼中之呼叫會命中、對註解不命中
        const hit = (s) => /\blocaleCompare\b|\bIntl\.Collator\b/.test(lexSource(s).code)
        assert.deepEqual([hit('a.localeCompare(b)'), hit('new Intl.Collator()'), hit('// a.localeCompare(b)\nx')], [true, true, false])
        assert.deepEqual(files.filter((rel) => hit(fs.readFileSync(`${PKG_ROOT}/src/${rel}`, 'utf8'))), [])
    })
})
