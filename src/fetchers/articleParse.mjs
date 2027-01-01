// articleParse.mjs — 抓取單篇網頁並萃取正文;彙整貼文連結抽取;RSS/Atom feed 探測
//
// 建構於 w-fetch-web(≥1.0.18):正文解析走 fetchWeb(method:'curl', parse:true, adapters)——內部已含
// 空殼頁/反爬蟲判識(inspectHtml)、Readability 解析,以及內建站台 adapter(gelonghui、bloomberg、msn)。
// 本函數(行程內)只跑「[命中站台 adapter 之 fetch 掛點] → curl」(w-fetch-web buildPlan.mjs:93 插入 adapter 階、
// :102-107 非 auto 僅單一抓取階):行程內不啟動瀏覽器——外層逾時無法中止背景瀏覽器、主行程被強制終止時瀏覽器孤兒化。
// 需要渲染或被擋者由分流規則(stores/fetchPolicy)交瀏覽器階梯,一律在子行程執行(fetchers/browserFetcher、fetch_web_cli)。
// adapter 階不啟動瀏覽器:內建 msn 之 fetch 掛點亦是經本套件之 curl 抓取器打站方內容 API(w-fetch-web fetchMsn.mjs)。
// options.adapters 之語意是「排在 w-fetch-web 內建清單之前」而非整組置換:本檔不傳
// useDefaultAdapters(預設 true),故內建清單恆生效;要停用或剔除須由呼叫端另行指定該選項。
// fetchArticleLinks/discoverFeed 直呼 fetchWebByCurl,不經 fetchWeb,不受 adapter 影響。

import fetchWeb from 'w-fetch-web/src/fetchWeb.mjs'
import fetchWebByCurl from 'w-fetch-web/src/fetchWebByCurl.mjs'
import getHtmlTitleText from 'w-fetch-web/src/getHtmlTitleText.mjs'
import decodeEntities from 'w-dwdata-hub/src/decodeEntities.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import { oneline } from '../core/runnerPackage.mjs'
import { normalizeUrl } from '../core/util/web.mjs'
import { cutAtChar } from '../core/util/text.mjs'
import { DEFAULT_SITE_ADAPTERS } from './siteAdapters.mjs'
import { httpCodeOf } from '../stores/fetchPolicy.mjs'
import { isParamObj } from '../core/util/paramObj.mjs'

// 轉錄連結時要濾掉的非文章連結:學術索引、平台工具、憑證與社群按鈕。
// 【為何需要】彙整貼文頁面裡混著大量樣板連結(實測抓進「Google Scholar」「SSL technology」
// 等 7 筆垃圾文件)。這些連結一旦入庫就會佔用全文抓取與 AI 摘要的名額,
// 而它們永遠不可能產出知識——寧可濾嚴一點,漏掉的下一輪彙整貼文還會再出現。
const LINK_HOST_DENY = /(^|\.)(google|gstatic|googleusercontent|letsencrypt|w3|gravatar|wordpress|paypal|amazon|apple|microsoft|cloudflare)\.[a-z.]+$/i
const MIN_LINK_TEXT = 20 // 文章標題普遍長於此;樣板連結(Google Scholar、More、Read)短得多
// 標籤內之一個屬性(黏著比對):名稱,其後可有值——有無引號、等號前後有無空白皆可,值內可含 > 與另一種引號
const ATTR_RE = /[\s/]*([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>][^\s>]*)))?/y

/**
 * 逐一取出某種標籤與其屬性。以屬性為單位走到標籤結束,不以正則由整個標籤找 `href=`:同一標籤另有 data-href 時會取到它,屬性值含 > 時標籤被提早截斷
 *
 * 屬性名稱轉小寫,同名者取先者(同瀏覽器);值還原 HTML 實體——原始碼之 & 多寫成 &amp;,不還原即成錯的網址而另立一筆文件
 *
 * @param {String} html 輸入 HTML 字串
 * @param {String} name 輸入標籤名(英文字母)
 * @returns {Array} 回傳 [{ attrs:Map(屬性名 → 值;沒有值者為空字串), end:Integer(標籤之 > 之次一位置) }];沒有結束之標籤不列
 */
function tagsOf(html, name) {
    const out = []
    const open = new RegExp(`<${name}(?=[\\s/>])`, 'gi')
    for (let m = open.exec(html); m; m = open.exec(html)) {
        const attrs = new Map()
        let i = open.lastIndex
        while (i < html.length && html[i] !== '>') {
            ATTR_RE.lastIndex = i
            const a = ATTR_RE.exec(html)
            if (a) {
                const key = a[1].toLowerCase()
                if (!attrs.has(key)) attrs.set(key, decodeEntities(a[2] ?? a[3] ?? a[4] ?? ''))
            }
            i = a ? ATTR_RE.lastIndex : i + 1 // 標籤結尾前之空白與斜線、孤立之等號
        }
        if (i >= html.length) break
        open.lastIndex = i + 1
        out.push({ attrs, end: i + 1 })
    }
    return out
}

