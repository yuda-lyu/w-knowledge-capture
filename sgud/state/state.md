# 現況（w-knowledge-capture）— 2026-12-10

> 只記現況，不寫過程（過程在 `../exp/`）。接續工作先讀本檔；完成一項功能或結束一輪工作即更新。規則見 `../rule/rulebook.md`，兩者比對即知尚未做到者。
> 路徑一律為 repo 相對路徑：原始碼 `src/`、測試 `test/`、工具 `toolg/`、範例 `g.mjs`。

## 身分與位置

- npm `w-knowledge-capture`、版本 1.0.84（`package.json`）；主入口 `src/WKnowledgeCapture.mjs`、總組裝 `createKnowledgeCapture`（`src/createKnowledgeCapture.mjs`）、執行期件 `createCaptureRuntime`（`src/captureRuntime.mjs`）、物件 `src/captureObject.mjs`；`main` 為 `dist/w-knowledge-capture.umd.js`（Node 專用 UMD，發布流程產製）。
- 套件佈局（依自有套件範本 w-knowledge-extract）：`src/`（原始碼，子目錄 `core/ stages/ stores/ fetchers/ standards/ domain/ ops/ bench/`）、`test/`（`test/tools/` 輔助件隨 npm 包發布）、`toolg/`（`addVersion`、`modifyReadme`、`cleanFolder`、`gDocsExams`、`gDistRollup`）、`g.mjs`（離線範例，輸出附檔末，README Example 為其複本）、根目錄範本檔（`.editorconfig`、`.eslintignore`、`.eslintrc.js`、`.jsdoc`、`babel.config.js`、`SECURITY.md`、`script.txt`）；`模型評比.csv` 留套件根（bench CLI 之 `--board` 輸出，程式不讀）。`package.json` 不設 `exports`／`files`（下游以深層路徑取 `src/…` 與 `test/tools/…`），且不提供 `.npmignore`：發布範圍依 `.gitignore`（npm 包＝git 版控之內容；`sgud/`、`test/`、`docs/` 皆隨包，`CLAUDE*.md`、暫存不入包）。
- 打包清單（2026-11-02 `npm pack --dry-run`）279 檔：`src/` 81、`test/` 53（含 `test/tools/` 10、測試檔 42、`fixtures/` 1）、`docs/` 110、`sgud/` 16、`toolg/` 5、`dist/` 2、套件根 12；`CLAUDE*.md` 0。`docs/` 約 8.3MB、`test/` 約 1.7MB，皆低於 10MB 門檻（守門 `unit-package` ⑤ 以實際打包清單斷言）。
- 依賴（2026-12-10 對照 `package.json`）：`dependencies` 為 opencc-js ^1.4.2、w-data-pipeline ^1.0.81、w-dispatch-ai ^1.0.152、w-dwdata-hub ^1.0.84、w-fetch-web ^1.0.92、w-orm-lmdb ^1.0.111、w-playwright ^1.0.14、wsemi ^1.9.112（AI 調度層之條目驗證函數取 wsemi `buildOutputValidator`，需 ≥ 1.9.101，AI-10；`produced.at` 判定與本地「現在」取 wsemi `istimeTZ`／`now2str`，CAPX-14；`dayjs` 由 wsemi 提供、不宣告、`src/` 不直接 import）（AI 調度層之冷卻／連敗／預算對接〔AI-03～05、12～14〕需 w-dispatch-ai 含 `castBudgetMs`、`cooling.mjs`〔`coolEntry`／`coolingOf`／`streakOf`〕之版本——2026-11-13 核對安裝版 1.0.91 實含兩者；**`w-playwright` 不被 `src/` 直接 import**，屬 dist 於執行期 require 之外部件〔w-fetch-web 原始碼打包進 dist〕，`unit-package` ⑤ 以 `DIST_EXTERNAL_ONLY` 明列為對帳例外，CAPX-13）；其餘皆與 `src/` 之實際 import 對帳，守門 `test/unit-package.test.mjs` ⑤；`devDependencies` 為 w-package-tools ^1.1.40（mocha 隨之安裝）。**不直接依賴 `playwright`／`playwright-core`**（Chromium 系啟動一律經 w-playwright；頂層 `playwright-core@1.65.0` 為 Camofox 之依賴，Firefox 系，w-playwright 自帶精確 1.64.1 於其巢狀 `node_modules`）。執行秩序件取自 w-data-pipeline、w-dispatch-ai、wsemi，由 `src/core/runnerPackage.mjs` 以深層路徑取用（名稱 createClock→`genClockTZ`、runJsonCli→`execCliJsonFile`、cliFailDetail→`execCliFailDetail`，其餘同名）；`queueAge` 與 `readJson`／`writeFileAtomic` 在本套件 `src/core/util/{queueAge,fileIo}.mjs`。
- 被誰用：下游套件（摘要、關聯、提煉）各經其埠檔以深層路徑取本套件之 `src/…` 與 `test/tools/…`；使用端（宿主專案）以套件取用，抓取即本套件之實作。
- 建置入口（2026-12-08，未發布；鐵則 11）：主入口只有具名匯出，已無 `export default`（對應 w-package-tools R29）；`composeNamespaces` 於載入時作重名檢查（守門 `unit-entry`）；以原始碼路徑取整組者改 `import * as`，以套件名取用不變；`dist/` 由發布流程重建。本次 `npm test` 1451 passing、6 pending、0 failing。
- 發布與版號由使用者處理，不列為待辦。

