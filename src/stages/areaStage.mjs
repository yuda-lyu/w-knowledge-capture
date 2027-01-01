// areaStage.mjs — 抓取物件子階段 a6(最末):領域清單之品質回饋、自動發現、來源同步與投影
//
// 【領域自動擴充】各篇文章帶出之重要新領域須能創建與擴充領域清單:候選取自筆記主概念(近窗支持數與成長,扣除既有領域 grid 文件)
//   與文章線索(相異文件數);排除語意已涵蓋者;一次 AI 呼叫判覆蓋並產生領域標籤與 OpenAlex 查詢;以 OpenAlex 計數、
//   首頁摘要率與「首頁已在庫比例」驗證後才啟用(未過者記為已拒並冷卻,不每日重提)。
//   筆記集合(stores.notes)為選配:未開時候選只取線索(不拋錯)。
// 【排在抓取物件最末】AI 呼叫放在 listFetch 之前會以席位遞補鏈之總逾時阻塞整段抓取;
//   且以整輪剩餘時間守門、單次封頂,保護後段處理。
// 【時間:兩道獨立之保護】①本段自有之下限 AREA_MIN_REMAINING_MS(整輪剩餘 < 25 分即不發現,不論有無保留;此為「發現值得做」之最低餘裕,不取代保留);
//   ②組裝者保留給後段之時間(core/util/stageReserve:opt.reserveMs 明給者優先、未給取每輪依賴 ctx.deps.reserveMs、皆未給為 0;本段不讀他工作之設定):
//   保留 > 0 時開工須「整輪剩餘 − 保留 ≥ 發現席位鏈首家之單次逾時(一次 AI 呼叫之估計)」,且 AI 呼叫預算再以「整輪剩餘 − 保留」封頂,不吃進保留;
//   不足即本輪不發現(skipped 寫明、detail.reserveDeferred:true、發現窗口不推進,下輪照常到期);AI 判定後逐候選之 OpenAlex 驗證(每候選至多約半分鐘)
//   亦於每個候選前判(須整輪未逾期且「整輪剩餘 − 保留 ≥ 一次驗證之估計」),不足即停止驗證、其餘候選不入帳(下一窗口再被提出)、detail.reserveDeferred:true
//   (保留為 0 時此迴圈不判時間,同現版)。兩道並存:①先判(剩餘不足下限者歸因整輪剩餘時間不足,
//   不算因保留而延後),②後判;保留為 0 時行為與無此機制前相同。發現以外之工作(品質回饋、重探、來源同步、投影)為本機作業,不受影響。
// 【頻率與額度持久化】發現時刻、當日新增數存於領域集合之中繼記錄(_meta),跨行程重啟不重置。
// 【AI 失敗即等下一窗口】不退回關鍵詞抽取:未經語意判定之查詢會產生冗餘領域。
// 【無動作鏈】機制性子階段,無 hook 錨點:opt.tap／chain 給了即拋錯(不在 captureObject 之 CAPTURE_TAP_STAGE_KEYS)。

import fs from 'fs'
import path from 'path'
import isobj from 'wsemi/src/isobj.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsGetAbsPath from 'wsemi/src/fsGetAbsPath.mjs'
import fetchWebByCurl from 'w-fetch-web/src/fetchWebByCurl.mjs'
import { stdReport, rejectChainOpts, stageFields } from '../core/kernel.mjs'
import { oneline } from '../core/runnerPackage.mjs'
import { stageReserveFnOf, stageReserveGateOf, captureCallMsOf, reserveNoteOf } from '../core/util/stageReserve.mjs'
import { sha1, cutAtChar } from '../core/util/text.mjs'
import { errText } from '../core/util/errText.mjs'
import { ensureSeedSources } from '../stores/sourcePolicy.mjs'
import { AREA_META_ID, areaIdOf, syncAreaSources, pickAreaCandidates, areaQualityCfgOf, reviewAutoAreas, reprobeAutoAreas, reopenArea, activeAreaCount, renderAreasMd } from '../stores/areaPolicy.mjs'
import { createAreaDomain } from '../domain/areaDomain.mjs'
import { openAlexGet, openAlexAuthOf, isOpenAlexQuota, OPENALEX_QUOTA_MESSAGE } from '../fetchers/openAlexNet.mjs'
import { scriptOf } from '../core/locale.mjs'
import { netDownAtStart } from '../core/util/netGuard.mjs'
import { strictReader, boolOf, funOf } from '../core/captureOptions.mjs'
import { readSettings } from '../core/settingsUse.mjs'
import { isParamObj } from '../core/util/paramObj.mjs'