/**
 * 從 HTML 取出對外連結(彙整轉錄用)。
 * 對「連結彙整站」而言,連結正是這篇貼文的全部價值——丟掉連結就只剩一串標題,
 * 送進 AI 只會被判為匯流貼文而白費一次呼叫。
 *
 * 濾除無效網址、非 http(s)、同站連結、社群分享按鈕、學術索引／平台工具網域(LINK_HOST_DENY)與過短連結文字(MIN_LINK_TEXT);
 * 濾除者逐因計數而不靜默剔除,供轉錄環計入 report detail。
 *
 * @param {*} html 輸入頁面 HTML 字串，falsy 時回傳空結果
 * @param {String} baseUrl 輸入該頁面網址字串，用於相對連結展開與同站過濾
 * @returns {Object} 回傳 { links:Array<{ url:String, text:String }>, filtered:{ invalid, nonHttp, sameSite, share, denyHost, shortText } }
 * @example
 * const r = extractLinks('<a href="https://other.example/a">A long enough anchor text here</a><a href="/x">More</a>', 'https://agg.example/p')
 * console.log(r.links.length, r.filtered.sameSite)
 * // => 1 1
 */
export function extractLinks(html, baseUrl) {
    const filtered = { invalid: 0, nonHttp: 0, sameSite: 0, share: 0, denyHost: 0, shortText: 0 }
    if (!html) return { links: [], filtered }
    const out = []
    let host = ''
    try {
        host = new URL(baseUrl).hostname.replace(/^www\./, '')
    }
    catch { /* 無法解析就不做同站過濾 */ }
    const s = String(html)
    const close = /<\/a\s*>/gi
    let done = 0 // 前一個連結結束之位置:其內之標籤不另計
    for (const { attrs, end } of tagsOf(s, 'a')) {
        let href = attrs.get('href')
        if (!href || end < done) continue
        close.lastIndex = end
        const m = close.exec(s)
        if (!m) break
        done = close.lastIndex
        // 連結文字會成為轉錄文件的 title(送 AI 的素材),故須解 HTML 實體
        const text = oneline(decodeEntities(s.slice(end, m.index).replace(/<[^>]+>/g, '')), null)
        try {
            href = new URL(href, baseUrl).toString()
        }
        catch {
            filtered.invalid++
            continue
        }
        if (!/^https?:\/\//i.test(href)) {
            filtered.nonHttp++ // mailto:、javascript: 等
            continue
        }
        let h = ''
        try {
            h = new URL(href).hostname.replace(/^www\./, '')
        }
        catch {
            filtered.invalid++
            continue
        }
        if (host && h === host) {
            filtered.sameSite++ // 同站導覽/分頁
            continue
        }
        if (/^(twitter|x|facebook|linkedin|reddit|t)\.(com|co)$/i.test(h)) {
            filtered.share++ // 分享按鈕
            continue
        }
        if (LINK_HOST_DENY.test(h)) {
            filtered.denyHost++ // 學術索引/平台工具
            continue
        }
        if (text.length < MIN_LINK_TEXT) {
            filtered.shortText++ // 樣板連結
            continue
        }
        out.push({ url: href, text: cutAtChar(text, 200) })
    }
    return { links: out, filtered }
}

/**
 * 抓取單篇文章正文(fetchWeb 內部:[站台 adapter 取得] → curl 抓取 → 空殼頁判識 → Readability 解析)
 * maxRetries 2(預設 5):curl 層預設重試預算單篇最壞 255s,逐篇串行時整輪最壞耗時失控(例:每輪 8 篇全文最壞 34 分鐘),
 * 會吃掉整輪之時間上限;壓到 2 次後單篇最壞約 114s;4xx/403 類本就不重試,不受影響。
 *
 * url 非有效字串時不發網路、不拋錯,直接回失敗結果(reason 取 w-fetch-web constants.REASONS 之 invalid-url)。
 *
 * @param {String} url 輸入文章網址字串
 * @param {Object} [options={}] 輸入設定物件，非物件視為{}
 * @param {Integer} [options.timeoutMs=30000] 輸入逾時毫秒數
 * @param {Array} [options.adapters=本套件自帶清單] 輸入站台 adapter 陣列(排於 w-fetch-web 內建清單之前,非整組置換)
 * @throws {Error} options._fetchers(測試接縫)給了而非物件時 reject(不改用真實抓取)
 * @returns {Promise} 回傳 Promise，resolve 回傳 { ok, url, title?, content?, contentLength?, method?, adapterId?, finalUrl?, reason?, message?, httpCode? };
 *   method 為 w-fetch-web 之結果方法名('curl' 或經 adapter 取得時為 'adapter');adapterId 於經 adapter 取得或 adapter 階收攤時非空;
 *   httpCode 自失敗訊息取出(取不到為 0);finalUrl 僅於內容來自轉址後之另一網址時非空
 * @example
 * need test in nodejs.
 *
 * const r = await fetchArticle('not a url')
 * console.log(r.ok, r.reason)
 * // => false invalid-url
 */
