# 規則帳本（w-knowledge-capture）

> **藍圖**：以規則為單位記程式碼須長成什麼樣（附盤點指令、站點全集與判準）。本檔為索引與本套件之鐵則；條目分檔如下表。與現況比對看 `../state/state.md`。
> 規則 ID（GEN／CORE／AI／CAP／CAPX／STD）為穩定編號，程式碼註解與測試會引用，**不重編**；新規則在對應分檔新增並編號，已移出者之編號不再使用。路徑一律為 repo 相對路徑（`src/…`、`test/…`、`toolg/…`、`g.mjs`）；盤點指令在套件根執行，以 `git grep` 只搜 git 追蹤檔（過濾範圍與 `.gitignore` 一致）。

## 分檔

| 檔 | 內容 |
|---|---|
| `rulebook_general.md` | GEN-01～04、06、07、09、10、16（工作英文名、機制在套件領域在使用端、設定三層驗證、只放新格式、模組邊界、hook 錨點全集、測試之匯入根、抓取之行為與知識只在本套件、評分命令列與評分小件）＋ §2 使用端與下游須知 |
| `rulebook_general_params.md` | GEN-18、19、26、27、29、30（匯入指定詞、跨套件共用件之歸屬與只一份、範圍類選項給了而無效即拋、使用端函數之等待、參數物件之判定、收路徑之入口於當下定案） |
| `rulebook_core.md` | CORE-11～20（產出鏈共用件與輪次 stamp、截斷後入庫不切開字元、條件函數只認布林、所拋之值之文字、外來之數值、排序取碼元序、每次執行之檔案各自一份、讀檔之兩項慣例、以外來字串為鍵之累計、時刻欄之先後比毫秒） |
| `rulebook_shared.md` | GEN-20～22（泛用套件與語言設定、共用件歸最低使用者、測試件之共用與守門） |
| `rulebook_core_runtime.md` | CORE-01～05、07、08、10（時間預算、執行期生效值、執行鎖、掛載 fail-loud、例外分帳、身分雜湊、記錄不刪、直接寫檔之範圍） |
| `rulebook_ai.md` | AI-01～14（AI 調度層只一份：席位檢核、能力預篩、健康〔只觀察〕、免費池額度、截止歸類〔依遞補層結果〕、截斷、事件、額度字樣、席位鍵、取最後一段合格之 JSON、開工門檻、扣保留之 AI 呼叫之唯一包裝、冷卻／連敗／環境歸因屬遞補層而本層轉傳、評比之失敗分類） |
| `rulebook_capture.md` | CAP-01～09（單一入庫閘門、文件狀態機、標題預篩、失敗分流與 dead、feed 退路、來源計帳、線索、瀏覽器分流、內容健全閘） |
| `rulebook_capture_ops.md` | CAP-10～17（孤兒瀏覽器、領域清單、本機網路判斷、剔除清單與回收、種子與網格主題形狀、同一內容與錯頁判定、OpenAlex 金鑰與 429、耗時子階段扣保留給後段之時間） |
| `rulebook_package.md` | CAPX-01～16（套件邊界、時刻字串須帶時差、預設領域中立、設定與資料錯誤建構期拋錯、CLI 不隔離、提示詞可覆寫、筆記可缺、評分判準、時區、偵測器陣列注入、CS5 全掃、PDF 暫不做、Chromium 系瀏覽器只經 w-playwright、日期處理用 wsemi、預設測試不啟動安裝版瀏覽器） |
| `rulebook_standards.md` | STD-00、01、03、04、07、09、10、14（檢定標準框架之抓取段與共用件：正體單一實作、原文另存、待判登錄、抓取納入閘）＋ 使用端須知 |
| `rulebook_standards_stock.md` | STD-22、24～26、29（存量處置工具、只告警項之歸類、回退＝撤銷、持久檔語意、已不再違反之結案） |

### 已移出（宿主專屬或屬下游套件；編號保留不重編）

本套件 sgud 原自使用端（宿主專案）之規則帳本整段複製，下列條目屬宿主專案之編排層、執行殼或下游套件之內部，不在本套件，已自 sgud 移出（宿主保有原文）：

- GEN-05（宿主執行端之組裝點）、GEN-08（宿主專案之階段要求）、GEN-11～14（摘要、關聯、提煉各套件之邊界與設定）、GEN-17（宿主編排層與各套件之匯入邊界；本套件側已併入 GEN-06②與 GEN-18）；GEN-15 對本套件有用者濃縮為 `rulebook_general.md` §2。
- CORE-06、CORE-09（批次 AI harness、md 讀寫；屬摘要套件）。
- STD-02、27、28（屬下游套件之標準與站點）。