/** 發現所需之整輪剩餘時間下限(保護後段;與組裝者注入之保留並存,見檔頭【時間】) */
export const AREA_MIN_REMAINING_MS = 25 * 60_000
/** 發現之 AI 一次嘗試之時間上限(整個呼叫之預算為其 2 倍,容得下首家逾時後一次遞補;見 discover) */
export const AREA_AI_BUDGET_MS = 5 * 60_000
/** 發現失敗後之重試間隔上限(與發現間隔取小者;失敗不作廢當日窗口) */
export const DISCOVER_RETRY_MS = 3 * 3_600_000
/** 領域候選之 OpenAlex 驗證單次請求之逾時(毫秒;validateAreaQuery 與下列一次驗證之估計同取) */
const VALIDATE_TIMEOUT_MS = 15_000
/** 一次候選驗證之最壞耗時(毫秒;保留 > 0 時驗證迴圈每個候選前之開工門檻):逾時 × 2 次嘗試(maxRetries 1)＋重試等待 5 秒 */
const AREA_VALIDATE_STEP_MS = 2 * VALIDATE_TIMEOUT_MS + 5_000
/** validateAreaQuery 所用之設定(core/settingsUse;領域段用內建驗證者於開工時一併先驗) */
const VALIDATE_USES = Object.freeze({ 'services.openAlex': { base: 'str', mailto: 'str' }, 'areas': { openAlexFields: 'str' }, 'discover': { minHits: 'num0' } })

/**
 * 寫領域清單之投影 <dirs.knowledge>/areas.md(唯一寫法:領域子階段每輪末與領域維運工具〔暫停／恢復後重繪〕共用;投影可由資料庫重建)
 *
 * @param {Object} stores 輸入集合 { areas, sources }
 * @param {Object} dirs 輸入目錄(取 knowledge)
 * @param {Object} [opt={}] 輸入設定物件(渲染見 stores/areaPolicy 之 renderAreasMd)，非物件則視為{}
 * @param {String} [opt.nowIso] 輸入投影之時刻 ISO 字串，未給則不印時刻
 * @returns {Promise} 回傳 Promise，resolve 回傳 { file:String(絕對路徑), areas:Array(不含中繼記錄), sourcesById:Map(grid 來源) }
 * @throws {Error} 讀集合或寫檔失敗時拋出(呼叫端決定記 WARN 或中止)
 * @example
 * let stores = {
 *     areas: { select: async () => [{ id: 'a1', label: '黑洞光譜', query: 'black hole spectra', origin: 'seed', status: 'active' }] },
 *     sources: { select: async () => [] },
 * }
 * let r = await writeAreasProjection(stores, { knowledge: './tmp/knowledge' }, { nowIso: '2026-09-01T00:00:00+08:00' })
 * console.log(r.areas.length, r.sourcesById.size, r.file.endsWith('areas.md'))
 * // => 1 0 true
 */
export async function writeAreasProjection(stores, dirs, opt = {}) {
    const dir = fsGetAbsPath(dirs.knowledge) // 先於讀集合之等待定案
    const areas = (await stores.areas.select()).filter((a) => a.id !== AREA_META_ID)
    const sourcesById = new Map((await stores.sources.select({ kind: 'grid' })).map((s) => [s.id, s]))
    fsCreateFolder(dir)
    const file = path.resolve(dir, 'areas.md')
    fs.writeFileSync(file, renderAreasMd(areas, sourcesById, { nowIso: isParamObj(opt) ? opt.nowIso : undefined }), 'utf8')
    return { file, areas, sourcesById }
}