## 結構

| 項 | 狀態 |
|---|---|
| 分層 | `src/core` 內 `util`、`stores`、`ai`、`vocab`、`standards`、`ops`；`test/unit-core-layers.test.mjs` 守 core 分層之明列例外 |
| 共用件（供下游套件取用） | 待判登錄、存量帳協定、掃描累計器、總組裝共用件、詞彙機制、值工具、JSONL、核心日誌字樣、提示詞、測試件皆落本套件（GEN-19／21／22）；`stockLedger` 之 `seq`、`holds` 先記後寫、回退帳協定（`rollbackPlanOf`／`writeRollback`） |
| 語言設定 `cfg.lang` | `src/core/locale.mjs` 之 `resolveLocale`（GEN-20） |

## 最近驗證

- 較早之歷輪紀錄 24 段已移至 `sgud/state/state_rounds_20261222.md`(只搬移、未改寫;需要某輪之細節時以代號或日期 Grep 該檔,不必整份讀入).

| 日期 | 項 | 結果 |
|---|---|---|
| 2026-12-10 | `freeModelsOf(catalogue, opt = {})` 依輸入參數檢測規格(K1／K2;`opt` 經 wsemi `getOptReader` 讀,`opt.first` 以 `isestr` 宣告,`opt.debug` 之警告不含值);`DEFAULT_FREE_MODELS` 改以 `{ first }` 呼叫;`unit-bench-kit` 之內建調度層工作流案補測試內 PATH 守門(移除真 AI CLI 資料夾並驗證、同名記錄用假執行檔零次啟動、`fetch` 零次) | **1453 ✓、0 ✗、6 pending**(前次 1452／6;多 1 案為新增之 `opt.debug` 案;pending 名單相同);修前／修後對拍 475 項 0 差(`DEFAULT_FREE_MODELS` 8 條同序且凍結、36 個匯出同名同型;負對照 39 差);mutcheck(改動行 21 項)殺 18、存活 3 皆等價(對拍 1186 項 0 差,負對照 3 項皆測得差異);自訂變異 5 項全殺,其中「繞過角色之 call」由 PATH 守門案殺、外部哨兵 0 次(同變異配修前測試則外部哨兵 +1);測試與變異於移除真 AI CLI(變異另置外部哨兵)之 PATH 下跑 |
| 2026-12-10 | 預設受測名單改由目錄推得(CAPX-07;升 w-dispatch-ai 1.0.151→1.0.152,上游下架 `flint-40b-free`):`DEFAULT_FREE_MODELS = Object.freeze(freeModelsOf(null, 預設領域發現席位之 use))`,`freeModelsOf` 增選配之 `first`(在推得之免費條目內才前置);`unit-bench` 改寫 2 案、新增合成目錄 1 案;README 與處理要點、規則帳本同步 | **1452 ✓、0 ✗、6 pending**(前次 1451／6;多 1 案為新增之合成目錄案;pending 名單與前次相同,連跑兩次同數);修前(只升版)`unit-bench` 紅 2;新測試對修前 `benchKit.mjs` 紅 3;同碼以預載鉤子換回 1.0.151(名單 9 條含 flint)亦 `unit-bench*` 62 ✓;mutcheck(改動行 13 項)殺 11、存活 2 皆等價(`null`／`undefined` 同走內建目錄;`resolveSettings(cfg = {})` 預設參數),另以自訂變異 3 項證明載入期崩潰而殺者亦有斷言層之案;測試與變異於移除真 AI CLI(變異另置同名記錄用哨兵,0 筆)之 PATH 下跑。另:該輪升版核對時以直接執行之起法匯入 bench 命令列進入點,發生 1 次真實模型呼叫(見回饋 2026-12-10) |
| 2026-12-05 | 升自有套件(w-dispatch-ai 1.0.138→1.0.140、wsemi 1.9.98→1.9.103、w-fetch-web 1.0.81→1.0.83、w-data-pipeline／w-dwdata-hub／w-orm-lmdb 各進版):上游刪 `w-dispatch-ai/src/buildValidator.mjs`,`adapter.mjs` 改用 wsemi `buildOutputValidator`(新舊對拍 1247 種規則、45140 組 0 差);w-fetch-web 之 Camofox 啟動失敗改回 `camofox-error`,`isEnvFailure` 補認其固定字樣(舊版為子行程崩潰而判環境失敗);`toolg/gDistRollup.mjs` 之打包清單註解補 `he` | **1450 ✓、0 ✗、6 pending**(改前紀錄 1448／6;多 2 案);修前:匯入 adapter 與 `gDistRollup` 皆敗、新環境失敗案紅;條目驗證規則之變異 4 種全殺;`dist/` 重建(匯出 571 個與前版同名);全套於 PATH 移除真 AI CLI、非回送連線一律拒絕之守門下跑,攔截紀錄 0 筆 |