## 本套件之鐵則（各條之細目在分檔）

1. **邊界**（CAPX-01、GEN-06、GEN-18）：只 import 自己與 `package.json` 所列套件（node 內建除外）；執行秩序件只經 `src/core/runnerPackage.mjs` 取自 w-data-pipeline／w-dispatch-ai／wsemi 之深層路徑，入口以原名轉出（同一實體——執行鎖之行程內登記表只有一份）。`src/` 內之 import：lodash-es 一律單函數路徑、wsemi 一律 `wsemi/src/<函數>.mjs`、其他自有套件走其 `src/` 深層路徑、node 內建模組無前綴（`fs`、`path`，與 `toolg/gDistRollup.mjs` 之剔除清單一致）。守門：`test/unit-package.test.mjs` ①⑤。
2. **領域中立**（GEN-02、CAPX-02）：原始碼、README、bench 不含領域詞（詞表 `test/tools/domainTerms.mjs` 單一份，各套件共用）；不提下游工作之名（只稱「下游」）。守門：`unit-package` ②⑥。
3. **AI 調度層只一份**（AI-01～14）：遞補鏈、冷卻、健康降序、免費池額度、能力預篩（逾長帶 `oversize`）、取最後一段合格之 JSON、斷網不計、工作流、扣保留之 AI 呼叫之包裝（`reservedAiCallOf`）在 `src/core/ai/`；使用端只以建構選項（`providerPick`、`exes`、`persistStore`、`usageCounter`）組裝，不另寫一份。冷卻紀錄、持久連敗與環境歸因之決定屬 w-dispatch-ai（本層轉傳選項、只觀察事件、不直接寫 `cooling`）。字樣一律「席位」。
4. **設定**（GEN-03）：`capture` 段由本套件 `src/core/settingsDefault.mjs` 之 `CAPTURE_DEFAULT`／`CAPTURE_SCHEMA` 定義；鍵集、型別、值域於啟動期拋錯，不靜默回預設；頂層只收原給之段。
5. **抓取納入閘**（STD-09）：正文健全閘（最少字數、占位／付費牆樣式、格式雜訊）→ 不合格依原因重試、轉瀏覽器或終態；判死類別 `deadClass` 為結構化欄位（CAP-04）。
6. **共用件之家在本套件**（GEN-19／21／22）：待判登錄 `src/core/stores/holds.mjs`、存量帳協定 `src/core/stores/stockLedger.mjs`（先記後寫、seq、壞行即拒）、存量處置中斷後接續之骨架 `src/core/stores/stockRun.mjs`、同名對象之重送判定 `src/core/stores/resendTarget.mjs`、路徑上有無項目 `src/core/util/pathEntry.mjs`、掃描累計器 `src/standards/audit.mjs`、總組裝 `src/core/assemblyKit.mjs`、詞彙 `src/core/vocab/vocabKit.mjs`、值工具 `src/core/util/values.mjs`（`cmp`、`strOf`、`strictTextOf`、`checkKeys`／`unknownKeysProblem`）、提示詞 `src/core/prompts.mjs`、JSONL `src/core/util/jsonl.mjs`、核心日誌字樣 `src/logContract.mjs` 之 `CORE_LOG_*`、資料契約 `src/core/stores/noteFields.mjs`（筆記專有欄位只在宣告模組存取）、產出鏈 `src/core/ops/provenance.mjs`（`makeProduced`／`appendProduced`／`pkgIdOf`）與提示詞指紋之輪次快取 `src/bench/promptFp.mjs`（CORE-11；輪次 stamp 由 `createRoundRunner` 掛在各段 `ctx.stamp`）；測試件 `test/tools/{testKit,sourceScan,historyMarks,memStore,fakeRest,domainTerms,nullLogger,settingSamples,faultKit}.mjs`。下游經主入口與深層路徑取用；同名異義者改名。
7. **只放新格式**（GEN-04）：無遷移、相容、舊名退路；舊資料由使用端另寫一次性工具處理。
8. **先記後寫、回退＝撤銷**（STD-22／25／26）：CS10／CS12 之存量處置先記帳列再寫，任一步中止後以同一計畫再執行即等於一次做完（守門 `unit-capture-interrupt`；全部中斷點之掃描 `test/tools/stockFaultScenes.mjs`）；結案、改狀態之前以現值確認；回退只還原該次處置改過之單位，現值已非該次結果者報衝突；JSON 帳逐帳驗結構、隔離失敗不假稱成功、預演純讀。
9. **發布面與結構**（依自有套件範本 w-knowledge-extract）：原始碼全在 `src/`（主入口 `src/WKnowledgeCapture.mjs`）；`package.json` 之 `main` 指 `dist/w-knowledge-capture.umd.js`（Node 專用 UMD，發布流程產製），**不設 `exports` 與 `files`**——下游以「套件名/src/…」與「套件名/test/tools/…」深層路徑取用，設了即擋掉；發布範圍依 `.gitignore`（**不提供 `.npmignore`**：npm 包＝git 版控之內容；`sgud/`、`test/`〔含下游取用之 `test/tools`〕、`docs/` 皆隨包，`CLAUDE*.md` 與暫存由 `.gitignore` 排除；只有外部執行檔與單一資料夾 ≥10MB 之非程式碼資料才需 `.npmignore`，本套件兩者皆無），`CLAUDE*.md` 不入 git；scripts 為 `test` 與 `deploy`；`devDependencies` 為 `w-package-tools`（mocha 隨之安裝）；套件根有 `.editorconfig`／`.eslintignore`／`.eslintrc.js`／`.jsdoc`／`babel.config.js`／`SECURITY.md`／`g.mjs`／`toolg/`。守門：`unit-package` ⑤（無 `.npmignore`；`.gitignore` 須列 `CLAUDE*.md` 與暫存、不得排除 `sgud`／`test/tools`；`npm pack --dry-run` 清單含 `sgud/` 與 `test/tools/` 全部檔、不含 `CLAUDE*.md`／`AGENTS*.md`／暫存）。`sgud/` 隨包公開，須維持無金鑰、無內網位址、無宿主專名。
10. **編譯清單與 JSDoc**：`toolg/gDistRollup.mjs` 之 `external`／`globals` 自 `src/WKnowledgeCapture.mjs` 靜態追蹤 import 圖（含自有套件 `src` 深層引用）盤點，原則見其檔頭（新增依賴或新引用自有套件之其他深層路徑後須重盤）；`opencc-js/dict/*` 打包不剔除；w-fetch-web 原始碼之 Chromium 啟動外部件為 `w-playwright`（不得留 `playwright`，CAPX-13）。`src/` 每個匯出之函數須有 JSDoc（說明、`@param`、`@returns`、`@example`），匯出之常數須有說明。
11. **建置入口只用具名匯出**（對應 w-package-tools R29：`umd`／`iife`／`cjs`／`amd` 之入口同時有 default 與具名匯出即建置失敗）：主入口 `src/WKnowledgeCapture.mjs` 不得有 `export default`（整組以 `import * as` 取用，以套件名經 UMD 者取得同一組）；`composeNamespaces('WKnowledgeCapture', NAMESPACES)` 仍須於模組頂層呼叫作載入期重名檢查（回傳值不用；`export *` 遇同名而不同實體只會靜默剔除），`NAMESPACES` 與 `export *` 為同一組模組。守門：`unit-entry`（無 default；涵蓋逐一相同且於頂層呼叫）。
12. **決定範圍、停止條件、批量與寫入目標之選項,給了而無效即拋**（GEN-26）：一律經 `src/core/captureOptions.mjs`，先於任何讀寫、抓取與 AI 呼叫；空陣列為一項都不選；會讀寫資料之維運入口含不認得之鍵即拋；設定於該段開工時一次檢核，先於任何讀寫與探測（`src/core/settingsUse.mjs`）；參數物件之判定只取 `isParamObj`。守門：`unit-capture-strict-range`、`unit-capture-settings-use`、`unit-capture-param-objects`。