/**
 * 以 OpenAlex 驗證候選查詢:計數(同 field 白名單)、首頁有摘要者、首頁已在庫比例(冗餘)
 *
 * @param {String} query 輸入查詢
 * @param {Object} ctx 輸入管道脈絡(取 deps.settings.capture 之 services.openAlex〔base、mailto〕、areas.openAlexFields、discover.minHits，與 deps.stores.docs、deps.seen、deps.openAlexAuth〔OpenAlex 金鑰載體,可缺〕；
 *   另取 ctx.log 記 OpenAlex 金鑰被判無效之 WARN〔可缺，缺則不記〕)
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Function} [opt.fetchWebByCurl] 輸入 curl 抓取函數 (url, { timeoutMs, maxRetries }) => Promise<{ status, html, message }>(測試注入)，未給則用 w-fetch-web 之 fetchWebByCurl
 * @param {Object} [opt.openAlexAuth] 輸入 OpenAlex 金鑰載體(createOpenAlexAuth 之產物)，優先於 ctx.deps.openAlexAuth；皆未給則不帶金鑰
 * @returns {Promise} 回傳 Promise，resolve 回傳 { ok, count, abstracts, overlap, reason }；OpenAlex 呼叫失敗或回應格式不符時另帶 transient:true(暫時性失敗，不應冷卻)；
 *   OpenAlex 回 429 時 reason 為固定訊息 OPENALEX_QUOTA_MESSAGE 並另帶 quota:true
 * @throws {Error} opt 非物件、opt.fetchWebByCurl 給了而非函數時拋出(當成未給即對外請求)
 * @example
 * // 以替身抓取函數回傳 8 筆皆有摘要之結果(不連網)
 * let words = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`w${i}`, [i]]))
 * let results = Array.from({ length: 8 }, (_, i) => ({ doi: `https://doi.org/10.1000/x${i}`, abstract_inverted_index: words }))
 * let fetchWebByCurl = async () => ({ status: 'success', html: JSON.stringify({ meta: { count: 120 }, results }) })
 * let ctx = {
 *     deps: {
 *         settings: { capture: { services: { openAlex: {} }, areas: { openAlexFields: '' }, discover: { minHits: 30 } } },
 *         stores: { docs: { get: async () => null } },
 *         seen: { idOf: (url) => url },
 *     },
 * }
 * console.log(await validateAreaQuery('black hole spectra', ctx, { fetchWebByCurl }))
 * // => { ok: true, count: 120, abstracts: 8, overlap: 0, reason: '' }
 *
 * // 抓取失敗:ok 為 false 且標 transient
 * let bad = async () => ({ status: 'error', message: 'HTTP 503' })
 * let r = await validateAreaQuery('black hole spectra', ctx, { fetchWebByCurl: bad })
 * console.log(r.ok, r.reason, r.transient)
 * // => false OpenAlex 驗證失敗：HTTP 503 true
 */