## 功能現況（對應規則帳本）

| 功能 | 狀態 | 規則／測試 |
|---|---|---|
| 七子階段（hygiene、seedSync、listFetch、detailFetch、docMaintain、expand、areas） | 落地 | CAP-01～14；`unit-capture-stages`、`unit-flow-capture`、`unit-flow-areas` |
| 正文健全閘、瀏覽器分流（Playwright／Camofox）、判死類別、退避 | 落地 | STD-09、CAP-04；`unit-capture-fetch-checks`、`unit-capture-browser`、`unit-capture-policies` |
| Chromium 系瀏覽器只經 w-playwright 啟動（守門：每次啟動命令列恰一串含 `AutofillAiWalletPrivatePasses` 之 `--disable-features`）；不直接依賴／import／宣告 `playwright`、`playwright-core`；啟動失敗之固定詞彙判環境失敗 | 落地（2026-11-13）；`dist/` 已重建（2026-12-04） | CAPX-13；`unit-capture-launch-wiring`、`unit-package` ⑤、`unit-capture-browser`（`isEnvFailure`） |
| 預設 `npm test` 不啟動系統安裝版 Chrome／Edge、不開有頭視窗；系統 Chrome 之真實路徑須 `WKC_REAL_CHROME=1`（RC1） | 落地（2026-12-04）；`unit-flow-capture` 之瀏覽器案需 headless shell（不自動下載） | CAPX-15；`unit-flow-capture` |
| 日期處理用 wsemi（`at` 判定與預設、免費池週期起點） | 落地（2026-12-04） | CAPX-14；`unit-provenance`、`unit-ai-adapter-ext` |
| 時刻字串須帶時差（公開參數 `since`、現在時刻、待判期限、自訂時鐘；舊值走各處「無法解析」處置） | 落地（2026-12-04）；匯出 `msOfTimeTZ`／`msOfTimeTZParam` | CAPX-16；`unit-time-params`、`unit-holds`、`unit-rejects`、`unit-cs12fix` |
| 無效文章處置、原文另存（docTexts）、死件回收、剔除清單 | 落地（`src/ops/{reviveDocs,refetchSources,docStockFix}.mjs`、`src/rejects.mjs`） | CAP-13、STD-03；`unit-capture-fix`、`unit-capture-refetch`、`unit-rejects` |
| 本機網路不通之判斷（netGuard） | 落地 | CAP-12；`unit-capture-netguard` |
| 扣保留之 AI 呼叫之唯一包裝(`src/core/ai/reservedCall.mjs`:`reservedAiCallOf`、`aiChainStepMsOf`、`AI_CHAIN_STEP_MS`;`captureCallMsOf` 收席位陣列) | 落地(2026-11-11);下游摘要、關聯套件尚未改用(下一階段) | AI-12;`unit-ai-reserved-call` |
| 冷卻／連敗／環境歸因屬遞補層:本層轉傳 `cooldownGrowth`／`cooldownMaxMs`／`coolAfterFails`(＝`ai.healthStreak`)／`envDown`(＝`isNetDown`);健康層只觀察;免費池經 `coolEntry`;`callJson` 歸類依遞補層結果;評比限流只認 `rate-limit`／`detect` | 落地(2026-11-11);需 w-dispatch-ai 新版同發布窗 | AI-03～05、13、14;`unit-ai-adapter-cooling`、`unit-ai-adapter-ext`、`unit-ai-adapter`、`unit-ai-adapter-workflow`、`unit-bench*`、`unit-settings` |
| AI 調度層（唯一一份）：遞補、冷卻、健康、免費池額度、能力預篩、JSON 取最後一段、斷網不計、工作流 | 落地；能力預篩之 kind 硬上限表 `KIND_MAX_PROMPT_CHARS` **留空**（2026-11-07 起：antigravity 隨 w-dispatch-ai 1.0.80 超長 prompt 改走 stdin，不再因長度剔除；機制〔條目自帶 `maxPromptChars`、`ai.providerLimits`〕保留；agy 須 ≥ 1.1.15，低者上游回 `params` 後遞補） | AI-01～11（AI-02 見上）；`unit-ai-adapter*`、`unit-ai-json-reply` |
| 檢定標準 CS1～CS12 之掃描與存量處置（CS10 重複、CS12 線索簡體） | 落地 | STD-09／22／25／26；`unit-capture-standards`、`unit-cs10fix`、`unit-cs12fix` |
| 領域發現（CS8；席位 `capture.discover.ai`） | 落地 | CAP-11；`unit-capture-areas`、`api-area-ai`（真 AI） |
| 健全閘偵測器陣列注入（`capture.standards.detectors`；內建 `GATE_DETECTORS_DEFAULT` 對外；自訂者帶 `module`，瀏覽器子行程依規格重建）；站台 adapter 帶 `module` 者亦達瀏覽器層 | 落地（2026-10-31） | CAPX-10；`unit-capture-browser`、`unit-settings`、`unit-assembly` |
| CS5 來源健康存量全掃（記錄形狀、連敗／連空／零產出與寫入同一判定 `sourceStopReasonOf`） | 落地（2026-10-31） | CAPX-11；`unit-capture-policies`、`unit-capture-standards` |
| OpenAlex API 金鑰與 429（`src/fetchers/openAlexNet.mjs`）：`capture.services.openAlex.apiKeyEnv`（預設 `OPENALEX_API_KEY`）自 `cfg.envFile` 讀值；網格、領域驗證、原文回溯 DOI 批次與題名四處帶 `api_key`（未設則不帶、請求逐字同前）；金鑰不入日誌／處置帳／事件／錯誤／stderr；429 固定訊息；原文回溯連續 3 次 429 即停止 OpenAlex 回溯（`quotaStop`，未處理者不入處置帳、可續跑）；網格 429 切 arXiv 並記事件（`_oaQuota`、`detail.gridOaQuota`）；**多把金鑰（2026-11-05）**：`apiKeyEnv` 之值可為逗號分隔多把（`openAlexApiKeyOf` 回陣列、`createOpenAlexAuth` 只收陣列），429 立即換下一把（皆 429 才算 429、呼叫上限 `(maxRetries+1)×把數`）、401／403 於本行程標記該把無效並換把（WARN `OpenAlex 金鑰無效` 一次，走各站點既有日誌；全部無效回 401／403 結果、不計入 429 連續計數、不再送請求）、併發 429 不連跳、5xx／curl 錯誤同把重試 | 落地（2026-11-03；多把金鑰 2026-11-05） | CAP-16；`unit-capture-openalex`、`unit-capture-openalex-keys`（另 `unit-settings`、`unit-assembly`、`unit-fetchers`、`unit-log-contract`） |
| 耗時子階段扣「保留給後段之時間」（`src/core/util/stageReserve.mjs`）：輪抓、補全文（含瀏覽器佇列、同輪瀏覽器升級、`timeoutMsOf`、`opt.pick`）、擴充、文件維護、領域發現（含逐候選驗證；25 分鐘下限並存）之開工前與每次取件前須「整輪剩餘 − 保留 ≥ 一次作業之估計」；保留取 `opt.reserveMs`（明給優先）或每輪依賴 `deps.reserveMs`，皆未給為 0（行為與無此機制前相同）；不足即少做、未處理者原樣留佇列，`detail.reserveDeferred` 記件數（領域發現為 `true`，僅確因保留延後時才有）；`src/` 不得直接問整輪預算（守護測試） | 落地（2026-11-05） | CAP-17；`unit-capture-reserve`、`unit-capture-reserve-gate`、`unit-capture-reserve-guard` |
| 免費 AI 能力評分（`src/bench/`）；預設受測名單 `DEFAULT_FREE_MODELS` 之「免費」判準 `freeModelsOf`＝名稱／定價判免費，排除決策模型與走付費訂閱額度者（`isSubscriptionEntry`：`ocgo:` 前綴、provider `opencode-go*`、envVar `OPENCODE_GO_KEYS` 任一命中；2026-11-04 起，w-dispatch-ai 目錄中帶 free 字樣之 `ocgo:` 條目須 Go 訂閱金鑰，不入名單；現存 `iceman-contributor-free`，原有之 `beam-free` 已隨 1.0.134 下架） | 落地；**名單由目錄推得（2026-12-10 起）**：模組載入時 `DEFAULT_FREE_MODELS = Object.freeze(freeModelsOf(null, { first: 預設領域發現席位之 use }))`——`freeModelsOf(catalogue, opt = {})` 之 `opt.first`（以 wsemi `getOptReader` 讀、種類 `isestr`；opt 非一般物件或 `opt.first` 非預期即視為未給，不拋錯）在推得之免費條目內才前置，其餘依目錄順序、去重；不再手抄 id，上游目錄增減不需改碼（新增之匿名免費條目自動入名單、不經人工過目，即 2026-12-02 回饋所列之取捨，已採行）。w-dispatch-ai 1.0.152 目錄 38 條，名單 8 條（mimo 居首，其餘 big-pickle、deepseek-v4.1-flash、hy4-flash、nemotron-3.5-lightning、nemotron-3.5-super-vl、iceman、seaglass-alpha；1.0.151 之 `flint-40b-free` 隨上游下架自動退出）；`模型評比.csv` 2026-10-06 由第一輪結果轉出 | GEN-15／16、CAPX-07；`unit-bench*` |
| 語言設定 `lang` | 落地（預設 zh-TW，與出現前逐字同） | GEN-20；`unit-core-locale` |
| 產出鏈共用件（供下游寫入筆記、邊、核心版本時帶「哪一輪、哪個席位、實際成交條目、提示詞版本、套件版」）：`makeProduced`／`appendProduced`／`pkgIdOf`（`src/core/ops/provenance.mjs`）、`createPromptFpCache`（`src/bench/promptFp.mjs`）、輪次 stamp 由 `createRoundRunner` 掛在各段 `ctx.stamp`（符合度掃描 `scan.audit` 與收尾鉤子 `afterRun` 之引數亦帶 `stamp`）；單一產出者之 `seat` 與 `provider` 可同時為 `null`（不呼叫 AI 之寫入） | 落地（2026-11-08）；下游三套件待本套件發布後實作；本套件自身寫入知識庫之記錄（領域清單等）**不帶**產出鏈（規格未列） | CORE-11；`unit-provenance`、`unit-prompt-fp`、`unit-assembly-kit` |
| 自有套件佈局、編譯與文件（`src/`、`toolg/`、`dist` UMD、JSDoc、`g.mjs`、README Example） | 落地（2026-11-01）；`dist/`、`docs/` 由 `script.txt` 流程於發布時產製 | 規則帳本鐵則 9、10；`unit-package` ①⑤ |