## 盤點指令與判準

| 項 | 指令 | 判準 |
|---|---|---|
| 全套測試 | 自套件根 `npm test`（即 `mocha --parallel "test/*.test.mjs" --timeout 180000`） | 0 失敗；pending 只有真 AI／實網之案（`WK_LIVE_AI`／`WK_LIVE_NET` 未設，共 5 案）。`unit-ai-adapter-cooling`「已知缺陷:isNetDown 需數十毫秒…」案（遞補層之 envDown 等待以剩餘預算封頂，見 AI-13）在 w-dispatch-ai 1.0.91 下已自動轉為斷言並通過（2026-11-13 全套核對），不再 pending |
| 結構與守門 | `unit-package`（邊界①、中立②、package.json 與發布面⑤、舊名與沿革⑥、資料契約⑦）、`unit-core-layers`（core 分層）、`unit-entry`（入口名單）、`unit-domain-terms`（詞表自檢）、`unit-log-contract` | 皆綠 |
| 下游回歸 | 下游套件（摘要、關聯、提煉）之全套 | 皆 0 失敗 |
| 免費 AI 能力評分 | `node src/bench/cli.mjs --help`；長跑見 `../proc/process.md` | 用法印出 exit 0 |
| 入口匯出形式（鐵則 11） | `git grep -n "export default" -- src/WKnowledgeCapture.mjs` | 0 筆 |
| 編譯 | `node toolg/gDistRollup.mjs`，再 `require('./dist/w-knowledge-capture.umd.js')` | 編譯 exit 0；載入不拋、匯出鍵含 `createKnowledgeCapture` 等（與主入口具名匯出同組） |
| 文件 | `node node_modules/jsdoc/jsdoc.js -c .jsdoc`、`node toolg/gDocsExams.mjs` | exit 0、無警告 |
| Chromium 系只經 w-playwright（CAPX-13） | `git grep -nE "(from\s+|import\(\s*|require\(\s*)['\"\`]playwright(-core)?['\"\`/]" -- src test toolg g.mjs`、`git grep -nE "\"playwright(-core)?\"\s*:" -- package.json`；測試 `unit-capture-launch-wiring`、`unit-package` ⑤ | 兩條 grep 皆 0 命中；接線測試與 ⑤ 綠；預設測試之安裝版瀏覽器啟動 0 次（CAPX-15） |
| 日期處理（CAPX-14）／預設不啟動安裝版瀏覽器（CAPX-15） | `git grep -nE "Date\.UTC\|setUTCFullYear\|getUTC(FullYear\|Month\|Date\|Day)\(\|setUTC(Month\|Date)\(" -- src toolg g.mjs`、`git grep -nE "from 'dayjs\|require\('dayjs" -- src test toolg g.mjs package.json`、`git grep -nF '\d{4}-\d{2}' -- src`；測試 `unit-provenance`、`unit-ai-adapter-ext`、`unit-flow-capture` | 第一條只命中 `poolQuota.mjs` 之說明註解；第二、三條 0 命中；`unit-flow-capture` 之守門案綠、RC1 未設 `WKC_REAL_CHROME=1` 即略過 |
| 時刻字串須帶時差（CAPX-16） | `git grep -nE "Date\.parse\(" -- src`；測試 `unit-time-params` | 命中只許 JSDoc 範例、讀本套件自寫持久化欄位或內部時鐘者、下游寫入之筆記欄位與外部資料；各時區子行程結果全同 |
| 時刻欄之先後（CORE-20）／收路徑之入口（GEN-30） | `test/tools/timeCompareScan.mjs`（由 `unit-time-order` 執行）；`git grep --untracked -nE "absPathOf\(" -- src` 與 `git grep --untracked -nE "fsGetAbsPath\(" -- src` | 直接比時刻字串者 0 處；路徑站點同 GEN-30 所列 |
| 改動範圍 → 測試檔（受影響測試之挑選） | 排序與時刻比較 → `unit-time-order`、`unit-capture-order`；路徑（`dirs`、`runtime`、`assemblyKit`、各入口）→ `unit-capture-cwd`、`unit-core`、`unit-assembly`；日期或時區（`provenance`、`poolQuota`）→ `unit-provenance`、`unit-ai-adapter-ext`；時刻參數（`rejects`、`holds`、`stockLedger`、`frontierPolicy`、`sourcePolicy`、`values`）→ `unit-time-params`、`unit-rejects`、`unit-holds`、`unit-stock-ledger`、`unit-cs10fix`、`unit-cs12fix`、`unit-capture-policies`、`unit-capture-standards`；截斷後入庫（`cutAtChar` 之各站點）→ `unit-core-text`、`unit-cut-at-char`、`unit-capture-stages`；選項之讀取（`captureOptions`、`paramObj` 與各入口）→ `unit-capture-strict-range`、`unit-capture-param-objects`、`unit-settings`；設定之讀取（`settingsUse`、各子階段與環）→ `unit-capture-settings-use`、`unit-capture-stages`；存量處置、原文回溯、死件回收之寫入次序（`stockRun`、`sameContent`、`cs10Fix`、`cs12Fix`、`refetchSources`、`reviveDocs`）→ `unit-capture-interrupt`、`unit-core-recovery` 與 `node test/tools/stockFaultScenes.mjs --all`；同一內容之判定（`contentIndex`、`ingestGate`、`docStandards`、`blankChars`）→ `unit-capture-same-content`、`unit-capture-policies`、`unit-cs10fix`；來源、線索、連結之身分與計數（`records`、`frontierPolicy`、`articleParse`、`collectHelpers`、`rejects`）→ `unit-capture-identity`、`unit-core-text`；執行摘要、開工標記、日誌與瀏覽器子行程之檔名（`runSummary`、`assemblyKit`、`browserFetcher`）→ `unit-capture-run-files`、`unit-assembly-kit`；錯誤文字、外來數值、提示詞之等待 → `unit-capture-foreign-values`；排序 → `unit-capture-order`；瀏覽器階梯、子行程、`test/tools/captureTestKit`、`headlessShellPreload` → `unit-flow-capture`、`unit-capture-launch-wiring`、`unit-capture-browser`；依賴升版或共用件 → 全套 | 本套件無瀏覽器 e2e 標準圖 |
| 按需引入 | `git grep -nE "from 'lodash-es'" -- src toolg g.mjs`、`git grep -nE "from 'wsemi'" -- src toolg g.mjs`、`git grep -nE "from 'node:" -- src toolg g.mjs`（各自分別跑） | 皆無命中（lodash-es 只許 `lodash-es/<函數>.js`、wsemi 只許 `wsemi/src/<函數>.mjs`、內建模組無前綴） |

