// unit-capture-same-content.test.mjs — 同一內容(檢定標準 CS10)之判定:同批入庫、網址代稱、段落雜湊、停用、比對之計算量
// 規則(出自 stores/ingestGate.markSameContent、stores/contentIndex 檔頭、standards/docStandards 之 CS10、規則帳本 rulebook_standards 之 CS10):
//   S1 同一批內彼此為同一內容者留先者、其後各份改 skip 並指向先者;索引首次建立即讀到整批時亦同,不得互指而一份都不留
//   S2 網址代稱只去結尾 5 位以上之數字編號;年份、集數、名次等數字詞與非拉丁詞皆入鍵——只差這些詞之系列文不是同一內容
//   S3 組鍵時去掉看不見之空白類字元(零寬空格、零寬連字、零寬不連字、字詞連接、BOM):夾帶與否同鍵;入庫之文字不改
//   S4 standards.sameContent 為 false 者不算、不補、不寫段落雜湊
//   S5 段落比對之結果與逐份計交集者相同(最多共享段數、同數取先遇到者);眾多文件共有之版型段落不使每篇逐份比對
// 執行:自套件根 npx mocha test/unit-capture-same-content.test.mjs(記憶體集合,不連網、不寫檔)

import assert from 'node:assert/strict'
import { memStore } from './tools/memStore.mjs'
import { settingsOf } from './tools/captureTestKit.mjs'
import { recLog } from './tools/testKit.mjs'
import { createCaptureRuntime, ingestFeedItems, composeChain, makeMsg } from '../src/WKnowledgeCapture.mjs'
import { normalizeConcept, normalizeClue } from '../src/core/util/text.mjs'
import { buildIndex, paraKeysOf, sharedParas, PARA_SHARED_MIN } from '../src/stores/contentIndex.mjs'
import { markSameContent } from '../src/stores/ingestGate.mjs'
import { contentKeysOfUrl, duplicateGroups, DOC_STANDARDS } from '../src/standards/docStandards.mjs'
import { mwFillParaKeys } from '../src/stages/docMaintainStage.mjs'
import { auditCaptureStandards } from '../src/standards/audit.mjs'

const AT = '2026-10-06T12:00:00+08:00'
const cp = (n) => String.fromCodePoint(n)

/** 四段各逾 60 字之素材(tag 不同即無共享段落) */
const textOf = (tag) => ['甲', '乙', '丙', '丁'].map((x) => `${tag}${x}段：` + `${tag}之行星大氣觀測紀錄與光譜分析，`.repeat(8)).join('\n')

/** 入庫環境:網格來源(摘要直入 raw) */
const envOf = (rows = [], capture = {}) => {
    const docs = memStore(rows)
    const settings = settingsOf(capture)
    const runtime = createCaptureRuntime({ netGuard: null }, settings)
    const ctx = { deps: { ...runtime.deps({ docs }), stores: { docs }, settings, clock: { iso8: () => AT } }, log: recLog() }
    const ingest = (items, kind = 'grid') => ingestFeedItems(items, { ctx, source: { id: 's1', kind }, fetcherId: kind })
    return { docs, ingest, all: () => docs._dump() }
}