## 已知缺口與待辦

- **時刻字串之未收嚴者(CAPX-16「不屬本條者」;待裁示是否一併)**：①讀本套件自寫欄位之 `Date.parse`——來源 `lastFetchAt`／`disabledAt`(重探起點;省略偏移之舊值依主機時區,CS5 僅呈報)、`judgeFromDocs` 之 `windowFrom`／`notedAt`、領域 `pausedAt`／`cooldownUntil`／探索時刻、線索 `failedAt`、文件 `retryAt`、佇列年齡;`reprobeDue`、`judgeFromDocs` 為公開匯出,直呼時亦同;②下游寫入之筆記 `createdAt`(`noteFields`;領域候選之期間計數);③`aiEventLoggersOf` 之時分於時鐘無 `timeZone` 時依主機時區(JSDoc 已載明)。毫秒期間與 UTC 紀錄戳依 CAPX-14 ④ 不改。
- **下游之同型站點(只列,未改)**：下游套件之存量處置套用以呼叫端之 `at` 算待判期限(經 `holdDeadlineOf`);升本版後,省略偏移之 `at` 會在改寫之後才於期限處逐件失敗——須於其入口先驗(本套件 `applyCs12Fix` 之作法)。

- **冷卻／連敗對接(AI-03～05、12～14)之未做與限制**:①（2026-11-13 核對：w-dispatch-ai 1.0.91 下 `unit-ai-adapter-cooling` 之已知缺陷案已自動轉為斷言並通過，本項視為解除；以下說明留作追溯）遞補層之 `envDown` 等待以剩餘預算封頂——整條鏈耗盡預算而失敗者(斷網時 CLI 等滿逾時、或探測慢於剩餘時間)其詢問近乎不等待而視同「通」:`callJson` 照計失敗、n 與連敗照常落定(修前本層於結果後無時限再問,會判 `skipped`);待裁示(遞補層改等待下限,或本層保留後備詢問);②工作流入口之單棒結果不帶遞補層之 `envDown`,本入口仍自問 `isNetDown` 以標記,整鏈皆敗之名額共問 2 次(`netGuard.confirmDown` 15 秒內沿用快取);③健康層之「視窗內之重申不回呼」只認本行程觀察到之冷卻事件,前一輪留下之冷卻視窗內首次觸發仍回呼一次;同一 store 之另一實例成交清除冷卻而本實例未見 `ok` 時,真正之新冷卻可能被當重申(待遞補層之 `cooled` 帶「寫入前是否在視窗內」;回饋已記);`health.snapshot().streak` 只列本行程觀察過之條目(只經 `streakOf` 讀,不列舉持久表);④下游摘要、關聯套件改用 `reservedAiCallOf` 屬下一階段(其 `summarizeCallMsOf`／`reserveGateOf`／`reservedCallOf`／`chainStepMsOf`／`callTimeoutMsOf` 尚在);⑤`captureCallMsOf` 之同 id `extraProviders` 取第一筆(調度層取最後一筆)、冷卻重排使實際首家可能不是席位之 `use`;⑥(已解除:w-dispatch-ai 已發布並釘 ^1.0.91,2026-11-13 核對);⑦同一呼叫內連敗達門檻(已發 `cooled` streak、已回呼 `onHealth`)而其後遞補層判 `envDown` 為真者:冷卻時間戳保留(確已降序),連敗遞增則被回復——`snapshot` 之連敗較回呼時少 1(回呼不撤銷;外審 nemotron F02)。