export async function fetchArticle(url, options = {}) {

    //check
    if (!isParamObj(options)) {
        options = {}
    }
    if (!isestr(url)) {
        return { ok: false, url, reason: 'invalid-url', message: 'url 需為非空字串' }
    }
    if (options._fetchers !== undefined && options._fetchers !== null && !isParamObj(options._fetchers)) {
        throw new Error('invalid options._fetchers: must be an object') // 替身給錯者不得改用內建(即對外抓取)
    }

    const r = await fetchWeb(url, {
        method: 'curl',
        parse: true,
        useShowLog: false, // w-fetch-web 之靜音選項名須為 useShowLog(寫成 showLog 無效,每篇補全文皆會印階梯訊息)
        timeoutMs: options.timeoutMs || 30_000,
        maxRetries: 2,
        adapters: Array.isArray(options.adapters) ? options.adapters : DEFAULT_SITE_ADAPTERS,
        // 測試接縫(w-fetch-web opt._fetchers:置換 curl 等抓取函數;僅供測試,使測試不發任何網路請求含 DNS)
        ...(isParamObj(options._fetchers) ? { _fetchers: options._fetchers } : {}),
    })
    if (r.status !== 'success') {
        // 失敗結果頂層帶 reason(w-fetch-web finalizeResult);於 adapter 階收攤者另帶 adapterId——分流規則據此判
        //   「adapter 收攤即終態,轉瀏覽器只會再跑同一 adapter」(stores/fetchPolicy)。HTTP 狀態碼只在訊息「HTTP 404」裡,
        //   由 httpCodeOf 取出(分流之 404 終態、403 轉瀏覽器皆據此)
        const a0 = r.attempts?.[0] || {}
        return { ok: false, url, reason: r.reason || a0.reason || a0.type || 'fetch-error', message: r.message, httpCode: httpCodeOf(r), adapterId: r.adapterId || '' }
    }
    // finalUrl:內容實際來源之網址(跟隨轉址後;與 url 相同時 w-fetch-web 不給),供重複文件與軟 404 判定
    return { ok: true, url, title: r.title, content: r.content, contentLength: r.contentLength, method: r.method, adapterId: r.adapterId || '', finalUrl: r.finalUrl || '' }
}

/**
 * 抓取彙整貼文並抽取其外部連結(不解析正文——彙整貼文本身不是知識,連結才是)。
 *
 * url 非有效字串時不發網路、不拋錯,直接回失敗結果(reason 取 w-fetch-web constants.REASONS 之 invalid-url)。
 *
 * @param {String} url 輸入彙整貼文網址字串
 * @param {Object} [options={}] 輸入設定物件，非物件視為{}
 * @param {Integer} [options.timeoutMs=30000] 輸入逾時毫秒數
 * @returns {Promise} 回傳 Promise，resolve 回傳 { ok, url, links?:Array<{url,text}>, filtered?:Object(濾除之連結逐因計數,見 extractLinks), reason?, message? }
 * @example
 * need test in nodejs.
 *
 * const r = await fetchArticleLinks(123)
 * console.log(r.ok, r.reason)
 * // => false invalid-url
 */
export async function fetchArticleLinks(url, options = {}) {

    //check
    if (!isParamObj(options)) {
        options = {}
    }
    if (!isestr(url)) {
        return { ok: false, url, reason: 'invalid-url', message: 'url 需為非空字串' }
    }

    const r = await fetchWebByCurl(url, { timeoutMs: options.timeoutMs || 30_000, maxRetries: 2 })
    if (r.status !== 'success') {
        return { ok: false, url, reason: r.reason || 'fetch-error', message: r.message }
    }
    const x = extractLinks(r.html, url)
    return { ok: true, url, links: x.links, filtered: x.filtered }
}

// ─── Feed 探測(自動擴充來源用)─────────────────────────

