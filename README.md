# w-knowledge-capture
A general-purpose pipeline for capturing knowledge: source polling, full-text fetching, clue expansion and domain discovery.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-knowledge-capture.svg?style=flat)](https://npmjs.org/package/w-knowledge-capture) 
[![license](https://img.shields.io/npm/l/w-knowledge-capture.svg?style=flat)](https://npmjs.org/package/w-knowledge-capture) 
[![npm download](https://img.shields.io/npm/dt/w-knowledge-capture.svg)](https://npmjs.org/package/w-knowledge-capture) 
[![npm download](https://img.shields.io/npm/dm/w-knowledge-capture.svg)](https://npmjs.org/package/w-knowledge-capture) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-knowledge-capture.svg)](https://www.jsdelivr.com/package/npm/w-knowledge-capture)

## 定位
通用知識抓取之管線:來源輪抓、全文補抓、線索擴充與領域發現

## 何時用 / 不適用
- 適用:要以排程持續從 RSS 與論文目錄(OpenAlex／arXiv)收文章並抓各篇網頁全文,把通過檢查之素材交給下游(全文抓不到時退用 feed 內文;論文目錄只取摘要)。
- 適用:下游或使用端寫入線索後,要自動探索新來源,並由 AI 判斷是否有新領域。
- 適用:作為知識庫流程之第一段,下游自 `docs` 讀 `status:'raw'` 之文件接手處理。
- 不適用:只要抓單一網頁並解析標題與內文(請用 w-fetch-web);只要通用之抓取、去重與分階段處理框架(請用 w-data-pipeline)。
- 不適用:把抓到之文章加工成知識內容(屬下游之工作,本套件只負責取得與把關)。
- 不適用:抽取 PDF 之正文(本套件不抽)。

## API 一覽
<!-- wpt:api:start files=WKnowledgeCapture.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| createKnowledgeCapture | [cfg], cfg.workDir, [cfg.name], [cfg.dirs], [cfg.timeZone], [cfg.clock], [cfg.lang], [cfg.data], [cfg.prompts], [cfg.conceptFold], [cfg.ai], [cfg.capture], [cfg.scheduleLimitMin], [cfg.deadlineMs], [cfg.lockStaleMs], [cfg.lock], [cfg.envFile], [cfg.aiWorkspace], [cfg.aiAdapter], [cfg.aiOptions], [cfg.stages], [cfg.stageOpts], [cfg.fetchers], [cfg.siteAdapters], [cfg.dedup], [cfg.lmdb], [cfg.notes], [cfg.logFactory], [cfg.afterRun], [cfg.netGuard] | 總組裝:通用知識抓取(安裝即用,僅 workDir 必填;擴充入口見檔頭) |
| stageFields | opt, defaults, defaults.name | 階段契約欄位之透傳(name／onError 給預設;when／enabled／timeoutMs／always 只在給了時原樣透傳):子階段與物件之工廠皆以此組回傳物件, |
| subOpt | flat, [sub], label | 物件之平鋪 opts 與某子階段之 opts 合併(下游套件之物件共用;本套件之物件無平鋪 opts):子階段優先,但 tap 以 mergeTaps 合併—— |
| runSubStages | stages, ctx, [runOpt] | 子階段序列執行:逐段隔離(失敗記報告續跑;onError:'abort' 才外拋) |
| aggStats | reports | 彙總各子階段之統一核心統計 |
| genericSummary | reports | 通用摘要(自組 stages 時用;預設 stages 有固定格式摘要);因中止而未開工者不計入完成段數 |
| failedNames | reports | 失敗的子階段名(摘要不得掩蓋失敗) |
| summaryOf | reports, fixedFormat | 組摘要:全數成功才用固定格式摘要;有子階段失敗、或因中止而未開工時一律改走通用摘要並列出其名。 |
| objectReport | reports, summary | 物件 report(檔頭之形狀) |
| captureSummaryOf | reports | 抓取之固定格式摘要(預設子階段全數成功時):格式為對外契約——外部巡檢之正則退路依此解析逐輪統計, |
| createCaptureObject | [opt], [opt.stages], [opt.hygiene], [opt.seedSync], [opt.listFetch], [opt.detailFetch], [opt.docMaintain], [opt.expand], [opt.areas], [opt.name], [opt.onError] | 抓取物件:hygiene → seedSync → listFetch → detailFetch → docMaintain → expand → areas。 |
| resolveCaptureData | d | 抓取所讀之資料(cfg.data 之 seedSources、gridTopics、vocab)之檢核與正規化;cfg.data 之鍵集由呼叫端檢核(各總組裝之 cfg.data 可另有其鍵) |
| conceptFoldsOf | conceptFold, [locale] | 文字折疊之決定(cfg.conceptFold):false 停用、函數自訂(分群與線索鍵同用)、true 內建繁簡折疊;未給時依語言設定——中文(locale.han)用內建繁簡折疊, |
| applyConceptFold | conceptFold, vocab, [locale] | 文字折疊之套用(各工作之執行期件同一份):依 cfg.conceptFold 與語言設定決定折疊(conceptFoldsOf),並以詞彙表之概念改名／別名設定模組級之折疊單例 |
| captureIdentityOf | [dedup] | 文件之去重身分(cfg.dedup;未給用 DEFAULT_DEDUP):抓取入庫與管線外登記文件(下游之人工匯入等,externalDocOf)須用同一身分, |
| captureNetGuardOf | netGuardCfg, capture | 本機網路判斷器之決定(cfg.netGuard 整組置換——測試替身走這裡;null＝不判斷;未給依 settings.capture.network 建立): |
| createCaptureRuntime | cfg, settings, [opt], [opt.vocab], [opt.buildAreaPrompt], [opt.envFile] | 組裝抓取執行期件(檔頭):建構期即驗資料、編譯樣式與健全閘、設定抓取之文字折疊、建抓取器與網路判斷——設定錯誤要在啟動期爆 |
| seatProblem | spec | 席位規格之形狀問題(合格回空字串):鍵限 SEAT_KEYS、use 為非空字串、fallback 為字串陣列、數值鍵為正數(毫秒;至多 2147483647——逾此之計時器無法設定) |
| showSettingValue | v | 設定值之顯示字串(錯誤與警告訊息用;設定合併、執行期生效值與各套件之設定訊息同一份——下游之設定訊息經本函數產生) |
| cloneSettingsDefault | v | 預設值之複本(陣列與一般物件遞迴複製;函數、RegExp 原樣):各實例拿到之設定互不共用預設常數之參照, |
| mergeSettingsGroup | where, given, schema, dflt, [opt], [opt.types] | 驗一組設定並與預設合併(本套件各段與下游套件之設定段共用此一份規則):組給了但非物件 → 拋;不認得之鍵 → 拋; |
| resolveCaptureSettings | [capture] | 抓取設定之驗證與合併(本套件總組裝與下游總組裝之 settings.capture 共用此一份) |
| seatLabelsFrom | rows | 席位表之顯示名(設定路徑 → 名稱;各工作之席位表同一份寫法——席位檢核工具與報表用) |
| seatsFrom | rows, section | 席位表之已設席位(設定路徑 → 席位;未設者——null＝沿用該工作之主席位或未啟用之空席,undefined＝該段未給——不列;各工作之 *SeatsOf 同一份寫法) |
| captureSeatsOf | settings | 抓取之 AI 席位(設定路徑 → 席位;只列已設者):啟動期席位檢核、主力供應商計算與席位檢核工具取用,呼叫端不另寫席位路徑 |
| captureAiNoteOf | capture | 抓取之 AI 用量說明(報表與外部巡檢之待辦表用;唯一一份):抓取只有領域發現呼叫 AI,頻率取 capture.discover.everyHours(0＝停用自動發現) |
| resolveSettings | [cfg], [cfg.ai], [cfg.capture] | 各段逐組覆寫(ai／capture),每組依 schema 驗鍵集、型別與值域(檔頭) |
| callJsonShapeOf | r, [rejects] | 工作流入口之單棒結果(getWkf().callAi 之回傳;或呼叫端之單棒包裝未送出／截止之形狀)→ callJson 結果之形狀——嘗試數與失敗摘要與 callJson |
| createAiAdapter | opt, opt.ai, opt.workspace, [opt.envFile], [opt.env], [opt.providerPick], [opt.exes], [opt.persistStore], [opt.usageCounter], [opt.clock], [opt.isNetDown], [opt.acceptTruncated], [opt.preview], [opt.capability], [opt.workflow], [opt.onPool], [opt.onHealth], [opt.onOversize], [opt.catalogue] | 建立 AI 調度層(見檔頭):所有狀態收在閉包內(或注入之持久層),同進程可開多個互不相踩之實例 |
| defaultOpencodeLog |  | opencode 日誌之預設位置(opencode 於 Windows／Linux／macOS 皆寫在家目錄之 .local/share/opencode/log) |
| resetStartMs | nowMs, [resetUtcHour] | 本日額度週期之起點:最近一次(含當下)之 UTC resetUtcHour 時整(與主機時區無關) |
| parseQuotaLines | text | 自日誌文字取出「當日額度用盡」之行:{ ts, key },key＝`providerID/modelID`(＝供應商條目之 model 欄) |
| createPoolQuota | [opt], [opt.file], [opt.resetUtcHour], [opt.maxBytes], [opt.refreshMs] | 建立免費池額度偵測器(讀 opencode 日誌之增量;判定見檔頭) |
| createProviderHealth | [opt], [opt.store], [opt.threshold], [opt.windowMs], [opt.onCool], [opt.now] | 建立供應商健康層(只觀察;見檔頭) |
| maxPromptCharsOf | entry, [overrides], [opt], [opt.inherent] | 取得單一供應商條目之 prompt 長度上限 |
| fitChain | providers, promptLen, [overrides], [opt] | 依 prompt 實際長度把鏈切成「放得下」與「放不下」,剔除後鏈序不變 |
| jsonFragmentsOf | text | 回覆中之完整 JSON 片段(頂層;依出現之序;見檔頭【片段之找法】)與截斷之尾段之起點 |
| pickJsonReply | text, check, [opt], [opt.acceptTruncated] | 取回覆中「最後一段合格」之 JSON(見檔頭):由後往前,第一段 check(d) === true 者;截斷放行時,截斷之尾段之搶救結果為最後一段 |
| pickKeyedJson | text, keys, [accept], [opt], [opt.looseParse] | 取回覆中「含指定鍵」之物件之最後一個合格者(見檔頭【含鍵物件】【兩種片段來源為何不同】):由後往前取第一個 accept(物件) === true 者; |
| aiChainStepMsOf | firstMs, [seat] | 鏈內續派門檻:一次呼叫之遞補鏈內(主席失敗後之嘗試之間)是否續派之判停值——min(進門門檻, 席位 minAttemptMs(正數)否則 60 秒); |
| reservedAiCallOf | call, gate, opt, opt.firstMs, [opt.seat], [opt.onSend] | 扣保留之 AI 呼叫之包裝(檔頭):進門判定、鏈內續派判停、預算取小;不得為 async |
| stageHygiene | [opt], [opt.enabled], [opt.listProcesses], [opt.killTree], [opt.targets] | 孤兒瀏覽器回收子階段 |
| mwSyncSeeds | [opt], [opt.seeds] | mw 錨點 capture.seedSync.syncSeeds:種子同步:cfg.data 之靜態種子＋主題網格展開 → 補入/宣告欄位同步 |
| mwCullSources | [opt], [opt.cullMinJudged] | mw 錨點 capture.seedSync.cullSources:零產出淘汰:統計直接從文件算(計數器有競態),樣本足量且產出掛零者停用; |
| stageSeedSync | [opt] | 種子同步子階段工廠:單一 maintenance 訊息依序流過 syncSeeds → cullSources 兩環(可 tap／chain 掛載) |
| mwFetchList |  | mw 錨點 capture.listFetch.fetchList:執行抓取(含 fetcher 自宣告之 timeout/重試);失敗記 _outcome 不短路——計帳環仍要走 |
| mwNormalizeItems | [opt], [opt.itemsPerSource] | mw 錨點 capture.listFetch.normalizeItems:契約檢查(抓取未失敗——msg.data._outcome 未設——時執行;抓取器回 undefined 亦進此環而判為不合契約)。 |
| mwFilterItems | [opt], [opt.filter] | mw 錨點 capture.listFetch.filterItems:業務過濾接縫(僅 msg.data._items 為陣列時執行,預設放行)。 |
| mwAdmitPersist | [opt], [opt.toRecord], [opt.onAdmitted] | mw 錨點 capture.listFetch.admitPersist:去重占位＋入庫(seen.admit＝insertNew,僅 msg.data._items 為陣列時執行)。 |
| mwAccountSource | [opt], [opt.sourcePolicy] | mw 錨點 capture.listFetch.accountSource:來源計帳:成敗/連敗停用/空回計數/逐來源 extraPatch(grid cursor 前進走這裡) |
| stageListFetch | [opt], [opt.reserveMs] | 來源輪抓子階段工廠:逐來源一條 msg 依序流過 fetchList → normalizeItems → filterItems → admitPersist → accountSource 五環(可 tap／chain 掛載) |
| feedUsableOf | doc, standards | feed 內文可否作退路:長度 ≥ minFallbackChars 且過同一健全閘(門檻＝minFallbackChars;長度條件以 feed 原長判)。 |
| mwTitleSkip | [opt], [opt.patterns] | mw 錨點 capture.detailFetch.titleSkip:標題預篩:確定不含知識的例行貼文(彙整/公告)標記 _titleSkip,改走連結轉錄 |
| mwRouteFetcher |  | mw 錨點 capture.detailFetch.routeFetcher(first 錨點):第一個回非空 id 者勝出;都不回則用 doc.fetcher 指名(如 'browser'), |
| mwFetchDetail | [opt], [opt.timeoutMsOf] | mw 錨點 capture.detailFetch.fetchDetail:內文抓取:依路由解析 detail 抓取器,attemptFetch＋內容契約;失敗記 _fetched.ok=false |
| mwContentGate |  | mw 錨點 capture.detailFetch.contentGate:正文健全閘(stores/contentGate;含軟 404):抓取「成功」但不可用者改判失敗(reason＝類別),交分流。 |
| mwBrowserRetry | [opt], [opt.runCli] | mw 錨點 capture.detailFetch.browserRetry:分流(stores/fetchPolicy)與瀏覽器升級;可短路(延後) |
| mwTranscodeLinks | [opt], [opt.toLinkedRecord], [opt.linksPerDoc] | mw 錨點 capture.detailFetch.transcodeLinks:彙整貼文轉錄:連結是這篇的全部價值;無連結可轉錄則直接略過(送 AI 只會白燒額度)。 |
| mwFeedFallback |  | mw 錨點 capture.detailFetch.feedFallback:feed 退路:全文抓不到但來源自帶素材夠長(feed 內嵌內文/論文摘要)。 |
| mwPersistOutcome |  | mw 錨點 capture.detailFetch.persistOutcome:落庫:成功→raw(素材就緒;轉址至既有文件者→skip 重複);失敗→依分流: |
| stageDetailFetch | [opt], [opt.reserveMs] | 逐篇補全文子階段工廠:逐 doc 一條 msg 依序流過 titleSkip → routeFetcher → fetchDetail → contentGate → browserRetry → transcodeLinks → feedFallback → persistOutcome 八環(可 tap／chain 掛載) |
| mwRecheckHealth | [opt], [opt.healthRecheckPerRun], [opt.reserveMs] | mw 錨點 capture.docMaintain.recheckHealth:健全閘存量重判(檢定標準 CS1a;見檔頭) |
| mwFillParaKeys | [opt], [opt.paraKeysPerRun], [opt.reserveMs] | mw 錨點 capture.docMaintain.fillParaKeys:段落雜湊補算(檢定標準 CS10 存量;見檔頭) |
| mwSlim | [opt], [opt.terminalStatuses] | mw 錨點 capture.docMaintain.slim:終態瘦身:清掉不再會被讀到的原文素材(select 成本隨位元組線性成長) |
| stageDocMaintain | [opt], [opt.reserveMs] | 文件維護子階段工廠:單一 maintenance 訊息依序流過 recheckHealth → fillParaKeys → slim 三環(可 tap／chain 掛載) |
| probeSiteFeed | clue, ctx | 內建候選①:site 線索 → 實際探測 RSS/Atom feed,抓得到才登錄 |
| probeSearchEndpoints | clue, ctx, [opt], [opt.arxivCategories], [opt.ingest] | 內建候選②:keyword/topic → Bing News＋arXiv 一次性探測(文件入庫;≥3 筆才登錄來源)。 |
| mwProbe | [opt] | 錨點:probe(first 錨點:第一個能處理該線索型別的探測器勝出;安裝方 tap add 追加探測器) |
| mwSettleClue | [opt], [opt.maxTries] | 錨點:settleClue(消化結果落帳:tries/failed 狀態機;逐線索統計) |
| stageExpand | [opt], [opt.chain], [opt.tap], [opt.perRun], [opt.maxPending], [opt.maxTries], [opt.ingest], [opt.reserveMs] | 擴充子階段:自我擴充(待探索線索 → 新來源/新文件)。hook 錨點:capture.expand.{probe(first), settleClue} |
| writeAreasProjection | stores, dirs, [opt], [opt.nowIso] | 寫領域清單之投影 &lt;dirs.knowledge>/areas.md(唯一寫法:領域子階段每輪末與領域維運工具〔暫停／恢復後重繪〕共用;投影可由資料庫重建) |
| validateAreaQuery | query, ctx, [opt], [opt.fetchWebByCurl], [opt.openAlexAuth] | 以 OpenAlex 驗證候選查詢:計數(同 field 白名單)、首頁有摘要者、首頁已在庫比例(冗餘) |
| stageAreas | [opt], [opt.domain], [opt.callAI], [opt.fetchWebByCurl], [opt.validate], [opt.now], [opt.reserveMs] | 領域子階段:品質回饋 → (到期時)自動發現 → 來源同步 → 投影 |
| judgeFromDocs | docs, [cfg], [cfg.yieldStatus], [cfg.skipStatus], [cfg.since] | 由文件集統計各來源的「已判定/有產出」數(供零產出淘汰)。 |
| sanitizeAreaQuery | q | 淨化學術查詢字串:去引號／括號／布林運算子／特殊字元,壓空白;須為英文(ASCII 字母、數字、連字號)、詞數與字元數合 AREA_CONTRACT 才合格 |
| createAreaDomain | [opt], [opt.vocab], [opt.locale], [opt.buildPrompt] | 建立領域發現之領域物件(內建預設；提示詞可覆寫) |
| ensureSeedSources | sources, seeds, [declaredFields] | 把種子來源補進集合（已存在者不動統計），並同步宣告欄位。 |
| isLowYield | src, [opt], [opt.lowYieldRate], [opt.minJudged] | 低產出判定：樣本足量（judged ≥ minJudged）且產出率低於 lowYieldRate；統計缺席者不判 |
| pickDueSources | sources, [opt], [opt.limit], [opt.minIntervalMs], [opt.lowYieldRate], [opt.minJudged], [opt.filter] | 挑出本輪要抓的來源：先 tier，同層級內低產出者排末，再 lastFetchAt（最舊優先）；且需超過最短重抓間隔。 |
| recordSourceOutcome | sources, src, outcome, [cfg], [cfg.nowIso], [cfg.maxConsecFails], [cfg.maxConsecEmpty], [cfg.isAutoSource], [cfg.extraPatch] | 記錄單一來源本輪成敗並套用停用規則。 |
| sourceStopReasonOf | src, [cfg] | 來源依已記計數是否已達停用條件(CS5 之單一判定:recordSourceOutcome 之停用與符合度掃描同用): |
| sourceRecordProblems | src | 來源記錄之執行期欄位形狀問題(CS5 存量掃描:本套件寫入之欄位給了即須合形狀;未給者不判——手動停用可無原因,舊記錄可缺時刻): |
| recordSourceChainFail | sources, src, [cfg], [cfg.nowIso], [cfg.error] | 逐來源鏈異常之落帳(程式／環境問題,與抓取失敗分帳):記 chainFails 與 lastError、更新 lastFetchAt(排到最舊優先之隊尾, |
| cullZeroYieldSources | sources, judgeOf, [cfg], [cfg.minJudged], [cfg.nowIso], [cfg.log] | 零產出來源淘汰＋產出統計落帳：已判定樣本夠多且產出掛零者停用；每來源之 judged／yielded 有變即寫回 |
| reprobeDue | sinceIso, tries, nowMs, reprobeDays | 冷卻是否已滿(來源停用與自動領域暫停之重探共用同一判定):起點 + reprobeDays × min(2^重探次數, REPROBE_MAX_BACKOFF) 天 ≤ 現在 |
| freshWindowPatch | [nowIso] | 新觀察窗之欄位(重探、手動恢復共用):連敗、連空、產出統計與新件率自本刻起算 |
| reprobeSources | sources, [cfg], [cfg.nowIso], [cfg.reprobeDays], [cfg.reprobePerRun], [cfg.log] | 冷卻重探(CS5):被品質政策停用(enabled false)之來源,冷卻期滿即重新啟用並開新觀察窗—— |
| areaIdOf | query | 領域 id(＝其 grid 來源 id) |
| gridSourceOf | area, [opt], [opt.nowIso] | 領域 → grid 來源記錄(與 endpoints.expandSeeds 之 grid 段同形) |
| syncSeedAreas | areas, gridTopics, [opt], [opt.nowIso] | 種子領域同步:data.gridTopics → 領域(冪等);種子檔不再列者退役(可逆);不覆寫 manual 狀態 |
| syncAreaSources | sources, areas, [opt], [opt.nowIso], [opt.ensure] | 依領域狀態同步 grid 來源:active 者補入來源(既有者只同步宣告欄位,見 sourcePolicy.ensureSeedSources)、 |
| coveringArea | label, areas | 候選是否已被既有領域涵蓋(第一道:正規化後之互含;語意判定另由 AI 與重疊率擔任) |
| pickAreaCandidates | input, [cfg] | 挑領域候選:筆記主概念(窗內支持數與成長,扣除既有領域 grid 文件之貢獻)＋線索(相異文件數);排除已涵蓋與冷卻中之已拒者 |
| areaQualityCfgOf | settings | 領域品質門檻(自設定取;領域子階段之暫停與巡檢之種子列示同一組,不各自手寫) |
| areaQualityIssue | src, cfg | 領域之品質判定(單一規則;自動領域據以暫停、種子領域據以巡檢列示):低產出(沿用來源政策之 capture.sources.lowYieldRate／cullMinJudged)或 |
| reviewAutoAreas | areas, sourcesById, cfg | 自動領域之品質回饋:areaQualityIssue 不合格 → 暫停 |
| watchSeedAreas | areas, sourcesById, cfg | 種子領域之產出監測(巡檢列示、不暫停——種子由使用者維護,只受來源層之零產出停用): |
| reprobeAutoAreas | areas, [cfg] | 被品質回饋暫停之自動領域(origin auto、status paused、statusBy auto)之冷卻重探(CS5 之對稱:來源停用有重探,領域暫停亦然)—— |
| reopenArea | stores, area, nowIso | 重探之落帳(領域轉 active、開新觀察窗;其來源開新窗並重新啟用——試抓,新窗內仍低產出／冗餘即再暫停,冷卻倍增) |
| activeAreaCount | areas, sourcesById | 啟用中領域數(來源已被品質政策停用者不計:那條查詢實際上已不抓) |
| areaCountsOf | areas, sourcesById, [opt] | 領域清單之狀態統計(外部巡檢與維運同用;規則之單一來源——巡檢不另寫一份):啟用中依來歷(種子／自動)、暫停／退役／已拒、 |
| renderAreasMd | areas, sourcesById, [opt], [opt.title], [opt.nowIso] | 領域清單之 md 投影(可由資料庫重建;人讀用) |
| setAreaStatus | stores, idOrLabel, status, [opt], [opt.reason], [opt.nowIso] | 維運:手動設定領域狀態(暫停／恢復);statusBy 記 manual(種子同步不再覆寫,直到手動解除) |
| isSoft404 | url, finalUrl | 轉址後之軟 404:內容來自同站之首頁(原網址有路徑,轉址後路徑為 / 或空且無查詢字串)。 |
| toPatterns | list, name | 樣式設定正規化:接受 RegExp 或 { p, f }(JSON 可寫);其餘形狀拋錯(錯誤樣式會靜默放行或誤殺) |
| mojibakeOf | text | 亂碼度量:U+FFFD(取代字元)與 UTF-8 被當 Latin-1 解碼之典型序列,回傳每千字數與總數 |
| isMojibakeText | text, [opt] | 是否為亂碼正文(U+FFFD／Latin-1 誤解碼序列:個數與每千字皆達門檻) |
| formatNoiseOf | text, [opt] | 格式雜訊判準(格式未處理乾淨之素材:如把 xml 回傳導致超長文之類): |
| dedupeText | text, [opt] | 無損去重:移除完全相同之段落／行／句(≥ minLen 字,留首次出現),其餘一字不動。 |
| createContentGate | [opt], [opt.detectors], [opt.minTextChars], [opt.mojibakePerK], [opt.mojibakeMin], [opt.placeholderMaxChars], [opt.paywallMaxChars], [opt.consentLeadChars], [opt.consentMinHits], [opt.placeholderPatterns], [opt.paywallPatterns], [opt.maxSaneChars], [opt.formatNoise] | 建立健全閘(設定於建構期正規化,每篇呼叫 assess) |
| gateVersionOf | [standards] | 健全閘之版本(檔頭【閘之版本】):程式版號＋閘之有效參數簽章(正文閘與 feed 退路閘〔門檻 minFallbackChars〕兩者)。 |
| gridAbstractCheck | text, [opt] | grid 摘要之判準(CS1d;defaultFetchers.readGrid 入庫前與存量重判同一函數):過短(&lt; 250 字)→ too-short;亂碼(與閘同門檻)→ mojibake |
| createHealthGates | [standards] | 建立重判用之閘(每輪一次):正文閘、feed 退路閘(門檻 minFallbackChars)與現版版本 |
| planHealthRecheck | doc, gates, [opt] | 一篇 raw 存量之重判與處置(純函數;寫入由呼叫端執行) |
| planDeadRecheck | doc, evidence, gates, [opt] | 內容類 dead 之依版重判(檢定標準 CS1a 之對稱:判準改版後之存量重判):閘判之終態(付費牆、頁面自述找不到、 |
| isContentAnchor | d | 文件可否充當同一內容之錨:已取得過內容者(raw／noted／skip〔非重複〕／aggregated／summarize-failed 等);new、dead、重複 skip 不可 |
| paraKeysOf | text | 段落雜湊:以空行或換行切段 → NFKC、去空白(含零寬字元)、小寫 → ≥ PARA_MIN_CHARS 字者取 sha1 前 12 碼(去重、保序、至多 PARA_KEYS_MAX 個) |
| sharedParas | keys, other | 段落重疊之判定:新文件之段落雜湊與某一份既有文件共享 ≥ PARA_SHARED_MIN 且 ≥ 段數 × PARA_SHARED_RATIO |
| contentIndexOf | docs | 取得(或建立)某 docs 集合之同一內容索引 |
| contentIndexIfBuilt | docs | 某 docs 集合之索引若本行程已建則回傳(不觸發建立——維護環節更新段落鍵或狀態時同步之;未建者下次建立時即讀到最新記錄) |
| buildIndex | rows | 自文件陣列建索引(純函數;contentIndexOf 之本體,符合度掃描亦用) |
| matchSameContent | idx, d | CS10 同一內容之判定(各入口共用之單一實作):先比網址正準代稱(urls 依序),未命中且給了正文 → 算段落雜湊並比段落重疊 |
| sameContentPatch | hit, nowIso | CS10 同一內容 → skip 之欄位(各入口同一處置:記錄留作去重憑證、skipKind duplicate〔來源產出統計不計〕、不進 AI) |
| httpCodeOf | r | 由 w-fetch-web 之結果取 HTTP 狀態碼:其對外失敗結果與 attempts 紀錄皆不帶數字欄,只有訊息「HTTP 404」(finalizeResult summarizeFail) |
| isPdfUrl | url | 是否為 PDF 網址:路徑以 .pdf 結尾,或 arXiv 之 /pdf/&lt;id>(無副檔名)。只依網址判——curl 不回 Content-Type(w-fetch-web fetchWebByCurl) |
| ladderFor | cls, [opt], [opt.camofoxEnabled], [opt.crossRound] | 某類別之瀏覽器階梯(階名陣列) |
| browserQueueOn | capture | 瀏覽器佇列是否被消化(capture.browser.perRun > 0)。停用時不得把文件放進瀏覽器佇列(永遠不會被消化);補全文段亦把指名瀏覽器之件 |
| captureCapacityOf | capture, [o], [o.stageOpts] | 抓取之每輪產能與 raw 進料上界(由抓取設定推導之唯一來源;下游之容量自洽檢核與巡檢待辦表取用,不另推導): |
| browserQueueFields | doc, cls, nowIso | 進(或留在)瀏覽器佇列之路由欄位(唯一寫法;檔頭):fetcher 'browser'(佇列成員之判準)、lastClass(下輪階梯之類別)、 |
| refetchSkipOf | doc | 重抓時應排除之方法(依取得方式;null＝此來源不換法重抓):網頁正文(curl)→ 不用 curl、不前置 curl;瀏覽器 playwright／camofox／curl 所得 → |
| refetchRequestOf | doc, [o] | 下游(如摘要)回報「素材壞了」之退回重抓——抓取端之欄位(唯一寫法):回待抓(status new)、進瀏覽器佇列(類別 render)、 |
| classifyFetch | f | 分流:一次全文抓取(或瀏覽器階梯)之結果 → 處置 |
| isEnvFailure | s | 某階之失敗是否為本機環境問題(該方法本輪斷路,文件不計 tries) |
| mayBeNetFailure | f | 失敗是否「可能出自本機網路」:沒有收到目標之 HTTP 回應(無狀態碼、407,或轉址後下一跳失敗之 3xx)、也不是內容判定或決定性分流——落帳計次前須先確認本機網路 |
| normalizeFeedItems | rawItems, o, o.ctx, [o.source], [o.fetcherId], [o.itemsPerSource] | 步驟①契約檢查:原始項目 → 正規化項目(欄位對應、批內去重、每來源上限截斷);非法項目進 invalid 留痕。 |
| filterFeedItems | items, o, o.ctx, [o.source], [o.filter] | 步驟②業務過濾(預設放行):黑名單/日期窗這類「否決」政策——必須在占位入庫之前。 |
| admitFeedItems | items, o, o.ctx, [o.source], [o.fetcher], [o.toRecord] | 步驟③去重占位＋入庫(seen.admit＝insertNew):沒抓過才放行,越下游每步越貴。 |
| markSameContent | ctx, recs | 新入庫之記錄若與既有文件為同一內容 → 改 skip(duplicate);其餘加入索引(同輪後到者亦可比對)。 |
| ingestFeedItems | rawItems, o, o.ctx, [o.source], [o.fetcherId], [o.fetcher], [o.itemsPerSource], [o.filter], [o.toRecord] | 三步一次走完(探測入庫用;輪抓走三環 mw 以保留掛載點)。 |
| deinvertAbstract | inv | OpenAlex 摘要 inverted index 還原為文字(grid 入庫與原文回溯 ops/refetchSources 共用) |
| createDefaultFetchers | [opt], [opt.articleTimeoutMs], [opt.openAlexMailto], [opt.openAlexAuth], [opt.openAlexFields], [opt.arxivCategories], [opt.siteAdapters], [opt.fetchWebByCurl], [opt.openAlexBase], [opt.arxivApiBase] | 建立內建五支抓取器(w-data-pipeline defineFetcher 規格) |
| mergeFetchers | defaults, [injected] | 合併內建抓取器與安裝方注入者:同 id 置換內建,新 id 追加(置換語意讓安裝方可整支換掉 rss 抓法) |
| openAlexQuotaStopText | unprocessed | 429 連續停止之說明文字(原文回溯之日誌與結果共用) |
| openAlexApiKeyOf | cap, envFile | 讀取 OpenAlex API 金鑰:變數名取自 capture.services.openAlex.apiKeyEnv,值取自金鑰檔(不污染 process.env;不讀 process.env——與 AI 金鑰同一來源) |
| createOpenAlexAuth | keys, [opt], [opt.retryWaitMs], [opt.envName] | 建立 OpenAlex 金鑰載體:金鑰值只存於閉包,物件本身經 JSON.stringify／util.inspect／展開／字串化皆不含任一把金鑰值 |
| openAlexAuthOf | auth | 取用金鑰載體:形狀合格(createOpenAlexAuth 之產物，含換把方法)者原樣回傳,否則回不帶金鑰之載體 |
| OpenAlexQuotaError |  | 429 之錯誤(原文回溯之網路層拋出;帶 quota:true 供呼叫端辨識,自訂網路層亦可拋帶 quota:true 之錯誤參與連續計數) |
| isOpenAlexQuota | x | 是否為 429(請求結果或錯誤上的 quota 標記) |
| openAlexGet | fetchByCurl, url, [o], [o.auth], [o.timeoutMs], [o.maxRetries], [o.retryWaitMs], [o.log] | OpenAlex GET 請求(本套件連 OpenAlex 之唯一出口) |
| mergeSiteAdapters | [defaults], [injected] | 合併本套件自帶與安裝方注入之站台 adapter。 |
| extractLinks | html, baseUrl | 從 HTML 取出對外連結(彙整轉錄用)。 |
| fetchArticle | url, [options], [options.timeoutMs], [options.adapters] | 抓取單篇文章正文(fetchWeb 內部:[站台 adapter 取得] → curl 抓取 → 空殼頁判識 → Readability 解析) |
| fetchArticleLinks | url, [options], [options.timeoutMs] | 抓取彙整貼文並抽取其外部連結(不解析正文——彙整貼文本身不是知識,連結才是)。 |
| discoverFeed | siteUrl | 從一個網站首頁探測可用的 RSS/Atom feed。 |
| gridSourceUrl | query | 主題網格的穩定識別 URL(僅作為來源 id 的錨,實際請求 URL 由 query+cursor 組出) |
| bingNewsSearchUrl | keyword, [base] | Bing News RSS 關鍵字查詢(新聞面) |
| arxivSearchUrl | keyword, [opt], [opt.categories], [opt.base] | 組 arXiv API 關鍵字查詢網址(依提交日新到舊,最多 15 筆) |
| checkGridTopics | gridTopics | 網格主題之逐項形狀檢核(建構期、種子展開、種子領域同步共用之單一判準):每項須為 [非空標籤字串, 非空查詢字串]。 |
| checkSeedSources | seedSources | 靜態種子來源之逐項形狀檢核(建構期與種子展開共用之單一判準):每項須為含非空 kind、且 url 或 name 至少一為非空字串之物件。 |
| expandSeeds | [data], [data.seedSources], [data.gridTopics], [opt], [opt.nowIso] | 種子展開:靜態種子清單＋主題網格 → 帶執行期欄位的來源記錄(id 由 kind\|url 決定,是來源去重鍵)。 |
| runBrowserLadder | url, steps, opt, opt.fetchWeb, opt.gate, [opt.skip], [opt.stepOpts] | 依序跑瀏覽器階梯(任一階取得過健全閘之正文即停;HTTP 決定性失敗或付費牆即停;環境失敗只斷該方法並續走下一階) |
| stepOptsOf | cap | 由 settings.capture 組各階選項 |
| ladderTimeoutMs | steps, cap | 階梯之最壞耗時(子行程硬逾時之依據) |
| runBrowserCli | url, steps, opt, opt.capture, opt.tmpDir, [opt.tag], [opt.skip], [opt.adapterSpecs], [opt.runCli] | 以子行程執行瀏覽器階梯(設定檔與結果檔每次呼叫一個檔名,讀回即刪;檔頭) |
| createBrowserRound | cap, [opt], [opt.remainingMs], [opt.now] | 一輪之瀏覽器狀態(配額、軟性時間上限、方法斷路、統計) |
| createBrowserFetcher | [opt], [opt.runCli] | detail 抓取器 'browser'(只供指名:doc.fetcher='browser';跨輪件,階梯前置 curl) |
| titleTokens | title | 標題之比對詞:拉丁詞(≥4 字母、去虛詞)與中日韓二字組 |
| checkTitleBody | title, text | CS2:記錄標題與正文是否確定不符(錯頁) |
| contentKeysOfUrl | url | 網址之同一內容代稱(CS10):站點正準編號與轉載 slug |
| duplicateGroups | docs | CS10:找出同一內容之文件群(只看傳入之文件;每群 ≥2 份) |
| createStandardsTally | standards, [o], [o.module], [o.only], [o.holds], [o.maxIds], [o.waivedKeyOf], [o.detailOf] | 符合度掃描之累計器(四工作同一份;檔頭):registry 之列中 scan 為真者(only 之範圍內)各一桶 { id, title, kind, v, module, object, total, |
| auditCaptureStandards | deps, [opt], [opt.material], [opt.only], [opt.maxIds], [opt.clueTypes] | 抓取檢定標準之符合度掃描(唯讀) |
| standardsScanOf | rep, [o], [o.object] | 掃描結果 → 總覽之形狀(四工作同一份;與他工作之掃描合併、入計數摘要之前):標準列原樣(給了 o.object 者對象改為之);AI 列之計數欄 |
| standardsCountsOf | scan, [o] | 符合度掃描之計數摘要(四工作同一份;管線每輪掃描後入執行摘要 run.json 之 standards,巡檢讀之;不含逐件 id——明細以掃描本身取得): |
| planCs10Fix | stores, [opt], [opt.ids], [opt.limit], [opt.material] | 預演:列出各群之處置(不寫任何東西) |
| applyCs10Fix | stores, plan, [opt], [opt.at], [opt.ledgerFile] | 套用預演之計畫:各群他份之文件改 skip;逐件以現值確認仍與留存者為同一內容(檔頭【套用時以現值再判】);先記處置帳再寫;不碰筆記。 |
| verifyCs10Chain | stores, rows | 套用後之連鎖斷言:文件列之文件仍在,且帳列 after 之各欄＝現值(未被他處改寫);帳列沒有可比較之 after(手改或舊帳)者無從驗證,列為問題。他模組之列略過 |
| readCs10Ledger | file, [opt], [opt.since], [opt.at], [opt.allowBad] | 讀處置帳(JSONL;帳協定):本模組之列(文件列且 stds 含 CS10),排除回退列與已被回退者;檔案不存在回空陣列 |
| rollbackCs10Fix | stores, rows, [opt], [opt.at], [opt.ledgerFile], [opt.acceptCurrent] | 回退(檔頭【回退＝撤銷該次處置之效果】):依帳逆序逐列以回退防護還原(本模組之列;他模組之列略過——restored 0、不報錯);逐件回驗; |
| planCs12Fix | stores, [opt], [opt.ids], [opt.limit], [opt.locale] | 預演:列出各件之處置(不寫任何東西) |
| applyCs12Fix | stores, plan, [opt], [opt.at], [opt.ledgerFile], [opt.locale] | 套用預演之計畫:值逐件以現值重算(fixOf;已合格、已不在、已由使用者豁免者列 stale,現值修不了者列 errors),先記帳、再寫入、後回驗; |
| verifyCs12Chain | stores, rows | 套用後之連鎖斷言:值列——記錄仍在且欄位現值＝帳列之 after(未被他處改寫;帳列缺該欄之 after 者無從驗證,列為問題);待判列——已登錄;結案列——已結案。他模組之列略過 |
| readCs12Ledger | file, [opt], [opt.since], [opt.at], [opt.allowBad] | 讀處置帳(JSONL;帳協定):本模組之列(值列、待判列與結案列),排除回退列與已被回退者;檔案不存在回空陣列 |
| rollbackCs12Fix | stores, rows, [opt], [opt.at], [opt.ledgerFile], [opt.acceptCurrent] | 回退(檔頭【回退＝撤銷該次處置之效果】):依帳逆序還原(本模組之列;他模組之列略過——restored 0、不報錯):值列以回退防護還原並回驗; |
| result | std, status, [detail], [field] | 組一筆判定結果 |
| fromProblems | std, problems, [n] | 由子檢查之問題清單組一筆結果:有問題 → 不合格(列前 n 項),無 → 合格 |
| scriptProblems | text | 字形問題逐處列出(①簡體專用字 ②同形字誤用 ③誤用詞) |
| withoutForeignSpans | text | 去除非本篇文字之片段(以空白代之,保留前後文之分隔) |
| isTw | text | 是否合於正體標準(三類問題皆 0) |
| toTw | text | 修正為臺灣正體:只改違規處——簡體專用字與其緊鄰字依 opencc 片語級轉換(字義依上下文:头发→頭髮), |
| cnToTw | text | 逐字片語級之簡→繁轉換(opencc cn→tw;整段轉換,不是只改違規處):比對用之字形折疊(如下游之文字相似度),不用於寫回內容 |
| toTwKeepLinks | text | 轉正體(只改違規處;`[[連結]]` 與網址原樣——FOREIGN_SPAN_RE) |
| localeProblem | x | 語言設定之形狀問題(已解析之語言設定物件;注入 domain 所帶之 locale 亦以此驗) |
| resolveLocale | lang, [name] | 解析語言設定(cfg.lang):語言代碼 → { code(正規化之 BCP 47 代碼), label(提示詞之輸出語言稱呼), han(主語言是否為中文:概念鍵之繁簡折疊、 |
| scriptOf | x, [name] | 純函數之字形政策取法:未給 → 預設正體(行為與語言設定出現前相同);語言代碼或 resolveLocale 之產物 → 其 script;字形政策物件 → 原樣 |
| scriptApplies | std, script | 標準是否適用於字形政策(標準列之 appliesTo:未宣告＝一律適用;宣告者須含該字形政策之 id) |
| benchModelsCsv | result, [role] | 逐模型分數之 CSV(一模型一列;含 BOM) |
| benchCasesCsv | result, role | 逐案明細之 CSV(一模型一案一列;各回之欄位並排;含 BOM)。案欄與每回欄由角色之 report.caseColumns／runColumns 給 |
| benchMarkdown | result, role | Markdown 報表(逐模型分數表＋逐案明細＋未通過原因);標題、判準說明與逐案表之案欄取自角色 |
| writeBenchReport | result, outDir, opt, opt.role, [opt.name] | 報表落檔:逐模型 CSV、逐案 CSV、Markdown 與原始結果 JSON;寫後回驗檔案存在 |
| mergeBenchBoard | file, result, opt, opt.role, [opt.workspace] | 評比表:本次結果併入累積之評比表(一角色一模型一列;同角色同模型以本次覆蓋,其餘——含他角色之列——保留;停測或未完整者不寫)。 |
| boardWorkspaceOf | workspace | 評比表「AI 工作目錄」欄之值:絕對路徑不入表(評比表隨套件發布,不得帶機器之磁碟機與使用者路徑)——在當下 cwd 之內者記相對路徑(正斜線), |
| freeModelsOf | [catalogue], [opt], [opt.first], [opt.debug], [opt.funLog] | 依判準自供應商目錄推得免費文字生成條目之 id |
| defineBenchRole | def, def.id, def.name, [def.title], [def.runnerName], [def.std], [def.v], [def.casesFile], [def.models], [def.suiteProblems], [def.caseProblems], def.expectOf, [def.caseFieldsOf], [def.vocabOf], def.domainOf, [def.domainProblem], [def.pageSize], [def.paginate], def.promptOf, [def.check], [def.callOpt], [def.call], def.verdictOf, [def.blankFields], [def.detailOf], [def.mismatchNote], [def.report], [def.cli] | 定義一個評分角色:驗定義之形狀並補預設,回傳凍結之角色物件(交 runBench、planBench、報表與命令列)。冪等:已定義之角色原樣回傳 |
| validateBenchCases | role, x | 驗題組並正規化:接受 { std, v, note, cases } 或案陣列;共通欄位(id、holdout、type、why)由本函數驗,input 與 expect 交角色之 caseProblems; |
| loadBenchCases | role, [file] | 讀題組檔並驗之(相對路徑以當下 cwd 解析) |
| benchFailOf | r, [events] | 呼叫失敗之歸類:限流(調度層冷卻事件之 reason 為 rate-limit／detect,或錯誤訊息命中 LIMIT_TEXT_RE)→ 截止(嘗試被期限封頂之 budget-cut,歸略過) |
| judgeBenchCase | expect, recs, runs, [missNote] | 逐案判定:各回之類別皆＝應然才通過(不以比率放行);未通過者組原因(逐回列出) |
| benchPromptFpOf | pages | 提示詞指紋:各頁(頁內案 id＋實際送出之提示詞)之 sha1 前 16 碼;題組、詞彙、提示詞或分頁一改即不同(一案一頁時即「案 id＋提示詞」) |
| planBench | role, [opt] | 評分之準備(不呼叫 AI):驗題組、建 domain、分頁、組各頁提示詞並算指紋——與 runBench 同一段準備(供指紋綁題組、預覽提示詞與測試) |
| runBench | role, opt, opt.models, [opt.cases], [opt.runs], [opt.adapterOf], [opt.aiAdapter], [opt.vocab], [opt.domain], [opt.domainOf], [opt.roleOpt], [opt.timeoutMs], [opt.concurrency], [opt.stopAfterFails], [opt.onProgress], [opt.clock], [opt.timeZone] | AI 能力評分之執行器(判準、分頁、併發、失敗與停測見檔頭) |
| typeName | d | 回覆之型別名(角色之 check 與錯誤說明用) |
| chunk | xs, n | 依序切塊(角色之自訂分頁用) |
| groupBy | xs, keyOf | 依鍵分組(組序依首見、組內保持原序;角色之自訂分頁依詞彙分組用) |
| vocabKeyOf | c | 案自帶詞彙之分組鍵(同頁之案須同一份詞彙;鍵序不同者分頁,只多一頁而不會混頁) |
| paginateByVocab | cases, size, [keyOf] | 同詞彙分組後每頁 size 案之分頁(角色之 paginate 用;組序依首見、組內保持題組原序——同頁之案須同一份詞彙,見檔頭【分頁】) |
| inputVocabProblemsOf | c, validate | 案自帶詞彙之檢核(以該工作之詞彙表之規格驗;未帶不驗)——角色之 caseProblems 用 |
| domainNeedsOf | fns, [extra] | domain 之形狀檢核之工廠(角色之 domainProblem):須為物件、須具所列之函數;函數齊備後另交 extra 判該工作所讀之資料成員 |
| noVerdict | problem, blank | 無裁決(呼叫成功而回覆無可用之裁決;角色之 verdictOf 之形狀) |
| benchVoteMissingOf | raws, k, single, [o] | 缺票之原因(票類角色之 verdictOf 用:該編號之項皆不合格、互相矛盾或無此編號——各套件同一字樣) |
| benchPintOf | v, dflt, key | 角色參數之正整數(opt.roleOpt 之值;未給回預設、給了不合即拋——分頁於任何呼叫之前組,錯了不燒額度) |
| batchOption | dflt, what | 角色擴充之命令列選項:每頁案數(--batch;值之解析取 benchArgPint) |
| benchArgPint | v, flag, [use] | 命令列之正整數參數(角色擴充之選項亦可用之) |
| benchUsageOf | role | 命令列用法說明(共用選項＋角色擴充之選項) |
| parseBenchArgs | argv, role | 解析命令列參數(不認得之選項、缺值、重複、值不合一律拋錯——打錯之選項若靜默略過,跑出來的是另一份設定之評分) |
| readBenchVocabFile | file | 讀 --vocab 之詞彙檔(單角色之命令列與多角色之命令列〔benchRoles〕共用;內容之規格交角色之 domainOf 驗) |
| runBenchCli | role, argv, [inject], [inject.aiAdapter], [inject.log] | 命令列主流程:解析參數 → 讀題組(與 --vocab 詞彙檔) → 建調度層(內建,金鑰見 --env;角色給了 call 者另開工作流入口 workflow:true) → |
| defineBenchRoles | def, def.roles, def.pickVocab, def.pickName, def.vocabPrefix | 定義一組評分角色之命令列(見檔頭):回傳角色之取用、單角色之執行與準備、--role 之解析、用法說明與命令列主流程 |
| areaClassOf | v | 一回裁決之類別(與 CS8 題組執行之分類同義):應然 { covered:false } 無 valid 欄 → new;模型之未涵蓋須合契約(valid)才算 new |
| areaVerdictOf | data, domain | 由 AI 回覆取本案之裁決:單一候選,取 index 1 之項(covered 須為布林);未涵蓋者以 domain.isValidItem 驗輸出契約 |
| validateAreaCases | x | 驗題組並正規化:接受 { std, v, note, cases } 或案陣列;任一案不合即拋錯並列出全部問題 |
| loadAreaCases | [file] | 讀題組檔並驗之(相對路徑以當下 cwd 解析) |
| runAreaBench | opt, opt.models, [opt.cases], [opt.runs], [opt.adapterOf], [opt.aiAdapter], [opt.vocab], [opt.domain], [opt.domainOf], [opt.timeoutMs], [opt.concurrency], [opt.stopAfterFails], [opt.onProgress], [opt.clock], [opt.timeZone] | 領域發現 AI 之能力評分(判準見檔頭;併發、失敗與停測見 benchKit 檔頭) |
| areaBenchModelsCsv | result | 逐模型分數之 CSV(一模型一列;含 BOM) |
| areaBenchCasesCsv | result | 逐案明細之 CSV(一模型一案一列;各回之類別、標籤、查詢、理由、合契約、耗時、錯誤並排;含 BOM) |
| areaBenchMarkdown | result | Markdown 報表(逐模型分數表＋逐案明細＋未通過原因) |
| writeAreaBenchReport | result, outDir, [opt], [opt.name] | 報表落檔:逐模型 CSV、逐案 CSV、Markdown 與原始結果 JSON;寫後回驗檔案存在 |
| mergeAreaBenchBoard | file, result, [opt], [opt.workspace] | 評比表:本次結果併入累積之評比表(一角色一模型一列;同角色同模型以本次覆蓋,其餘保留;停測或未完整者不寫) |
| parseAreaBenchArgs | argv | 解析命令列參數(不認得之選項、缺值、重複、值不合一律拋錯——打錯之選項若靜默略過,跑出來的是另一份設定之評分) |
| runAreaBenchCli | argv, [inject], [inject.aiAdapter], [inject.log] | 命令列主流程:解析參數 → 讀題組(與 --vocab 詞彙檔) → 建調度層(內建,金鑰見 --env) → runAreaBench(每回結果一完成即附寫逐回進度檔) → 寫報表 → |
| createPromptFpCache | [opt], [opt.onFail] | 建一個提示詞指紋之快取(一個實例＝一輪),回傳其 promptFpOf |
| reviveDeadDocs | stores, cfg, cfg.match, cfg.nowIso, [cfg.dryRun], [cfg.fetchTries], [cfg.limit], [cfg.capture], [cfg.patchOf] | 把狀態為 dead 的文件依 match 篩選後放回待抓佇列 |
| deadMatcher | [opt], [opt.host], [opt.error], [opt.cls], [opt.untriedBrowser] | 常用篩選產生器:依主機名(含子網域)、失敗原因之片段、判死類別、是否從未經瀏覽器嘗試,產出可直接交給 reviveDeadDocs 之 cfg.match |
| titleKeyOf | s | 題名之比對鍵(NFKC、去 HTML 實體、去標點空白、小寫) |
| refetchMethodOf | doc | 文件之重取方法(依原取得方式;網址判 arXiv／DOI) |
| judgeArticleRefetch | doc, got, o | 網頁重取之判定(純函數):健全閘＋CS2 身分比對 → 可另存之正文或不符之原因 |
| judgeAbstractRefetch | doc, rec, [o] | API 記錄之判定(純函數):身分(依編號查得者——arXiv 編號、DOI——編號即身分;依題名搜尋者須題名相同)＋摘要合 grid 判準 → 可另存之摘要 |
| parseArxivFeed | xml | arXiv API(Atom)回應之解析(純函數):非 Atom feed 即拋(端點錯誤,不得當成「查無」);每筆以「帶版本之編號」與「去版本之編號」兩鍵 |
| refetchSources | deps, [opt] | 已消化文件之原文回溯(檔頭) |
| mergeDupGroups | groups | 重疊之群合併為連通群(聯集) |
| dupPlanOf | ids, o | 一群之處置:留哪一份、他份之筆記;只處置與留存者直接相連者(檔頭) |
| rejectClassOf | row, object | 記錄之剔除類別(只讀結構化欄位,不解析 lastError／skipReason 等訊息文字;不屬剔除者回空字串) |
| rejectListOf | stores, [opt], [opt.objects], [opt.status], [opt.class], [opt.host], [opt.since], [opt.limit], [opt.nowMs], [opt.capture], [opt.ledgerFile] | 剔除清單與待辦總表(唯讀;檔頭) |
| rowsToCsv | rows | 剔除列 → CSV 字串(UTF-8 BOM 開頭,Excel 直接開啟不亂碼;RFC 4180 跳脫,列間以 CRLF——core/util/table 之 toCsv;extra 以 JSON 字串占一欄,無資料為 {}) |
| rowsToMd | rows, [opt], [opt.counts], [opt.pending], [opt.title], [opt.note], [opt.list] | 剔除列 → Markdown 報告:先待辦總表、再計數表、再逐列表(表格內之「\|」與換行已跳脫) |
| profileDirOf | cmd | 由 Chrome 命令列取 Playwright 暫存 profile 目錄(--user-data-dir;可帶引號);非 Playwright 暫存 profile 回 '' |
| listProcessesWin |  | Windows 行程清單(PowerShell Get-CimInstance;輸出 UTF-8 JSON)。**全部行程皆列**(父行程存活與否要對全機判: |
| findOrphans | procs, [targets], [opt], [opt.alivePids] | 找孤兒根:符合目標、且父行程不存在或父之建立時間晚於子(PID 重用);其父亦為目標孤兒者不列(由根之樹狀殺一併收掉) |
| sweepOrphanBrowsers | [opt], [opt.listProcesses], [opt.killTree], [opt.targets], [opt.dryRun], [opt.filter], [opt.tmpDir], [opt.removeDir] | 回收孤兒瀏覽器行程:列行程 → 找孤兒根 → 樹狀殺 → 重列回驗 |
| sanitize | v, [depth], [maxDepth] | 深度清洗任意值為可序列化形狀:只保留純量／陣列／物件,限深度與字串長度;函數與循環參照一律剔除 |
| buildRunSummary | p, [p.report], [p.startedAt], [p.endedAt], [p.deadlineMs], [p.ai], [p.stamp], [p.standards] | 由 runPipeline 之 report 組出摘要物件(純資料),供 writeRunSummary 落地為 JSON |
| writeRunSummary | p, p.dir, p.stamp, p.summary, [p.startFile] | 寫入 log/&lt;day>/&lt;stamp>-run.json(同一秒之第 2 輪起為 &lt;stamp>-&lt;序號>-run.json;檔頭);回傳檔案路徑,失敗回 null(摘要是附加產物,不承擔本輪成敗) |
| readRunSummary | file | 讀取摘要 JSON 檔;不存在、壞檔、版本不符或 file 非有效字串皆回 null(呼叫端退回正則解析) |
| runSeqOf | startFile, stamp | 本輪檔名之序號段(檔頭【同一秒開工之兩輪各有自己的檔】):由開工標記之檔名取 |
| writeRunStart | p, p.dir, p.stamp, [p.start] | 寫入開工標記 log/&lt;day>/&lt;stamp>-run.start.json(本輪上限之宣告,開工即寫;檔頭);回傳檔案路徑,失敗回 null(不承擔本輪成敗) |
| readRunStart | file | 讀取開工標記;不存在、壞檔、版本不符或 file 非有效字串皆回 null(呼叫端退回其他判界來源) |
| subReportOf | summary, stageName, subName | 取某階段之子階段 report;無則 null。 |
| makeProduced | o, o.stamp, o.stage, [o.seat], [o.provider], [o.promptFp], o.pkg, [o.at], [o.v], [o.steps], [o.failures] | 依規格 §2 檢核並組出 produced(下游套件一律以此組,不自行拼物件) |
| appendProduced | rec, produced, [opt], [opt.max] | 把一筆 produced 追加到記錄之歷史(規格 §2.3):回傳記錄應寫入之三欄,不改輸入 |
| pkgIdOf | importMetaUrl | 自模組位置往上找最近之 package.json,回傳 `name@version`(規格 §5.3) |
| MwContractError |  | 定義期錯誤(設定寫錯要在啟動期爆,不是跑到一半) |
| whenPasses | owner, label, args | 條件函數 when 之判定(供應者候選、鏈之環、子階段共用;與 w-data-pipeline 階段之 when 同一契約):等待其結果,只認布林。 |
| defineMw | spec, spec.name, spec.handle, [spec.topics], [spec.when], [spec.enforce] | 定義一顆 middleware(洋蔥鏈之基本單元;mw 工廠,opt 省略 @example) |
| defineFirstMw | spec, spec.name, spec.candidates, [spec.apply], [spec.topics], [spec.when], [spec.enforce] | 定義 first 錨點:候選依序試,第一個回非空值者勝出(同 Rollup resolveId 語意;mw 工廠,省略 @example) |
| applyTaps | chain, taps, [opt], [opt.chainName] | 認名掛載:對預設鏈套用 taps,回傳新鏈(原鏈不動)。 |
| rejectChainOpts | stageName, opt | 無動作鏈(hook 錨點)之子階段拒收 tap／chain:其工廠不建動作鏈,給了不會生效——靜默接受即「掛得上卻永不生效」 |
| mergeTaps | [a], [b], [label] | 合併兩份 taps(如物件層平鋪之 tap 與子階段之 tap、執行端之 tap 與插件展開之 tap) |
| makeMsg | topic, data, [meta] | 建立訊息信封 |
| count | msg, key, [n] | 鏈上累計計數(mw 內慣用寫法:count(msg, 'docs')) |
| composeChain | chain, [opt], [opt.chainName] | 組合一條鏈為執行器(Koa compose 洋蔥) |
| runChainOverMsgs | opt, opt.chain, opt.ctx, [opt.msgs], [opt.chainName], [opt.maxEmits], [opt.shouldStop], [opt.onFail], [opt.concurrency] | 以鏈逐項處理(含 emit 佇列):初始項目跑完後,ctx.emit 衍生的訊息從鏈頭續跑。 |
| stdReport | [part], [part.ok], [part.stats], [part.detail], [part.summary], [part.stop], [part.reason] | 統一階段 report:核心統計鍵補零,外部監控只認這組 |
| checkKeys | obj, keys, name | 物件之鍵須在可用鍵內,否則拋錯並列出可用鍵(打錯之鍵若靜默接受,正名鍵會維持預設而無人察覺)——「不認得之鍵」之訊息只此一種格式 |
| resolveDirsCfg | workDir, dirsCfg, [extra] | cfg.dirs 之檢核與目錄展開:可用鍵即 expandDirs 之鍵(基本目錄＋extra 宣告之下游目錄),各值須為非空路徑字串—— |
| resolveClockCfg | clock, timeZone | cfg.clock／cfg.timeZone 之檢核與時鐘建立:給了時鐘即原樣採用(其 iso8() 須回帶時差之時刻字串,建構期取一次驗之——本套件解讀它, |
| resolvePromptsCfg | p, sigs | cfg.prompts 之檢核:各鍵為提示詞函數(輸出契約固定,由各工作之領域物件驗;SIGS 與訊息同 core/prompts 之 promptOverridesOf) |
| promptDomainConflicts | prompts, injected, ownerOf | 提示詞覆寫與整組注入之 domain 之衝突(執行期件之單一判定):同一 domain 同給提示詞覆寫與整組 domain 時,注入者整組置換內建者、 |
| mergeDomains | builtin, injected, [o] | domain 之注入與內建者合併(各工作之執行期件同一機制;注入只經執行期件之 opt.domains——各總組裝明傳自己之子集,不退回整份 cfg.domains): |
| checkDataKeys | d, keys | cfg.data 之鍵集檢核(只檢鍵集;形狀與逐項之檢核在各工作之資料解析——非物件者由其拋形狀之錯誤) |
| resolveDataCfg | d, [o] | 只讀詞彙覆寫之 cfg.data 之檢核與正規化(各工作之資料解析同一份;抓取另讀種子與網格主題,自有其解析) |
| checkStageConfig | stages, stageOpts, stageKeys | 子階段設定之檢核:cfg.stages(整組自訂)與 cfg.stageOpts(內建子階段之 opt)擇一 |
| checkOptionalCollections | [optional] | 選開之集合之檢核(檔頭【選開之集合】):各 cfg 值須為 false／未給(不開)、true(開)或集合名字串(開) |
| resolveLmdbCfg | l, dirs, opt, opt.keys, [opt.defaults], [opt.optional] | cfg.lmdb 之檢核與展開:WOrm 內建可注入;集合名可覆寫(預設即對外名,與各工作共用同一庫時不必遷移); |
| resolveLogFactory | logFactory, [opt], opt.dir, opt.clock | cfg.logFactory 之檢核:給了函數即用之;未給為預設日誌工廠(每輪一檔 &lt;dir>/&lt;日>/&lt;時間戳>-run.log,同時輸出 stdout) |
| resolveAfterRun | afterRun | cfg.afterRun 之檢核:函數即收尾鉤子;false 或未給即無 |
| checkAiAdapter | aiAdapter, [opt], [opt.need] | cfg.aiAdapter 之檢核:給了即須為物件且具所需之函數(整組置換之 AI 調度層;預設只需 callJson,另需者如工作流入口之 getWkf／seatSpec 以 opt.need 宣告) |
| createRoundLog |  | 建立當輪日誌之轉接(檔頭【當輪日誌】):每輪開始時 enter、結束時 leave;寫入一律送往最近進入且尚未離開之日誌,無則不記 |
| aiEventLoggersOf | roundLog, [clock], [opt], [opt.lang] | AI 調度層之事件回呼(onHealth／onOversize／onPool)→ 當輪日誌之 WARN 一行(字樣為外部巡檢之判讀對象); |
| buildAiAdapter | p, [p.aiAdapter], p.ai, [p.envFile], p.workspace, [p.clock], [p.lang], [p.isNetDown], [p.roundLog], [p.adapterOpt], [p.options], [p.need], [p.createAdapter] | AI 調度層:cfg.aiAdapter 給了即原樣採用(不建、不接事件);否則建內建調度層(core/ai/adapter)並把其事件接到當輪日誌 |
| startupWarningsOf | ai, seats, [more] | 啟動期警告之彙整:先交調度層之 validateSeats 檢核席位(不可解析即拋;注入之調度層無此函數者不檢),其 warnings 在前, |
| featuresOnOf | features, settings, [o] | 功能表中已開啟之功能(依表之序;o.enabled 給了即以之為準,不讀各功能之 on——子階段之選項覆寫設定時用) |
| featureProblemsOf | features, settings, domain, [o] | 功能表之問題(各工作之功能、席位與 domain 成員之單一判定;建構期之執行期件、執行期之子階段、判定小組之必填與席位檢核工具同讀,字樣同一份): |
| createStoreOpener | lmdb, names | 集合之開關(每次執行開一組,結束一律關閉——LMDB 檔案鎖不可跨執行持有) |
| pipelineNameOf | name, builtin | 管線名之解析:cfg.name 給了(非空字串)即取代內建名,未給(undefined 或 null)用內建名;日誌之管道名與執行摘要 run.json 之 name 取之 |
| createRoundRunner | p, p.name, p.dirs, p.clock, p.mkLog, [p.startupWarnings], p.runtime, p.openStores, p.closeStores, p.buildDeps, p.stages, [p.ai], [p.roundLog], [p.scan], [p.afterRun], [p.afterRunNote] | 建立每輪之執行函數(序列見檔頭【每輪序列】) |
| assemblyInfoOf | p, p.dirs, p.settings, p.clock, p.ai, p.domains, [p.extra], p.lmdb, p.data, p.vocab, p.runtime, p.startupWarnings, p.collections | info() 之共同欄位組裝(每次呼叫重算:路徑以當下 cwd 解析為絕對路徑,與實際讀寫相同) |
| promptSigText | sig | 提示詞覆寫之一鍵之函數形式之說明(錯誤訊息用;各層同一字樣) |
| promptSigsProblem | sigs | SIGS 之形狀之問題(合格回 ''):非空物件,每鍵為 { params:非空字串, returns?:非空字串 } |
| promptOverridesOf | prompts, sigs, owner | 提示詞覆寫之驗證(domain 工廠與執行期件之 opt.prompts):未給(undefined／null)＝全用內建;給了須為物件、只含 sigs 所列之鍵, |
| promptTextOf | text, key | 覆寫之提示詞函數之回傳檢查(呼叫期):須為非空字串 |
| promptCtxOf | vocab, kbLabel, defaultPrompt | 覆寫函數之末參數 ctx(檔頭【覆寫之套用一份】):知識庫稱呼、主題範圍、詞彙表與該成員之內建函數 |
| overridablePrompt | custom, key, builtin, [o] | 可覆寫之 domain 成員(檔頭【覆寫之套用一份】):未覆寫即內建函數本身;覆寫者收原參數(經與內建同一之正規化 norm)＋末參數 ctx(o.ctxOf(builtin)), |
| promptDomainOf | sigsByDomain | 提示詞之鍵 → 所屬 domain(檔頭【提示詞之鍵 → domain】;由各 domain 之 SIGS 推導,執行期件交 promptDomainConflicts 與 promptsForDomain) |
| promptsForDomain | prompts, ownerOf, owner | 某 domain 之提示詞覆寫子集(只含給了者;交該 domain 之工廠之 opt.prompts) |
| positiveNumber | v | 數值設定之有效性(執行期數值鍵之單一判準):有限且大於 0 者取值,十進位數字字串轉數 |
| limitMinOfDeadline | deadlineMs | 由整輪時間預算推回該輪之最長可能耗時(分):預算＋安全邊際(已開始之呼叫最多再跑到其自身 timeout) |
| runtimeCfgOf | cfg | 交 resolveRuntime 之值(各總組裝同一份;只取 RUNTIME_CFG_KEYS) |
| resolveRuntime | cfg, ctx | 解析執行期生效值(純函數;各總組裝之管線、開工標記與 info() 一律取用其結果;總組裝以 runtimeCfgOf 交 cfg 之值) |
| absPathOf | p | 路徑於呼叫當下轉為絕對路徑:已為完整路徑者原樣,相對者接目前工作目錄(Windows 之結果以 / 分隔);非字串、空字串、只有空白者原樣回傳 |
| normalizeWorkDir | workDir | 路徑錨點正規化:轉為絕對路徑(檔頭【路徑於呼叫當下定案】)、反斜線轉正斜線、去尾斜線 |
| expandDirs | workDir, [overrides], [extra] | 由 workDir 展開全部輸出目錄;overrides 逐鍵覆寫(cfg.dirs)。結果皆為絕對路徑(檔頭【路徑於呼叫當下定案】)。 |
| uniquePathOf | base, [ext], [sameAs] | 不撞名之路徑:已有者於副檔名前加 -1、-2…;給 sameAs 者,遇既有之檔為同一份內容即沿用其路徑 |
| resolveVocab | [override] | 合併內建預設詞彙表與執行端覆寫(整鍵替換) |
| kbLabelOf | vocab | 由詞彙表取得知識庫稱呼(提示詞首句共用):kbLabel 優先,否則由 domain 推導 |
| pickCaptureVocab | [vocab] | 自任意詞彙表取本套件所讀之鍵(VOCAB_DEFAULT 之鍵:domain、kbLabel、conceptRenames、conceptAliases):他套件與本套件共用一份詞彙表時, |
| captureVocabDefaultOf |  | 抓取共用之鍵之預設值(解析後之複本;下游套件之內建預設詞彙表以此為底,再加自有之鍵——同一份預設、各次取得之物件互不共用參照, |
| vocabHeadOf | override, keys, [o] | 詞彙表之頭:非物件視為 {};不認得之鍵拋錯(值為 undefined 之鍵亦檢);認得之鍵之值為 undefined 者剔除(視為未給);null 依 o.nullAs 之逐鍵宣告 |
| pickVocabKeys | vocab, keys, [o] | 自任意詞彙表取指定之鍵(值為 undefined 者不列);給了 o.guideSections 時 guide(為物件者)只留其段中已給者 |
| mergeGuideFields | fields, defaults, user, [o] | guide 之驗證與合併(逐欄回退預設):安裝方給的欄位依型別驗後覆寫預設,未給(undefined 或 null)者沿用預設;段給 null 視為未給 |
| renameChainProblems | map, list, name | 改名之宣告 { 舊名: 新名 } 之問題(一次列全):非物件、鍵或值非非空字串、舊名仍在現行清單、新名循對照不可達現行清單(或成環) |
| slimTerminalDocs | docs, [cfg], cfg.terminalStatuses, [cfg.textFields], [cfg.archive], [cfg.archiveStatuses], [cfg.nowIso] | 終態文件瘦身：清掉 docs 中不再會被讀到的原文素材。 |
| byRetryTierFifo | [triesField], [opt], [opt.plus] | 待處理佇列的選取順序(補全文與下游處理共用):tries 升冪 → tier 升冪 → collectedAt 之時刻升冪 → id 升冪。 |
| backoffUntil | nowMs, n, hours | 暫時性失敗之退避期限:第 n 次失敗後 hours×4^(n-1) 小時(6 時、24 時、96 時…);hours ≤ 0 不退避 |
| inBackoff | row, nowMs | 是否仍在退避期內(retryAt 晚於現在) |
| docQueuesOf | docs, [opt], [opt.nowMs], [opt.browserOn] | 待抓佇列之分法(唯一規則;補全文段之取件、剔除清單之待辦、外部巡檢同用——三處各寫一份即分歧): |
| docQueueStatsOf | docs, [opt] | 待抓佇列之計數與最舊天數(docQueuesOf 之同一分法;剔除清單之待辦、外部巡檢、補全文段之日誌同用):各佇列之等待依其進佇列時刻—— |
| packText | text | 壓縮文字(gzip → base64) |
| unpackText | gz | 解壓文字 |
| unpackTextStrict | gz | 解壓文字(嚴格):壞資料回 null,與「本來就空」區分 |
| archiveIntact | a | 另存記錄之內容是否完整可讀:各壓縮欄皆能解壓(gzip 自帶 CRC32,資料損毀即解壓失敗;雜湊欄不另驗——是否為「同一份」由 archiveDocText 比對內容) |
| archiveDocText | archive, doc, nowIso, [o], [o.raw], [o.rawFrom] | 另存一篇文件之原文(庫內形態雜湊相同、內容回驗完整、且取得物未變則不重寫);寫後回讀比對 |
| docTextOf | stores, docId | 取一篇文件之原文(庫內形態):docs 尚未瘦身者直取,已瘦身者取另存;皆無回 null(另存壞檔亦視同無)。 |
| docTextRestoreOf | src | 回填文件之素材欄位(docs 已瘦身而原文在另存者;下游重開、重處理前用):docTextOf 之結果 → docs.patch 之欄位。 |
| docArchiveOf | stores, docId | 取一篇文件之另存全貌(含取得物 raw;剔除清單、回溯稽核用) |
| noteDocIdOf | note | 筆記之出處文件 id |
| noteCreatedMsOf | note | 筆記之建立時刻(毫秒) |
| noteTitleOf | note | 筆記之標題 |
| noteConsumedOf | note | 筆記是否已被下游消化(extractedAt 非空:已被下游之產物引用) |
| noteConceptsOf | note | 筆記之概念標籤(檔頭【主標籤】):依序、以概念鍵去重、略過鍵為空者;第一個為主標籤 |
| notePrimaryConceptOf | note | 筆記之主標籤(noteConceptsOf 之第一個) |
| clueKey | type, value | 線索去重鍵（折疊後）：keyword/topic 走 normalizeClue（固定之線索折疊，與概念分群脫鉤），site 走 normalizeUrl |
| cluePriority | a, b | 線索優先序（高 → 低）：hits 降冪 → 來自知識文件者先 → 先來後到（addedAt 以時刻比較；未給或無法解析者一律排最前）；挑選與淘汰共用同一份 |
| clueRulesOf | [cfg] | 線索格式之判定規則(寫入 saveClues 與符合度掃描 CS9 同一份;取 cfg 之 types／maxValueLen／groundText) |
| clueDropOf | e, rules | 一筆線索之格式判定(檢定標準 CS9／CS11;純函數——寫入與符合度掃描同一判定,掃描不必逐筆走寫入之整條路徑) |
| saveClues | frontier, clues, [cfg], [cfg.types], [cfg.fromRef], [cfg.nowIso], [cfg.maxValueLen], [cfg.groundText], [cfg.locale] | 寫入一批線索（去重後入庫；重複者 hits+1，已淘汰者復活）。 |
| pickClues | frontier, [limit], [opt], [opt.nowMs] | 挑本輪要消化的線索（優先序見 cluePriority）;退避中者(retryAt 晚於現在)不取——線索依 hits 排序而不看 tries, |
| deferClue | frontier, clue, [cfg], [cfg.nowIso], [cfg.error], [cfg.kind], [cfg.backoffHours] | 線索之「不計次延後」:本機網路不通、探測端點本身故障、逐線索鏈異常(程式／環境)——都不是線索的問題,不加 tries、不轉 failed, |
| reprobeFailedClues | frontier, [cfg], [cfg.nowMs], [cfg.nowIso], [cfg.reprobeDays], [cfg.perRun] | failed 線索之冷卻重探(與來源停用之冷卻重探同一組參數 capture.sources.reprobeDays／reprobePerRun;冷卻 reprobeDays×2^已重探次數,上限 ×8): |
| enforceFrontierCap | frontier, cfg, [cfg.maxPending], [cfg.nowIso] | 上限淘汰：pending 超過 maxPending 時把優先序最低者標 evicted（記錄保留；再被提及即復活）。 |
| settleClue | frontier, clue, outcome, [cfg], [cfg.nowIso], [cfg.maxTries], [cfg.backoffHours] | 記錄單一線索的消化結果（成功 done；失敗記 tries，達上限轉 failed 否則留 pending） |
| holdKey | object, oid, std | 登錄之鍵 |
| putHold | store, h, h.object, h.oid, h.std, h.reason, h.next, [h.owner], [h.deadline], [h.ctx], [nowIso] | 登錄(或更新)一筆待判:同鍵(物件:id:標準)未結案 → tries＋1、更新原因與下一步;無此登錄或已結案者 → 新登(重開),前一段之處置存入 history |
| resolveHold | store, id, [o], [o.how], [o.at] | 結案(條件成立後已處置) |
| waiveHold | store, id, o, o.by, o.ruling, [o.at] | 豁免(使用者裁示):須記裁示者與裁示內容 |
| requestRetry | store, id, [o], [o.at] | 記「使用者要求重試」(實際重試由負責之段於下輪執行) |
| listHolds | store, [f], [f.status], [f.object], [f.std], [f.owner], [opt], [opt.onUndated] | 列出登錄(依 since 之時刻升冪、id;時區表示可不同)。since 無法解析之舊值(含空白)不與有效時刻比先後,一律排最前 |
| undatedHoldsOf | holds | 時刻無法解析之登錄(檔頭【時刻】):這些欄位不參與先後之比較——期限不合者永不列為逾期、重試要求不合者不算要求;巡檢據以列出筆數並請使用者改正 |
| overdueHolds | holds, nowIso | 逾期之未結案登錄(巡檢必看) |
| retryRequestedOf | h | 使用者是否要求了重試:requestRetry 之時刻晚於登錄之最後更新時刻(at);以時刻比較(時區表示可不同) |
| pipelineDueOf | h | 管線本輪應處理之待判:負責者為管線,或使用者要求了重試(retryRequestedOf);未結與否由呼叫端篩 |
| holdDeadlineOf | nowIso, days | 待判之期限:登錄時刻起若干天(機制一份;天數屬各工作之政策常數) |
| holdStockUnfixable | store, h, h.object, h.oid, h.std, [h.reason], [h.detail], h.next, [h.owner], [h.deadline], [h.ctx], [o], [o.at], [o.log] | 存量處置:修不了者登錄使用者待判——已有未結或已豁免者不重登(使用者之裁示不被改寫);登錄前先以 o.log 記帳列(先記後寫) |
| closeStockHold | store, key, std, [o], [o.at], [o.log] | 存量處置:已不再違反之未結登錄結案(重掃已無此違反;非未結者不動)——結案即以 o.log 記結案列 |
| isHoldOfRow | cur, r | 登錄之現況是否仍為某帳列所登錄或所結者(檔頭【同一登錄之辨認】) |
| rollbackStockHold | store, r, r.at, r.id, [r.hold], [r.before], [at] | 存量處置之回退(登錄列;回退＝撤銷該次登錄):只動同一登錄(isHoldOfRow)——未結、登錄時刻(since)＝帳列之時刻且為同一次登錄;有登錄前之記錄(帳列 before.hold; |
| reopenStockHold | store, r, r.at, r.id, [r.hold], r.before | 存量處置之回退(結案列):登錄仍為該次所結者(isHoldOfRow:已結案、結案時刻＝帳列之 at 且為同一次登錄)復原為結案前之登錄;其後已被重開或豁免者不動 |
| stockHoldProblems | store, r | 存量處置之連鎖斷言:登錄列(object 'hold')已登錄;結案列(object 'hold-resolved')之登錄在且已結案 |
| stockLedgerFileOf | deps, opt, where | 處置帳之路徑:opt.ledgerFile 優先,其次 deps.dirs.state 下之 STOCK_LEDGER_FILE |
| stockAtOf | deps, opt | 處置之時刻:opt.at 優先,其次 deps.clock.iso8(),再無則現在(未給＝undefined、null、空字串) |
| parseStockLedger | file, [opt], [opt.keep], [opt.since], [opt.at] | 解析處置帳:未回退之處置列(回退列與已被回退者不列;keep 判定本工作之列;since／at 之篩選)與無法解析之列 |
| stockLedgerRowsOf | file, [opt], [opt.keep], [opt.since], [opt.at], [opt.allowBad] | 讀處置帳之列(parseStockLedger 之列);有無法解析之列,或給了 since 而有時刻無法解析之列,即拋(fail-closed),opt.allowBad 為 true 才略過 |
| rollbackRowsOf | ledgerFile, rows | 回退所給之列中須處置者與不再處置者(檔頭【不再處置之列】);各工作之回退於任何讀寫之前先經本函數 |
| stockLedgerWriter | file, [at], [opt], [opt.onRow], [opt.seq] | 寫列器:每列 { at, ...列 } 立即附寫(首次寫入時建目錄);未給帳檔者只收於記憶體;opt.seq 開啟時每列另帶 seq(由帳內同一 at 既有之最大序號加 1 起, |
| appendRollbackRow | file, r, [at], [extra] | 附寫回退列 { at, rollbackOf:被回退列之 at, rollbackOfSeq?(被回退列帶 seq 時), object, id, ...extra }(未給帳檔者不寫);extra 如接受現值之取代列 |
| rollbackPlanOf | cur, row | 回退防護之逐單位計畫(檔頭【回退＝撤銷該次處置之效果】):帳列之 before／after 之聯集為該次處置所動之單位,逐單位比現值—— |
| rollbackWriteOf | row, units | 回退之寫回(扁平記錄):給定之單位寫回 before;處置前不存在者列 unset(刪除——而非寫 null) |
| stockErrorOf | id, object, e, [prefix] | 存量處置之逐件錯誤列(預演、套用、回退之 errors 同形;見檔頭【逐件錯誤列】) |
| writeRollback | store, cur, w, w.patch, w.unset | 回退之寫入(扁平記錄;集合之 patch／replace):無須刪鍵者 patch(單次原子寫入);須刪鍵者以 replace 寫整筆(集合之 patch 只取代給了之欄、刪不了鍵; |
| rowKeyOf | r | 帳列之鍵(同一次處置之同一列) |
| valueStateOf | cur, row | 值列之現況(檔頭【中斷之列之判定】);處置前後相同之單位不計 |
| holdStateOf | cur, row | 待判列(登錄列 hold、結案列 hold-resolved)之現況(檔頭【中斷之列之判定】;是否仍為該次者取 core/stores/holds 之 isHoldOfRow) |
| openRunOf | file, at | 讀標記檔並開一次執行(檔頭【標記檔】):只管標記檔,不記帳 |
| stockRunOf | ledgerFile, name, [at], keep | 開始一次套用(檔頭) |
| holdOidOf | key | 待判登錄之鍵所指之物件 id(`<物件>:<id>:<標準>` 之中段;id 可含冒號) |
| resendTargetOf | list, primary | 重送之對象(檔頭【判定之序】) |
| readJsonlRows | file, [opt] | 讀 append-only JSONL 帳:缺檔 []、壞行略過並回報、讀取失敗拋 |
| appendJsonlRows | file, rows | 附寫多列(建目錄;檔尾非換行先補一個換行——見檔頭【append 先補尾換行】);空陣列不寫、不建目錄 |
| appendJsonlRow | file, row | 附寫一列(appendJsonlRows 之單列形) |
| readJson | file, [fallback] | 讀 JSON 檔;讀不到或非法 JSON 回 fallback |
| writeFileAtomic | file, text, [opt], [opt.retries] | 原子寫檔:先寫同目錄暫存檔再 rename(寫到一半中止不會留下半份檔案);rename 被暫時占用(EPERM／EBUSY／EACCES)時短重試, |
| entryExists | file, [what] | 路徑上有無項目(檔案、資料夾、連結皆算有);讀不到即拋 |
| queueAge | rows, [field], [now] | 佇列積壓摘要:筆數與最舊者天數 |
| isTargetReplyCode | code | 狀態碼是否代表已收到目標之 HTTP 回應(407 與 3xx 不算) |
| probeFailText | r | 探測失敗之說明(一行):有 HTTP 碼寫碼(轉址途中之 3xx 不是失敗原因,寫 reason 並附該碼),否則寫 reason——fetchWebByCurl 以靜默 curl 執行,連線失敗時 message 只是整串指令 |
| isProbeReachable | r | 探測結果是否代表端點自本機連得上:抓取成功,或已收到端點之 HTTP 狀態(含 4xx／5xx)。 |
| createNetGuard | [opt], [opt.urls], [opt.timeoutMs], [opt.ttlMs], [opt.confirmMinMs], [opt.probe], [opt.now] | 建立本機網路判斷器 |
| netProbeUrlsOf | [cap] | 預設探測端點:抓取器本就使用之端點基底(搜尋、學術 API 兩家)之原點——不另引第三方。capture.network.probeUrls 給了即用之 |
| netDownAtStart | ctx, label | 子階段開工前之判斷(共用):不通 → WARN「本機網路不通」並回 true,呼叫端略過本段之網路工作 |
| netDownNow | ctx | 落帳計次前之確認(共用):不通 → 回 true(呼叫端不計該對象之失敗,並停本段) |
| stageReserveFnOf | opt, stageName | 子階段之保留時間取值器:opt.reserveMs 明給者優先(含 0;建構即檢核,不合法拋出)、未給(undefined／null)則每輪取 ctx.deps.reserveMs |
| stageReserveGateOf | ctx, keepMs | 本段本輪之守門閘:扣掉保留(keepMs)後之剩餘為本段可用;保留 > 0 時須「可用 ≥ 一次作業之估計」才開工,保留為 0 時只看整輪是否逾期 |
| stageStepMsOf | candidates | 一次作業之估計(開工門檻):各候選之最大正有限數;皆無(0、負、非數)則為下限 STAGE_STEP_FLOOR_MS(不為 0——見檔頭) |
| fetchTimeoutMsOf | fetcher, [fallbackTimeoutMs] | 一次抓取之單次逾時(輪抓、補全文交予 attemptFetch 者,皆由此取):抓取器有明給者採其值(含 0＝不設限), |
| fetchStepMsOf | fetcher, [fallbackTimeoutMs] | 一次抓取之最壞耗時(開工門檻之估計):抓取器之單次逾時(自宣告者優先,否則取 fallbackTimeoutMs;皆無即 0＝無逾時、無從估計)× 嘗試次數(retries＋1) |
| captureCallMsOf | settings, [seatOrSeats] | 一次 AI 呼叫之時間估計(開工門檻):該席位鏈首家之單次逾時——席位 timeoutMs → ai.providerTimeouts[席位 use] → ai.extraProviders 中該條目自帶之 |
| reserveNoteOf | gate, stepMs | 因保留而延後之日誌字樣(各段共用):保留、扣保留後之剩餘與一次作業之估計 |
| sha1 | s | SHA-1 十六進位（空輸入回 ''，fail-safe：合法雜湊會讓無鍵項目共用同一 key） |
| contentSha1 | s | 內容雜湊:SHA-1 十六進位(node crypto,UTF-8);任何輸入皆雜湊,含空字串(檔頭【內容雜湊另一函數】) |
| checkNameMap | map, name | 檢查別名對照物件:須為 { 原寫法: 新寫法 } 且兩端皆為非空字串 |
| setConceptFold | fn, [opt], [opt.clueFold], [opt.renames], [opt.aliases] | 注入字形折疊函數與別名（如 opencc-js 之 Converter({from:'tw',to:'cn'})）；傳非函數即清除折疊(還原為不折疊) |
| normalizeConcept | s | 正規化概念標籤作為分群鍵。 |
| normalizeClue | s | 正規化待探索線索值作為去重鍵(持久化鍵;見檔頭【線索鍵與分群脫鉤】):NFKC、去空白與括號、英文小寫，再套用線索折疊，不套改名與別名 |
| slugSuffixOf | slug | slug 之雜湊尾碼(格式之單一解析:「-」＋8 碼小寫十六進位結尾;下游之 slug 抄寫容錯以之比對) |
| slugify | title, [seed], [opt], [opt.chars] | 由標題產生檔名 slug：保留中英數，其餘轉連字號，尾綴 8 碼雜湊確保唯一。 |
| cutAtChar | text, max | 截至上限(UTF-16 碼元,同 slice(0, max) 之單位)而不切開字元:切點落在代理對中間者少取一個碼元。 |
| cutAtBoundary | text, max, [opt] | 文字之長度處置(不靜默截斷之單一實作):去多餘空白;逾上限者截至上限內最後一個界(boundaryRe); |
| msOfTimeTZ | v | 帶時差之時刻字串 → 毫秒:只收原始字串之秒或毫秒時刻加 Z 或 ±hh:mm(wsemi timeTZ2ms),其餘回 NaN |
| msOfTimeTZParam | v, name, [opt], [opt.required], [opt.E] | 時刻參數 → 毫秒:給了(非 undefined／null／空字串)而非帶時差之時刻字串即拋 `invalid <名稱>: must be …`(不回顯輸入值); |
| timeTZOrNow | v, name, [opt], [opt.E] | 寫入用之時刻:給了者須為帶時差之時刻字串(不合即拋,同 msOfTimeTZParam),原樣回傳;未給(undefined、null、空字串)補現在(UTC) |
| timeOrderOf | field, [opt], [opt.last] | 依時刻欄升冪之比較器:以毫秒比較(時區表示可不同);未給或無法解析者不與有效時刻比先後,一律排最前(opt.last 為 true 者一律排最後),彼此相等 |
| given | v | 是否給了值(undefined／null 視為未給;0、false、空字串皆為給了) |
| strOf | v | 任意值之字串(null／undefined 為空字串;其餘以 String 轉) |
| textValueOf | v | 文字值(字串去頭尾空白、數字轉字串,其餘——含 null、物件、陣列——為空字串):AI 回覆與資料欄位之「取其文字」(物件不得被轉成「[object Object]」) |
| strictTextOf | v | 只收字串之文字值(字串去頭尾空白;其餘——含數字、null、物件、陣列——為空字串):資料欄位之「取其字串」(數字不視為文字,與 textValueOf 之差) |
| textListOf | v | 文字值之清單(陣列逐項取 textValueOf、去空;非陣列者取其單值之 textValueOf,空即空陣列):AI 回覆與資料欄位之「取其文字清單」 |
| uniq | arr | 去重(保留首次出現之序;以 Set 之同值判定) |
| jsonClone | v | JSON 深複本(JSON.parse(JSON.stringify(v));JSON 可表示之值——狀態、操作、設定之複本;函數與 undefined 之鍵略過、Date 成字串) |
| cmp | a, b | 碼元序比較(排序用;不用 localeCompare:其結果隨地區與 ICU 版本而異,輸出須在各機器一致) |
| unknownKeysProblem | obj, keys, [name] | 物件之不認得之鍵之問題(不拋錯之版本;checkKeys 之判準與字樣——「不認得之鍵」之訊息只此一種格式):物件之鍵(含值為 undefined 者)須在可用鍵內 |
| canonOf | v | 值之正規化字串(物件之鍵排序、陣列保序;比對用——JSON.stringify 受鍵序影響,同一內容之兩份記錄可因寫入序不同而字串不同) |
| sameValue | a, b | 兩值是否相同(正規化比較;canonOf) |
| isDirectRun | metaUrl | 是否為直接執行(node &lt;該檔> …;被 import 時為 false):process.argv[1] 與呼叫端之模組路徑是否為同一實體檔(檔頭【比對實際檔案】) |
| csvCell | v | CSV 欄位跳脫(RFC 4180):含逗號、雙引號、換行者以雙引號包起,內含之雙引號加倍 |
| toCsv | header, rows | 組 CSV 字串(檔頭【CSV】) |
| mdCell | v | Markdown 表格儲存格跳脫:換行(\r\n、\r、\n)壓成空白(表格列不得斷行);每個「\|」前之反斜線連續段加倍後再加一個反斜線—— |
| normalizeUrl | url | 正規化 URL 作為去重鍵:去 hash、去常見追蹤參數、去尾斜線(＝w-data-pipeline 同名函數) |
| unwrapNewsUrl | url | 解開新聞聚合站的點擊轉址連結,取出真實文章網址(＝w-data-pipeline unwrapRedirectUrl 之預設規則表)。 |
| sourceId | kind, url | 來源去重鍵:依 kind 與正規化後 url 算出 SHA-1(來源清單與轉錄來源之 id 皆由此決定;見檔頭【id 由去重層決定】) |
| autoSourceOrigin | type, value | 自動擴充所得來源之 origin(寫入之唯一格式;stages/expandStage 由線索探測登錄來源時用之) |
| sourceOriginOf | src | 來源之來歷(讀 origin 之唯一解讀;自動來源之預設判定 capture.sources.isAutoSource、維運之統計與列示同用): |
| docRecord | fields, src, [opt], [opt.nowIso], [opt.maxTextChars] | doc 記錄之正準形狀:所有入庫路徑由此出發,再各自覆寫差異欄位(見檔頭【單一組裝點】)。 |
| externalDocOf | identity, fields, [src], [opt] | 管線外登記之文件記錄(如下游人工／代理匯入之筆記之來源):與管線同一身分、同一記錄形狀(docRecord)——日後抓取到同一網址即判已收。 |
| textFromLabelOf | textFrom | 文件內文取得方式之顯示名(下游於其產物——如筆記之來源章——標示內文出處時用;textFrom 之值域由本套件之抓取器決定,下游不自解讀) |
| defaultToRecord | deps | 內建 toRecord 工廠(輪抓與探測入庫共用):契約層項目 → doc;grid 摘要即素材直入 raw(DOI 多付費牆) |
| defaultToLinkedRecord | deps | 內建轉錄記錄組裝工廠:sourceId 不可沿用母來源,否則真文章下輪又被拆成連結 |
| patternSpecsOf | list | 樣式設定之跨行程規格:RegExp 轉為 { p, f }(JSON 序列化會把 RegExp 變成空物件),其餘原樣;收端以 toPatterns 還原 |
| gateDetectorProblems | list, [opt], [opt.requireModule] | 偵測器陣列之契約問題(無問題回 []) |
| gateDetectorSpecsOf | list | 偵測器陣列之跨行程規格(內建者記 id、自訂者記 module／export;順序即陣列順序) |
| adapterSpecsOf | list | 站台 adapter 之跨行程規格:只取帶 module 者(無 module 者只作用於主行程之 curl 層) |
| specToUrl | spec | 模組規格 → import 可用之 URL／指定詞:file:／http: 等 URL 原樣;絕對路徑轉 file URL;其餘視為套件指定詞 |
| importGateDetectors | specs, builtins | 依規格重建偵測器陣列(子行程用):內建者自 builtins 以 id 取,自訂者 import |
| importAdapters | specs | 依規格載入站台 adapter 陣列(子行程用) |
| composeNamespaces | name, namespaces | 合成各公開模組之命名空間為一物件,同名而不同實體即拋(檔頭【規則】;主入口之載入期重名檢查) |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-knowledge-capture
```

#### Example:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-knowledge-capture/blob/master/g.mjs)]
```alias
import fs from 'fs'
import * as WKnowledgeCapture from './src/WKnowledgeCapture.mjs'


let { createKnowledgeCapture } = WKnowledgeCapture


let test = async () => {
    let ms = []

    //workDir, 知識庫根目錄(唯一必填): db/log/state/knowledge/tmp 等皆由此展開
    let workDir = './_test_knowledge_capture'
    fs.rmSync(workDir, { recursive: true, force: true })

    //items與pages, 模擬來源之文章清單與內文頁, 實務上由內建 rss/grid/article 抓取器連網取得
    let items = [
        { url: 'https://example.com/post/black-hole', title: '黑洞吸積盤之輻射機制', time: '2026-09-01', summary: '吸積盤之輻射' },
        { url: 'https://example.com/post/exoplanet', title: '系外行星大氣之光譜分析', time: '2026-09-02', summary: '穿越光譜' },
        { url: 'https://example.com/post/weekly-roundup', title: 'Weekly Roundup 12', time: '2026-09-02', summary: '彙整貼文' },
    ]
    let pages = {
        'https://example.com/post/black-hole': '黑洞吸積盤中的氣體因摩擦而加熱，並以 X 射線輻射出重力位能。觀測者可由光譜線的輪廓推估盤的內緣位置與黑洞自旋。'.repeat(8),
        'https://example.com/post/exoplanet': '行星凌星時，恆星光線穿過行星大氣，不同波長被吸收的程度不同，由穿越光譜即可推估大氣成分與雲層高度。'.repeat(8),
    }

    //fetchers, 以替身置換內建 rss、article 與 links 抓取器(同 id 置換, 其餘內建抓取器保留), 離線可跑
    let calls = { rss: 0, article: [] }
    let fetchers = [
        {
            id: 'rss',
            kinds: ['rss'],
            fetch: async () => {
                calls.rss++
                return items
            },
        },
        {
            id: 'article',
            role: 'detail',
            match: () => true,
            fetch: async (doc) => {
                calls.article.push(doc.url)
                return { ok: true, text: pages[doc.url], title: doc.title, extra: { method: 'stub', adapterId: '', finalUrl: '' } }
            },
        },
        {
            id: 'links', //彙整貼文只取其內之連結, 本例模擬該頁已不存在
            role: 'detail',
            kinds: ['__named-only__'],
            fetch: async () => ({ ok: false, reason: 'http-error', message: 'HTTP 404' }),
        },
    ]

    //aiAdapter, AI 調度層替身(cfg.aiAdapter 為正當擴充口): 本例停用領域自動發現, 抓取不呼叫 AI, 故一律回失敗
    let aiAdapter = {
        callJson: async () => ({ ok: false, data: null, error: '範例不呼叫 AI', providerId: '', attempts: 0, skipped: false }),
        drainStats: () => '無呼叫',
        aiUsageToday: () => ({ today: '', used: 0, byKey: {} }),
    }

    //flow, 總組裝: 內建設定/資料檢核/去重/LMDB/鎖/日誌/執行摘要走預設, 只置換抓取器與 AI 調度層
    let silent = { info: () => {}, warn: () => {}, error: () => {} }
    let flow = createKnowledgeCapture({
        workDir,
        data: {
            seedSources: [{ kind: 'rss', tier: 1, name: '範例天文部落格', url: 'https://example.com/feed', lang: 'zh' }],
            vocab: { domain: '天文學' }, //主題範圍(選填), 領域發現之提示詞據此限定, 未給即不限主題
        },
        capture: {
            sources: { minIntervalMs: 0 }, //同一來源最短重抓間隔預設 6 小時, 此處設 0 使第二輪即重抓以展示去重
            areas: { perRun: 0 }, //不展開領域之網格來源
            expand: { perRun: 0 }, //不探測線索
            browser: { perRun: 0, hygiene: false, camofox: { enabled: false } }, //不啟動瀏覽器, 不掃描與回收本機行程
            discover: { everyHours: 0 }, //停用領域自動發現(它會呼叫 AI)
        },
        fetchers,
        aiAdapter,
        scheduleLimitMin: 60, //排程執行上限(分鐘), 整輪時間預算與鎖陳舊期限由此推導
        netGuard: null, //不探測本機網路(預設會探測 capture.services 之端點)
        afterRun: false, //無收尾鉤子
        logFactory: () => silent, //靜音日誌(預設每輪寫 log/<day>/<stamp>-run.log)
    })

    //run, 第一輪: 孤兒瀏覽器回收 → 種子同步 → 來源輪抓 → 全文補抓 → 文件維護 → 線索擴充 → 領域清單
    let r1 = await flow.run()
    ms.push({ round1: `ok[${r1.ok}], ` + r1.stages.map((s) => `${s.name}[${s.status}]`).join(', ') })
    for (let s of r1.stages) {
        ms.push({ [s.name]: s.result.summary })
    }

    //stores, 讀回入庫之文件(標題命中預設彙整貼文樣式者放棄抓全文而標 dead, 其餘取得全文標 raw)
    let stores = flow.openStores()
    let docs = await stores.docs.select()
    ms.push({ docs: docs.map((d) => `${d.title}｜${d.status}`).sort() })
    await flow.closeStores(stores)

    //run, 第二輪: 重抓同一來源但文章皆已入庫(去重), 不再補抓全文
    let r2 = await flow.run()
    ms.push({ round2: r2.stages.slice(0, 4).map((s) => `${s.name}: ${s.result.summary}`) })
    ms.push({ calls: { rss: calls.rss, article: calls.article.length } })

    //clear
    fs.rmSync(workDir, { recursive: true, force: true })

    console.log('ms', ms)
    return ms
}
await test()
    .catch((err) => {
        console.log(err)
    })
// => ms [
//   { round1: 'ok[true], 抓取[ok]' },
//   { '抓取': '來源 1 個、新文件 3、素材 2、轉錄 0、放棄 1｜線索消化 0、新來源 0｜失敗 1' },
//   {
//     docs: [ 'Weekly Roundup 12｜dead', '系外行星大氣之光譜分析｜raw', '黑洞吸積盤之輻射機制｜raw' ]
//   },
//   { round2: [ '抓取: 來源 1 個、新文件 0、素材 0、轉錄 0、放棄 0｜線索消化 0、新來源 0' ] },
//   { calls: { rss: 2, article: 2 } }
// ]
```

---

## 用法

最小範例:以替身置換內建之 `rss` 與 `article` 抓取器,不連網、不呼叫 AI 即可跑完一輪。實際使用請照第 3 節〈快速開始〉;勿直接改本範例執行——它寫入示範資料,末行會刪除整個 `workDir`。較完整之離線示範見上方 Installation 之 Example。

```js
import fs from 'fs'
import * as WKnowledgeCapture from 'w-knowledge-capture/src/WKnowledgeCapture.mjs'

let workDir = './_demo_knowledge_capture' //知識庫根目錄(唯一必填)

//以替身置換內建抓取器(同 id 置換)
let text = '黑洞吸積盤中的氣體因摩擦而加熱，並以 X 射線輻射出重力位能。觀測者可由光譜線的輪廓推估盤的內緣位置與黑洞自旋。'.repeat(8)
let fetchers = [
    { id: 'rss', kinds: ['rss'], fetch: async () => [{ url: 'https://example.com/post/black-hole', title: '黑洞吸積盤之輻射機制', time: '2026-09-01', summary: '吸積盤之輻射' }] },
    { id: 'article', role: 'detail', match: () => true, fetch: async (doc) => ({ ok: true, text, title: doc.title, extra: { method: 'stub', adapterId: '', finalUrl: '' } }) },
]

let flow = WKnowledgeCapture.createKnowledgeCapture({
    workDir,
    data: { seedSources: [{ kind: 'rss', tier: 1, name: '範例天文部落格', url: 'https://example.com/feed', lang: 'zh' }] },
    //不展開網格、不探測線索、不開瀏覽器、不做領域發現(領域發現會呼叫 AI)
    capture: { areas: { perRun: 0 }, expand: { perRun: 0 }, browser: { perRun: 0, hygiene: false, camofox: { enabled: false } }, discover: { everyHours: 0 } },
    fetchers,
    scheduleLimitMin: 60, //排程執行上限(分鐘)
    netGuard: null, //不探測本機網路
})

let report = await flow.run() //抓取一輪
let stores = flow.openStores()
let docs = await stores.docs.select()
await flow.closeStores(stores)
console.log(report.ok, docs.map((d) => `${d.title}｜${d.status}`))

fs.rmSync(workDir, { recursive: true, force: true }) //清掉示範用之目錄
// => (日誌行之後) true [ '黑洞吸積盤之輻射機制｜raw' ]
```

---

## 概述

通用知識抓取:從 RSS、論文目錄(OpenAlex／arXiv)與網頁持續抓文章,判定正文可用才入庫,交給下游處理;來源與抓取領域可自行擴充。

- **領域中立**:預設不綁任何主題。主題範圍、知識庫稱呼、種子來源、網格主題、網格與探測之領域過濾,全由使用方給。
- **逐層可覆寫**:設定、資料、提示詞、子階段、抓取器、AI 調度層、儲存皆有預設,使用方只給要改的部分。
- **自成一體**:本套件只 import 自己的檔案與 `package.json` 所列套件;原始碼在 `src/`,下文所列檔案路徑(`core/…`、`stages/…`、`createKnowledgeCapture.mjs` 等)皆相對 `src/`(測試輔助件在 `test/tools/`,隨 npm 包發布供下游取用)。

---

## 1. 一輪做什麼

`flow.run()` 依序跑七個子階段(`cfg.stageOpts` 之鍵):

| 子階段 | 鍵 | 做什麼 | 呼叫 AI |
|---|---|---|---|
| 孤兒瀏覽器回收 | `hygiene` | 殺掉父行程已死之自家瀏覽器(預設關,`capture.browser.hygiene`) | 否 |
| 種子同步 | `seedSync` | 種子來源與網格主題寫入 `sources`／`areas`;零產出來源停用、冷卻期滿重探 | 否 |
| 來源輪抓 | `listFetch` | 挑到期來源抓清單(RSS、網格),新項目入 `docs`(`status:'new'`) | 否 |
| 全文補抓 | `detailFetch` | curl 抓全文 → 正文健全閘 → 不合格依原因重試、轉瀏覽器(Playwright／Camofox,子行程)或終態 → `raw` | 否 |
| 文件維護 | `docMaintain` | 存量依現版閘重判、段落雜湊補算、終態原文另存後自文件清除 | 否 |
| 線索擴充 | `expand` | 消化待探索線索:網站 → 探 feed;關鍵詞／主題 → Bing News＋arXiv 查詢;產出夠多才登錄為常設來源 | 否 |
| 領域清單 | `areas` | 自動領域之品質回饋;每 24 小時至多一次以 AI 判斷候選是否為新領域並給英文查詢,經 OpenAlex 驗證才啟用 | 是(席位 `capture.discover.ai`) |

文件狀態:`new`(待補全文)→ `raw`(正文可用,交下游)／`skip`(重複、彙整頁等)／`aggregated`(彙整貼文,外部連結已轉錄成新文件)／`dead`(確定抓不到)。下游處理 `raw` 後改為 `noted`／`skip`／`summarize-failed`。

### 與下游之介面

| 方向 | 內容 |
|---|---|
| 本套件 → 下游 | `docs` 中 `status:'raw'` 之文件(正文在 `text`,取得方式在 `textFrom`);記錄形狀見 `core/util/records.mjs` 之 `docRecord` |
| 下游 → 本套件 | ①文件判定後改 `status`(`noted`／`skip`／`summarize-failed`);②**待探索線索**以 `saveClues(stores.frontier, clues, { fromRef, nowIso })` 寫入(型別 `site`／`keyword`／`topic`);③(選配)筆記集合 `notes`,見 §6 |

**自我擴充之輸入**:本套件**消化**線索(`expand`、`areas`),但不從文章內容產生線索——內建管線中寫入線索者是下游(例如摘要時 AI 列出之相關網站與關鍵詞)。沒有下游、也沒有使用方寫入線索時,擴充只剩種子來源與網格主題,領域發現沒有候選。

### 產出鏈(produced)共用件

知識庫之筆記、邊、核心版本須記「哪一輪、哪個席位、實際由哪個條目成交、提示詞版本、套件版」(使用端需求,Gitea #107～#109),供依紀錄定位、成批重處理或移除。下游套件資料結構同一,故結構之組出、檢核、歷史上限與套件版取得集中於本套件,皆自主入口匯出:

| 名稱 | 做什麼 |
|---|---|
| `makeProduced(o)` | 檢核並組出 `produced`。單一產出者:`{ v:1, stamp, stage, seat, provider, promptFp?, pkg, at }`;多步產出(給 `steps`):`{ v:1, stamp, stage, pkg, at, steps:[{ role, seat, provider, promptFp? }], failures:[{ role, seat, provider, type }] }`。拒絕未知鍵與缺必填;`stamp` 必明給(輪次外為 `null`);**不呼叫 AI 之寫入**(確定性修正等)單一產出者之 `seat` 與 `provider` 須**同時明給 `null`**(語意＝該次寫入無 AI 呼叫;兩鍵仍寫入、值為 `null`;只其一為 `null` 或缺省皆拒);`at` 未給取現在(機器本地時區,格式 `YYYY-MM-DDTHH:mm:ss±hh:mm`,與時鐘物件 `iso8()` 同;有時鐘者宜明給 `clock.iso8()`);輸入無效即拋 `invalid <名稱>: must be <種類描述>`(不含輸入值);各層物件須為一般物件(wsemi `isPlainObj`:另一執行環境者亦收;陣列、類別實例、`Date`、`Map` 否)——讀取欄位時才拋錯之 Proxy 或存取器,其錯誤原樣外拋,不轉為此格式 |
| `appendProduced(rec, produced, { max = 50 })` | 回傳 `{ produced, producedHistory, producedHistoryDropped }`:每次寫入追加一筆(舊→新,最末筆即 `produced`),超過 `max` 捨去最舊並累計捨去數;不改輸入。舊記錄(無 `produced`)從頭起算、不回填 |
| `pkgIdOf(import.meta.url)` | 自模組位置往上找最近之 `package.json`,回 `name@version`(行程內快取);非 `file:` URL、祖先皆無、最近之 `package.json` 無法解析時回 `null`;傳入非 URL 字串即拋。**dist(UMD)**:Node 載入之 UMD 內 rollup 把 `import.meta.url` 改寫為該 dist 檔之 file URL,dist 位於套件目錄內,結果與原始碼下相同;瀏覽器載入之 UMD 取不到磁碟位置,回 `null` |
| `createPromptFpCache({ onFail })` → `{ promptFpOf(role, { vocab, roleOpt }) }` | 提示詞指紋之輪次快取:一個實例＝一輪。指紋即評比機制之 `planBench(role, { vocab, roleOpt }).promptFp`(`benchPromptFpOf` 對該角色內建題組以現行詞彙組出之各頁提示詞),每輪每角色(每組詞彙)只算一次;角色無內建題組者回 `null`;算不出者回 `null` 並經 `onFail(roleId, error)` 告知一次。語意為「角色內建題組＋現行詞彙組出之提示詞」之指紋(提示詞版本),不是該次呼叫實際送出內容之指紋。**角色須與 `promptFpOf` 出自同一份本套件**(已定義之角色只被定義它的那份模組認得;巢狀安裝之兩份互不認得,`promptFpOf` 以 `invalid role` 拒收)。**經 dist(UMD)取用時**內建題組檔不在打包產物旁,內建角色之指紋回 `null`(`onFail` 告知題組檔讀取失敗);要有指紋請由 `src/` 深層路徑取用 |

**輪次 stamp**:輪次執行器(`createRoundRunner`)呼叫各段時(其餘引數原樣轉交,含 `run` 之第二引數 `{ signal }`),於該段收到之 `ctx` 掛 `ctx.stamp`(14 碼,與該輪 `run.json`、`run.start.json`、日誌檔名之 stamp 同一值;`when(ctx)` 與 `run(ctx)` 皆見;子階段序列傳遞同一 `ctx` 故同見)。`scan.audit({ stores, deps, log, stamp })` 與 `afterRun({ report, summaryFile, log, deps, stamp })` 兩個回呼之引數亦帶同一個 `stamp`。輪次外(手動維運、命令列)之呼叫無 `stamp`,以 `ctx.stamp ?? null` 交給 `makeProduced`。限制:段本身為巢狀管線時其內層段之 `ctx` 不繼承 `stamp`。

下游寫入記錄時之取用範例:

```js
import { makeProduced, appendProduced, pkgIdOf, createPromptFpCache } from 'w-knowledge-capture/src/WKnowledgeCapture.mjs'

//每輪一次(下游 buildDeps 內建立,存於 deps):
let fp = createPromptFpCache({ onFail: (id, e) => log.warn(`提示詞指紋算不出(${id}):${e.message}`) })

//段內寫入時(ctx 為輪次執行器交給該段者):
let r = await ai.callJson(prompt, check, { spec: 'demo.ai' }) //r.providerId 即實際成交條目(遞補時為遞補者)
let produced = makeProduced({
    stamp: ctx.stamp ?? null,
    stage: 'note-write',
    seat: 'demo.ai',
    provider: r.providerId,
    promptFp: fp.promptFpOf(demoBenchRole, { vocab }), //角色無內建題組時為 null,自動省略
    pkg: pkgIdOf(import.meta.url),
    at: clock.iso8(),
})
let { produced: p, producedHistory, producedHistoryDropped } = appendProduced(oldRec ?? {}, produced)
await stores.notes.patch(id, { produced: p, producedHistory, producedHistoryDropped })

//不呼叫 AI 之寫入(確定性修正等):seat 與 provider 同時給 null
let fixed = makeProduced({ stamp: ctx.stamp ?? null, stage: 'note-fix', seat: null, provider: null, pkg: pkgIdOf(import.meta.url), at: clock.iso8() })

//收尾鉤子或符合度掃描回呼內寫入時,stamp 取自回呼之引數:
//cfg.afterRun = async ({ report, summaryFile, log, deps, stamp }) => { makeProduced({ stamp, … }) }
//下游自組 createRoundRunner 時,其 scan.audit 同:async ({ stores, deps, log, stamp }) => { makeProduced({ stamp, … }) }
```

---

## 2. 安裝與執行環境

```
npm i w-knowledge-capture
```

依賴套件(`dependencies`,隨本套件一併安裝):opencc-js、w-data-pipeline、w-dispatch-ai、w-dwdata-hub、w-fetch-web、w-orm-lmdb、w-playwright、wsemi。

執行秩序件(執行鎖 `acquireLock`／`inspectLock`、時間預算 `budgetOf`／`reserveOf`／`reserveMsOf`、截止公式 `deadlineMsOf`、落檔日誌 `createLogger`／`createRunLogger`、單行化 `oneline`——w-data-pipeline;AI 目錄展開 `resolveCatalogue`——w-dispatch-ai;時鐘 `genClockTZ`、子行程之 JSON 執行 `execCliJsonFile`、CLI 失敗摘要 `execCliFailDetail`——wsemi)只經 `core/runnerPackage.mjs` 以深層路徑取用,並由本套件主入口以原名轉出——下游套件經本套件取得之件即來源模組之件(同一實體;執行鎖之行程內登記表只有一份,兩份實作會互判殘留而接管)。本套件自身之檔案小工具 `readJson`、`writeFileAtomic`(wsemi `fsWriteTextAtomic` 之拋錯包裝)、`queueAge` 在 `core/util/{fileIo,queueAge}.mjs`,亦由主入口轉出。

| 外部程式 | 用途 | 沒有時 |
|---|---|---|
| curl | 全文補抓之第一層 | 必備 |
| 系統 Chrome(Google Chrome) | 瀏覽器階梯(w-fetch-web 經 w-playwright 以 `channel: 'chrome'` 啟動;見下節) | 該方法本輪斷路,可救件延後(不計失敗次數) |
| Camofox(反偵測 Firefox) | 瀏覽器階梯之後段(`capture.browser.camofox.enabled`) | 同上 |
| opencode CLI | 預設 AI 席位(免費模型,免金鑰) | 領域發現失敗,3 小時後再試(不作廢當日窗口);其餘子階段不受影響 |

金鑰(付費或 REST 供應商)放 `<workDir>/.env`(或 `cfg.envFile`),不寫在設定裡。

### 瀏覽器之啟動(經 w-playwright)

瀏覽器階梯在子行程內由 w-fetch-web 啟動 Chromium 系瀏覽器(Playwright 階),**一律經自有套件 w-playwright**;本套件不直接依賴 `playwright`／`playwright-core`,使用端也不需、不應另裝(安裝本套件即經 w-playwright 帶入其精確釘定之 playwright-core,版本見 w-playwright)。Camofox(Firefox 系)不屬 Chromium,不經 w-playwright。

1. **須安裝 Google Chrome**:Playwright 階以 `channel: 'chrome'` 啟動系統 Chrome,沒有時該方法本輪斷路、可救件延後(不計失敗次數)。要事先確認可用 `import wpw from 'w-playwright'; wpw.findSystemChrome()`(只以檔案存在判定位置,不啟動瀏覽器、不代表一定能啟動)。
2. **受管瀏覽器**(headless shell、完整 Chromium)本套件執行期不使用(套件自身之測試以 headless shell 代系統 Chrome,見 §14);同一部機器上其他工作需要時,以 w-playwright 之 `await wpw.ensureChromium()`(完整 Chromium 為 `ensureChromium({ kind: 'chromium' })`)取得,**不要用 `npx playwright install`**(依賴樹中他版被提升時會下載到不同版本之瀏覽器)。離線機器:於可連網之機器以同版 w-playwright 取得後,把 Playwright 之瀏覽器資料夾複製過去,並以環境變數 `PLAYWRIGHT_BROWSERS_PATH` 指向它(須在載入本套件前設定)。
3. **守門參數與原因**:Windows 上 Chromium 153 起,每啟動一個新的瀏覽器根行程,即以無效密碼替目前使用者呼叫一次 `LogonUser`(安全性紀錄 4625、錯誤密碼次數加 1);本機原則若為 10 分鐘內 10 次即鎖定帳號,而本套件的瀏覽器階梯每次啟動各是一個新根行程。w-playwright 因此於**每次啟動**之命令列恰給一串 `--disable-features=<Playwright 預設清單>,AutofillAiWalletPrivatePasses,<呼叫端自給者>`(停用該 Chromium 功能後不再發生),並以 `ignoreDefaultArgs` 去掉 Playwright 自帶的那一串(Chromium 對多串只取最後一串);不提供停用此守門之選項。守門之效果依 w-playwright 之說明所載,已於 Google Chrome 157、Microsoft Edge 157、Playwright 1.64.1 之完整 Chromium(皆無頭)驗證錯誤密碼次數增量為 0;其餘瀏覽器版本與有頭模式未驗證,Chrome 自動更新後請先依 w-playwright 之說明確認,再連續執行會啟動 Chrome 之工作。
4. **不支援之環境變數**:`PWDEBUG`(inspector 模式之值)與 `SELENIUM_REMOTE_URL` 會使守門失效,w-playwright 一律拒絕啟動;子行程繼承行程環境,故執行本套件的行程不得設定它們。
5. **執行期登入守門(選用)**:環境變數 `W_PLAYWRIGHT_LOGON_GUARD` 設為非空且非 `0`／`false` 時,w-playwright 於每次啟動真 Chrome／Edge／完整 Chromium 之前讀目前使用者之錯誤密碼次數,≥1 即拒絕啟動(只應在 Windows 開啟;細節見 w-playwright 之說明)。
6. **啟動被拒或失敗之處置**:w-playwright 之錯誤訊息為固定詞彙(`browser launch failed`、`browser launch timed out`、`unsupported environment`、`logon guard` 等,不含 Playwright 原錯誤之命令列與路徑);w-fetch-web 之失敗結果另帶 `launchCode`。瀏覽器階梯將之判為**環境失敗**——該方法本輪斷路、可救件延後、不計失敗次數,與 Chrome 未安裝同一處置(判定在 `isEnvFailure`)。

### OpenAlex API 金鑰與 429

OpenAlex 自 2026 年起,**不帶金鑰之請求共用同一網路 IP 每日 US$0.10 額度**(回應 `meta.notice`),超額回 HTTP 429;免費金鑰(不需付款方式)每日 US$1、UTC 00:00 重置([官方文件](https://help.openalex.org/api/authentication/))。本套件連 OpenAlex 的三處(網格來源、領域發現之驗證、原文回溯之 DOI 批次與題名搜尋)共用同一組金鑰:

- **設定只放環境變數名,值放金鑰檔**:`capture.services.openAlex.apiKeyEnv`(預設 `'OPENALEX_API_KEY'`)所指之變數,自 `cfg.envFile`(預設 `<workDir>/.env`,與 AI 金鑰同一檔)讀入,不污染 `process.env`、不入設定與 `info()`。金鑰檔不存在、檔內無該變數或值為空 → **不帶金鑰,請求與加入金鑰支援前逐字相同**;`apiKeyEnv: ''` 明確不使用(即使檔內有該變數)。
- **值可為逗號分隔之多把**(各把有各自的每日額度),如 `OPENALEX_API_KEY=keyA,keyB`:拆逗號、去前後空白、去空、去重(保序)。**逗號相連之整串不是一把金鑰**——OpenAlex 對無效金鑰回 HTTP 401(`Invalid or missing API key`),不會退回無金鑰額度。
  - **429 換把**:當前把回 429 → 立即換下一把再送(不等待);**所有可用之把都 429 才算這一次 429**(走上述連續計數),其後才走既有之等待與 `maxRetries`。每一次嘗試是一輪(每把至多一次),故單一請求之呼叫次數上限為 `(maxRetries+1)×把數`。當前把只記在行程內(不落地);多個請求同時收到 429 時只換一把。
  - **401／403 標記無效**:該把於本行程標記無效、不再使用並換下一把;日誌 WARN 一次,字樣 `OpenAlex 金鑰無效（狀態碼 401）：<變數名> 之第 N／M 把不被接受…`(寫明變數名與狀態碼,不印值)。**全部把都無效**時,請求結果為 HTTP 401／403(`message` 指明金鑰無效、`invalidKey: true`、不標 `quota`、**不計入 429 連續計數**),此後不再送出 OpenAlex 請求,也不默默退回不帶金鑰;須修正金鑰檔並重啟(金鑰於建構時讀入)。已知限制:403 也可能出自非金鑰之原因(如站方暫時封鎖),本套件一律視為金鑰被拒。
  - 5xx、curl 錯誤:同把重試,不換把;其他 4xx:不重試、不換把。
  - 單把之行為除 401／403 外與改前相同。`logContract` 的 `CAPTURE_LOG_MUST_SEE` 新增 `OpenAlex 金鑰無效`(巡檢須列出)。
- **帶法**:`api_key=` 查詢參數(官方:與 `Authorization: Bearer` 標頭「Both work identically」;內建抓取函數 `fetchWebByCurl` 不提供自訂標頭,故用查詢參數)。金鑰不入日誌、處置帳、事件、拋出之錯誤與 stderr:請求結果之訊息一律遮罩(wsemi `maskDiagText`),並自行重試以避開 `fetchWebByCurl` 重試時把網址寫到 stderr。已知限制:`curl` 執行期間金鑰在本機行程清單的命令列可見(標頭亦同)。自訂 `fetchWebByCurl`(各階段 `opt` 注入者)收到含金鑰的網址,其記錄須自行遮罩。
- **`netGuard` 本機網路探測不帶金鑰**(只看可達,429 亦算可達)。
- **429 的訊息固定**:`OpenAlex HTTP 429：每日額度用盡或每秒請求超限（每日額度於 UTC 00:00 重置）`(官方:429 有兩因——超出每日額度,或超出每秒上限〔無金鑰 10、有金鑰 30 次/秒〕;後者等一下重試即過)。網格遇 429 仍切 arXiv,另記一行同字樣之警告、來源標 `_oaQuota`、report 的 `detail.gridOaQuota` 計其數;領域驗證遇 429 之 `reason` 為此字樣(暫時性,不冷卻)。
- **原文回溯連續 3 次 429 即停止 OpenAlex 回溯**(DOI 批次與題名搜尋;各次已含一次重試,每秒上限之 429 不會連續三次):回傳 `quotaStop: { after, unprocessed, byMethod, message }` 列明原因與未處理篇數;遭 429 與尚未發出請求者皆**不入處置帳**,額度恢復後不加 `retry` 直接續跑。arXiv 與網頁回溯不受影響;非連續之 429(中間夾其他結果)不停止,該批／篇照舊記 `fetch-failed`(訊息為上列固定字樣)。
- 使用端:`refetchSources(deps, …)` 的金鑰自 `deps.envFile` 讀(傳 `flow.info().envFile`),或直接給 `deps.openAlexAuth`(`createOpenAlexAuth(金鑰陣列, { envName })` 之產物)。**API 變更**:`openAlexApiKeyOf` 回傳金鑰**陣列**(無金鑰為 `[]`,原為字串),`createOpenAlexAuth` 只收陣列(字串等舊形狀拋 `TypeError`,不回顯值),不留相容分支;直接呼叫這兩個匯出者須隨之改。

---

## 3. 快速開始

```js
import * as W from 'w-knowledge-capture/src/WKnowledgeCapture.mjs'

const flow = W.createKnowledgeCapture({
    workDir: 'd:/my-kb', //唯一必填
    data: {
        seedSources: [{ kind: 'rss', tier: 1, name: '範例來源', url: 'https://example.com/feed', lang: 'en' }],
        gridTopics: [['圖神經網路', 'graph neural network']], //[標籤, OpenAlex 英文查詢]
        vocab: { kbLabel: '機器學習知識庫', domain: '機器學習' }, //皆選填;未給 domain 即不限主題
    },
    scheduleLimitMin: 60, //每輪時間上限(分),據以推導整輪預算與鎖之陳舊期限
})
const report = await flow.run()
console.log(report.ok, report.summaryFile)
```

`createKnowledgeCapture` 回傳 `{ run, openStores, closeStores, info }`:`run` 跑一輪;`openStores`／`closeStores` 給維運工具開關集合;`info()` 揭露生效之目錄、設定、時鐘、AI 調度層、時間預算與集合名(與管線同一來源)。

**設定錯誤一律在建構期拋錯**:`cfg` 與設定(`ai`、`capture`)之不認得鍵、型別或值域不合、AI 席位引用不存在之條目 id、時區無效、樣式無法編譯——都不會靜默改用預設(訊息含完整路徑,如 `settings.capture.articles.perRun …`)。

---

## 4. 覆寫點一覽

| 層 | cfg 鍵 | 預設 |
|---|---|---|
| 路徑 | `workDir`(必填)、`dirs`(逐鍵:`db`、`log`、`tmp`、`state`、`knowledge`) | `<workDir>/db` 等 |
| 管線名 | `name`(日誌之管道名與執行摘要 `run.json` 之 `name`;非空字串) | `'知識抓取'` |
| 時鐘 | `timeZone`(IANA 時區;日誌時間戳、檔名、「今日」之基準)、`clock`(整組置換) | `'Asia/Taipei'` |
| 語言 | `lang`(BCP 47 代碼;`core/locale.mjs` 之 `resolveLocale`):提示詞之輸出語言句、正體標準 CS12 之適用(只有繁體中文有字形標準——其餘語言掃描逐件列「不適用」、入庫不轉字形)、概念鍵之繁簡折疊(中文才折)、slug 之字元政策(中文收漢字與拉丁,其餘收任何文字)、調度層事件時刻之數字格式。每輪依賴 `deps.locale` 與 `info().locale` 為解析後之 `{ code, label, han, script, slug }`;純函數(如 `saveClues`、`auditCaptureStandards`)收 `locale`,未給即正體 | `'zh-TW'` |
| 設定 | `ai`、`capture`(兩段;組逐層合併,見 §5) | `core/settingsDefault.mjs` |
| 資料 | `data`:`seedSources`、`gridTopics`、`vocab` | 空清單 |
| 提示詞 | `prompts.area`(見 §7) | 內建通用提示詞 |
| 子階段 | `stageOpts.<鍵>`(各子階段之 opt,含動作鏈 `tap`;契約欄位 `enabled:false` 停用、`when(ctx)` 條件執行〔可為 async,須回布林〕,每個子階段皆收)或 `stages`(整組自訂,與 `stageOpts` 擇一) | 七個內建子階段 |
| 抓取器 | `fetchers`(同 id 置換、新 id 追加)、`siteAdapters` | rss／grid／article／links／browser |
| AI | `aiAdapter`(整組置換)、`aiOptions`(內建調度層之建構選項:`providerPick`、`exes`、`persistStore`、`usageCounter`)、`envFile`、`aiWorkspace` | 內建調度層(w-dispatch-ai) |
| 儲存 | `lmdb`:`WOrm`、`path`、`db`、`cls`(集合名);`notes`;`dedup` | w-orm-lmdb、`<workDir>/db`、`'knowledge'` |
| 時間與鎖 | `scheduleLimitMin`、`deadlineMs`、`lockStaleMs`、`lock` | 預算 50 分、鎖 `<workDir>/tmp/run.lock` |
| 其他 | `conceptFold`(繁簡折疊:`false` 停用、函數自訂、`true` 內建、未給依 `lang`——中文折、其餘不折;同一行程只用一組,見〈已知限制〉)、`netGuard`(本機網路判斷;`null` 不判斷)、`logFactory`、`afterRun`(收尾鉤子) | 內建 |

可用鍵之全集在 `createKnowledgeCapture.mjs` 之 `CFG_KEYS`、`DATA_KEYS`、`PROMPT_KEYS`、`COLLECTION_KEYS`。

**相對路徑於建立當下定案**:`workDir`、`dirs`、`lock`(字串)、`aiWorkspace`、`lmdb.path` 以建立當下之 cwd 為基準,`envFile` 以 `workDir` 為基準;建立後行程切換工作目錄不影響讀寫之位置。已為完整路徑者原樣,不消去其中之 `..`。`info()` 回報的即實際使用之絕對路徑。

---

## 5. 設定(`ai`／`capture`)

設定只有兩段:`ai`(AI 調度層)與 `capture`(抓取,依抓取三要點分組:要點 1 各網站之文章抓取、要點 2 領域清單、要點 3 自動擴展,另有外部服務端點與檢定標準)。

**合併規則**:**組**(物件,如 `capture.articles`、`capture.browser.camofox`)逐鍵遞迴合併——給了的鍵取代預設、其餘沿用;**葉**(席位物件 `capture.discover.ai`、樣式陣列、函數、`ai.providerTimeouts`、`ai.extraProviders`、`ai.pools`、`ai.providerLimits`)整個取代、不逐層合併。完整鍵、型別與註解以 `core/settingsDefault.mjs` 為準(`CAPTURE_DEFAULT`／`CAPTURE_SCHEMA`／`AI_DEFAULT`／`AI_SCHEMA`);下表列常調者(鍵為 `capture.<組>.<鍵>`)。

```js
createKnowledgeCapture({
    workDir,
    capture: {
        articles: { perRun: 40 },                              //只改所給之鍵
        browser: { camofox: { enabled: false } },              //巢狀組逐層合併:其餘 browser 鍵沿用預設
        discover: { ai: { use: 'oc:opencode/big-pickle' } },   //葉(席位)整個取代:不與預設之 fallback 合併
    },
    ai: { cooldownMs: 600000 },
})
```

| 組 | 鍵 | 預設 | 意義 |
|---|---|---|---|
| `sources`(要點 1) | `perRun` | 6 | 每輪輪抓之 rss 等來源數 |
| | `itemsPerSource` | 8 | 每來源最多取用新項目數 |
| | `minIntervalMs`／`listTimeoutMs` | 21600000／120000 | 同一來源最短重抓間隔／list 抓取器逾時 |
| | `concurrency` | 1 | 同時輪抓之來源數(>1 以波次並行;0／1 串行) |
| | `maxConsecFails`／`maxConsecEmpty` | 8／5 | 連敗、自動來源連空即停用(`maxConsecFails:0`＝永不因連敗停用,來源由宿主管理時) |
| | `cullMinJudged`／`lowYieldRate` | 6／0.1 | 零產出淘汰之樣本數／低產出排後門檻 |
| | `reprobeDays`／`reprobePerRun` | 30／3 | 停用來源與暫停之自動領域冷卻重探 |
| `articles`(要點 1) | `perRun` | 27 | 每輪最多補抓幾篇全文;**下游每輪容量須 ≥ 本值＋`browser.perRun`(瀏覽器分流停用即 `browser.perRun:0` 時計 0)＋`areas.perRun × sources.itemsPerSource`**(推導式見 `captureCapacityOf(capture, { stageOpts })`;名額鍵在 `cfg.stageOpts` 覆寫者須一併交入,`sources.itemsPerSource` 為 0 者回 `Infinity`) |
| | `timeoutMs`／`maxTextChars` | 30000／20000 | 單篇抓取逾時／單篇入庫上限 |
| | `archiveText` | true | 原文另存(CS13);`false` 即不另存、終態瘦身亦不清正文(速報類不需回溯時) |
| | `maxTries` | 3 | 試滿即 `dead` |
| | `retryBackoffHours` | 6 | 暫時性失敗之退避:第 n 次失敗後 `本值×4^(n-1)` 小時內不再取(0＝不退避) |
| | `aggregatorLinksPerDoc` | 12 | 彙整貼文最多轉錄幾條外部連結 |
| | `skipTitlePatterns` | 通用彙整頁標題樣式 | 標題確定為例行彙整頁者不補全文、改走連結轉錄;`RegExp` 或 `{ p, f }` 之陣列,**給了即整份取代預設** |
| `browser`(要點 1) | `perRun`／`maxMs` | 6／240000 | 每輪瀏覽器篇數與時間上限(`perRun:0` 停用瀏覽器) |
| | `navTimeoutMs` | 20000 | Playwright 導航逾時 |
| | `camofox.enabled`／`camofox.port` | true／19417 | 階梯是否含 Camofox／其埠(1～65535;同機有其他 w-fetch-web 使用者時埠須錯開) |
| | `hygiene` | false | 孤兒瀏覽器回收(會掃整台機器之行程) |
| `network`(要點 1) | `probeUrls`／`probeTimeoutMs` | `null`／8000 | 本機網路判斷之探測端點(`null`＝取 `services` 三個端點基底之原點;`[]`＝不判斷)／逾時 |
| `areas`(要點 2) | `perRun`／`maxActive` | 3／60 | 每輪網格(領域查詢)來源數(與 `sources.perRun` 分開挑)／啟用中領域上限 |
| | `minFreshRate` | 0.2 | 自動領域之 grid 來源近 5 次新件率低於此即暫停 |
| | `openAlexFields` | `''` | 網格與領域驗證之 OpenAlex field id 白名單(`'17\|26'`);空＝不限 |
| | `arxivCategories` | `[]` | **網格遞補**(OpenAlex 失敗時)查 arXiv 之類別;空＝不限 |
| `expand`(要點 3) | `perRun`／`maxPending` | 12／2000 | 每輪消化線索數／待探索上限 |
| | `arxivCategories` | `[]` | **線索探測**查 arXiv 之類別;空＝不限(與 `areas.arxivCategories` 各自獨立) |
| `discover`(要點 3) | `everyHours` | 24 | 領域發現間隔(0＝停用自動發現) |
| | `newPerDay` | 2 | 每日新增自動領域上限 |
| | `minHits` | 200 | 驗證:OpenAlex 計數下限 |
| | `windowDays`／`minSupport`／`minClueDocs` | 30／20／3 | 候選統計窗(天)／主概念支持數下限／線索提及之相異文件數下限 |
| | `candidatesPerCall`／`rejectCooldownDays` | 8／30 | 每次交 AI 判定之候選數上限／驗證未過之冷卻天數 |
| | `ai` | 見 §8 | 領域發現之席位;`null`＝無席位、不發現(不用 AI 時) |
| `services` | `openAlex.base`／`openAlex.mailto` | 公開服務／`''` | OpenAlex 端點基底與禮貌池信箱(網格、領域驗證、原文回溯共用;`''` 不帶) |
| | `openAlex.apiKeyEnv` | `'OPENALEX_API_KEY'` | OpenAlex API 金鑰之**環境變數名**(非金鑰值;值自 `cfg.envFile` 讀,**可為逗號分隔之多把**,429 換把、401／403 標記該把無效);檔內無該變數或值為空 → 不帶金鑰;`''` 明確不使用。見 §2「OpenAlex API 金鑰與 429」 |
| | `arxiv.base`／`bingNews.base` | 公開服務 | 測試可指向本機假站台 |
| `standards` | `minTextChars`／`minFallbackChars` | 300／300 | 正文最少字數(curl 與瀏覽器同一把尺)／feed 摘要退路之最少字數 |
| | `maxSaneChars` | 300000 | 正文合理上限(逾之判格式雜訊) |
| | `placeholderPatterns`／`paywallPatterns` | `[]` | 健全閘之追加樣式(`RegExp` 或 `{ p, f }`;接在內建偵測器之樣式之後) |
| | `detectors` | `null` | 健全閘之偵測器陣列(有序;`null`＝內建 `GATE_DETECTORS_DEFAULT`;給了即整組取代,見 §9「牆頁與佔位之新判準」) |
| | `sameContent`／`titleMismatch` | true／true | 同一內容判定(CS10)、記錄標題對正文(CS2)之開關;關閉者不判、不算,符合度掃描列為停用 |
| | `healthRecheckPerRun`／`paraKeysPerRun` | 500／2000 | 存量健全閘重判／段落雜湊補算之每輪上限 |
| | `scanEachRun` | false | 每輪結束掃一次可確定性判定之標準,計數入 `run.json`(大庫耗時) |

`ai` 段(與 `capture` 並列,不含席位):

| 鍵 | 預設 | 意義 |
|---|---|---|
| `timeoutMs`／`maxRetries`／`cooldownMs` | 300000／0／900000 | 單次逾時／同家不重試／限流冷卻 |
| `providerTimeouts`／`extraProviders` | `{}`／`[]` | 逐條目逾時／自帶條目(同 id 逐欄覆蓋內建) |
| `pools` | `{}`(不開) | 免費池當日額度:`{ oc: { log: 'auto'｜日誌路徑, resetUtcHour: 0 } }` 即開(見 §8) |
| `healthStreak` | `0`(不開) | 供應商健康降序:連續幾次整組皆敗即降至鏈尾(見 §8) |
| `providerLimits` | `{}`(不剔除) | prompt 長度上限之逐條目覆寫 `{ 條目 id: 字元數 }`(見 §8) |

後三鍵為多角色高頻呼叫而設,預設之值即關閉(抓取每日至多一次 AI 呼叫);降序皆經冷卻機制,`cooldownMs` 為 0 時無降序效果。

`capture.sources` 另有函數鍵 `isAutoSource`、`extraPatchOf`(自動來源判定、網格 cursor 前進;函數為葉,給了即整個取代)。

**值域**:整數之鍵至多 4294967295;逾時之鍵(`ai.timeoutMs`、`ai.providerTimeouts` 各值、席位之 `timeoutMs`／`minAttemptMs`／`budgetMs`、`capture.sources.listTimeoutMs`、`capture.articles.timeoutMs`、`capture.browser.navTimeoutMs`、`capture.network.probeTimeoutMs`)至多 2147483647(計時器之上限;逾者計時器立即觸發)。設定只收數字,不收數字字串;不合者於啟動期拋錯。設定未經 `resolveSettings` 而直接交給子階段者,篇數與間隔之鍵於該段開工時檢核(此處另收數字字串),不合即拋,先於任何讀取與抓取。

---

## 6. 資料(`cfg.data`)與儲存

| 鍵 | 形狀 | 說明 |
|---|---|---|
| `seedSources` | `[{ kind:'rss', tier, name, url, lang }]` | 靜態種子;自種子檔移除者暫停(可逆)。每項須含非空 `kind`、`url`(建構期驗) |
| `gridTopics` | `[[標籤, 英文查詢], …]` | 網格主題 → 種子領域與其網格來源(OpenAlex 查詢,失敗遞補 arXiv)。每項須為字串對(建構期驗;寫成字串陣列或物件會拋錯) |
| `vocab` | `{ kbLabel?, domain?, conceptRenames?, conceptAliases? }` | 知識庫稱呼、主題範圍(提示詞注入)、概念改名與別名;其他鍵拋錯 |

**集合**(LMDB,`cfg.lmdb.cls` 可改名;資料形狀與狀態機與既有知識庫相同,共用庫不必遷移):`docs`(文件)、`docTexts`(原文另存)、`sources`(來源)、`frontier`(待探索線索)、`areas`(領域)、`notes`(選配)。

**`cfg.notes`**(預設 `false`):給 `true` 或集合名才開 `notes`。開啟後,領域發現另以筆記之主概念為候選,原文回溯以「被筆記引用者」為對象;未開時兩者只依線索與文件。筆記由下游寫入,本套件只讀其 `docId`、`createdAt`、`title`、`concepts`、`extractedAt`,一律經 `core/stores/noteFields`(`noteConceptsOf`:依序、以概念鍵去重,第一個為主標籤——下游之選題經其抓取埠取同一函數)。

---

## 7. 提示詞

本套件只有一個 AI 角色:**領域發現**。

```js
createKnowledgeCapture({
    workDir,
    prompts: {
        //candidates:[{ label, kind, support, growth, samples }], areas:[{ label, query }]
        //ctx:{ kbLabel, domain, contract, defaultPrompt }(defaultPrompt(candidates, areas)＝內建提示詞,可包裝而不必重寫)
        area: (candidates, areas, ctx) => `你是${ctx.kbLabel}的領域規劃員…（標籤 ${ctx.contract.labelMin}～${ctx.contract.labelMax} 字）`,
    },
})
```

- 覆寫的是「怎麼問」;**輸出驗證不隨覆寫改變**:每項須有 `index`、`covered`、`why`;未涵蓋者另須 `label`(`AREA_CONTRACT.labelMin`～`labelMax` 字)與英文 `query`(`queryMinWords`～`queryMaxWords` 詞)。不合者不落地。
- `AREA_CONTRACT` 為凍結物件,覆寫者據 `ctx.contract` 寫數字,不要另抄。
- 更深的置換:`createAreaDomain({ vocab, buildPrompt })` 產生之物件可經 `stageOpts.areas.domain` 整組換掉。

---

## 8. AI 調度

- **預設席位全為免費模型**:`capture.discover.ai = { use: 'oc:opencode/mimo-v2.6-flash-free', fallback: ['oc:opencode/big-pickle'] }`。付費家請自行加在 `fallback` 尾端(席位為葉,覆寫時整個取代,須連同要保留之 `fallback` 一併給)。免費模型之目錄會隨供應方變動,實際可用之條目以 `opencode models` 之輸出為準。
- **席位不在 `ai` 段**:`ai` 只管調度(逾時、冷卻、自帶條目);席位由呼叫端於 `callJson` 之 `callOpt.spec` 給(領域發現傳 `settings.capture.discover.ai`)。調度層沒有預設席位,未給 `spec` 即回「席位無法解析」。
- 條目 id 只能引用 w-dispatch-ai 內建目錄(`src/providers.mjs`)或 `ai.extraProviders` 所列者;**w-dispatch-ai 升版後若目錄刪了 id,建構期即拋錯**。
- 呼叫量:每 24 小時至多一次(`capture.discover.everyHours`),每次一條遞補鏈。
- 失敗不作廢窗口:`min(發現間隔, 3 小時)` 後再試;不退回關鍵詞抽取。本機網路不通時不算 AI 之失敗。
- **整組置換**:`cfg.aiAdapter` 給一個具 `callJson(prompt, check, { spec, budgetMs?, shouldStop? })` 之物件,回傳 `{ ok, data, error, providerId, attempts, skipped, errors }`;`validateSeats`、`drainStats` 選用。下游總組裝另需其他函數者(如工作流入口之 `getWkf`／`seatSpec`)以 `checkAiAdapter(aiAdapter, { need })`／`buildAiAdapter({ …, need })` 宣告(預設只需 `callJson`,字樣不變);宣告了 `need` 時內建調度層亦須具之(如漏開 `workflow` 即於組裝期拋錯)。
- **安裝端之資產以建構選項給**(`createAiAdapter({ ai, …, providerPick, exes, persistStore, usageCounter })`;不進 `ai` 段之 schema——下游套件恆以席位呼叫,不收供應商池之設定):`providerPick` 為可用池(只展開所列、依序;席位引用未列者啟動期附「未列於 ai.providerPick」)、`exes` 為逐 kind 之 CLI 執行檔路徑、`persistStore`(`{ get, set }`)為游標與冷卻之跨行程持久層、`usageCounter`(`{ onEvent, today }`)為逐日用量——檔名與落點屬安裝端;未給即行程內。`aiUsageToday()` 回今日用量與 `chain`(可用條目依序之「id×金鑰數」)、`providers`(`{ id, kind }`,不帶金鑰)、`skipped`(缺金鑰而停用者);能力預篩後無條目可送之失敗另帶 `oversize: true`。本層為四套件之獨立組裝與下游總組裝共用之唯一實作(下游以 `buildAiAdapter` 建同一實作)。
- **回覆取最後一段合格之 JSON**:`callJson` 先去除回覆之終端控制序列(色碼、清行、游標移動與顯隱、標題等),略過 JSON 字串以外之圍欄標記(三個反引號,可帶 `json` 字樣;字串值內者屬內容,原樣保留),再把其中之完整 JSON 片段由後往前交 `check`,取第一段 `check(d) === true` 者(`pickJsonReply`;`check` 回字串＝不合格之原因,記入 `errors`)。模型先回一段、再寫「更正如下」回完整一段時取後者;前言之括號(「依意見 [3]」)與尾隨說明之小片段由 `check` 篩掉——**故 `check` 須驗到項目之形狀**(只驗「是陣列」會取到尾隨之 `[3]`)。全部不合格即換下一家;多段皆不合格時原因註明段數與末段之原因。`jsonFragmentsOf`／`pickJsonReply` 亦具名匯出,自建調度層可用同一判準。輸出契約為「含固定鍵之物件(可能被包一層)」之多棒工作流,各棒之解析用 `pickKeyedJson(text, keys, accept, { looseParse })`:自每個 `{` 起配對(雙／單引號皆為字串)、只收含任一 `keys` 之物件(其內不另列;不含鍵之外包物件往內找)、JSON 不成時以呼叫端注入之寬鬆解析(如 JSON5 之 `parse`;本套件不依賴之)再試,選取規則與 `pickJsonReply` 同一份(由後往前取第一個 `accept(物件) === true` 者;皆不合格取最後一個含鍵者;無則 `null`);不去終端控制序列、不略過圍欄標記(字串值之內容原樣;一個物件被切成兩個圍欄者取不到)。
- **高頻呼叫之機制(預設全關,抓取不用;供下游套件如批次摘要開啟)**:未開時行為、結果形狀與錯誤字樣皆與上述相同。
  | 機制 | 開法 | 效果 |
  |---|---|---|
  | 截斷放行與部分接受 | 建構選項 `acceptTruncated: true`;逐次 `callOpt.acceptTruncated` 布林值優先 | REST 截斷(finish_reason=length)交驗證裁決,未閉合之尾段搶救前段完整項目(`salvageTruncatedArray`)而為最後一段,成功帶 `truncated: true`;外包物件之截斷會被救成內層陣列,全有全無之輸出請逐次關閉 |
  | 避開 | `callOpt.avoid: [條目 id]` | 本次不打所列條目;避開後無條目則不避 |
  | 失敗預覽 | 建構選項 `preview: true` | 失敗形狀另帶 `preview`(最後一次失敗嘗試之 stdout 前 120 字;未送出者為 `''`) |
  | 免費池當日額度 | `ai.pools.oc` | opencode 日誌回報當日額度用盡之 opencode 條目降至鏈尾(不移除)至每日重置(經 w-dispatch-ai 之 `coolEntry` 以 reason `quota` 寫冷卻:固定視窗、不動 n);本行程見其成交即恢復;`onPool` 每條目一次 |
  | 供應商健康降序 | `ai.healthStreak` 正整數 | 連續 N 次整組皆敗即降至鏈尾、`onHealth` 回呼;回傳另帶 `health`,`drainStats` 與 run.json(`ai.health`)附健康摘要。連敗由 w-dispatch-ai 以 `coolAfterFails`(＝`ai.healthStreak`)持久計於 `persistStore`(**跨行程累計**:每輪一個新行程之呼叫端也累計得到門檻;成交歸零;觸發後不歸零)、只計實際送出且非全 `params`、非整組沒額度之組盡;本層只觀察(`onHealth` 由 `cooled` 之 reason `streak` 驅動,視窗內之重申不重複回呼;`health.snapshot().streak` 讀 `streakOf`)。`ai.cooldownMs` 為 0 時不計。本套件預設 0＝不開(高頻呼叫之下游總組裝於其 ai 段預設另給) |
  | 冷卻加長 | `ai.cooldownGrowth`(≥ 1,預設 1)、`ai.cooldownMaxMs`(正整數,預設 24 小時) | 條目於冷卻視窗外再觸發時 n+1,有效視窗＝min(`cooldownMs` × `cooldownGrowth`^(n−1), `cooldownMaxMs`);成交刪紀錄;額度用盡(`quota`)與鏈首被封頂(`budget`)為固定視窗。每小時一輪之呼叫端可設 4／4 小時(`callJson` 與工作流入口皆轉傳) |
  | prompt 長度能力預篩 | `ai.providerLimits`(逐條目上限,恆生效);建構選項 `capability: true` 另計條目固有上限(條目自帶 `maxPromptChars`;kind 之固有上限表目前留空——antigravity 自 w-dispatch-ai 1.0.80 起超長 prompt 改自 stdin 傳送〔需 agy ≥ 1.1.15〕,不再剔除) | 呼叫前剔除放不下之條目(鏈序不變;全部放不下即失敗不送出);`onOversize` 每條目一次;`validateSeats` 對全鏈皆有上限之席位回警告 |
  | 多棒工作流之呼叫入口 | 建構選項 `workflow: true` | 另回 `getWkf()`(w-dispatch-ai 工作流之 `callAi`／`runFanout`,快取;與 `callJson` 共用游標、冷卻、健康、用量與工作目錄之確保;定義表去掉條目逾時;呼叫端之 `onEvent` 串在本層之後、不取代;整鏈皆敗且本機網路不通者回 `skipped:true, netDown:true`)與 `seatSpec(seat, promptLen)`(依長度預篩遞補鏈〔判準與計帳同 `callJson`〕、全放不下回 `null`;帶席位之 `timeoutMs`〔未給取留存條目之最大〕、`budgetMs`〔未給＝逾時×留存數〕、`minAttemptMs`〔未給者取 min(20 秒, 逾時之一半),同 `callJson`——預算不足 20 秒之席位否則一次都不送出〕) |
- 上表之免費池額度、健康降序、能力預篩開啟時,總組裝把事件各以 WARN 一行寫入當輪日誌(字樣「供應商額度：」「供應商健康：」「供應商能力：」;未開即無;並發時寫入最近開始且仍在執行之輪;注入 `cfg.aiAdapter` 時不接)。前兩者屬常態(已列日誌契約 `CAPTURE_LOG_KNOWN`),逾長剔除須看見故不列。
- 未開免費池額度時:opencode 免費額度用盡,該次呼叫會等滿逾時,之後移到鏈尾(`cooldownMs`)。
- **`callJson` 之 `skipped` 依遞補層之結果**:`errorType` 為 `budget`(含嘗試被本次期限封頂而整鏈已用盡之 `budget-cut`)／`aborted`,或本機網路不通(建構之 `isNetDown` 轉交遞補層為 `envDown`;為真時另帶 `netDown: true`,且本次之冷卻 n 與連敗遞增不落定)。`callOpt.shouldStop` 只在嘗試之間中止,不再於事後把「各家皆試過而失敗」改判為 `skipped`——要讓被整輪截止切斷之嘗試不計失敗,請以 `callOpt.budgetMs` 給剩餘時間(`castBudgetMs`:≤0＝已無時間、不送出)。`attempts` 計入被封頂(`budget-cut`)與脈絡過長(`context-too-long`)之嘗試;`errors` 與 `drainStats` 之被封頂者記為 `budget-cut`。
- **扣保留之 AI 呼叫之唯一包裝**(下游套件之選配段用):`reservedAiCallOf(call, gate, { firstMs })` → `(prompt, check, callOpt) =>` `call` 之回傳(**不是 async**:同步拋出照同步拋出)。進門:`gate.shouldStop(本次進門門檻)` 為真即不送出、回 `{ ok:false, data:null, error:'ABORTED', providerId:'', attempts:0, skipped:true, errors:[] }`;本次進門門檻＝`callOpt.startMs`(正數;不轉交 `call`)與 `firstMs` 取小,未給即 `firstMs`(`firstMs` 0＝未保留,只看整輪逾期)。鏈內:交 `call` 之 `shouldStop`＝呼叫端之 `shouldStop() === true` 或 `gate.shouldStop(aiChainStepMsOf(本次進門門檻, callOpt.spec))`(＝min(進門門檻, 席位 `minAttemptMs` 否則 60 秒))。預算:`budgetMs`＝min(`castBudgetMs(callOpt.budgetMs)` ?? ∞, `gate.remainingMs()`)。不加 `minAttemptMs`(席位之值照舊由 `spec` 交調度層)。`gate` 只需 `shouldStop(ms)`／`remainingMs()`(w-data-pipeline 之 `reserveOf`、本套件之 `stageReserveGateOf` 皆合)。段之開工門檻以 `captureCallMsOf(settings, 席位或席位陣列)` 估(陣列取各席之最大;席位 `timeoutMs` 優先)。
- **CLI 讀取哪些檔由 CLI 決定,本層不干預**:CLI 型條目本即開放讀寫(`aiWorkspace` 只把寫入隔離在工作目錄)。例如 opencode 會自工作目錄往上讀 AGENTS.md(無則 CLAUDE.md),並讀 `~/.claude/CLAUDE.md`——工作目錄在某專案底下時,模型會帶著那個專案的規則與主題作答(實測)。要量不受其影響之能力(例如通用題組之評分),把 `aiWorkspace`／評分之 `--out` 放在沒有這些檔之目錄樹,或用 REST 條目。條目自帶之 `env`(`ai.extraProviders` 同 id 覆寫)原樣傳給 CLI。

---

## 9. 擴充點

| 要做的事 | 作法 |
|---|---|
| 加一種來源 | `cfg.fetchers` 加 `role:'list'` 之抓取器(`kinds` 宣告來源種類),種子給該 `kind` |
| 某站正文另有取法 | `cfg.siteAdapters`(同 id 置換套件自帶、其餘排前);格式同 w-fetch-web 之站台 adapter,另可帶 `module`(模組規格:`import.meta.url`、絕對路徑或套件名;`export` 指具名匯出)——帶 `module` 者瀏覽器階梯之子行程亦載入,不帶者只作用於主行程之 curl 層 |
| 牆頁、佔位、付費牆之新判準 | `capture.standards.detectors`:有序偵測器陣列,給了即整組取代(含順序);追加寫 `[...GATE_DETECTORS_DEFAULT, mine]`、換掉某一個以 `id` 篩掉內建再放自己的、外部獨立使用即 `import { GATE_DETECTORS_DEFAULT }` 自行組合。偵測器 `{ id, kind(健全閘類別 `GATE_KINDS` 之一,分流依之), adapter?(站台 adapter 之正文亦套), module(自訂者必填:子行程據以載入), export?, sig?(判準簽章,改了即存量依新版重判), test(c, env) → null 或 { hit } }`;`env` 帶正規化之門檻與樣式、該篇之 `text`／`title`／`head`／`len`／`lead(n)`／`mojibake()`／`formatNoise()`。只加字串樣式者仍可用 `placeholderPatterns`／`paywallPatterns` |
| 改某一環之行為 | `cfg.stageOpts.<子階段>.tap`:對動作鏈之錨點 before／after／replace;錨點名列在各 `stages/*.mjs` 檔頭 |
| 新的探測端點 | `stageOpts.expand.tap` 在 `capture.expand.probe`(first 錨點)加一顆候選 |
| 換掉整條管線 | `cfg.stages` 給 `[{ name, run(ctx, { signal }) }]`(與 `stageOpts` 擇一);可用匯出之子階段工廠自組。`signal` 於抓取階段逾時或整輪中止時中止;中止後尚未開工之子階段不再開工(report 為 `{ detail:{ aborted:true } }`、記 WARN,摘要列其名) |
| 換掉一段之動作鏈 | `cfg.stageOpts.<子階段>.chain`(`defineMw` 產物之非空陣列):只由內建各環讀取之選項即不起作用——`tap`,與輪抓之 `filter`、`toRecord`、`onAdmitted`、`itemsPerSource`、`collectIds`(須由自組之環寫入 `msg.data._fresh`),補全文之 `patterns`、`toLinkedRecord`、`linksPerDoc`、`timeoutMsOf`、`runCli`,文件維護之 `terminalStatuses`、`healthRecheckPerRun`、`paraKeysPerRun`,擴充之 `maxTries`、`ingest`、`arxivCategories`,種子同步之 `seeds`、`cullMinJudged`。名額、間隔、取件、保留時間、`enabled`、`when` 照常。不起作用之選項仍於建構時檢核,給了而不合即拋;`createCaptureObject` 給 `stages` 者,各子階段之 opt 亦同 |
| 關掉某子階段／條件執行 | `cfg.stageOpts.<子階段>.enabled:false`(report 為 `{ detail:{ disabled:true } }`、記 INFO)、`when(ctx)`(可為 async,須回布林;`false` 者不跑、不入 report,非布林或拋錯者該子階段記失敗並續跑其餘);每個子階段皆收(四套件同)。動作鏈之環與供應者候選之 `when(msg, ctx)` 同一契約,錯誤走該鏈之失敗路徑 |
| 來源沒有網址(自訂抓取器之 API 聚合器) | 種子給 `{ kind, name }` 即可(虛擬來源:身分為 `kind|name:<名稱>`,`url` 為 `''`);`fetchList` 把來源記錄整個交抓取器 |
| 列表完即知新件 | `stageOpts.listFetch.onAdmitted(fresh, { source, ctx })`(每來源入庫後呼叫;拋錯＝該來源之逐來源鏈異常);`stageOpts.listFetch.collectIds:true` → `report.detail.listFetch.newIds` |
| 選完才抓(宿主以標題選文) | `stageOpts.detailFetch.pick(candidates, { ctx, quota, queues })` 回本輪要抓之件(候選已依現行排序;回傳截至 quota、只認候選之成員) |
| 逐篇逾時(依本段可用之剩餘分配) | `stageOpts.detailFetch.timeoutMsOf(doc, { remainingMs, left, index })` 回毫秒(非正整數即用設定值);`remainingMs` 為整輪剩餘扣掉保留給後段之時間(未給保留即整輪剩餘) |
| 保留時間給後段(耗時之子階段少做、不吃進保留) | `stageOpts.<listFetch／detailFetch／docMaintain／expand／areas>.reserveMs`(非負毫秒數或 `(ctx) => 毫秒數`,每輪求值),未給(或 null)取每輪依賴 `deps.reserveMs`,皆未給為 0(只守整輪逾期,行為不變);明給 0 優先於依賴;不合法於建構(opt)或該輪開工時(deps)拋出。保留 > 0 時,開工前與每次取件(並行者每波)前須「整輪剩餘 − 保留 ≥ 一次作業之估計」才開工:輪抓取各到期來源抓取之最壞耗時之最大者(抓取器逾時〔無則 `capture.sources.listTimeoutMs`〕× 嘗試次數 ＋ 重試等待)、補全文取各待抓文件所解析之抓取器之同式最大者(至少 `capture.articles.timeoutMs`;自訂取件 `pick` 於可用已不足一次抓取時略過)、瀏覽器佇列取最長階梯逾時＋60 秒、擴充取一條線索之探測最壞耗時(keyword／topic 54 秒;site 約 4 分)、文件維護取 1 秒(本機逐項作業)、領域發現取發現席位首家之單次逾時(其後逐候選之 OpenAlex 驗證亦每個候選前判);不足即少做,**未處理者原樣留佇列待下輪**(來源之 `lastFetchAt`、文件之 `status`／`fetchTries`、線索之 `status` 皆不動),該段 `report.detail.reserveDeferred` 記因保留而留下輪之件數(領域發現為 `true`;只在確因保留延後時才有此欄),日誌以 INFO 寫明。容量鍵(`perRun` 等)不縮。領域發現另有自有之 25 分鐘下限(整輪剩餘 < 25 分即不發現,不論保留),與保留並存,且 AI 呼叫預算再以「整輪剩餘 − 保留」封頂 |
| 自訂領域驗證(非學術目錄) | `stageOpts.areas.validate(query, ctx, opt)` → `{ ok, reason, transient? }`(取代 OpenAlex);不用 AI 時 `capture.discover.ai: null` |
| 調度層之安裝端資產 | `cfg.aiOptions`:`providerPick`(可用池)、`exes`(逐 kind 之 CLI 路徑)、`persistStore`／`usageCounter`(跨行程之狀態與用量;如 w-dispatch-ai 之 `createFileStore`／`createUsageCounter`) |
| 換儲存 | `cfg.lmdb.WOrm` 給相容之 ORM 建構函數 |
| 收尾通知／巡檢 | `cfg.afterRun({ report, summaryFile, log, deps, stamp })`(管線之外、摘要之後;失敗只記 WARN;`stamp` 為本輪 stamp,與 `run.json` 之 `stamp` 同值) |

**下游套件共用之件**(與抓取內容無關之機制與多工作同讀之規則;下游知識處理套件經主入口取用,不另寫一份——同名即同義):
- 總組裝共用件 `core/assemblyKit.mjs`:鍵檢核、目錄(`resolveDirsCfg` 之 extra 供下游目錄)、時鐘、提示詞鍵、子階段設定、選開集合、lmdb、管線名(`pipelineNameOf`:`cfg.name` 取代內建名)、日誌、調度層與其事件日誌(所需之函數以 `need` 宣告)、啟動期警告、集合開關、每輪 run、info 共同欄、功能表之必填檢核(`featuresOnOf`／`featureProblemsOf`:同一判定小組之功能共用一句、一次列全)、domain 之注入與合併(`mergeDomains`,只收 opt.domains)、`cfg.data` 之鍵集與解析(`checkDataKeys`／`resolveDataCfg`)、提示詞覆寫與注入 domain 之衝突(`promptDomainConflicts`)——下游以參數帶入自己之鍵集與回呼,本套件之總組裝即以之組成。提示詞覆寫之驗證與套用在 `core/prompts.mjs`(`promptSigText`／`promptSigsProblem`／`promptOverridesOf`／`promptTextOf`;覆寫之末參數 `promptCtxOf(vocab, kbLabel, defaultPrompt)`、可覆寫之 domain 成員 `overridablePrompt(custom, key, builtin, { check, norm, ctxOf })`〔未覆寫即內建本身;覆寫者收正規化之原參數＋ctx,回傳經 check〕、提示詞之鍵 → domain `promptDomainOf({ domain: SIGS })`、某 domain 之覆寫子集 `promptsForDomain`;cfg 層、執行期件、domain 工廠同一份);交執行期生效值之鍵 `RUNTIME_CFG_KEYS`／`runtimeCfgOf`(`core/runtime.mjs`);主入口之載入期重名檢查 `composeNamespaces(name, namespaces)`(`core/util/entry.mjs`:各公開模組之命名空間併為一物件,同名不同實體即拋;主入口只有具名匯出、該物件不匯出——四套件之主入口同一件)。
- 待判登錄 `core/stores/holds.mjs`(四工作同一機制):`holdKey`、`putHold`、`resolveHold`、`waiveHold`、`listHolds`、`overdueHolds`、`requestRetry`、期限 `holdDeadlineOf(nowIso, days)`、重試判定 `retryRequestedOf`／`pipelineDueOf`(以時刻比較);時刻無法解析之舊登錄 `undatedHoldsOf`;期限與現在時刻須帶時差(見下),存量之待判件 `holdStockUnfixable`、`closeStockHold`、`rollbackStockHold`、`reopenStockHold`、`isHoldOfRow`(登錄之現況是否仍為某帳列所登錄或所結者:時刻相同而其間已重開者,以登錄之歷程段數分辨)、`stockHoldProblems`。
- **時刻字串須帶時差**:下列公開參數只收 `YYYY-MM-DDTHH:mm:ss[.sss]` 加 `Z` 或 `±hh:mm` 之字串;給了而不合(省略偏移、只給日期、非字串等)即拋 `invalid <名稱>: must be …`(不回顯輸入值),且先於讀寫——同一輸入之結果與主機時區無關。參數:`rejectListOf` 之 `since`;`parseStockLedger`／`stockLedgerRowsOf`／`readCs10Ledger`／`readCs12Ledger` 之 `since`;`overdueHolds`／`holdDeadlineOf`／`deferClue`／`settleClue`／`reprobeSources` 之現在時刻;待判登錄之登錄、結案、豁免、要求重試與其帳列之時刻,`putHold`／`holdStockUnfixable` 之期限;存量處置之時刻(`stockAtOf`、`stockRunOf`、`stockLedgerWriter`、`appendRollbackRow`,CS10、CS12 之套用與回退之 `opt.at`)——寫入用者未給即補現在;自訂 `cfg.clock` 之 `iso8()` 回傳值。
- 存量處置帳 `core/stores/stockLedger.mjs`(四工作與宿主同一本帳 `STOCK_LEDGER_FILE`):`stockLedgerFileOf`、`stockAtOf`、`parseStockLedger`、`stockLedgerRowsOf`(壞行、時刻無法解析之列即拒,`allowBad` 才略過)、`stockLedgerWriter`(附寫失敗者收回已落下之半列;`onRow` 之失敗收於 `rowErrors`,不影響處置)、`appendRollbackRow`、回退前分出不再處置之列 `rollbackRowsOf`(已回退、已作廢、已接受現值、重複給者)、逐件錯誤列 `stockErrorOf`。
- 存量處置中斷後之接續 `core/stores/stockRun.mjs`:`stockRunOf`(套用之骨架:標記檔、先記後寫、作廢、接續;標記檔所記而帳上找不到之列數在 `lost`,停下與否由呼叫端定)、只管標記檔之底層 `openRunOf`、帳列之鍵 `rowKeyOf`、現況判定 `valueStateOf`／`holdStateOf`、`holdOidOf`。同一帳檔、同一名稱同時只可有一個套用(執行鎖由呼叫端取)。
- 同名對象之重送判定 `core/stores/resendTarget.mjs` 之 `resendTargetOf(list, primary)`:以名稱指定對象之作業中斷後再送一次,應續作未完成者、停下(判不出者)、不動(已完成而尚未消化)或取主對象;各對象之狀態(`RESEND_STATES`)由呼叫端給。
- 符合度掃描之框架 `standards/audit.mjs`:累計器 `createStandardsTally`、總覽之形狀 `standardsScanOf`、計數摘要 `standardsCountsOf`、`AI_ROW_KEYS`。
- 詞彙表解析 `core/vocab/vocabKit.mjs`:`vocabHeadOf`(不認得之鍵與 undefined／null 之政策)、`pickVocabKeys`、`mergeGuideFields`、`renameChainProblems`;抓取共用之鍵與預設 `core/vocab/vocabDefault.mjs`:`CAPTURE_VOCAB_KEYS`(下游以之篩「抓取共用」與「自有」之鍵)、`captureVocabDefaultOf()`(解析後之複本;下游之內建預設詞彙表以此為底,不與本套件之預設共用參照)。
- 值與命令列之小件:`core/util/values.mjs`(`strOf`、`textValueOf`、`strictTextOf`〔只收字串〕、`textListOf`〔文字值之清單:陣列逐項去空、單值成一項〕、`uniq`〔去重保序〕、`jsonClone`〔JSON 深複本〕、`cmp`〔碼元序比較;各套件之排序同一份,不用 localeCompare〕、`given`、`msOfTimeTZ`／`msOfTimeTZParam`〔帶時差之時刻字串 → 毫秒;見上〕、`timeTZOrNow`〔寫入用之時刻〕、`timeOrderOf`〔依時刻欄排序之比較器;時刻欄不得直接以字串比先後〕、`checkKeys`、`unknownKeysProblem`——「不認得之鍵」之訊息只此格式;下游之區域 `str`／`strs`／`uniq`／`clone` 一律取此)、總組裝之每輪依賴欄集 `DEPS_COMMON_KEYS`(`core/assemblyKit.mjs`;與 `info()` 之共同欄同處定義,下游之 `buildDeps` 取之組 deps)、`core/util/cli.mjs`(`isDirectRun`:比對實際路徑,經連結執行亦判得到)、席位表 `seatsFrom`(給了而不是合格之席位即拋,訊息含設定路徑)／`seatLabelsFrom`(`core/settingsDefault.mjs`)、路徑上有無項目 `core/util/pathEntry.mjs` 之 `entryExists(file, what)`(讀不到即拋,不當成沒有;`fs.existsSync` 把占用與權限不足一律回 `false`,以之決定是否覆寫或已否刪除者會判反)。
- 子階段扣保留之共用件 `core/util/stageReserve.mjs`:取值器 `stageReserveFnOf`、守門閘 `stageReserveGateOf`(保留為 0 時只守整輪逾期,不探詢剩餘)、一次作業之估計 `stageStepMsOf`／`STAGE_STEP_FLOOR_MS`、一次抓取之單次逾時 `fetchTimeoutMsOf`(抓取器明給者優先,含 0＝不設限)、一次抓取之最壞耗時 `fetchStepMsOf`、一次 AI 呼叫之估計 `captureCallMsOf`、日誌字樣 `reserveNoteOf`;扣保留之 AI 呼叫 `reservedAiCallOf(call, gate, { firstMs, seat, onSend })`(`core/ai/reservedCall.mjs`:給了 `seat` 者由本件逐次填入席位規格;`onSend` 於放行而即將送出時呼叫一次,供計數);`src/` 內除守門閘與執行秩序件之單一匯入點外,不直接問整輪預算(`budgetOf`／`ctx.remainingMs`／`ctx.expired`),守門見 `unit-capture-reserve-guard`。另 `fetchers/articleParse.mjs` 匯出 `FEED_PROBE_TIMEOUT_MS`／`FEED_PROBE_MAX_RETRIES`／`FEED_PROBE_MAX_CANDIDATES`(feed 探測之逾時、重試、候選數;擴充子階段據以估計探測最壞耗時,與 `discoverFeed` 同一份)。
- 核心件之通用函數:`reserveOf`(選配段之子預算)、`fromProblems`、`readJson`／`writeFileAtomic`、`uniquePathOf`(`core/uniquePath.mjs`:以時戳或輪次命名之檔取未占用之名)、`absPathOf`(`core/dirs.mjs`)、`slugify`／`slugSuffixOf`／`SLUG_SUFFIX_CHARS`(slug 尾碼格式之單一來源:產生與下游之尾碼容錯同讀)／`cutAtBoundary`、`cutAtChar`(截斷後要入庫之文字:不切開字元;原文自帶之孤立代理字元換成 U+FFFD)、`mergeTaps`、`mergeSettingsGroup`／`cloneSettingsDefault`(與本套件同一設定合併規則)、`conceptFoldsOf`／`applyConceptFold`／`captureIdentityOf`／`captureNetGuardOf`(與抓取同一折疊、去重身分、網路判斷)、`expandDirs` 之 extra、`textFromLabelOf`(文件內文取得方式之顯示名)、下游筆記欄位之讀取 `core/stores/noteFields.mjs`(`noteConsumedOf` 等)。
- 日誌契約之核心字樣 `CORE_LOG_KNOWN`／`CORE_LOG_MUST_SEE`(每輪序列、AI 調度層之事件、網路判斷、執行鎖之系統錯誤與逾時後未落定之階段所發;下游之契約以之組成)與報告鍵 `CAPTURE_REPORT_KEYS`(段名與子階段鍵)。
- 評分核心 `bench/benchKit.mjs`(見 §13;項編號由核心於分頁後給定——`promptOf`／`check` 之 ctx 帶 `base`〔該頁首案之項編號減一〕、`check` 另帶該頁之 `domain`、`verdictOf` 之 at 帶 `seq`〔跨頁連續、1 起〕與 `base`〔該頁之基數;頁內重起之角色以 seq − base 取頁內序〕,票類角色以之作答與取票;角色作者之共用小件 typeName、chunk、groupBy、vocabKeyOf、`paginateByVocab`〔同詞彙分組後每頁 N 案之分頁骨架〕、inputVocabProblemsOf、domainNeedsOf、noVerdict、benchPintOf、batchOption、缺票之原因 `benchVoteMissingOf`;自訂 `call` 之角色以調度層之 `callJsonShapeOf(r, rejects)`(`core/ai/adapter.mjs`)把工作流入口之結果轉成 `callJson` 之形狀——嘗試數與失敗摘要之規則與 `callJson` 同一份;評比表 `mergeBenchBoard` 原子寫、角色列碼元序,逐回進度檔走 `core/util/jsonl.mjs`)與多角色命令列 `bench/benchRoles.mjs`(`defineBenchRoles` 之 `run(roleId, opt)`／`plan(roleId, opt)`:下游之單角色執行器只委派)。
- 測試之共用件(`test/tools/`;下游之測試經各自之 `test/tools/captureForTest.mjs` 取用,發布之 tarball 須含之;橋接所轉出之每一名皆須有測試取用——宿主之守門守之):`domainTerms`(領域中立詞表)、`memStore`、`nullLogger`、`testKit`(日誌之替身、暫存根之工廠、子階段 report 與整輪斷言、集合之開關、拋錯之訊息、延遲、可控截止之 ctx、AI 調度層之替身與手寫替身之 check 包裝 `withCheck`、設定覆寫之深層合併 `deepMerge`、CSV 之解析 `parseCsv`…)、`sourceScan`(詞法器與原始檔之走訪 `sourceFilesOf`)、`fakeRest`(假 OpenAI 相容伺服器;`onHit` 於收到請求時呼叫)、`settingSamples`(各設定型別之合格與不合格樣本 `SETTING_SAMPLES`)、`faultKit` 與 `stockFaultScenes`(寫入失敗與中斷之情境)、`promptGolden`(提示詞標準檔之比對 `goldenDiffOf` 與重產)、`historyMarks`(舊名、沿革與面向使用者字樣之判準;題組檔之說明文字 `benchCaseNotesOf`——沿革守門只掃題組之 note 與各案 why,材料不掃)。

---

## 10. 執行輸出

| 檔案 | 內容 |
|---|---|
| `<log>/<日>/<時間戳>-run.start.json` | 開工標記(本輪上限之宣告);被砍的輪次沒有 run.json,外部巡檢靠它判界。**取鎖之前寫入**:上一輪仍持鎖而本輪略過時,同樣只有開工標記、沒有 run.json(`run()` 回傳 `lockSkipped:true`) |
| `<log>/<日>/<時間戳>-run.log` | 本輪日誌 |
| `<log>/<日>/<時間戳>-run.json` | 結構化摘要(各子階段報告、AI 實績 `ai.callStats`、`standards` 計數)。`unsettled` 為逾時後仍在執行之階段名(無則 `[]`):執行鎖保留至其落定,其間後續各輪略過;本輪開啟之集合亦於落定後、釋放鎖之前才關閉。失敗階段之 `stages[].reason` 之值由 w-data-pipeline 定:`timeout`(逾時)、`aborted`(中止)、錯誤自帶之非空字串 `code` 之小寫、其餘 `error`。略過之輪(`lockSkipped: true`)不寫本檔;其中因系統錯誤而略過者(讀不到、建不起鎖檔,或刪不掉殘留之鎖檔)由日誌之 ERROR 行呈現(列於 `CORE_LOG_MUST_SEE`)。取鎖本身拋錯者(如鎖檔不存在而建不起來)仍寫,`ok` 為 `false`、`stages` 為空 |
| `<log>/<日>/<時間戳>-<序號>-run.*` | 同一秒開工之第 2 輪起(序號由 2 起):開工標記、日誌、摘要三者同一序號,檔尾不變;檔內之 `stamp` 仍為 14 碼 |
| `<knowledge>/areas.md` | 領域清單之投影(狀態、產出率、新件率、已拒候選) |
| `<state>/refetch-sources.jsonl` | 原文回溯之帳(`refetchSources`) |

---

## 11. 維運 API

皆為具名匯出,唯讀者可直接對正式庫跑;**寫入者由呼叫端負責取執行鎖、備份與同意**。

| 函數 | 寫入 | 做什麼 |
|---|---|---|
| `auditCaptureStandards({ stores, settings }, opt)` | 否 | 依現行判定掃存量,逐標準列合格／違反／未能判定之件;`stores.holds`(使用者豁免,選配,需自行開啟)可豁免 CS1a、CS2、CS10(登錄物件 `doc`)與 CS12(登錄物件 `CS12_HOLD_OBJECT`)之個案 |
| `rejectListOf(stores, opt)` | 否 | 剔除清單(依物件、狀態、類別、主機、時間篩選;`since` 須帶時差)與待辦總表;`rowsToCsv`／`rowsToMd` 轉出 |
| `planCs10Fix` → `applyCs10Fix` → `verifyCs10Chain` → `rollbackCs10Fix` | apply／rollback | 同一內容重複入庫之存量處置:預演 → 套用(逐件先記入存量處置帳 `STOCK_LEDGER_FILE` 再改文件;記不進者不改,改不成者附一列 `voided` 作廢列;失敗之件逐件隔離、記 `stockErrorOf` 之列;中途中止者以同一計畫再執行即完成。套用時以現值確認留存者與該文件仍為同一內容,不成立者列 `stale`)→ 連鎖斷言(帳列沒有 `after` 者列為問題)→ 依帳回退(讀帳遇無法解析之列即拒,`allowBad` 才略過;回退＝撤銷該次處置之效果:逐欄三態 `rollbackPlanOf`——現值＝處置後者寫回、已回到處置前者為已完成、其後被改動或文件已不在者報 `conflicts` 不覆寫,`acceptCurrent` 記取代列;處置前不存在之鍵刪除;所給之列已回退、已作廢或已接受現值者不再處置,列於回傳之 `skipped`);只改文件,筆記之處置回傳 `notesToHandle` 由呼叫端做 |
| `planCs12Fix` → `applyCs12Fix` → `verifyCs12Chain` → `rollbackCs12Fix` | apply／rollback | 領域標籤與線索值轉正體之存量處置(同上之帳、斷言與回退);種子領域、轉換後仍違反、轉換會改變線索鍵者列 `unfixable` 不寫——開 `holds` 時由套用自行登錄待判(負責者使用者),已不再違反之未結登錄由預演列 `resolvable`(只限本次有掃描之集合)、套用以現值確認後結案 |
| `reviveDeadDocs(stores, { match, nowIso, dryRun, fetchTries, limit, capture, patchOf })` | 是(dryRun 否) | 抓取能力升級後把 `dead` 放回佇列;`deadMatcher` 組篩選。`docs` 集合須具 `select`、`get`、`patch`:每件寫入前重讀,已非 `dead` 或不再符合 `match` 者不寫、計入 `skipped` |
| `refetchSources(deps, { apply, limit, ids, methods, retry })` | apply 時 | 已消化而無原文之文件,以 arXiv／OpenAlex／原網址回溯正文並另存;前次已另存而收尾(清標記、記帳)未完者先補完,不再抓取(回傳之 `finishing` 為其篇數);OpenAlex 金鑰取自 `deps.envFile`(或 `deps.openAlexAuth`);OpenAlex 連續 3 次 429 即停止 OpenAlex 回溯(`quotaStop` 列未處理篇數,未入處置帳,可直接續跑) |
| `sweepOrphanBrowsers` | 殺行程 | 孤兒瀏覽器回收(同 `hygiene` 子階段) |

**參數之檢核**:下列之鍵決定處理範圍、上限與寫入目標。給了而不合種類即拋 `invalid <名稱>: must be <種類>`(不含輸入值),先於任何讀寫、抓取與 AI 呼叫;未給(`undefined`、`null`)才用預設。整數另收十進位數字字串。讀取即拋錯之值(存取器)亦為不合。`opt` 給了而非一般物件(帶 `Symbol.toStringTag` 者仍為一般物件),或含表列以外之鍵(值為 `undefined` 者亦算)即拋,訊息列可用之鍵。**空陣列為一項都不選**,要全部者不給該鍵。

| 入口 | 可用之鍵(種類;未給) |
|---|---|
| `auditCaptureStandards` | `only`(標準 id 之陣列;全部)、`maxIds`(非負整數;不限)、`material`(布林;`true`)、`clueTypes`(字串陣列;內建型別) |
| `planCs10Fix`、`planCs12Fix` | `ids`(字串陣列;全部)、`limit`(正整數;不限)、`material`(布林;`true`;只 CS10)、`locale`(只 CS12) |
| `applyCs10Fix`、`applyCs12Fix` | `at`(字串,CS12 須為帶時差之時刻;現在)、`ledgerFile`(非空白字串;不記帳)、`locale`(只 CS12) |
| `readCs10Ledger`、`readCs12Ledger` | `since`(帶時差之時刻;不篩)、`at`(字串;不篩)、`allowBad`(布林;`false`) |
| `rollbackCs10Fix`、`rollbackCs12Fix` | `at`、`ledgerFile`(同上)、`acceptCurrent`(布林;`false`) |
| `refetchSources` | `apply`(布林;`false`)、`limit`(正整數;不限)、`ids`(字串陣列;全部)、`methods`(取得方法之陣列;全部)、`retry`(布林或 `'all'`;`false`) |
| `rejectListOf` | `objects`(物件名;全部)、`status`、`class`(名稱;不篩)——三者收陣列或逗號分隔字串;`host`(主機名;不篩)、`since`、`limit`(正整數;不限)、`nowMs`(非負數;現在)、`capture`(物件;其 `browser.perRun` 為非負整數)、`ledgerFile` |
| `reviveDeadDocs` | `match`、`nowIso`、`dryRun`(布林;`false`)、`fetchTries`(非負整數)、`limit`(正整數;不限)、`capture`(物件;其 `articles.maxTries` 為正整數、`browser.perRun` 為非負整數)、`patchOf` |
| `deadMatcher` | `host`、`error`(非空字串)、`cls`(陣列或逗號分隔字串)、`untriedBrowser`(布林;`false`) |
| `sweepOrphanBrowsers` | `dryRun`(布林;`false`)、`targets`(陣列)、`tmpDir`(非空白字串)、`listProcesses`、`killTree`、`filter`、`removeDir`(函數) |

`stores/` 與 `core/stores/` 之挑件函數(`pickDueSources`、`pickClues`、`pickAreaCandidates`、`reprobeSources` 等)與子階段之工廠(`cfg.stageOpts` 之各物件)同一判準:給了而不合即拋;惟不檢不認得之鍵。子階段於建構時即檢,`enabled` 給了須為布林。設定未經 `resolveSettings` 而直接交入者,各子階段於開工時一次檢核該段與其各環會用到之全部設定值,先於集合之讀寫、本機網路探測與 AI 呼叫;不合者拋 `invalid settings.<路徑>: must be …`。

**對外動作之替身**(`createNetGuard` 之 `probe`、`createDefaultFetchers`／`validateAreaQuery`／`refetchSources` 之 `fetchWebByCurl`、`refetchSources` 之 `refetch`、`buildAiAdapter` 之 `createAdapter`、瀏覽器抓取之 `runCli`)給了而種類不合即拋,不改用內建之對外動作。

---

## 12. 檢定標準

`CAPTURE_STANDARDS`(`standards/registry.mjs`)一條一列:對象、判定類別、能證明／不能證明、執行處(`檔案:函數`)、是否可存量掃描。

| id | 標準 | 類別 | 存量掃描 |
|---|---|---|---|
| CS1a～e | 正文健全(一般閘;站台 adapter、feed 退路、網格摘要、自訂抓取器各有入口判準) | 程式 | CS1a(b～e 之存量併入 CS1a) |
| CS2 | 標題與正文確定不符(錯頁)者不入庫 | 程式 | 是 |
| CS3 | 失敗分流:決定性一輪終態、暫時性退避重試、需渲染轉瀏覽器;本機斷網不計次 | 程式 | 否 |
| CS4 | 正規化網址只入庫一次 | 程式 | 否(身分即網址雜湊) |
| CS5 | 來源健康:連敗、連空、零產出停用;冷卻重探開新觀察窗 | 程式 | 是(記錄形狀;啟用者之連敗／連空／零產出與寫入同一判定) |
| CS6 | 自動領域經驗證才啟用;被拒者冷卻 | 程式 | 否 |
| CS7 | 手動狀態不被自動改寫 | 程式 | 否 |
| CS8 | 領域發現之 AI 輸出合契約;判斷品質以題組評 | 程式＋AI | 否(見 §13) |
| CS9 | 線索格式 | 程式 | 是 |
| CS10 | 同一內容(正準編號、網址代稱、段落重疊)只入一次 | 程式 | 是(存量處置見 §11) |
| CS11 | site 線索須見於送給 AI 之材料 | 程式 | 否 |
| CS12 | 領域標籤與線索值為正體 | 程式 | 是 |
| CS13 | 終態原文先另存並回讀驗證才清除 | 程式 | 否 |
| CS14 | PDF 一輪即終態(已知限制) | 已知限制 | 否 |

CS2、CS10 與 CS13 之另存可以設定關閉(`capture.standards.titleMismatch`、`capture.standards.sameContent`、`capture.articles.archiveText`;零件庫用法,見 §5):關閉者不判、不算,符合度掃描之該列記 `disabled:true`、總量 0(不報合格),`run.json` 之計數摘要同附 `disabled`。

---

## 13. 免費 AI 能力評分(角色化核心;內建角色:領域發現)

**角色化核心** `bench/benchKit.mjs`:`defineBenchRole`(角色定義:題組驗證、分頁、提示詞〔以正式 domain 組〕、逐次呼叫選項 `callOpt`〔與正式呼叫同一組,如陣列輸出之 `acceptTruncated`〕、選用之自訂呼叫 `call(adapter, prompt, { spec, check, callOpt, onEvent })`〔正式管線不經 `callJson` 者,如經工作流入口 `getWkf().callAi` 以各棒之解析器呼叫;回傳 `callJson` 結果之形狀,其後之判定同一套;給了 `call` 之角色只要求調度層為物件,命令列之內建調度層另開 `workflow`〕、逐案類別)、`runBench`、`planBench`(只備題、不呼叫 AI)、`runBenchCli`;逐案判準、停測、報表與評比表由核心統一。下游套件於其上定義自己之角色,共用同一判準;不同角色之列並存於同一評比表。**多角色之命令列** `bench/benchRoles.mjs`:`defineBenchRoles({ roles, pickVocab, pickName, vocabPrefix })` 回 `{ roleOf, parseArgs, usage, runCli }`——`--role <角色|all>` 之解析與限制(all 不可給 `--cases` 與角色專屬參數)、`--vocab-pick`(多段共用之詞彙表以 `pickVocab` 取本套件之鍵,子集檔 `<vocabPrefix>-vocab-<時間戳>.json` 寫入 `--out`)、全部角色之準備期(任何呼叫與寫檔之前)、前面角色已停測之模型不再於後續角色受測;下游套件之 `bench/cli.mjs` 皆經之(規則只此一份)。本套件內建之角色為**領域發現**(`areaBenchRole`;`runAreaBench` 等為其包裝)。

領域發現量的是 CS8 之 AI 部分:模型能否正確判斷「候選已被既有領域涵蓋／是新領域」,並給出合契約之標籤與查詢。與 `areas` 子階段**同一提示詞、同一輸出契約**;席位只放受測模型、不遞補。

```
node src/bench/cli.mjs [--models <id,…>|free] [--cases <題組 json>] [--vocab <詞彙 json>] [--runs 2] [--out <目錄>] [--env <金鑰檔>] [--timeout <毫秒>] [--concurrency <n>] [--tz <IANA 時區>] [--board <評比表 csv>]
```

- `--vocab`:詞彙物件之 JSON 檔,經角色之 `domainOf` 建 domain(題組中自帶 `input.vocab` 之案仍用其自帶者;不認得之鍵拒收)——讓安裝方以自己的詞彙與正式提示詞跑自己的題組。程式呼叫:`runAreaBench({ vocab })`(與 `domain` 擇一)。

**評比表 `模型評比.csv`**(套件根):各免費模型於本評分之現況總表(一角色一模型一列)。由 `--board 模型評比.csv` 產生與更新:本次結果覆蓋**同角色同模型**之舊列、其餘保留;**停測或有未呼叫回合者不寫入**(分數不完整,例如撞當日額度)。欄位含「AI 工作目錄」——CLI 型模型會讀該目錄上層之指示檔(§8),同一模型在不同目錄下之分數可不同。現附之表係於宿主專案目錄下所跑(宿主之指示檔被 CLI 讀入;各列之目錄見該欄)。程式呼叫:`mergeBenchBoard(file, result, { role, workspace })`(領域發現另有 `mergeAreaBenchBoard(file, result, { workspace })`)。

時區(評分時間與報表檔名之時間戳)預設 `Asia/Taipei`,`--tz` 或 `runAreaBench({ timeZone })` 可改;管線之時區同理由 `cfg.timeZone`／`cfg.clock` 指定。

- **受測名單**:未給或 `free` ＝ `DEFAULT_FREE_MODELS`(w-dispatch-ai 目錄中 id 或 model 含 free 者,加定價為免費之 big-pickle,排除決策模型與走付費訂閱額度者〔`ocgo:` OpenCode Go 月費訂閱:名稱雖帶 free,仍須持已訂閱之金鑰,不是匿名免費池〕)。名單於載入時由 `freeModelsOf(目錄, { first: 首選 })` 自所安裝之 w-dispatch-ai 內建目錄推得:預設領域發現席位之首選(`capture.discover.ai.use`)在前(首選不在免費條目內則不前置),其餘依目錄順序、去重——上游下架或新收免費條目時名單隨之增減,不另抄 id;新收之免費條目亦自動入名單,部分免費條目上游載明其免費期間資料保留並用於改進模型,自備題組含敏感內容時以 `--models` 另列。要評比訂閱類條目,以 `--models` 明列其 id。
- **題組**:未給 ＝ `bench/cases/area-generic.json`(通用 16 案,含保留題 5 案;題型:下位概念、同義、過寬、過窄、範圍外、新領域)。格式 `{ std, v, note, cases:[{ id, holdout, type?, input:{ candidate, areas, vocab? }, expect:{ covered }, why }] }`,於任何呼叫之前驗完;題組宣告之 std／v 須為 CS8／1。
- **計分**:每案呼叫 `runs` 回,**各回之類別皆等於應然才算通過**(一回不符即不通過,不以比率放行);保留題分列。合契約率、平均耗時、呼叫失敗只列資訊。
- **停測**:判為額度用盡或限流即停測該模型;連續 2 回逾時或執行錯誤亦停(opencode 限流時不結束、以逾時回報)。其他模型照跑。
- **報表**:`<out>/area-bench-<時間戳>` 之逐模型 CSV、逐案 CSV、Markdown(分數表、逐案明細、未通過原因)、JSON;逐回進度另寫 `.progress.jsonl`(中途被終止也留得下)。預設 `--out ./bench-out`(cwd)。單次報表在 `--out`;跨次之現況總表在 `--board`(上述評比表)。
- **非同步之提示詞**:角色之 `promptOf` 可回傳 Promise,評分前先等齊(任一頁組不出即拋,不呼叫 AI);`planBench` 於此回傳 Promise,`promptOf` 皆同步者照舊同步回傳。提示詞指紋之輪次快取(`promptFpOf`)為同步取用,此類角色回 `null` 並經 `onFail` 告知。
- **程式呼叫**:`runAreaBench({ models, cases, runs, aiAdapter | adapterOf, domain | domainOf, ... })`。**正式管線覆寫了提示詞者**,評分時一併給 `domain`／`domainOf`,才是量正式提示詞。
- **分數會浮動**:每案只跑 `runs` 回,同一模型兩次評分可差 1～2 案;據以換席位前,宜加大 `--runs` 或重跑一次確認。
- **免費額度**:opencode 免費模型有每日額度(實測於 UTC 0 時重置)。一次全量之呼叫數為預設名單之模型數 × 16 案 × 2 回(名單 8 個模型時約 256 次);同日再跑會撞額度——CLI 不結束、以逾時回報,評分以「連續 2 回失敗停測」收場,該模型之分數無效,須隔日重跑。

---

## 14. 測試

在套件根執行(`package.json` 之測試指令只有 `test`;另有文件發布用之 `deploy`):

```
npm test                                                        # mocha --parallel "test/*.test.mjs" --timeout 180000
node <mocha 路徑>/bin/mocha.js --timeout 180000 test/<檔名>      # 單檔
```

| 層 | 檔案 | 內容 |
|---|---|---|
| 核心 | `unit-core`、`unit-core-text`、`unit-core-layers`、`unit-core-shared` | 管線秩序、執行期生效值、文字正規化、下游筆記欄位之宣告與主標籤、核心件之分層;下游共用之通用函數與共用判準、檔案小工具(readJson、writeFileAtomic、queueAge;鎖、時鐘、日誌、時間預算之行為案在其來源套件) |
| 設定與組裝 | `unit-settings`、`unit-assembly`、`unit-assembly-kit`、`unit-entry`、`unit-package`、`unit-domain-terms` | 每個設定鍵逐鍵覆寫與拒收、`cfg` 各鍵檢核、總組裝共用件、入口匯出、**套件邊界(不 import 套件外)、發布面(不設 `exports`／`files` 使深層路徑可取用、無 `.npmignore` 而發布範圍依 `.gitignore`、`npm pack --dry-run` 清單含 `sgud/` 與 `test/tools/` 而不含 `CLAUDE*.md`、根目錄範本檔、`LICENSE`)與發布內容不帶宿主之痕跡(磁碟機絕對路徑、使用者目錄)、預設領域中立(詞表 `test/tools/domainTerms` 為四套件同一份,下游之測試經其 `captureForTest` 取用;自檢 `unit-domain-terms`)、舊名、沿革與面向使用者之字樣(判準 `test/tools/historyMarks`,四套件同一份;不以名指下游之工作)、下游筆記欄位只經 `core/stores/noteFields` 讀、覆寫生效** |
| 改用共用函數之各站 | `unit-shared-funcs` | 不覆寫同名檔之檔名、單行化、數值與清單之判定、模型回覆之控制字元、設定指紋、暫存清理遇讀不到之檔 |
| 截斷後入庫之文字 | `unit-cut-at-char` | 各截斷站點不切開字元、長度欄等於實際存入者 |
| 時刻與路徑 | `unit-time-params`、`unit-time-order`、`unit-capture-cwd` | 時刻參數須帶時差;時刻欄之先後以時刻比較(各排序站點以混時區之資料驗,另以語法樹掃描守 `src/`);相對路徑於建立當下定案(子行程建立後切換工作目錄,讀寫仍在原處) |
| 參數之檢核與外來之值 | `unit-capture-strict-range`、`unit-capture-foreign-values`、`unit-capture-order` | 決定範圍、上限與寫入目標之鍵:有效、未給、無效、空陣列、不認得之鍵,及先於讀寫與抓取;所拋之值不是 Error、外部回報之數值、非同步之使用端函數、毀損之文字、放入 Markdown 之值;排序不隨機器語系而異 |
| 待判與存量帳 | `unit-holds`、`unit-stock-ledger`、`unit-cs12fix`、`unit-core-recovery` | 存量處置中斷後之接續、回退前之篩選、半列之收回與重送判定(`unit-core-recovery`);待判之登錄、期限、重試判定與存量待判件;存量處置帳之讀寫協定(壞行即拒、回退列、逐件錯誤列);CS12 之預演／套用／斷言／回退 |
| AI 調度 | `unit-ai-adapter`、`unit-ai-adapter-ext` | 遞補、驗證、限流冷卻、逾時三層、金鑰來源、斷網不計(本機假 REST);CLI 子行程之環境本層不干預(node 假 CLI);高頻呼叫之機制(截斷放行、避開、預覽、免費池、健康降序、能力預篩)與預設關閉 |
| 抓取器與政策 | `unit-fetchers`、`unit-siteAdapters`、`unit-capture-fetch-checks`、`unit-capture-policies`、`unit-capture-browser`、`unit-capture-launch-wiring`、`unit-capture-netguard`、`unit-capture-run-files` | 每次執行之檔案各自一份(開工標記、摘要、日誌、瀏覽器子行程之設定檔與結果檔;`unit-capture-run-files`)、抓取器契約、站台 adapter、健全閘、分流、瀏覽器階梯(含啟動失敗之環境判定)、本機網路判斷;啟動點接線(子行程內以 w-playwright 之測試替身接住啟動,斷言選項含守門,不啟動瀏覽器) |
| 子階段 | `unit-capture-stages`、`unit-capture-object`、`unit-capture-ops`、`unit-capture-areas`、`unit-capture-refetch`、`unit-capture-fix`、`unit-capture-reserve`、`unit-capture-reserve-gate`、`unit-capture-reserve-guard` | 扣保留給後段之時間(五個耗時段:開工前與每次取件前之門檻、少做而未處理者留佇列、保留未給行為不變、邊界與不誤報;共用守門閘與估計;守護子階段不直接問整輪預算)、七個子階段與動作鏈、領域發現(提示詞覆寫、筆記可缺、席位)、原文回溯、存量處置 |
| 標準與剔除 | `unit-capture-standards`、`unit-cs10fix`、`unit-rejects`、`unit-capture-same-content`、`unit-capture-identity` | 同一批內之同一內容與錨之取捨(`unit-capture-same-content`)、來源與線索之身分(`unit-capture-identity`)、各標準之判定、存量掃描(唯讀)、CS10 預演／套用／斷言／回退、剔除清單 |
| 評分 | `unit-bench`、`unit-bench-kit` | 評分器之判準、停測、報表、題組驗證、免費名單與目錄之漂移;角色化核心(分頁、多角色評比表、`--vocab`) |
| 整合 | `unit-flow-capture`、`unit-flow-areas` | 本機假站台上跑完整一輪(含瀏覽器救回 JS 頁、403、亂碼頁)與領域流程;瀏覽器預設為 headless shell |
| 實網 | `api-capture-live` | `WK_LIVE_NET=1` 才跑:真網址題組(預設 `test/fixtures/capture-live-generic.json`,`WK_LIVE_FIXTURE` 可換);確定性之案逐案斷言,站方相依之案只斷言分流不變式 |
| 真 AI | `api-area-ai` | `WK_LIVE_AI=1` 才跑:預設席位跑通用題組(`WK_AREA_MODELS` 換模型、`WK_ENV_FILE` 給金鑰) |

- **固定埠**(≥8000、不隨機):8821、8824～8828、8831 為本機假伺服器,8830 為無人監聽之死埠,19437 為實網測試之 Camofox。
- **暫存**:各測試自建 `test/_tmp/<名>-<pid>`,測完刪除(`test/_tmp/` 已列 .gitignore)。
- **預設 `npm test` 不啟動系統安裝版之 Chrome／Edge,也不開有頭視窗**。`unit-flow-capture` 之瀏覽器案(約 7 次,各在獨立子行程)需 Playwright 受管之 **headless shell**:瀏覽器子行程掛 `test/tools/headlessShellPreload.mjs`,把 w-fetch-web 之系統 Chrome 啟動改走 headless shell,並拒絕起任何安裝版 Chrome／Edge／Chromium 行程;未掛上即中止該檔。沒有 headless shell 時相關案失敗並說明(不自動下載;以 `await wpw.ensureChromium({ kind: 'headless-shell' })` 取得)。
- 環境若設有 `W_PLAYWRIGHT_LOGON_GUARD`,w-playwright 於改走 headless shell **之前**仍依原要求之系統 Chrome 檢查錯誤密碼次數,非 0(或讀不到)時瀏覽器案失敗。
- **系統 Chrome 之真實路徑須明示開啟**:環境變數 `WKC_REAL_CHROME=1` 時才跑 `unit-flow-capture` 之 RC1(啟動一次系統 Chrome 無頭;沒有系統 Chrome 即失敗),未設時略過並印原因。開啟時建議同時設 `W_PLAYWRIGHT_LOGON_GUARD=1`(見上〈瀏覽器之啟動〉)。
- `api-capture-live`(實網)另由 `WK_LIVE_NET=1` 明示開啟,其瀏覽器階梯照正式路徑啟動系統 Chrome／Camofox。
- **已知缺陷**以 `it.skip('[已知缺陷] …')` 保留其應然斷言(修正後解除即成回歸測試)。

---

## 15. 收斂到特定主題

套件預設不限主題;要專注某一領域,只給資料與過濾,不改程式。以天文學知識庫為例:

```js
createKnowledgeCapture({
    workDir: 'd:/astro-kb',
    data: {
        vocab: { kbLabel: '天文學知識庫', domain: '天文學' },         //提示詞之稱呼與主題範圍句(範圍外之候選判已涵蓋)
        seedSources: [{ kind: 'rss', tier: 1, name: 'arXiv astro-ph', url: 'https://rss.arxiv.org/rss/astro-ph', lang: 'en' }],
        gridTopics: [['系外行星', 'exoplanet detection'], ['重力波', 'gravitational waves']],
    },
    capture: {
        areas: {
            openAlexFields: '31',                                      //網格與領域驗證:OpenAlex field id 白名單(31＝Physics and Astronomy)
            arxivCategories: ['astro-ph.EP', 'astro-ph.HE'],           //網格遞補之 arXiv 類別
        },
        expand: { arxivCategories: ['astro-ph.EP', 'astro-ph.HE'] },   //線索探測之 arXiv 類別(與網格遞補各自設定)
    },
    prompts: { area: myAreaPrompt },                                   //選填:整份改寫領域發現之提示詞(輸出契約不變)
})
```

**接上既有知識庫**(與其他管線共用 LMDB):`lmdb.db`／`lmdb.cls` 對齊既有之庫名與集合名(`cls` 只收本套件之集合);既有庫有筆記集合者給 `notes: true`,領域發現與原文回溯即與原管線同口徑。

**整合進多工作專案**(專案之設定檔頂層有 `ai`、`capture` 等段,各工作各佔一段):專案之 `capture` 段與本套件之 `capture` 同形狀,原樣傳入 `cfg.capture` 即可,只列要覆寫之鍵;`ai` 段只挑本套件認得之鍵(`AI_SCHEMA`:`timeoutMs`、`maxRetries`、`cooldownMs`、`providerTimeouts`、`extraProviders`、`pools`、`healthStreak`、`providerLimits`)傳入——專案之其他 AI 鍵(如併發、可用池)會被拒收;可用池與 CLI 路徑等安裝端資產改經 `cfg.aiOptions` 給;`cfg.data` 只收 `seedSources`、`gridTopics`、`vocab`。領域發現之席位在 `capture.discover.ai`,與專案其他工作之席位各自獨立。

**單輪速報之零件庫用法**(宿主只要「列表 → 自己選文 → 抓全文 → 拿到新件」,不要領域、線索與回溯):關掉用不到的子階段、把選文與回傳交給鉤子,其餘機制(來源輪抓、去重入庫、正文健全閘、瀏覽器分流、失敗分流)照用。

```js
const flow = createKnowledgeCapture({
    workDir: 'd:/daily-brief',
    data: { seedSources: [{ kind: 'rss', tier: 1, name: '某通訊社', url: 'https://example.com/rss' }, { kind: 'my-api', name: '聚合器 API' }] },   //第二個為虛擬來源:無 url、以名稱為身分
    fetchers: [myApiListFetcher],                                      //自訂抓取器(role:'list',kinds:['my-api'])
    capture: {
        sources: { concurrency: 4, maxConsecFails: 0 },                //並行輪抓;來源由宿主管理、永不自動停用
        articles: { perRun: 20, archiveText: false },                  //不另存原文
        standards: { sameContent: false, titleMismatch: false },       //速報不判同一內容與錯頁
        discover: { ai: null },                                        //不用 AI(領域發現不跑)
    },
    stageOpts: {
        seedSync: { enabled: true },
        listFetch: { collectIds: true, onAdmitted: async (fresh, { source }) => notify(source.name, fresh) },
        detailFetch: {
            pick: async (candidates, { quota }) => (await rankByTitle(candidates)).slice(0, quota),   //選完才抓
            timeoutMsOf: (doc, { remainingMs, left }) => Math.min(30_000, Math.floor(remainingMs / (left + 1))),
        },
        docMaintain: { enabled: false }, expand: { enabled: false }, areas: { enabled: false },
    },
})
const report = await flow.run()
const newIds = report.stages[0].result.detail.listFetch.detail.newIds   //本輪新入庫之文件 id(停用之子階段 report 為 { detail:{ disabled:true } })
```

---

## Breaking changes

### 1.0.112 之後之版本

- **測試共用件 `test/tools/testKit.mjs` 之 `removeRoots(roots)` 檢查引數**:只收陣列,各項須為絕對路徑且位於名為 `_tmp` 之資料夾之下;不合者拋錯,且一項都不刪(修前傳入單一字串即逐字元走訪,會對磁碟根遞迴刪除)。使用端:傳單一路徑者改為 `[路徑]`;暫存根不在 `_tmp` 之下者改放其下。

### 1.0.111 之後之版本

- **時刻欄之先後一律以時刻比較**(修前比字面:同一批資料混有 `Z` 與 `+08:00`、或有無毫秒者,先後可能與實際相反)。受影響之次序:補全文與下游處理之取件(`byRetryTierFifo`)、線索之挑選與淘汰(`cluePriority`)、來源輪抓與重探、領域之復用、文件維護各環之每輪名額、死件回收之 `limit`、CS10 之入庫先後與留存者、待判登錄之清單(`listHolds`)。未給或無法解析之時刻不與有效時刻比先後:`collectedAt` 者排同層最後(修前空白者排最前),其餘一律排最前。
- **`byRetryTierFifo` 增末位鍵 `id`**:失敗次數、來源層級、時刻皆同者依 `id`(修前隨集合之列出順序)。
- **寫入之時刻須帶時差**:待判登錄(`putHold` 之 `nowIso`,`resolveHold`、`waiveHold`、`requestRetry`、`holdStockUnfixable`、`closeStockHold` 之 `o.at`,`rollbackStockHold` 之 `at`)與存量處置(`stockAtOf` 之 `opt.at`——CS10、CS12 之套用與回退同,`stockRunOf`、`stockLedgerWriter`、`appendRollbackRow` 之 `at`)給了而不合即拋,先於任何讀寫(修前原樣存下,如只有日期者);未給者補現在(修前部分存成空字串)。
- **已存之時刻無法解析者不再退回比字面**:`retryRequestedOf` 之要求時刻無法解析者不算要求,登錄之 `at` 無法解析而有要求者算要求;`parseStockLedger` 給 `since` 時把此類列另列於 `undated`,`stockLedgerRowsOf`(含 `readCs10Ledger`、`readCs12Ledger`)比照壞行即拋,`allowBad` 才略過。有哪些登錄由新增之 `undatedHoldsOf` 列出。
- **相對路徑於建立當下定案**:`workDir`、`dirs`、`lock`、`aiWorkspace`、`envFile`、`lmdb.path` 與各公開函數所收之檔案、資料夾路徑,於建立(函數為呼叫)當下轉為絕對路徑。修前留到實際讀寫時才解析,其間行程切換工作目錄即讀寫到他處之同名檔。`normalizeWorkDir`、`expandDirs`、`stockLedgerFileOf` 之回傳與 `info()`、執行報告之路徑隨之為絕對路徑;只影響給相對路徑者。`lmdb.path` 為帶通訊協定之連線字串者原樣。
- **評比報表與詞彙子集不覆寫同名者**:檔名由時戳組成者(`writeBenchReport` 未給 `opt.name`、`--vocab-pick`)同一秒之第二份改以 `-1`、`-2` 接續(修前覆寫前一份);明給 `opt.name` 者照該名寫。
- **`promptFpOf` 之 `vocab`、`roleOpt`** 給了而非物件(含空字串)即拋 `invalid opt.vocab: must be an object`(修前視為未給,算出之指紋不是實際所用詞彙者)。
- **數值選項之判定**:`capture.browser.perRun`(`browserQueueOn`)之十六進位字串、布林、陣列、無限大不再視為開啟;AI 條目之 `maxPromptChars` 與逐 id 覆寫之十進位數字字串改為生效(修前視為不限)。
- **清單選項含空位者拒收**(`mwTitleSkip` 之 `patterns`、設定中之字串清單與物件清單):修前空位逃過檢核。
- **不帶檔案內容之訊息**:未完之存量處置之標記檔讀不到或無法解析者,訊息只含檔名與原因之種類(修前夾帶檔案內容之片段與完整路徑)。
- **feed 探測取得之站名**:`<title>` 帶屬性、CDATA、實體者今可取得(修前為空字串或原樣之標記)。

### 1.0.110 之後之版本

- **無網址之來源**(`name:<名稱>`)之身分改以名稱原樣參與:名稱含 `#`、`?` 或以 `/` 結尾者,修前其後之部分不參與,名稱不同之兩來源得同一 id 而只存一筆。此類來源之 id 改變:升版後以新 id 另建一筆,產出統計由新紀錄起算;舊紀錄出自種子清單者於種子同步時暫停(`pauseReason` 為「種子檔已移除」),由使用端自行寫入者仍為啟用、須自行停用(`enabled: false`),否則兩筆皆會輪抓。其他來源(含中文名稱)之 id 不變。
- **線索去重鍵**(`clueKey`)之 site 型不再把整個網址轉小寫:主機仍不分大小寫,路徑分大小寫(修前只差大小寫之兩個頁面併為一筆)。已存之線索其路徑含大寫者鍵不同,再被提及時另建一筆,舊者照其狀態留存。
- **CS10 之網址代稱**改納入年份、集數等數字詞與非拉丁詞(只去結尾 5 位以上之編號;標準版次 v3):修前只差年份或集數之兩篇得同一代稱,後入庫者被標為重複。先前已被標為 `skip` 之文件不自動恢復:經 `applyCs10Fix` 處置者可依帳回退(`rollbackCs10Fix`),入庫時即改 `skip` 者(`skipReason` 載明重複之對象)由使用端逐件確認後改回。
- **CS10 停用時**(`capture.standards.sameContent: false`)`docMaintain` 不再補算段落雜湊(修前照算照寫)。重新啟用後於其後各輪補齊。
- **同一批貼文內彼此為同一內容者**留先者、其餘改 `skip`(修前互指為重複而一份都不留)。
- **CS12 不判站點線索**(值為網址;標準版次 v2):修前網址含簡體字者列為違反而無從修正。先前為此登錄之待判由 `planCs12Fix` 列為 `resolvable`、`applyCs12Fix` 結案。
- **正文內之網址段**(`FOREIGN_SPAN_RE`、`withoutForeignSpans`、`toTwKeepLinks`)遇中文時,依緊鄰之字元分辨它屬於網址或本文(修前一律吞入緊接其後之中文,該段不檢也不轉):緊接於網址英數字之後者(`https://x.com/a之後`)為本文,照檢照轉;緊接於 `/`、`=`、`#`、`-`、`_`、`+` 之後者,或其後又接網址分隔字元與英數字者(`https://x.com/数据`、`https://x.com/2026年报告.pdf`),屬網址,不檢不轉。遇空白或全形標點即止。既有內容中緊接網址之簡體字因此可能新列為違反。英數字與中文混成之末段(`https://x.com/2026年报告`)會被當成本文:須保留原樣者以百分比編碼書寫,或置於 `[[ ]]` 內。
- **連結之擷取**(`extractLinks`、`discoverFeed`)改為逐一讀取標籤之屬性:同一標籤另有 `data-href` 者取 `href`(修前取到排在後面之 `data-href`);值內含另一種引號或 `>`、等號前後有空白、未加引號者照樣取得;`&amp;` 等實體還原(修前原樣留在網址內,同一頁另立一筆)。轉錄與 feed 探測可能因此多出先前漏掉之連結。
- **依賴下限升至 w-fetch-web ^1.0.108**:宣告編碼之非 UTF-8 頁面(GBK、Big5、ISO-8859-1 等)由 curl 直接解對,不再判為亂碼而轉瀏覽器;沒有宣告或宣告不實者照舊轉瀏覽器。
- **`captureCapacityOf`**:`sources.itemsPerSource: 0`(每來源不截斷)時 `gridInflowMax`、`rawInflowMax` 為 `Infinity`(修前當成 0,得出偏小之上界);增第二參數 `{ stageOpts }`,於 `cfg.stageOpts` 覆寫名額(`gridPerRun`、`itemsPerSource`、`articlesPerRun`)者一併交入,以覆寫後之值計。以其結果作容量檢核者須能處理 `Infinity`(不可直接寫入 JSON)。
- **同一秒開工之兩輪**各有自己的檔:後者之檔名為 `<時間戳>-2-run.start.json`、`-2-run.log`、`-2-run.json`(修前後者覆寫前者)。以檔名解析時間戳者改取前 14 碼;以 `-run.json` 等檔尾列檔者不受影響。
- **領域發現之每日上限**(`capture.discover.newPerDay`)另計當日已寫入之領域:中途失敗之一輪已新增者照計(修前重跑時再給滿額)。新增之領域記錄增 `foundAt`(新增或重驗啟用之時刻)。
- **連接埠** `capture.browser.camofox.port` 上限 65535(修前收下而於啟動瀏覽器時才失敗);錯誤訊息不含所給之值。型別表 `SETTING_TYPES` 增 `port`。
- **`seatsFrom`** 遇給了而不是合格席位者拋錯(修前略過,啟動期之席位檢核看不到它);`null` 與未給照舊略過。
- **`rollbackCs10Fix`、`rollbackCs12Fix`** 之回傳增 `skipped`:所給之列在帳上已回退、已作廢、已接受現值或重複給者不再處置(修前再處置一次,可能把其後之改動列為衝突,或多記一列回退列而抵銷另一次處置)。待判列之回退另以登錄之歷程段數分辨同一時刻之重開。
- **`stockLedgerWriter`**:附寫中途失敗者收回已落下之半列(修前半列留在帳內,其後讀帳一律停在該行);`onRow` 拋錯或回傳之 Promise 拒絕者收於 `rowErrors`、不再外拋(修前被當成記帳失敗,帳上留下沒有發生之處置)。
- **檔案有無讀不到者**(權限不足、被占用)不再當成不存在:評比之 `--env`、報表與評比表之寫後檢查拋錯;孤兒瀏覽器之暫存設定檔夾列於 `profiles.failed`(修前計為已刪除)。

### 1.0.107 之後之版本

- **決定範圍、上限與寫入目標之參數給了而不合,一律拋錯**(鍵與種類見 §11):修前改用預設或照單使用,例如 `planCs10Fix` 之 `limit: '1'`、`ids: 'd1'` 皆處置全部文件,`refetchSources` 之 `limit: 0` 回溯全部,`applyCs10Fix` 之 `ledgerFile` 不是字串時處置而不記帳(無從回退)。升版時另須注意:
  - 數字字串改照其數值;小數、`'0x10'` 之類、`Infinity`、逾 4294967295 者改為拋(不限者不給該鍵;`createStandardsTally` 之 `maxIds` 仍收 `Infinity`)。陣列之元素須為非空字串(`ids` 之數字修前轉成字串)。
  - `opt` 給了而非一般物件(字串、陣列、`Map` 等)改為拋,修前視為無選項。`docMaintain: false` 之類交給抓取物件(`createCaptureObject`)者亦拋,修前該子階段照跑;停用者給 `{ enabled: false }`。
  - `enabled`、`apply`、`dryRun`、`acceptCurrent`、`allowBad` 等開關只收布林。修前 `enabled: 'false'` 仍啟用,`dryRun: 'false'` 只預演。
  - 存量處置、符合度掃描、原文回溯、`reviveDeadDocs`、`deadMatcher`、`rejectListOf`、`sweepOrphanBrowsers`、讀處置帳與 `createStandardsTally` 之 `opt` 含不認得之鍵即拋:修前略過,鍵名打錯者等於未給而處理全部。整包轉交 `opt` 者只傳可用之鍵。
  - `rejectListOf`、`deadMatcher` 之清單鍵給空字串或只有逗號、`host: ''` 改為拋(修前視為不篩)。
  - 讀取即拋錯之值(存取器)改為拋(修前部分之鍵視為未給):`rejectListOf` 之 `since`,`createStandardsTally` 之 `only`、`maxIds`、`module`、`holds`,線索入庫與掃描之 `groundText`,`docQueueStatsOf` 之 `browserOn`,讀帳之 `since`、`at`、`keep` 等。`createStandardsTally` 之 `holds` 不是陣列、`groundText` 不是字串者亦改為拋(修前即不計豁免、不檢網址之出處)。
  - `reviveDeadDocs` 之 `capture.articles.maxTries`、`capture.browser.perRun`,`rejectListOf` 之 `capture.browser.perRun` 給了而不合改為拋(修前取預設或視為停用)。
  - 對外動作之替身給了而種類不合改為拋(§11;修前改用內建,即真的連外或呼叫 AI)。
  - 子階段給了 `chain`、`createCaptureObject` 給了 `stages` 時,不起作用之選項亦檢核(§9);`chain` 給 `false`、空字串、空陣列改為拋(修前視為未給而跑內建之鏈)。
  - 帶 `Symbol.toStringTag` 之一般物件改為收(修前多處視為未給或拒收),其不認得之鍵照報。
- **空陣列一律為「一項都不選」**:`planCs10Fix`、`planCs12Fix` 之 `ids: []`,`refetchSources` 之 `methods: []`,`auditCaptureStandards` 之 `only: []`,`rejectListOf` 之 `objects`、`status`、`class` 與 `deadMatcher` 之 `cls` 給 `[]` 者,修前皆處理或列出全部,今回空結果(不讀集合、不抓取)。要全部者不給該鍵。`arxivCategories: []` 仍為不限類別。
- **設定值之上限**(§5〈值域〉):整數逾 4294967295、逾時逾 2147483647 者於啟動期拋錯(修前收下,其後計時器立即觸發或改用預設)。逾時之鍵之錯誤訊息改為「須為正整數（毫秒，至多 2147483647）」;型別表 `SETTING_TYPES` 增 `ptimer`。未經 `resolveSettings` 而直接交給子階段之設定亦受檢(修前照單使用),且全部於開工時先檢:`stageAreas`、`stageSeedSync`、`stageExpand` 與各環(`mwTranscodeLinks`、`mwCullSources` 等)修前於讀寫或抓取之後才拋,或取預設。`settings`、`settings.capture` 與其下各節不是物件者同為拋。此類設定只收數字與布林本身,不收數字字串。
- **CS10、CS12 之存量處置改為先記帳再寫**(修前先寫後記:中止於兩者之間者,已改之件不在帳上,無從回退,再執行只列為 `stale`):
  - 套用之帳列一律帶 `seq`;集合寫入失敗者附一列作廢列(`rollbackOfSeq` 指原列、`voided` 為原因),讀帳時兩列抵銷。帳檔寫不進者該件不改、列入 `errors`。
  - 套用進行中於帳檔旁有 `<帳檔名>.cs10-apply.json`(CS12 為 `cs12-apply`),記本次之範圍,完成即刪;中途中止者留下,再執行同一計畫時據以接續。
  - `applyCs10Fix` 套用時以現值確認留存者與該文件仍在、仍為 `noted`(該文件可已為 `skip`)、仍為同一內容,不成立者列 `stale`、不改狀態,也不列入 `notesToHandle`。計畫產生後經使用者豁免之件(CS10、CS12)同列 `stale`。
  - `planCs12Fix` 只對本次有掃描之集合列 `resolvable`(修前只給部分集合時,未掃描者之登錄亦被列入而結案);`applyCs12Fix` 以現值確認已不再違反才結案,無從確認者列 `errors`、不結案。
  - `verifyCs10Chain`、`verifyCs12Chain` 遇帳列沒有 `after` 者列為問題(修前計為通過)。
- **`refetchSources`** 之對象另含前次已另存而收尾未完之文件(修前永遠留著無原文之標記而段落鍵不再補算);回傳增 `finishing`,`candidates` 含之。
- **`reviveDeadDocs`** 之 `stores.docs` 須另具 `get`;寫入前逐件重讀,回傳增 `skipped`(修前以篩選時之舊值覆寫其間已改變之文件)。
- **子階段於中止後不再開工**(`runSubStages`):整輪中止或抓取階段逾時後,其後之子階段不再執行(修前照跑),`detail.aborted` 為 `true`;不計為失敗。
- **本輪開啟之集合**於有逾時而未落定之階段時,延至其落定、釋放執行鎖之前才關閉(修前管道一返回即關,仍在執行之階段之寫入因而失敗)。
- **存量處置帳**:
  - `appendRollbackRow` 之 `extra` 內之 `rollbackOfSeq` 不採用:只依原列之 `seq`,原列沒有者不帶。
  - 回退列一列只抵銷一列。修前沒有 `rollbackOfSeq` 之回退列抵銷同一時刻、同一件之全部各列:同一時刻對同一件處置兩次而只回退後一次者,前一次也不再列出、無從回退。升版前之帳照讀,惟上述情形之前一次處置會重新列出。
  - `stockLedgerWriter` 開 `seq` 時,序號由帳內同一時刻既有之最大序號加 1 起算(修前每次由 0 起,同一時刻再次套用者序號重複而使回退對錯列);帳檔讀不到者拋錯。
  - `stockAtOf`:`deps.clock.iso8()` 回 `undefined`、`null`、空字串才取現在,回其他而非帶時差之時刻字串者改為拋;`opt.at` 給了而非字串者改為拋(修前皆改取他值)。
- **排序改為依字元碼,不隨機器之語系而異**:分數或時刻相同者之先後可能改變(領域發現之候選、線索與來源之挑選、`areas.md` 之列序)。雜湊、檔名與記錄之 id 不受影響,不引起重抓或重新呼叫 AI。
- **毀損之文字入庫前修正**(`cutAtChar`、文件之標題與作者):孤立之代理字元換成 U+FFFD。修前儲存層對此類文字整筆拒收,該來源或文件每輪重抓。`cutAtChar` 之回傳值因此可能與輸入之前段不同(長度不變)。
- **拋出之值不是 Error 者**(字串、沒有訊息之物件、空訊息):日誌、報告與記錄照記其內容,沒有內容可取者記「未知錯誤」(修前記為 `undefined` 或空白)。領域發現之 AI 呼叫拋出空訊息者修前視為成功而當日不再重試,今計為失敗。
- **JSONL 帳寫入失敗**之錯誤改為「JSONL 帳寫入失敗（檔名）：原因」,錯誤碼仍在 `code`;任一列無法表示為 JSON(含大整數、循環參照、`toJSON` 拋錯)者整批不寫並拋錯,訊息寫明第幾列、不含列之內容。
- **`areaQualityIssue`** 之門檻給了而不合者取預設(`lowYieldRate` 0、`minJudged` 6、`minFreshRate` 0.2),不拋錯;修前照單比較(`minFreshRate` 為 `NaN` 即不判冗餘)。
- **`closeStores`** 遇某一集合關閉失敗時續關其餘,最後拋 `AggregateError`(訊息列集合名與原因,原錯誤在 `errors`);修前即停,其餘集合之檔案鎖不釋放。
- **`count(msg, key, n)`** 之 `n` 只收整數與整數字串,其餘(小數、`'0x10'`)視為 1(修前四捨五入或轉成數字)。`runChainOverMsgs` 之 `maxEmits` 不是非負整數者改為拋(修前 `NaN` 使上限失效)。
- **`planBench`** 於角色之 `promptOf` 回傳 Promise 時回傳 Promise(修前拋「須回傳非空字串」);皆同步者照舊。`defineBenchRoles` 之 `runCli` 亦等待。領域發現置換之 domain,其 `buildPrompt` 可回傳 Promise(修前送出 `[object Promise]`)。
- **外部回報之數值**:OpenAlex 之總筆數不是整數者(`null`、空字串)視為未回報,不再當成 0(修前網格來源因此標為已翻完、領域查詢因此被拒)。
- **評比報表與剔除清單之說明**:分數、時間、限制類之值與 `rowsToMd` 之 `note` 亦壓成單行。

### 入口不再有 default 匯出

- `w-knowledge-capture/src/WKnowledgeCapture.mjs` 只有具名匯出。以原始碼路徑取用整組者改 `import * as W from 'w-knowledge-capture/src/WKnowledgeCapture.mjs'`;具名匯入之寫法不變。以套件名 `import W from 'w-knowledge-capture'`(UMD)取得整組之寫法不變,惟該物件不再含 `default` 鍵。

### 其他

- **依賴下限升至 w-data-pipeline ^1.0.92**(w-dispatch-ai ^1.0.172、w-orm-lmdb ^1.0.123 同步)。以下四條為其帶來而安裝方看得到之改變,完整清單見該套件 README〈Breaking changes〉。
- **鎖檔存在而讀不到、無法建立,或殘留之鎖檔刪不掉**(權限不足、被其他程式占用):短暫重試後略過本輪並記 ERROR,不接管(修前讀不到者視為毀損而接管,可能刪去仍在執行之一輪之鎖);`run()` 回傳之 report 除 `lockSkipped: true` 外另帶 `lockCode`(系統錯誤碼)。每輪皆如此時,修正該檔之權限或占用它的程式。
- **階段逾時而仍在執行時,執行鎖保留至其落定**(修前管道一返回即釋放):其間後續各輪略過(`lockSkipped: true`),日誌記 ERROR。以 `createRoundRunner` 自組管線者,其 `stages` 之 `run(ctx, { signal })` 依 `signal` 提早結束即不占鎖。
- **自訂之 `toRecord`、`toLinkedRecord` 須同步回傳物件**(不可為 async、不可漏寫 `return`):回非物件者於寫入前拋錯,該來源或該篇記失敗(修前存下只有 id 之記錄)。去重層寫入失敗亦改為拋錯(修前計為重複)。
- **執行摘要之 `stages[].reason`**:中止者為 `aborted`(修前為 `20` 或 `abort_err`),錯誤之 `code` 不是非空字串者為 `error`(修前為該數字);逾時仍為 `timeout`。
- **執行摘要增 `unsettled`**(階段名陣列,無則 `[]`):逾時後仍在執行之階段。
- **`when` 須回布林**(子階段〔含 `cfg.stages` 所給者〕、動作鏈之環、供應者候選;皆由 `whenPasses` 判定。以 `createRoundRunner` 自組管線者,其 `stages` 之 `when` 由 w-data-pipeline 判定,契約相同):等待其結果,回非布林值者拋 `invalid return value of <哪一個>.when: must be a boolean`。修前以真假值判斷——async 之 `when` 恆為成立,`undefined`、`null`、`0`、空字串視為不成立、其他值視為成立。子階段之 `when` 回非布林或拋錯者改為該子階段失敗並續跑其餘(`onError: 'abort'` 者照舊外拋;修前拋錯會使整個物件失敗);鏈與供應者走該鏈既有之失敗路徑。
- **抓取器明給 `timeoutMs: 0` 即不設限**(輪抓、補全文;`fetchTimeoutMsOf`):修前落到 `capture.sources.listTimeoutMs`／`capture.articles.timeoutMs`。要用全域值者不給此欄。`cfg.fetchers` 給純物件者於登錄時即經 `defineFetcher`,故給 0 同為不設限;給無效值(非 0～2147483647 之整數)者於建構抓取物件時即拋錯。內建抓取器皆未給 0,不受影響。
- **自組管線之階段收到其餘引數**(以 `createRoundRunner` 組裝者之 `stages`:`run(ctx, { signal })`):修前輪次執行器只轉交 `ctx`,階段逾時或整輪中止時無從得知。`cfg.stages` 為抓取物件內之子階段,同樣收到 `{ signal }`(1.0.107 之後之版本;修前其 `run` 只收到 `ctx`)。
- **`itemsInvalid` 計入去重層不收之項**(輪抓、線索探測、彙整貼文之轉錄;無自然鍵或主鍵無法入庫者;子階段報告之 `detail.invalid` 同步,其中補全文子階段為新增之欄):修前只計正規化時剔除者,其餘不見於任何計數。同一項不重複計。
- **截斷後入庫之文字不切開字元**(`cutAtChar`;正文、feed 摘要、原文另存、錯誤與原因字樣、slug 等):切點落在代理對中間者少取一個碼元(修前留下孤立代理字元,儲存層因而拒收)。文件之 `textLength` 為實際存入之長度,可能比上限少 1。已存之 slug 不重算。先壓成單行再截斷者(來源之名稱與 `note`、鏈異常之 `lastError`、領域之拒收理由與 `evidence.why`、轉址重複之 `skipReason` 等)亦同,且截斷處不再補 `...`,長度不超過上限。
- **核心日誌契約 `CORE_LOG_MUST_SEE` 增五項**:`無法讀取鎖檔`、`無法建立鎖檔`、`無法刪除殘留之鎖檔`、`釋放執行鎖失敗`、`仍有逾時而未落定之階段`。行內另含已知常態字樣(「略過本輪」)者亦屬須見。
- **評比報表與剔除清單之標題、清單列**之值壓成單行(換行與連續空白收成一個空格;修前值含換行時其後文字脫離該列)。評比報表逐案表之應然欄與其餘各欄同一處置(壓成單行並跳脫直線符號)。
- **連到內網位址之失敗**(w-fetch-web 之 `internal-address`)由一輪即終態(`deadClass` 為 `invalid`)改為重試(類別 `internal-address`,退避、試滿 `capture.articles.maxTries` 才 dead):w-fetch-web 1.0.103 起,公開網址轉到內網、網域被 DNS 或 hosts 擋成本機位址者亦回此值,可能是本機網路環境而非網址無效。計次前另先確認本機網路。
- **「已收到回應」之判準**:轉址後下一跳失敗者,失敗結果仍帶先前之 3xx;此類不再視為已收到目標之回應——補全文與來源計帳於計次前先確認本機網路,本機網路探測(`netGuard`)亦不視為連得上(修前皆視為網路通)。
- **瀏覽器環境失敗之判定**另讀 w-fetch-web 之 `launchCode`(有值即環境失敗);Camofox server 起得來而其瀏覽器起不來者(`tab creation failed`)亦判為環境失敗,同一字首而為導航失敗者(目標網站之問題)不是。依賴下限升至 w-fetch-web ^1.0.103。
- **值之比對**(`canonOf`、`sameValue`)對無 JSON 表示之值改與 `JSON.stringify` 一致:陣列內之 `undefined`、函數、Symbol 與空位記為 `null`(修前記為空白),物件內值為函數、Symbol 之鍵略去(修前記為字樣 `undefined`;值為 `undefined` 之鍵照舊略去)。故 `[undefined]` 與 `[null]` 相同而與 `[]` 不同(修前相反),處置帳之回退防護(`rollbackPlanOf`)不再把「含此類值而存入帳檔後未被改動」者判為衝突。**已存之鍵與指紋**:輸入為 JSON 可表示之值者(自檔案、資料庫讀出或經 JSON 複製者)輸出逐字不變,以之算出並存下者照舊有效、不須重算;只有直接以含上述值之記憶體內物件算出並存下者須重算。
- **模型回覆之清理**(`callJson`、`pickJsonReply`、`jsonFragmentsOf`)改以 node 內建之 `util.stripVTControlCharacters` 去除 ESC 起頭之終端控制序列(修前只去色碼):回覆夾有清行、游標、標題等序列者,修前其後合格之 JSON 會遺失而判不合格,今可取得;字串值內之原始控制序列一併去除,以跳脫寫出者(`\u001b…`)與單一字元之 `U+009B` 不動。已知限制:該內建函數不認得少數無參數或只帶中介字元之序列(如 `ESC[!p`、`ESC[ q`、`ESC[X`),其後之 JSON 仍會遺失(同修前);未終止之標題序列會一直去到其後第一個 BEL 或 ST,其間之 JSON 一併遺失(修前可取得);ESC 緊接數字陣列(`ESC[1,2]`)時,陣列之開頭會被當成序列去除。`pickKeyedJson` 不變(不去)。
- **字串值內之圍欄標記不再被刪除**(`callJson`、`pickJsonReply`、`jsonFragmentsOf`):三個反引號之標記(可帶 `json` 字樣)只略過 JSON 字串以外者,字串值與鍵內者原樣保留(修前全文刪除,回覆之值引用程式碼片段時內容被改動而無任何提示)。`jsonFragmentsOf` 之 `text` 因此可含字串值內之標記,`start`、`end`、`truncatedAt` 仍為 `text` 內之位置。一段 JSON 被切成兩個圍欄、截斷之尾段內夾有標記者照舊可取得。前言含括號而其後之引號未配對時,字串外之標記可能留在 `text` 內(不影響片段之值)。字串值內之標記前緊接單一反斜線者(本為不合法之 JSON 跳脫),修前刪去標記後偶可解析而值已損壞,今判為不合格。`pickKeyedJson` 不變。
- **一般物件之判定**(`makeProduced`、`appendProduced`)改取 wsemi `isPlainObj`:另一執行環境(vm、iframe)之一般物件、帶 `Symbol.toStringTag` 之一般物件、`arguments` 物件,以及原型被改為 `null` 或 `Object.prototype` 之內建物件由拒收改為收(`appendProduced` 之 `opt` 為此類物件時其 `max` 生效;`arguments` 物件放在 `producedHistory` 內者改為外拋複製失敗之錯誤);取原型時即拋錯之 Proxy 由外拋其錯誤改為以固定訊息拒收(`opt` 則視為未給);讀取任一欄位皆拋錯之 Proxy 則相反,由以固定訊息拒收改為外拋其錯誤;只在列舉鍵或讀取個別欄位時拋錯者(拋錯之存取器等)照舊外拋。`promptFpOf` 之快取鍵同改:另一執行環境之物件改為可快取,取原型時即拋錯者改為不快取而照算(修前外拋),其餘不變。
- **執行期數值鍵**(`scheduleLimitMin`、`deadlineMs`、`lockStaleMs`;`positiveNumber`)之字串只收十進位寫法:十六、八、二進位寫法(`'0x3c'` 等)視同未給並列警告(修前轉為數字)。
- **評比**(`runBench`、`runAreaBench`)之某一模型拋出未預期之錯誤時,尚未開始之模型不再開始(修前其餘照跑、繼續送出呼叫而結果已不回傳);併發上限、結果之序與一般之呼叫失敗(記入結果、不中斷)不變。
- **須搭配 w-dispatch-ai 含冷卻紀錄新格式之版本(1.0.85 之後之發布)同一次升版**(共用同一 `persistStore` 之全部套件亦同):冷卻紀錄由時間戳數字改為 `{ at, n, reason }`、另有持久連敗 `failStreak`;舊版遞補層讀到新格式即當過期刪除,舊版健康層讀到新格式恆判未冷卻而寫回數字——混用即互相覆寫。升版前之數字紀錄讀入視為 n 1(資料遷移)。
- **健康降序改由遞補層持久計數、本層只觀察**(`ai.healthStreak` → w-dispatch-ai `coolAfterFails`):①連敗跨行程累計(修前以行程為界);②`createProviderHealth` 不再寫 store,`onCool`／`onHealth` 由遞補層之 `cooled`(reason `streak`)驅動(欄位同前:`providerId`、`streak`、`errorType`、`error`〔120 字〕、`keys`〔多金鑰且每把皆試過〕);③`health.snapshot().streak[id].n` 為遞補層之持久連敗(只列本行程觀察過且 > 0 者);④`ai.cooldownMs` 為 0 時不計連敗、無回呼(修前照常計數與回呼);⑤零嘗試之組盡(全部額度略過)不再計為 `exec` 連敗;⑥已在冷卻視窗內之條目再觸發只更新時刻(所有寫者一律如此)。
- **`callJson` 之歸類**:①不再以呼叫端此刻之 `shouldStop` 回頭把末家之真失敗改判 `skipped`(修前為 `skipped:true`,今照計失敗;請以 `budgetMs` 給剩餘時間,被封頂者經遞補層判 `budget`);②逐次 `budgetMs` 為 0 或負數即「已無時間」(不送出、`skipped`;修前改用鏈預算照送),數字字串照用、小數取整;③本機網路不通改經遞補層之 `envDown` 判定,結果另帶 `netDown: true`(遞補層之等待上限 5 秒且以剩餘預算封頂,逾時視同通);④`attempts` 計入 `budget-cut`／`context-too-long`;⑤`errors`／`drainStats` 之被封頂者記 `budget-cut`(修前記 `timeout`);⑥席位 `budgetMs`(設定值)非正整數(如 0.5、1500.7)視為未給(`callJson` 與 `seatSpec`;修前照用);⑦`callJsonShapeOf` 之失敗形狀於輸入帶 `netDown: true` 時另帶 `netDown: true`。
- **免費池額度之冷卻**經 `coolEntry` 寫 `{ at, n, reason:'quota' }`(固定視窗、不動 n);`ai.cooldownMs` 為 0 時不寫。
- **評比之失敗分類**(`benchFailOf`):限流只認 `cooled` 之 reason `rate-limit`／`detect`(修前凡非逾時字樣之冷卻皆判限流——連敗、額度用盡、鏈首被封頂之冷卻今不判限流);被期限封頂(`budget-cut`)歸「略過」,不歸逾時。
- **工作流入口**:`isNetDown` 另轉交遞補層為 `envDown`,整鏈皆敗之名額由遞補層各問一次(本入口之標記照舊另問一次;`isNetDown` 之呼叫次數因此增加)。
- **新設定鍵** `ai.cooldownGrowth`(≥ 1 之數,預設 1)、`ai.cooldownMaxMs`(正整數,預設 86400000);直接給 `createAiAdapter` 之 `ai` 亦檢核,不合即拋。
- **`captureCallMsOf(settings, seatOrSeats)`** 收席位陣列(各席取值後取最大)。新匯出 `reservedAiCallOf`、`aiChainStepMsOf`、`AI_CHAIN_STEP_MS`(`src/core/ai/reservedCall.mjs`)。
- **`resetStartMs`** 對年份 0000～0099 之時刻改回正確之日界(修前誤算為 19xx);其他時刻之結果不變。
- **`makeProduced` 未給 `at`** 時取呼叫當下之本機時區(修前於首次呼叫後固定時區;只影響行程中途改時區者)。
- **依賴下限升至 wsemi ^1.9.103、w-dispatch-ai ^1.0.140**(其餘自有套件同步升版)。原名轉出之兩件隨上游改變:`resolveCatalogue` 之 `opt` 只收一般物件且只讀自有屬性(類別實例等即拋);`execCliJsonFile` 之 `env`、`validate`、`stopRetryIf`、`beforeRetry`、`debug`、`funLog` 由忽略改為轉交 `execCli` 而生效。
- **依賴 wsemi ^1.9.98**:`makeProduced` 未給 `at` 時不再受呼叫端之 dayjs 全域語系影響(修前呼叫端以外掛 `preParsePostFormat` 配合非拉丁數字之語系時,`at` 為該語系之數字,交 `appendProduced` 即遭拒收);原名轉出之 `genClockTZ` 於年份 0000～0099 與含秒偏移之地方平時改正(現今時刻之輸出不變)。明給 `at` 之收與拒不變。
- **時刻參數須帶時差**(`YYYY-MM-DDTHH:mm:ss[.sss]` 加 `Z` 或 `±hh:mm`),給了而不合即拋 `invalid <名稱>: must be …`(修前依主機時區解讀、寬鬆收下或靜默忽略):`rejectListOf` 之 `since`(去頭尾空白,純空白仍視為未給;修前訊息回顯輸入值);`parseStockLedger`／`stockLedgerRowsOf`／`readCs10Ledger`／`readCs12Ledger` 之 `since`(修前非字串視為未給而回全部列);`overdueHolds` 之 `nowIso`(必給;修前未給或無法解析回 `[]`);`holdDeadlineOf` 之 `nowIso`(仍為 `RangeError`,訊息改);`putHold`／`holdStockUnfixable` 之 `deadline`;`applyCs12Fix` 之 `opt.at`;`deferClue`／`settleClue`／`reprobeSources` 之 `nowIso`。未給者行為不變。
- **自訂 `cfg.clock` 之 `iso8()` 須回帶時差之時刻字串**(`genClockTZ` 之產物即是):`resolveClockCfg` 於建構期取一次驗之,不合即拋(修前不驗)。
- **`holdDeadlineOf`** 算出之期限超出年份 0000～9999 時拋 `RangeError`(修前交出 `+010000-…`)。
- **下列已存資料中非帶時差之舊值不再依主機時區解讀**:`overdueHolds` 不列該期限;`rejectListOf` 視該列為決定時刻不明(給 `since` 即排除、排序殿後);`retryRequestedOf` 與處置帳之 `since` 比較改依字面;來源記錄之時刻欄由 `sourceRecordProblems`(CS5 掃描)列為形狀違反(只呈報,不改值)。其他讀本套件自寫欄位處(退避、冷卻、停用重探之起點、佇列年齡等)照舊。新匯出 `msOfTimeTZ`、`msOfTimeTZParam`。
- **測試件 `captureTestKit.assertChromeInstalled`** 改收 mocha 之 `this`:未設 `WKC_REAL_CHROME=1` 即略過該案,開啟而無系統 Chrome 才拋錯。

---

## 16. 已知限制

- **線索不由本套件產生**(§1):單獨使用時沒有自我擴充之輸入。
- **PDF 不抽正文**(CS14)。
- **同一行程只用一組折疊與詞彙設定**:概念折疊與概念之改名、別名為行程內共用(`setConceptFold`、`applyConceptFold`),後建立之實例會取代先前者。要以不同之 `conceptFold`、`lang` 或 `data.vocab` 之概念改名與別名並存者,各自以獨立行程執行。
- 站台 adapter 與健全閘偵測器以函數注入,而瀏覽器階梯於子行程執行(函數無法序列化):帶 `module` 者子行程依規格載入,不帶 `module` 之 adapter 只作用於主行程之 curl 層(子行程只有 w-fetch-web 內建清單與本套件自帶清單);不帶 `module` 之自訂偵測器於啟動期拒絕(兩層之閘須一致)。
- 調度層之免費池額度、健康降序、prompt 長度預篩預設皆關,須安裝方開啟(開啟後之事件寫入當輪日誌,見 §8)。
- CLI 型模型會讀入工作目錄上層與家目錄之指示檔(由 CLI 決定,§8);評分結果因而與執行之目錄有關。
- **內建提示詞、日誌、錯誤訊息與文件為繁體中文**;`lang` 只換輸出語言句、字形政策、折疊與 slug 政策,不翻譯提示詞本體(整份提示詞可經 `cfg.prompts` 覆寫)。字形標準只有臺灣正體一種(`zh-TW`／`zh-Hant`／`zh-Hant-TW`);其他語言之正體標準列不適用,無對應之字形檢查。
- CS2(錯頁)只以拉丁詞與漢字二字組比對:其他文字系統之標題列不適用(非 0、非合格)。

---

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-knowledge-capture/global.html).