- **產出鏈（CORE-11）之未做與限制**：①本套件自身寫入知識庫之記錄不帶產出鏈（規格未列）；可帶之處：領域發現新增之 `areas` 記錄（`src/stages/areaStage.mjs` 之 `insertNew`，席位 `capture.discover.ai`、成交條目取自 `ai.callJson` 結果之 `providerId`、指紋取 `promptFpOf(areaBenchRole, { vocab })`），其餘入庫（文件、原文另存、線索、存量處置帳）不呼叫 AI，無席位與成交條目可填；②輪次外（手動維運、命令列）之呼叫無 `stamp`，呼叫端以 `ctx.stamp ?? null` 交給 `makeProduced`；③段本身為巢狀管線時其內層段之 ctx 不繼承 `stamp`；④`seat`／`provider` 只允許同時為 `null`（不允許只其一、不允許缺省代替）；`cfg.afterRun` 與 `scan` 之檢核錯誤訊息仍逐字為舊簽名（含既有鍵、不含 `stamp`），因本套件測試逐字比對、為各總組裝共通字樣；⑤經 dist(UMD) 取用時內建題組檔不在打包產物旁，`promptFpOf` 對內建角色回 null；⑥`promptFpOf` 的指紋是「角色內建題組＋現行詞彙」之指紋，不是該次呼叫實際送出之提示詞之指紋；⑦角色須由「同一份本套件」之 `defineBenchRole` 產生（兩份副本互不認得對方之角色，`promptFpOf` 會以 `invalid role` 拒收；見經驗 §22）；下游九個角色以其自己安裝之 `benchKit` 實測 `planBench` 皆可算（3～27 ms），升到含本共用件之版本後仍須逐角色實跑一次。
- **扣保留（CAP-17）之未做與限制**：①文件維護之瘦身（`mwSlim`）不逐項判時間（現版即如此）；穩態每輪僅清本輪新增之終態件，首次啟用原文另存或積壓大量終態件時會一次做完、吃進保留——待觀察，必要時於 `slimTerminalDocs` 增選配之 `shouldStop`（動 `src/core/stores/docPolicy.mjs`）；②領域發現之 AI 呼叫若被「剩餘 − 保留」之預算中途切斷，同其他 AI 失敗：記 `discoverFailAt`、`min(發現間隔, 3 時)` 後重試；開工門檻只要求可用 ≥ 席位首家逾時（不預留首次遞補），未改；③保留 ≥ 整輪預算時五段皆不開工、每輪僅留 INFO，無啟動期警告（組裝者設定問題）；④領域發現被保留中途停止驗證時，已驗證者落帳、其餘候選待下一窗口（發現窗口已推進，約一個發現間隔）；⑤`src/ops/refetchSources.mjs`（維運入口）無時間判斷，只受 `opt.limit` 限制；⑥一次作業之估計取「該段既有之逾時之最壞耗時」，調度層內建條目表自帶之 AI 逾時看不到（以 `ai.timeoutMs` 計）——要精準請於 `ai.providerTimeouts` 明列；⑦實機驗證（組裝者實注入 `deps.reserveMs` 連跑多輪）屬使用端，本套件僅以虛擬時鐘之單元測試驗證。