## 測試清單（`test/`；檔名前綴＝層級：`unit-` 單元、`api-` 需外部資源）

- 核心：`unit-core`、`unit-core-text`、`unit-cut-at-char`（截斷後入庫之文字，CORE-12）、`unit-capture-foreign-values`（所拋之值、外來之數值與文字、使用端函數之等待，CORE-12、14、15、GEN-27）、`unit-core-locale`、`unit-core-shared`、`unit-core-layers`、`unit-assembly`、`unit-assembly-kit`、`unit-provenance`、`unit-time-params`、`unit-holds`、`unit-stock-ledger`、`unit-jsonl`、`unit-settings`、`unit-entry`、`unit-package`、`unit-domain-terms`、`unit-log-contract`
- AI 調度：`unit-ai-adapter`、`unit-ai-adapter-ext`、`unit-ai-adapter-workflow`、`unit-ai-adapter-cooling`（與遞補層之冷卻／連敗／預算對接，AI-03～05、13、14）、`unit-ai-reserved-call`（扣保留之 AI 呼叫之包裝，AI-12）、`unit-ai-json-reply`
- 抓取：`unit-capture-stages`、`unit-capture-object`、`unit-capture-policies`、`unit-capture-standards`、`unit-capture-fetch-checks`、`unit-capture-browser`、`unit-capture-launch-wiring`（瀏覽器啟動點接線，CAPX-13）、`unit-capture-areas`、`unit-capture-netguard`、`unit-capture-refetch`、`unit-capture-strict-range`（範圍類選項，GEN-26）、`unit-capture-param-objects`（參數物件之判定，GEN-29）、`unit-capture-settings-use`（設定於開工時先驗，GEN-26）、`unit-capture-interrupt`（中斷後再執行，STD-22）、`unit-capture-order`（排序，CORE-16）、`unit-time-order`（時刻欄之先後，CORE-20）、`unit-capture-cwd`（路徑於當下定案，GEN-30）、`unit-shared-funcs`（改用共用函數之各站）、`unit-capture-openalex`、`unit-capture-reserve`、`unit-capture-reserve-gate`、`unit-capture-reserve-guard`、`unit-capture-fix`、`unit-capture-ops`、`unit-cs10fix`、`unit-cs12fix`、`unit-fetchers`、`unit-siteAdapters`、`unit-rejects`、`unit-flow-capture`、`unit-flow-areas`
- 評分：`unit-bench`、`unit-bench-kit`、`unit-bench-roles`、`unit-prompt-fp`
- 需外部資源（未設旗標即略過）：`api-capture-live`（實網）、`api-area-ai`（真 AI）