/** 探測用快速失敗之單次逾時(毫秒;feed 探測與線索擴充之關鍵詞探測同值,擴充子階段據以估計一條線索之探測最壞耗時) */
export const FEED_PROBE_TIMEOUT_MS = 12_000
/** 探測用快速失敗之重試次數(含初始共 FEED_PROBE_MAX_RETRIES＋1 次) */
export const FEED_PROBE_MAX_RETRIES = 1
/** feed 探測至多試之候選網址數(首頁 link 標籤與常見路徑去重後取前幾個) */
export const FEED_PROBE_MAX_CANDIDATES = 8
const COMMON_FEED_PATHS = ['/feed', '/feed/', '/rss', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml', '/blog/feed']

/**
 * feed 之標題(檔內第一個 title 元素;可帶屬性,CDATA 取其內容,實體已還原,壓成單行)
 *
 * @param {String} xml 輸入 feed 原文
 * @returns {String} 回傳標題(沒有為空字串)
 */
function feedTitleOf(xml) {
    // CDATA 之內容為純文字:去其外層,其內之小於符號改寫為實體,取標題時才不被當成標籤之開頭。逐段往後找而不用正則:大量未終止之
    //   起始記號會使正則自每一個起點各掃到檔尾(耗時隨長度平方增加);未終止者其後原樣
    const open = '<![CDATA['
    const close = ']]>'
    let out = ''
    let from = 0
    for (;;) {
        const a = xml.indexOf(open, from)
        const b = a < 0 ? -1 : xml.indexOf(close, a + open.length)
        if (b < 0) return getHtmlTitleText(out + xml.slice(from))
        out += xml.slice(from, a) + xml.slice(a + open.length, b).replaceAll('<', '&lt;')
        from = b + close.length
    }
}

/**
 * 判斷文字前段是否含 RSS/Atom/RDF 的根標籤特徵,用於確認抓回內容確實是 feed(而非僅「路徑看起來像」)
 *
 * @param {*} text 輸入待判斷文字，null／undefined 視為空字串
 * @returns {Boolean} 回傳是否判定為 feed
 */
function looksLikeFeed(text) {
    const head = String(text || '').slice(0, 2000).toLowerCase()
    return head.includes('<rss') || head.includes('<feed') || head.includes('<rdf:rdf')
}

/**
 * 從一個網站首頁探測可用的 RSS/Atom feed。
 * 先讀 HTML 的 <link rel="alternate">,再試常見路徑;皆須實際抓回並確認是 feed 才回傳
 * ——不可只憑「路徑看起來像 feed」就登錄成來源,否則來源清單會塞滿抓不到東西的死連結。
 * 探測型請求(一次性試抓、失敗就算了)用最小重試預算。
 *
 * siteUrl 非有效字串時不發網路、不拋錯,直接回失敗結果。
 *
 * @param {String} siteUrl 輸入網站首頁網址字串
 * @returns {Promise} 回傳 Promise，resolve 回傳 { ok, feedUrl?, siteTitle?, message? }
 * @example
 * need test in nodejs.
 *
 * const r = await discoverFeed(null)
 * console.log(r.ok, r.message)
 * // => false siteUrl 需為非空字串
 */
export async function discoverFeed(siteUrl) {

    //check
    if (!isestr(siteUrl)) {
        return { ok: false, message: 'siteUrl 需為非空字串' }
    }

    const base = normalizeUrl(siteUrl)
    const r = await fetchWebByCurl(base, { timeoutMs: FEED_PROBE_TIMEOUT_MS, maxRetries: FEED_PROBE_MAX_RETRIES })
    const candidates = []

    if (r.status === 'success') {
        for (const { attrs } of tagsOf(String(r.html || ''), 'link')) {
            if (!/(^|\s)alternate(\s|$)/i.test(attrs.get('rel') || '')) continue
            if (!/^\s*application\/(rss|atom)\+xml/i.test(attrs.get('type') || '')) continue
            const href = attrs.get('href')
            if (href) {
                try {
                    candidates.push(new URL(href, base).toString())
                }
                catch { /* 忽略畸形 href */ }
            }
        }
    }
    for (const p of COMMON_FEED_PATHS) {
        try {
            candidates.push(new URL(p, base).toString())
        }
        catch { /* 忽略 */ }
    }

    for (const c of [...new Set(candidates)].slice(0, FEED_PROBE_MAX_CANDIDATES)) {
        const fr = await fetchWebByCurl(c, { timeoutMs: FEED_PROBE_TIMEOUT_MS, maxRetries: FEED_PROBE_MAX_RETRIES })
        if (fr.status === 'success' && looksLikeFeed(fr.html)) {
            return { ok: true, feedUrl: c, siteTitle: feedTitleOf(fr.html) }
        }
    }
    return { ok: false, message: r.status === 'success' ? '未找到可用 feed' : `首頁抓取失敗:${r.message}` }
}

export default { fetchArticle, fetchArticleLinks, discoverFeed }