- **OpenAlex 金鑰與 429（CAP-16）之未做與限制**：①啟動時查 `GET {base}/rate-limit`（帶金鑰）寫入 `startupWarnings`：未做（該端點不帶金鑰回 401）；②金鑰以 `api_key=` 查詢參數帶（`fetchWebByCurl` 無自訂標頭）——`curl` 執行期間金鑰在本機行程清單之命令列可見；待 w-fetch-web 增 `headers` 選項後可改標頭並簡化 `openAlexGet` 之自行重試（`useShowLog` 1.0.83 已有）；③領域驗證（逐候選一次請求）遇 429 只回固定 `reason`（暫時性、不冷卻），不做連續停止；④`refetchSources` 之金鑰須由呼叫端傳 `deps.envFile`（`flow.info().envFile`）或 `deps.openAlexAuth`，未傳則不帶金鑰；⑤`createCaptureRuntime` 之 `opt.envFile` 由本套件 `createKnowledgeCapture` 傳入，下游總組裝若自行呼叫須自傳才帶金鑰（未傳＝不帶，行為同前）；⑥新增之 WARN 字樣含「HTTP 429」，已落在 `CAPTURE_LOG_KNOWN` 之 `HTTP (…|429)`，巡檢不當未知警告（要升為須見項需另入 `CAPTURE_LOG_MUST_SEE`）；⑦**多把金鑰之限制**：`403` 也可能出自非金鑰之原因，一律視為金鑰被拒（標記無效至行程結束）；無效標記與 WARN 的壽命是載體（一個執行期物件），修正金鑰檔須重啟；首次遇到無效金鑰之站點若無日誌可記，該把 WARN 不補發；全部無效時原文回溯各批照舊記 `fetch-failed`（須 `retry`），不另設停止語意；`OPENALEX_QUOTA_MESSAGE` 兩因並列未涵蓋「不帶金鑰之搜尋被暫時限流」（實測有此第三種 429，帶 `Retry-After`）；帶真金鑰之實連驗證屬使用端，本套件僅以假金鑰實測 401／無金鑰 429 之回應形狀並以假抓取函數驗證換把邏輯。
- **免費 AI 評比未涵蓋新席位**：`DEFAULT_FREE_MODELS`（`src/bench/benchKit.mjs`）於載入時由 w-dispatch-ai 目錄推得（2026-12-10 起），但新免費池之 id 尚無評比（`模型評比.csv` 為 2026-10-06 第一輪結果）；需要時以 bench CLI 重跑評比與題組。訂閱類條目（`ocgo:`）不在預設名單，要評比須以 `--models` 明列其 id 並備妥已訂閱之金鑰（`OPENCODE_GO_KEYS`；本套件未實測）。
- **實網測試之設計待使用者確認**：`test/api-capture-live.test.mjs` 現行設計為「確定性之案逐案斷言、站方相依之案只斷言分流不變式」，是否定案待使用者確認；勿短時間重複實跑、勿據短時間觀察改題組。
- **預設領域發現席位同屬 opencode 族**：`src/core/settingsDefault.mjs:164` 之 `capture.discover.ai` 預設 `use` 與 `fallback` 皆為 `oc:opencode/…`（同一故障域）；opencode 免費池撞總量上限時（見下條）預設席位即不可用，使用端須自給席位（`cfg.capture.discover.ai`，付費家加於 `fallback` 尾）。
- **STD-01 站點偏差**：領域標籤（`src/stages/areaStage.mjs`、`src/standards/audit.mjs`、`src/standards/cs12Fix.mjs`）與關鍵字／主題線索值（`src/core/stores/frontierPolicy.mjs`）用 `script.fix`／`script.problems`，未經 `withoutForeignSpans`／`fixKeepLinks`；皆為無連結之短文字，結果等價，規則帳本 STD-01 已記為待辦。
- **401／403（http-blocked）舊死件回收**：`src/ops/reviveDocs.mjs` 已支援 `cls`／`untriedBrowser` 篩選；2026-10-04 裁示維持——待瀏覽器階梯有實績後，再以「只取從未經瀏覽器嘗試者」驗證，不預先大量回收。
- **PDF 網址**一輪即 dead；正文抽取 2026-10-31 使用者裁示暫不做（等含排版解析之 PDF 套件成熟、免 AI 判斷結構；CAPX-12）。
- **真實 AI 測試**：第一階（驗流程有效）已以 gemini、agnes 席位走通領域發現與遞補鏈（2026-11-01）；laguna（Poolside）兩模型於供應商端停用（直呼回「Model version … is deactivated」，我方無法啟用），第一階席位以 gemini、agnes 為準，本套件無須改；第二階（哪種模型有品質與穩定）為使用端之事，不擋發布。
- **opencode 免費池已撞總量上限**：自 2026-10-30 16:24 起全部免費模型回「Free usage limit reached … subscribe to OpenCode Go」，跨每日 08:00 重置仍在；CLI 不失敗返回而等到逾時。`src/core/ai/poolQuota.mjs` 原只認兩種每日額度字樣，已補入該字樣（2026-10-31；每日週期起點後第一次仍會空耗一次）。登入態與匿名同被擋、新上架之免費 id 亦同——限額由供應商伺服端按帳號計，大小與重置未文件化。測試改用非 opencode 席位；opencode 恢復時再把其免費 id 納回評比。
- **`capture.browser.camofox.port` 超過 65535(待裁示)**：本套件只驗正整數；w-fetch-web 1.0.83 對超出者視為未給而用其預設 19377(修前原值傳入、server 起不來而判環境失敗),正是本套件刻意避開之埠。建議設定檢核加上限 65535(給了即拋)。
- **`docs/` 逼近發布範圍門檻**：`docs/`（JSDoc 產物，隨 `script.txt` 流程於發布時重產）現約 8.3MB；單一資料夾逾 10MB 時，依發布範圍原則須提供 `.npmignore` 排除 `docs/`（首段抄 `.gitignore`、`CLAUDE*.md` 必列、不得列 `sgud`），並同步改 `unit-package` ⑤ 與規則帳本鐵則 9。
- **`sgud/` 隨包公開**：須維持無金鑰、無內網位址、無宿主專名；本套件測試未另守此項（`unit-package` ⑤ 只斷言 `sgud/` 在打包清單內）。
- **JSDoc `@example` 之驗證程度**：`src/` 419 個匯出函數皆有 `@example`；其中 2026-11-01 補入之約 150 則皆實際執行並與 `// =>` 逐字相符，其餘為既有範例（含 40 則以 `need test in nodejs.` 起頭之 Node 專用示意，部分引用未宣告之變數，未逐一執行）。
- **`unit-package` 對 `lodash-es/merge.js` 之測試依賴**：測試檔 `import 'lodash-es/merge.js'` 靠 wsemi 帶入之 lodash-es（守門 ⑤ 以 wsemi 自帶者放行）。
- **宿主痕跡守門之範圍**：`test/unit-package.test.mjs:59` 之 `HOST_PATH` 只掃「磁碟機代號＋反斜線」與 `/Users/` 形之路徑，不含正斜線之磁碟機路徑與使用端專屬名稱；若要守，須擴充該正則並收為 `test/tools/` 一份（下游套件各自之 package 測試另有同款正則，GEN-19 要求共用件只一份歸最低使用者）。
- **領域發現之提示詞覆寫 ctx 為內聯**（`src/domain/areaDomain.mjs:94`：kbLabel、domain、contract、defaultPrompt）：尚未改經 `src/core/prompts.mjs` 之 `overridablePrompt`／`promptCtxOf`（下游套件之 domain 檔已改）；另案（改時 CAPX-05 之 ctx 契約與 README 同步）。

## 需使用者決定者

- 無（上列待裁示項已記於上）。