export async function validateAreaQuery(query, ctx, opt = {}) {
    const use = readSettings('validateAreaQuery', ctx.deps.settings, VALIDATE_USES) // 計數門檻於對外請求之後才用,故先驗
    const fetchFn = funOf(strictReader('validateAreaQuery', opt), 'fetchWebByCurl') || fetchWebByCurl
    opt = opt ?? {}
    const oa = use['services.openAlex']
    const base = String(oa.base || 'https://api.openalex.org').replace(/\/+$/, '')
    const fields = String(use.areas.openAlexFields || '').trim()
    const mailto = oa.mailto ? `&mailto=${encodeURIComponent(oa.mailto)}` : ''
    const u = `${base}/works?search=${encodeURIComponent(query)}&per-page=8&select=id,doi,primary_location,abstract_inverted_index` +
        (fields ? `&filter=${encodeURIComponent(`primary_topic.field.id:${fields}`)}` : '') + mailto
    // 金鑰:opt.openAlexAuth(測試或自訂注入)優先,否則取每輪依賴 deps.openAlexAuth(總組裝依 capture.services.openAlex.apiKeyEnv 與金鑰檔建立);都沒有＝不帶金鑰
    const r = await openAlexGet(fetchFn, u, { auth: openAlexAuthOf(opt.openAlexAuth ?? ctx.deps.openAlexAuth), timeoutMs: VALIDATE_TIMEOUT_MS, maxRetries: 1, log: ctx.log })
    // 429 以固定字樣為原因(OPENALEX_QUOTA_MESSAGE:額度用盡或每秒超限)並標 quota:true;仍屬暫時性失敗(不冷卻)
    if (isOpenAlexQuota(r)) return { ok: false, count: 0, abstracts: 0, overlap: 0, reason: OPENALEX_QUOTA_MESSAGE, transient: true, quota: true }
    if (r?.status !== 'success') return { ok: false, count: 0, abstracts: 0, overlap: 0, reason: `OpenAlex 驗證失敗：${oneline(r?.message || r?.reason, 80)}`, transient: true }
    let j = null
    try {
        j = JSON.parse(r.html)
    }
    catch {
        return { ok: false, count: 0, abstracts: 0, overlap: 0, reason: 'OpenAlex 回應非 JSON', transient: true }
    }
    if (!isobj(j) || !isarr(j.results) || !iseint(j.meta?.count, { use: 'count' })) return { ok: false, count: 0, abstracts: 0, overlap: 0, reason: 'OpenAlex 回應缺 results／meta.count', transient: true }
    const count = Number(j.meta.count)
    const abstracts = j.results.filter((p) => isobj(p?.abstract_inverted_index) && Object.keys(p.abstract_inverted_index).length >= 20).length
    const urls = j.results.map((p) => p?.doi || p?.primary_location?.landing_page_url || '').filter((x) => /^https?:\/\//.test(x))
    let inDb = 0
    for (const url of urls) {
        const id = typeof ctx.deps.seen?.idOf === 'function' ? ctx.deps.seen.idOf(url) : ''
        if (id && await ctx.deps.stores.docs.get(id)) inDb++
    }
    const overlap = urls.length ? inDb / urls.length : 0
    const reasons = []
    if (count < use.discover.minHits) reasons.push(`計數 ${count} < ${use.discover.minHits}`)
    if (abstracts < 5) reasons.push(`首頁有摘要者 ${abstracts}/8`)
    if (overlap > 0.5) reasons.push(`首頁已在庫 ${Math.round(overlap * 100)}%（與既有來源冗餘）`)
    return { ok: reasons.length === 0, count, abstracts, overlap: Math.round(overlap * 100) / 100, reason: reasons.join('；') }
}

/**
 * 領域子階段:品質回饋 → (到期時)自動發現 → 來源同步 → 投影
 *
 * @param {Object} [opt={}] 輸入子階段 opts
 * @param {Object} [opt.domain] 輸入整組置換之領域發現 domain，未給則用 ctx.deps.domains.area(再無則依 vocab 建)
 * @param {Function} [opt.callAI] 輸入覆寫之 AI 呼叫函數 (prompt, check, { shouldStop, budgetMs }) => Promise<{ ok, data, error }>，未給則以 ctx.deps.ai.callJson 呼叫 settings.capture.discover.ai 席位
 * @param {Function} [opt.fetchWebByCurl] 輸入驗證用之 curl 抓取函數(測試注入)
 * @param {Function} [opt.validate] 輸入候選查詢之驗證器 (query, ctx, opt) => Promise<{ ok, reason, transient? }>(預設 validateAreaQuery:OpenAlex);
 *   非學術目錄之領域由使用端注入自己的驗證
 * @param {Function} [opt.now] 輸入現在時刻毫秒函數(測試注入)
 * @param {Number|Function} [opt.reserveMs] 輸入保留給後段之毫秒數(非負)，或 (ctx) => 毫秒數(每輪求值):> 0 時發現須「整輪剩餘 − 保留 ≥ 發現席位首家之單次逾時」才開工,
 *   AI 呼叫預算再以「整輪剩餘 − 保留」封頂;不足即本輪不發現(detail.skipped 寫明、detail.reserveDeferred:true、窗口不推進)。與本段自有之 25 分下限
 *   AREA_MIN_REMAINING_MS 並存(見檔頭【時間】)。由組裝者注入(如後段工作之最低時間),本段不讀他工作之設定。未給(或 null)則取每輪依賴之 ctx.deps.reserveMs,
 *   皆未給為 0(行為不變);明給 0 優先於依賴
 * @returns {Object} 回傳階段物件 { name:'areas', run(ctx) }(階段契約欄位 enabled／when 等見 core/kernel stageFields)
 * @throws {MwContractError} opt.tap／opt.chain 給了時拋出(本子階段無動作鏈)
 * @throws {Error} opt 非物件,或 domain、callAI、fetchWebByCurl、validate、now、enabled 給了而無效(invalid opt.<鍵>: must be …)時建構即拋出(當成未給即改呼叫
 *   設定之 AI 席位或對外請求);opt.reserveMs 非非負毫秒數亦非函數時建構即拋出(deps.reserveMs 不合、函數回傳不合者於該輪開工時拋出);
 *   run 時本段與各環會用到之設定給了而無效(invalid settings.<路徑>: must be …)即拋出,先於任何讀寫、本機網路探測與 AI 呼叫
 * @example
 * let stage = stageAreas()
 * console.log(stage.name, stage.onError, typeof stage.run)
 * // => areas continue function
 *
 * // 未開啟 areas 集合(ctx.deps.stores.areas 缺席)時，run 直接回報停用
 * console.log((await stage.run({ deps: { stores: {} } })).detail)
 * // => { disabled: true, reason: '未開啟 areas 集合' }
 */
export function stageAreas(opt = {}) {

    //check
    const rd = strictReader('stageAreas', opt)
    opt = opt ?? {}
    rejectChainOpts('areas', opt)
    rd.strict('domain', null, isParamObj, 'an object')
    for (const k of ['callAI', 'fetchWebByCurl', 'validate', 'now']) funOf(rd, k)
    boolOf(rd, 'enabled', null) // 由子階段執行器讀(stageFields 原樣帶出);無效者不得視為啟用

    // 保留時間:opt 明給者優先(建構即檢核);未給者每輪取 ctx.deps.reserveMs(組裝者之依賴);取值規則各段同一份(core/util/stageReserve)
    const reserveFn = stageReserveFnOf(opt, 'stageAreas')
    return {
        ...stageFields(opt, { name: 'areas' }),
        run: async (ctx) => {
            const { stores, settings, clock, dirs } = ctx.deps
            if (!stores?.areas) return stdReport({ detail: { disabled: true, reason: '未開啟 areas 集合' } })
            const keepMs = reserveFn(ctx) // 本輪之保留(不合法即於此拋出,不先動任何領域)
            // 本段所用之設定於此先驗,先於任何領域之讀寫、AI 呼叫與對外驗證(core/settingsUse)
            const use = readStageAreas(settings, !opt.validate)
            const sp = use.sources
            const nowIso = clock.iso8()
            const nowMs = opt.now ? opt.now() : Date.now()
            const all = await stores.areas.select()
            const meta = all.find((a) => a.id === AREA_META_ID) || { id: AREA_META_ID }
            let areas = all.filter((a) => a.id !== AREA_META_ID)
            const srcById = new Map((await stores.sources.select({ kind: 'grid' })).map((s) => [s.id, s]))
            const detail = { paused: 0, discovered: false, candidates: 0, proposed: 0, added: 0, rejected: 0, aiCalls: 0, skipped: '' }

            // ① 自動領域品質回饋(每輪,不需 AI;產出統計只計觀察窗內之判定——見 seedSync 之 cullSources)
            for (const p of reviewAutoAreas(areas, srcById, areaQualityCfgOf(settings))) {
                await stores.areas.patch(p.id, { status: 'paused', statusBy: 'auto', reason: p.reason, pausedAt: nowIso, updatedAt: nowIso })
                detail.paused++
                ctx.log.info(`領域：暫停自動領域 ${areas.find((a) => a.id === p.id)?.label}（${p.reason}）`)
            }
            // ①′ 被品質回饋暫停之自動領域,冷卻期滿重探(與來源停用之重探同一判定;暫停時刻未記者以首次觀察為起點)
            areas = (await stores.areas.select()).filter((a) => a.id !== AREA_META_ID)
            for (const a of areas.filter((x) => x.origin === 'auto' && x.status === 'paused' && x.statusBy === 'auto' && !x.pausedAt)) await stores.areas.patch(a.id, { pausedAt: nowIso })
            detail.reprobed = 0
            for (const a of reprobeAutoAreas(areas, { nowMs, reprobeDays: sp.reprobeDays, reprobePerRun: sp.reprobePerRun })) {
                await reopenArea(stores, a, nowIso)
                detail.reprobed++
                ctx.log.info(`領域：自動領域 ${a.label} 暫停冷卻期滿，重探（第 ${(Number(a.reprobes) || 0) + 1} 次；原因：${a.reason || '-'}），新觀察窗自本刻起算`)
            }

            // ② 自動發現(間隔、每日上限、啟用上限、整輪剩餘時間、本機網路皆守門)
            //   當日已新增數:取「發現紀錄所記」與「當日由發現新增(或重驗啟用)之領域」之大者——領域先寫、紀錄後寫,其間中止者只有前者看得到
            const day = nowIso.slice(0, 10)
            const addedToday = Math.max(meta.day === day ? (meta.addedToday || 0) : 0, all.filter((a) => foundOn(a, day)).length)
            const everyMs = (use.discover.everyHours || 0) * 3_600_000
            const lastMs = Date.parse(meta.lastDiscoverAt || '')
            // 發現失敗(AI 失敗、驗證端拋錯)不作廢窗口:lastDiscoverAt 不推進,失敗後 min(間隔, 3 時)再試
            //   (失敗亦寫 lastDiscoverAt 的話,斷網或供應商故障一次即等一整個間隔)
            const failMs = Date.parse(meta.discoverFailAt || '')
            const retryMs = Math.min(everyMs, DISCOVER_RETRY_MS)
            // 守門閘(core/util/stageReserve):整輪預算與保留皆經此;發現席位首家之單次逾時＝一次 AI 呼叫之估計(保留 > 0 時之開工門檻)
            const gate = stageReserveGateOf(ctx, keepMs)
            const callMs = captureCallMsOf(settings, use.discover.ai)
            areas = (await stores.areas.select()).filter((a) => a.id !== AREA_META_ID)
            const activeN = activeAreaCount(areas, srcById)
            if (everyMs <= 0 || use.discover.newPerDay <= 0) detail.skipped = '自動發現停用'
            else if (!use.discover.ai) detail.skipped = '未設領域發現席位（capture.discover.ai 為 null）'
            else if (Number.isFinite(lastMs) && nowMs - lastMs < everyMs) detail.skipped = '未到發現間隔'
            else if (Number.isFinite(failMs) && nowMs - failMs < retryMs) detail.skipped = '上次發現失敗，未到重試間隔'
            else if (addedToday >= use.discover.newPerDay) detail.skipped = '已達每日新增上限'
            else if (activeN >= use.areas.maxActive) detail.skipped = `啟用中領域已達上限 ${use.areas.maxActive}`
            else if (gate.roundMs() < AREA_MIN_REMAINING_MS) detail.skipped = '整輪剩餘時間不足'
            // 扣保留後不足一次 AI 呼叫:本輪不發現(窗口不推進,下輪照常到期;整輪剩餘不足下限者已於上條歸因,不在此)
            else if (gate.cut(callMs)) {
                detail.skipped = `扣保留後剩餘時間不足一次 AI 呼叫（${reserveNoteOf(gate, callMs)}）`
                detail.reserveDeferred = true
            }
            // 本機網路不通:只略過發現(品質回饋、重探、來源同步、投影皆不需網路,照跑)
            else if (await netDownAtStart(ctx, '領域發現')) detail.skipped = '本機網路不通'
            else {
                detail.discovered = true
                const out = { candidates: 0, proposed: 0, added: 0, rejected: 0, aiCalls: 0 }
                try {
                    await discover(ctx, { opt, out, dc: use.discover, areas, nowMs, nowIso, gate, room: Math.min(use.discover.newPerDay - addedToday, use.areas.maxActive - activeN) })
                    Object.assign(detail, out)
                }
                catch (e) {
                    Object.assign(detail, out) // 中途拋錯前已寫入之領域照計(當日上限與統計)
                    ctx.log.warn(`領域發現失敗（${oneline(errText(e), 160)}），${Math.round(retryMs / 60_000)} 分後再試`)
                    detail.error = cutAtChar(oneline(errText(e), null), 160)
                }
                await stores.areas.insertNew([{ id: AREA_META_ID }])
                const lastResult = { candidates: detail.candidates, added: detail.added, rejected: detail.rejected, error: detail.error || '' }
                if (detail.error) await stores.areas.patch(AREA_META_ID, { discoverFailAt: nowIso, day, addedToday: addedToday + detail.added, lastResult })
                else await stores.areas.patch(AREA_META_ID, { lastDiscoverAt: nowIso, discoverFailAt: '', day, addedToday: addedToday + detail.added, lastResult })
            }
            if (detail.skipped && detail.skipped !== '未到發現間隔') ctx.log.info(`領域發現略過：${detail.skipped}`)

            // ③ 來源同步(新領域補入 grid 來源、非 active 者暫停其來源)
            const sync = await syncAreaSources(stores.sources, stores.areas, { nowIso, ensure: ensureSeedSources })
            Object.assign(detail, { sourcesAdded: sync.added, sourcesPaused: sync.paused, sourcesResumed: sync.resumed })

            // ④ 投影(可由資料庫重建;與領域維運工具同一寫法 writeAreasProjection)
            try {
                const p = await writeAreasProjection(stores, dirs, { nowIso })
                detail.active = activeAreaCount(p.areas, p.sourcesById)
                detail.total = p.areas.filter((a) => a.status !== 'rejected').length
            }
            catch (e) {
                ctx.log.warn(`領域清單投影寫入失敗：${oneline(errText(e), 160)}`)
            }
            return stdReport({ stats: { in: detail.candidates, out: detail.added, fail: detail.error ? 1 : 0, aiCalls: detail.aiCalls }, detail })
        },
    }
}

/**
 * 領域是否於該日由自動發現新增或重驗啟用(當日上限之計數;只有驗證通過者帶 validation,已拒者與人工新增者無)
 *
 * @param {Object} a 輸入領域記錄(取 origin、validation、foundAt、createdAt)
 * @param {String} day 輸入日期 YYYY-MM-DD(與記錄之時刻同一時區)
 * @returns {Boolean} 回傳是否為該日所新增
 */
const foundOn = (a, day) => a.origin === 'auto' && isobj(a.validation) && String(a.foundAt || a.createdAt || '').slice(0, 10) === day

/**
 * 領域段所用之設定(core/settingsUse)
 *
 * @param {*} settings 輸入設定
 * @param {Boolean} validates 輸入是否用內建之 OpenAlex 驗證(自訂驗證器者不讀其設定)
 * @returns {Object} 回傳 { sources, areas, discover, … }
 */
function readStageAreas(settings, validates) {
    const own = readSettings('stageAreas', settings, {
        sources: { lowYieldRate: 'num0', cullMinJudged: 'count1', reprobeDays: 'num0', reprobePerRun: 'count0' },
        areas: { minFreshRate: 'num0', maxActive: 'count0' },
        discover: { everyHours: 'num0', newPerDay: 'count0', ai: 'seat', windowDays: 'count1', minSupport: 'count1', minClueDocs: 'count1', candidatesPerCall: 'count1', rejectCooldownDays: 'num0' },
        ai: { timeoutMs: 'timer', providerTimeouts: 'timers', extraProviders: 'objs' },
    })
    if (validates) readSettings('stageAreas', settings, VALIDATE_USES)
    return own
}

/**
 * 自動發現:候選 → 一次 AI 判覆蓋並產查詢 → OpenAlex 驗證 → 新增 auto 領域或記為已拒(冷卻)
 *
 * 候選取自線索,以及(有筆記集合 stores.notes 時)筆記主概念;無筆記集合時只取線索。
 * AI 席位取 settings.capture.discover.ai({ use, fallback, timeoutMs? })。
 *
 * @param {Object} ctx 輸入管道脈絡
 * @param {Object} o 輸入 { opt, dc(驗過之 settings.capture.discover), areas, nowMs, nowIso, gate(stageReserveGateOf 之守門閘), room,
 *   out(計數,就地累加:{ candidates, proposed, added, rejected, aiCalls }——中途拋錯時呼叫端仍取得已寫入之件數) }
 * @returns {Promise} 回傳 Promise，resolve 回傳 o.out(失敗者另帶 error)
 */
async function discover(ctx, o) {
    const { stores, ai } = ctx.deps
    const out = o.out
    // 筆記為選配集合:有才讀其主概念(連同文件之來源,供扣除既有領域 grid 文件之貢獻);沒有則候選只取線索
    const hasNotes = isfun(stores.notes?.select)
    const notes = hasNotes ? await stores.notes.select() : []
    const docSrc = hasNotes ? new Map((await stores.docs.select({ status: 'noted' })).map((d) => [d.id, d.sourceId])) : new Map()
    const clues = await stores.frontier.select()
    const dc = o.dc
    const cands = pickAreaCandidates({ notes, docSourceOf: (id) => docSrc.get(id) || '', clues, areas: o.areas }, {
        nowMs: o.nowMs, windowDays: dc.windowDays, minSupport: dc.minSupport, minClueDocs: dc.minClueDocs, limit: dc.candidatesPerCall,
    })
    out.candidates = cands.length
    if (!cands.length) {
        ctx.log.info('領域發現：無候選（主概念與線索皆已涵蓋或未達門檻）')
        return out
    }
    const domain = o.opt.domain || ctx.deps.domains?.area || createAreaDomain({ vocab: ctx.deps.data?.vocab })
    // 提示詞可為非同步組出(置換之 domain 可先查資料):等待其結果,否則送給 AI 的是 Promise
    const prompt = await domain.buildPrompt(cands, o.areas.filter((a) => a.status === 'active' || a.status === 'paused'))
    const check = (d) => isarr(d) && d.some((it) => domain.isValidItem(it, cands.length))
    // 預算須容得下一次遞補:若上限只等於首家逾時,首家逾時即預算用盡、遞補鏈開不了工(當日窗口作廢);
    //   故上限取 2×AREA_AI_BUDGET_MS;本段下限之界線不變(至多吃進下限 AREA_MIN_REMAINING_MS 之 AREA_AI_BUDGET_MS)。
    //   組裝者之保留(gate.keep > 0)再封頂:預算至多為「整輪剩餘 − 保留」,AI 呼叫不吃進保留;保留為 0 時此封頂為整輪剩餘本身(下限已使其恆大於上式,無作用)
    const budgetMs = Math.min(Math.max(30_000, Math.min(2 * AREA_AI_BUDGET_MS, o.gate.roundMs() - AREA_MIN_REMAINING_MS + AREA_AI_BUDGET_MS)), o.gate.remainingMs())
    const call = o.opt.callAI || ((p, c, x) => ai.callJson(p, c, { spec: dc.ai, ...x }))
    out.aiCalls = 1
    const r = await call(prompt, check, { shouldStop: o.gate.expired, budgetMs })
    if (!r?.ok) {
        ctx.log.warn(`領域發現：AI 判定失敗（${oneline(r?.error, 160)}），稍後再試（不作廢窗口）`)
        out.error = `AI 判定失敗：${cutAtChar(oneline(r?.error, null), 120)}`
        return out
    }
    const items = (isarr(r.data) ? r.data : []).filter((it) => domain.isValidItem(it, cands.length)).sort((a, b) => a.index - b.index)
    // 字形政策(deps.locale;core/locale):領域標籤以正體入庫只在語言設定為繁體中文時(其餘恆等)
    const script = scriptOf(ctx.deps.locale, 'deps.locale')
    const known = new Set(o.areas.map((a) => a.id))
    // 已拒而冷卻已滿之查詢:同查詢再被提出即重驗(CS6;known 若含已拒者,同查詢永不重驗而冷卻形同永久)
    const cooled = new Set(o.areas.filter((a) => a.status === 'rejected' && !(Date.parse(a.cooldownUntil || '') > o.nowMs)).map((a) => a.id))
    const cooldownUntil = new Date(o.nowMs + (dc.rejectCooldownDays || 0) * 86400_000).toISOString()
    const reject = async (id, rec) => {
        if (known.has(id)) await stores.areas.patch(id, { ...rec, updatedAt: o.nowIso })
        else await stores.areas.insertNew([{ id, ...rec, createdAt: o.nowIso, updatedAt: o.nowIso }])
        known.add(id)
        out.rejected++
    }
    for (const it of items) {
        const cand = cands[it.index - 1]
        if (it.covered) {
            await reject(`cand:${sha1(cand.label)}`, { label: script.fix(cand.label), candidate: cand.label, query: '', origin: 'auto', status: 'rejected', statusBy: 'auto', reason: `已涵蓋或不宜：${cutAtChar(oneline(it.why, null), 80)}`, cooldownUntil })
            continue
        }
        if (out.added >= o.room) break
        const query = domain.sanitizeQuery(it.query)
        const id = areaIdOf(query)
        const label = script.fix(String(it.label).trim()) // 檢定標準 CS12:領域標籤以正體入庫(只改違規處;字形政策依語言設定)
        out.proposed++
        if (known.has(id) && !cooled.has(id)) continue // 同查詢已存在(任何狀態;已拒而冷卻已滿者除外——重驗)
        // 驗證(每候選一次 OpenAlex 請求,至多約半分鐘):保留 > 0 時每個候選前須整輪未逾期且「整輪剩餘 − 保留 ≥ 一次驗證之估計」,不足即停止驗證——
        //   未驗證之候選不入帳(不新增、不入已拒),下一窗口再被提出;已驗證者照落帳。保留為 0 時此迴圈不判時間(同現版)
        if (o.gate.keep > 0 && o.gate.shouldStop(AREA_VALIDATE_STEP_MS)) {
            if (o.gate.cut(AREA_VALIDATE_STEP_MS)) {
                out.reserveDeferred = true
                ctx.log.info(`領域發現：${reserveNoteOf(o.gate, AREA_VALIDATE_STEP_MS)}，其餘候選留待下一窗口驗證`)
            }
            break
        }
        const again = cooled.delete(id) // 本輪只重驗一次(同查詢再被提出即視為已存在)
        // 驗證器可注入(opt.validate;預設 OpenAlex 計數與首頁摘要):非學術目錄之領域由使用端自驗
        const validate = o.opt.validate || validateAreaQuery
        const v = await validate(query, ctx, o.opt)
        if (!v.ok) {
            // 暫時性失敗(網路、回應異常)不入冷卻,下一窗口再試;驗證不過才冷卻
            if (!v.transient) await reject(id, { label, query, candidate: cand.label, origin: 'auto', status: 'rejected', statusBy: 'auto', reason: `驗證未過：${v.reason}`, cooldownUntil })
            ctx.log.info(`領域發現：候選「${cand.label}」→「${label}」(${query}) 未啟用（${v.reason}）`)
            continue
        }
        const rec = {
            label, query, origin: 'auto', status: 'active', statusBy: 'auto', reason: '',
            evidence: { candidate: cand.label, kind: cand.kind, support: cand.support, growth: cand.growth, clueDocs: cand.clueDocs, samples: cand.samples, why: cutAtChar(oneline(it.why, null), 160) },
            validation: { count: v.count, abstracts: v.abstracts, overlap: v.overlap },
            foundAt: o.nowIso, // 本次新增或重驗啟用之時刻(當日上限之計數;createdAt 於重驗啟用者為初見之時)
            updatedAt: o.nowIso,
        }
        if (again) await stores.areas.patch(id, { ...rec, cooldownUntil: '' })
        else await stores.areas.insertNew([{ id, ...rec, createdAt: o.nowIso }])
        known.add(id)
        out.added++
        ctx.log.info(`領域發現：${again ? '冷卻期滿重驗通過，啟用' : '新增'}自動領域「${label}」（查詢 ${query}；來自${cand.kind === 'clue' ? '線索' : '主概念'}「${cand.label}」；OpenAlex ${v.count} 筆）`)
    }
    return out
}

export default stageAreas