describe('unit-capture-same-content', function() {

    describe('S1 同一批內之同一內容', () => {

        const pair = (n = 2) => ['abs/2401.01234', 'pdf/2401.01234', 'abs/2401.01234v2'].slice(0, n).map((k) => ({ url: `https://arxiv.org/${k}`, title: `行星大氣 ${k}`, text: textOf(k) }))

        it('首次入庫即同批兩份、三份:留先者、其後各份指向先者;再送一次皆計為已有', async () => {
            for (const n of [2, 3]) {
                const e = envOf()
                await e.ingest(pair(n))
                const [a, ...rest] = e.all()
                assert.deepEqual([a.status, a.dupOf], ['raw', undefined], `${n} 份：先者留下`)
                assert.deepEqual(rest.map((x) => [x.status, x.skipKind, x.dupOf]), rest.map(() => ['skip', 'duplicate', a.id]))
                const again = await e.ingest(pair(n))
                assert.equal(again.dup, n)
                assert.deepEqual(e.all().filter((x) => x.status === 'raw').length, 1, '重送不改變留存者')
            }
        })

        it('網址不同而段落相同者亦同;庫內已有同一內容時,同批各份皆指向庫內之文件', async () => {
            const e = envOf()
            await e.ingest([{ url: 'https://a.example/1', title: '甲站', text: textOf('同') }, { url: 'https://b.example/2', title: '乙站', text: textOf('同') }])
            const [a, b] = e.all()
            assert.deepEqual([a.status, b.status, b.dupOf], ['raw', 'skip', a.id])
            const old = envOf([{ id: 'old', url: 'https://arxiv.org/abs/2401.01234', status: 'noted' }])
            await old.ingest(pair(2))
            assert.deepEqual(old.all().filter((x) => x.id !== 'old').map((x) => [x.status, x.dupOf]), [['skip', 'old'], ['skip', 'old']])
        })

        it('對照:同批而內容不同者各自留下', async () => {
            const e = envOf()
            await e.ingest(['x', 'y', 'z'].map((k) => ({ url: `https://a.example/${k}`, title: k, text: textOf(k) })))
            assert.deepEqual(e.all().map((x) => x.status), ['raw', 'raw', 'raw'])
        })

        it('未帶狀態之記錄:判為非重複後即可當錨,同批後到之同一內容指向它', async () => {
            const recs = ['abs', 'pdf'].map((k) => ({ id: k, url: `https://arxiv.org/${k}/2401.01234` }))
            const docs = memStore(recs.map((x) => ({ ...x })))
            assert.equal(await markSameContent({ deps: { stores: { docs } } }, recs), 1)
            assert.deepEqual(docs._dump().map((x) => [x.status, x.dupOf]), [[undefined, undefined], ['skip', 'abs']])
        })
    })

    describe('S2 網址代稱', () => {

        const same = (a, b) => {
            const kb = new Set(contentKeysOfUrl(b))
            return contentKeysOfUrl(a).some((k) => kb.has(k))
        }
        const U = 'https://example.com/news/'

        it('只差年份、集數、名次或非拉丁詞者不是同一內容(掃描不成群);結尾之長編號與主機前綴照舊不計', () => {
            const differ = [
                ['how-to-build-a-telescope-at-home-in-2024', 'how-to-build-a-telescope-at-home-in-2025'],
                ['a-short-history-of-planetary-science-part-1', 'a-short-history-of-planetary-science-part-2'],
                ['the-10-best-telescopes-for-young-observers', 'the-25-best-telescopes-for-young-observers'],
                ['weekly-review-of-the-night-sky-春季', 'weekly-review-of-the-night-sky-秋季'],
            ]
            for (const [a, b] of differ) {
                assert.ok(contentKeysOfUrl(U + a).length > 0, `前提：${a} 有代稱`)
                assert.equal(same(U + a, U + b), false, a)
                assert.deepEqual(duplicateGroups([{ id: 'a', url: U + a }, { id: 'b', url: U + b }]), [], a)
            }
            const S = 'a-short-history-of-planetary-science'
            for (const [a, b] of [[`${U}${S}-1234567`, `${U}${S}-7654321`], [`${U}${S}.html`, `https://m.example.com/amp/${S}`], [`https://www.example.com/x/${S}`, `https://amp.example.com/y/${S}`]]) assert.equal(same(a, b), true, `${a} ${b}`)
        })

        it('代稱之界線:含拉丁字母之詞恰 5 個且恰 30 字元者有代稱;少一詞或少一字元者沒有', () => {
            const at = ['alpha-beta-gamma-delta-epsilon', 'alpha-beta-gamma-delta-epsilo', 'alphabetical-betadecay-gammaray-deltas']
            assert.deepEqual(at.map((x) => [x.length, contentKeysOfUrl(U + x).length]), [[30, 1], [29, 0], [38, 0]])
        })

        it('判準已改,版次隨之(同版次之兩次掃描結果可比)', () => {
            assert.equal(DOC_STANDARDS.find((x) => x.id === 'CS10').v, 3)
        })
    })

    describe('S3 看不見之空白類字元', () => {

        const BLANK = [0x200B, 0x200C, 0x200D, 0x2060, 0xFEFF, 0x3000, 0xA0, 0x20, 0x09]

        it('概念、線索、段落之鍵:夾帶與否皆同;入庫之標題與內文原樣保留', async () => {
            const p = '行星大氣之觀測紀錄'.repeat(8)
            for (const n of BLANK) {
                const at = `U+${n.toString(16).toUpperCase()}`
                assert.equal(normalizeConcept(`注意力${cp(n)}機制`), normalizeConcept('注意力機制'), at)
                assert.equal(normalizeClue(`黑洞${cp(n)}光譜`), normalizeClue('黑洞光譜'), at)
                assert.deepEqual(paraKeysOf(`${p.slice(0, 20)}${cp(n)}${p.slice(20)}`), paraKeysOf(p), at)
            }
            assert.notEqual(normalizeConcept('注意力機制'), normalizeConcept('注意力機構'), '對照：其他字元照比')
            const e = envOf()
            const text = textOf('零').replace(/觀測/g, `觀${cp(0x200B)}測`)
            await e.ingest([{ url: 'https://a.example/z', title: `標${cp(0x200B)}題`, text }])
            const [d] = e.all()
            assert.deepEqual([d.title.includes(cp(0x200B)), d.text.includes(cp(0x200B))], [true, true])
        })
    })

    describe('S4 停用', () => {

        it('sameContent 為 false:抓取維護不補算、不寫入(開啟時照補);掃描亦列停用', async () => {
            const run = async (sameContent) => {
                const docs = memStore([{ id: 'd1', status: 'noted', text: textOf('維') }])
                const deps = { stores: { docs }, settings: settingsOf({ standards: { sameContent, paraKeysPerRun: 5 } }), clock: { iso8: () => AT } }
                const { msg } = await composeChain([mwFillParaKeys()])(makeMsg('maintenance', {}), { deps, log: recLog() })
                const audit = await auditCaptureStandards(deps, { only: ['CS10'] })
                return [msg.stats.paraKeysFilled, Array.isArray((await docs.get('d1')).paraKeys), audit.standards.CS10.disabled === true]
            }
            assert.deepEqual(await run(false), [0, false, true])
            assert.deepEqual(await run(true), [1, true, false])
        })
    })

    describe('S5 段落比對', () => {

        /** 逐份計交集之對照實作(規格:可當錨者中共享段數最多者;同數取先遇到者——依段落次序,同一段依入庫次序) */
        const bruteOf = (rows, keys, selfId) => {
            let best = null
            const order = []
            for (const k of keys) for (const r of rows) if (r.id !== selfId && r.status === 'noted' && r.paraKeys.includes(k) && !order.includes(r)) order.push(r)
            for (const r of order) {
                const shared = sharedParas(keys, r.paraKeys)
                if (shared && (!best || shared > best.shared)) best = { id: r.id, shared }
            }
            return best
        }

        /** 固定種子之亂數(線性同餘;結果可重現) */
        const rngOf = (seed) => {
            let x = seed
            return (n) => {
                x = (x * 1103515245 + 12345) % 2147483648
                return Math.floor(x / 65536) % n
            }
        }

        it('隨機語料 2,400 次比對與逐份計交集逐一相同(含版型段落、不可當錨者、自身)', () => {
            const rnd = rngOf(20261006)
            let hits = 0
            for (let g = 0; g < 60; g++) {
                const rows = Array.from({ length: 12 }, (_, i) => ({
                    id: `d${i}`,
                    status: rnd(5) ? 'noted' : 'dead',
                    paraKeys: [...new Set(Array.from({ length: 1 + rnd(7) }, () => (rnd(3) ? `p${rnd(14)}` : 'tpl')))],
                }))
                const idx = buildIndex(rows)
                for (let q = 0; q < 40; q++) {
                    const keys = [...new Set(Array.from({ length: 1 + rnd(8) }, () => (rnd(3) ? `p${rnd(14)}` : 'tpl')))]
                    const self = rnd(3) ? `d${rnd(12)}` : 'new'
                    const want = bruteOf(rows, keys, self)
                    assert.deepEqual(idx.matchParas(keys, self), want, JSON.stringify([keys, self, rows]))
                    if (want) hits++
                }
            }
            assert.ok(hits > 300, `對照：確有命中（${hits}）`)
        })

        it('全部文件共有一段版型時,每篇之比對不隨文件數增加(以查詢名單之次數計)', () => {
            const countOf = (n) => {
                const rows = Array.from({ length: n }, (_, i) => ({ id: `d${i}`, status: 'noted', paraKeys: ['tpl', `a${i}`, `b${i}`] }))
                const idx = buildIndex(rows)
                const proto = Set.prototype // 計次用之暫時改寫,finally 內還原
                const { has, [Symbol.iterator]: iter } = proto
                let steps = 0
                proto.has = function(k) {
                    steps++
                    return has.call(this, k)
                }
                proto[Symbol.iterator] = function() {
                    steps += this.size
                    return iter.call(this)
                }
                try {
                    for (const r of rows.slice(0, 20)) assert.equal(idx.matchParas(r.paraKeys, r.id), null)
                }
                finally {
                    proto.has = has
                    proto[Symbol.iterator] = iter
                }
                return steps
            }
            assert.ok(PARA_SHARED_MIN >= 2, '前提：單一共有段落不足以判同一內容')
            const [few, many] = [countOf(30), countOf(3000)]
            assert.ok(many <= few * 2, `30 篇 ${few} 次、3,000 篇 ${many} 次`)
        })
    })
})
