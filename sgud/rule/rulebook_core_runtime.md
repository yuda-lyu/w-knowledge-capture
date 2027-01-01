# 規則帳本:執行期:預算、鎖、分帳與寫檔範圍

本檔由 `rulebook_core.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

以下各條原在 〈§2 core〉 之下.

- **CORE-01 時間預算只有一個擁有者**:各段取剩餘時間、截止、中止判定只經 `budgetOf(ctx)`(w-data-pipeline `src/budget/budget.mjs`,唯一實作;本套件經 `src/core/runnerPackage.mjs` 取同一深層路徑,由主入口原名轉出,下游套件取得同一實體);不得直接讀 `ctx.remainingMs`／`ctx.expired`。
  - 為何:曾 8 處 3 種寫法,席位預算在開工時取一次而截止切不到。
  - 盤點:`git grep -nE "ctx\.(remainingMs|expired|deadlineAt)" -- src` 之非註解命中應為空;`git grep -n "budgetOf(ctx)" -- src` 列消費站。
  - 站點:`src/stages/{listFetchStage,expandStage,docMaintainStage,detailFetchStage,areaStage}.mjs` 皆取 `budgetOf(ctx)` — 已套;`src/fetchers/browserFetcher.mjs createBrowserRound` 只收注入之 `opt.remainingMs`(由 `detailFetchStage` 傳 `budget.remainingMs`),不自讀 ctx — 已套。
  - 使用端須知(濃縮):本套件無「可延後之選配段」;`reserveOf`／`reserveMsOf` 經 `runnerPackage` 轉出供下游之選配段使用(開工門檻與 AI 預算須扣掉保留,歸下游規則)。
  - 測試:行為之測試隨件在 w-data-pipeline 套件內;本套件 `test/unit-core-shared.test.mjs`(主入口轉出之 `reserveOf`／`reserveMsOf` 與經匯入點取用者為同一實體)、`test/unit-package.test.mjs` ①(匯入點之名與來源模組為同一實體)。

- **CORE-02 執行期生效值單一來源**:排程上限、整輪預算、鎖陳舊期限、本輪宣告之上限 `limitMin`、鎖檔／金鑰檔／AI 工作區路徑一律由 `src/core/runtime.mjs resolveRuntime` 算一次(各總組裝同用:本套件 `createKnowledgeCapture` 與下游三套件之總組裝皆取同一件),餵管線(`deadlineMs`／鎖／開工標記)、外部監控(判界)與 `info()`;鎖陳舊期限 ≥ 排程上限＋5 分,或預算＋安全邊際＋5 分(取大);截止公式(`deadlineMsOf`、安全邊際)取 w-data-pipeline `src/budget/deadline.mjs`。開工標記(`<stamp>-run.start.json`,`src/core/ops/runSummary.mjs writeRunStart`,由 `src/core/assemblyKit.mjs createRoundRunner` 於開工即寫)之 `limitMin` 只有一種語意＝排程上限,只明給時間預算者由預算推回(`limitMinOfDeadline`:預算＋安全邊際,無條件進位至分),皆無為 null;外部監控之判界取同一值。**數值鍵**(`scheduleLimitMin`、`deadlineMs`、`lockStaleMs`)之有效性只由同檔 `positiveNumber` 判(取 wsemi `isenum` 之 `positive`,不自寫轉換):有限且大於 0,字串只收十進位寫法(去頭尾空白、可帶小數點與科學記號;十六、八、二進位寫法無效);給了而無效者視同未給並指名警告。盤點:`git grep -n "positiveNumber(" -- src` → 只 `src/core/runtime.mjs`(定義、`resolveRuntime` 內一處、範例一則);測試 `test/unit-core.test.mjs`〈runtime〉。
  - 為何:這些值若散在各處推導,管線與外部監控會各算各的(如管線以 480 分跑、監控卻以 60 分判界);各總組裝之一輪執行各自在只給預算時寫 null,亦曾使判界分歧,故統一為 `runtime.limitMin`。
  - 盤點:`git grep -nE "resolveRuntime\(|deadlineMsOf\(" -- src` 之非註解命中 → `src/core/runtime.mjs`(定義與 `deadlineMsOf` 之唯一呼叫)、`src/createKnowledgeCapture.mjs`(組裝)。
  - 測試:`test/unit-core.test.mjs`〈runtime(執行期生效值之單一來源)〉(含 `limitMin`、`limitMinOfDeadline`)、`test/unit-assembly-kit.test.mjs`(開工標記之 `limitMin`:只給時間預算者由預算推回、皆未給為 null;`runtimeCfgOf`)。

- **CORE-03 執行鎖只取自單一實作**:執行鎖取自 w-data-pipeline `src/lock/executionLock.mjs`(`acquireLock`／`inspectLock`),經 `src/core/runnerPackage.mjs` 取用並由主入口原名轉出——鎖之行程內登記表為模組級單例,同一行程混用兩份實作會互判殘留而接管,故本套件與下游不另帶副本。本套件取用所依之語意:`'wx'` 原子建立;鎖檔記 pid、nonce、持鎖者宣告之 `staleMs`(判定以此為準);同一行程兩呼叫者互斥;只釋放自己的鎖;陳舊可接管。取用點 `src/core/assemblyKit.mjs createRoundRunner`:`acquireLock(lockFile, { staleMs: lockStaleMs })`(`staleMs` 見 CORE-02),取不到鎖即略過本輪(`report.lockSkipped`,不掃描、不寫摘要、不觸發收尾鉤子)。因系統錯誤而取不到者(鎖檔讀不到、建不起來、殘留者刪不掉;上游短暫重試後不接管,`report.lockCode` 為系統錯誤碼)同樣不寫摘要——寫了會被當成一輪早夭之執行——故摘要不設 `lockCode`,只由日誌之 ERROR 行呈現,字樣列於 `CORE_LOG_MUST_SEE`(行內另含已知常態之「略過本輪」,以須見優先)。取鎖本身拋錯者(鎖檔建不起來且確定不存在,或刪除殘留者得占用與權限以外之錯誤)不是略過:管道以中止收場,`lockSkipped` 為 `false`,摘要照寫(`ok: false`、`stages: []`)。逾時而仍在執行之階段,鎖由上游保留至其落定,本輪開啟之集合亦延至落定後、釋放鎖之前才關閉(`assemblyKit.mjs` 之 `createStoreCloser`;提前關閉會使仍在執行之階段寫入失敗);永不落定者鎖與集合一併留至行程結束,不另使行程卡住。子階段於中止後不再開工(`captureObject.mjs runSubStages`)。階段名記於執行摘要之 `unsettled`(無則 `[]`),「仍有逾時而未落定之階段」同列須見。摘要之 `stages[].reason` 之值由上游定(`timeout`／`aborted`／錯誤自帶字串 `code` 之小寫／`error`),本套件不改寫。已知限制見該檔檔頭【已知限制】(pid 重用、同毫秒雙判、休眠喚醒牆鐘前跳)。
  - 盤點:`git grep -nE "'wx'" -- src` → 只 `src/core/ops/runSummary.mjs` 一處(開工標記之排他建立,CORE-17;不是鎖——本套件不自寫鎖);`git grep -n "w-data-pipeline/src/lock" -- src` → 只 `src/core/runnerPackage.mjs`;`git grep -n "acquireLock(" -- src` 之非註解命中 → 只 `src/core/assemblyKit.mjs`。
  - 測試:`test/unit-assembly-kit.test.mjs`(鎖被占 → `lockSkipped`、釋放後下一輪照常、執行結束已釋放鎖;五項須見字樣〔讀不到、建不起、殘留者刪不掉、釋放失敗、逾時未落定〕各以上游實際產出之日誌行驗證;取鎖本身拋錯者仍寫摘要;逾時階段之 `unsettled` 與 `reason` 見於 `run.json`)、`test/unit-core.test.mjs`〈ops/runSummary〉(`unsettled` 之有無)、`test/unit-assembly.test.mjs`、`test/unit-package.test.mjs` ①(匯入點之名與來源模組為同一實體)。

- **CORE-04 掛載 fail-loud**:`applyTaps`(`src/core/kernel.mjs`)認名掛載;錨點不存在(訊息附鏈名與可用錨點)、掛載鍵不認得、`before`／`after`／`add` 給了非陣列、`replace`／`before`／`after` 含非 `defineMw` 產物、對非 first 錨點 add、鏈內 mw 名重複、`defineMw` 之 `enforce` 不合法 — 一律定義期拋錯(`MwContractError`),不默默失效。
  - 盤點:`git grep -n "applyTaps(" -- src`(定義在 `src/core/kernel.mjs`;每個有動作鏈之子階段恰一處)。
  - 站點:`src/stages/{seedSyncStage,listFetchStage,expandStage,detailFetchStage,docMaintainStage}.mjs` — 已套;`hygieneStage`、`areaStage` 無動作鏈,不適用。
  - 測試:`test/unit-core.test.mjs`〈kernel〉〈kernel 輸入檢查〉(tap 錨點不存在／未知鍵／對非 first 錨點 add、非陣列、名稱重複)、`test/unit-capture-object.test.mjs`。

- **CORE-05 例外仍落帳、但與對象之失敗分帳(隊頭防阻塞)**:逐項／逐來源／逐線索動作鏈拋錯(程式／環境問題)時仍落帳(排隊尾或退避、每次 WARN「第 N 次」),但記於**鏈異常欄**,**不入對象之失敗次數、不轉終態**;鏈異常不算進度。
  - 為何:原載「仍記 tries、達上限之終態判準與正常路徑同一份」,使異常 k 次之件其後只剩 (`maxTries`−k) 次真抓取、來源連續異常即被停用、線索異常即永久 failed。
  - 盤點:`git grep -n "runChainOverMsgs(" -- src` 列全部鏈(定義在 `src/core/kernel.mjs`);`git grep -n "onFail" -- src` 列有落帳者;`git grep -nE "fetchChainFails|chainFails" -- src` 列分帳欄。
  - 站點:`src/stages/detailFetchStage.mjs`(`onFail` → `fetchChainFails`;排序 `byRetryTierFifo('fetchTries', { plus: 'fetchChainFails' })`,`src/core/stores/docPolicy.mjs`)、`src/stages/listFetchStage.mjs`(`onFail` → `recordSourceChainFail`〔`src/stores/sourcePolicy.mjs`〕:`chainFails`、`lastFetchAt`,不加 `failCount`)、`src/stages/expandStage.mjs`(`onFail` → `deferClue` kind `chain`〔`src/core/stores/frontierPolicy.mjs`〕:`chainFails`、`retryAt` 退避,不加 tries)— 已套;`src/stages/seedSyncStage.mjs`、`src/stages/docMaintainStage.mjs`(單一 maintenance 訊息,失敗即子階段失敗進 report)— 刻意不套。下游批次處理(AI 逐項)之同規則歸下游套件。
  - 測試:`test/unit-capture-stages.test.mjs`(補全文／輪抓／擴充之鏈異常;`detailFetch` 之 `onFail`)、`test/unit-capture-object.test.mjs`、`test/unit-rejects.test.mjs`(剔除清單帶 `chainFails` 欄)。

- **CORE-07 身分雜湊單一來源**:`src/core/util/text.mjs sha1`(委派 wsemi `str2sha`,與 w-data-pipeline 之 `keyOf` 同一來源;不可換演算法——記錄 id 皆由之衍生並持久化為去重憑證;空輸入回 `''`);來源 `src/core/util/records.mjs sourceId(kind, url)`(無網址之來源以 `name:<名稱>` 代網址:正規化會略去名稱之 `#`、`?` 以後與結尾斜線,不同名稱得同一 id,故正規化後不能逐字還原者改以 `name=<名稱>` 原樣參與;能還原者〔含中文名稱〕之 id 不變);文件 id 由去重層 identity(`keyOf:'raw'`＝sha1(canonicalUrl);`src/captureRuntime.mjs captureIdentityOf`,預設 `DEFAULT_DEDUP`)決定,各入庫路徑不自算;線索 `src/core/stores/frontierPolicy.mjs clueKey`(`normalizeClue`,與分群鍵脫鉤);slug 尾碼 `src/core/util/text.mjs slugify`(`SLUG_SUFFIX_CHARS`);原文另存之內容雜湊 `contentSha1`(node crypto;空輸入亦雜湊——與 `sha1` 只差空輸入,語意不同故不併;`docTexts` 經之)。下游之身分雜湊(筆記、邊、核心等)取同一 `sha1`,各自規則歸下游。
  - 盤點:定義只應一處:`git grep -nE "function sha1|const sha1\b|sha1 = " -- src` → 只 `src/core/util/text.mjs`;呼叫點:`git grep -n "sha1(" -- src`。
  - 站點:`src/core/util/records.mjs`、`src/core/stores/frontierPolicy.mjs`、`src/stages/areaStage.mjs`、`src/stores/{contentGate,contentIndex}.mjs`、`src/bench/benchKit.mjs`(提示詞指紋)— 已套;`src/core/stores/docTexts.mjs` 以 `contentSha1 as sha1` 取用 — 已套。
  - 測試:`test/unit-core-text.test.mjs`(`sha1`、`clueKey`)、`test/unit-core.test.mjs`(`contentSha1`;records)、`test/unit-core-shared.test.mjs`(`slugify` 尾碼)、`test/unit-capture-fix.test.mjs`(以 node crypto 獨立算之值釘住 docTexts 之雜湊)。

- **CORE-08 記錄永不刪除、無時間型過期**:終態文件只清素材欄位(`src/core/stores/docPolicy.mjs slimTerminalDocs`;給了 `archive` 者先另存原文〔docTexts〕、回讀一致才清);丟棄只在 AI 判非知識(skip,下游處理)或試滿(dead,`capture.articles.maxTries`);無逾期;記錄是去重憑證(刪了同一網址會被重新收錄)。本套件之文件記錄無刪除點;下游之明示知識刪除屬其自身規則。
  - 盤點:`git grep -nE "\.del\(|status: 'expired'|expiredAt|staleDocDays" -- src` → 應為空(時間預算之 `expired()` 不在此列)。
  - 測試:`test/unit-capture-policies.test.mjs`(`slimTerminalDocs`)、`test/unit-capture-stages.test.mjs`(docMaintain)、`test/unit-capture-fix.test.mjs`。

- **CORE-10 直接寫檔只限投影、狀態檔與帳**:`fs.writeFileSync`／`renameSync`／`copyFileSync`／`appendFileSync` 只允許出現在:原子寫工具 `src/core/util/fileIo.mjs writeFileAtomic`(委派 wsemi `fsWriteTextAtomic`:先寫同目錄暫存檔再 rename,rename 被占用時短重試;仍失敗者拋錯,不退回直接覆寫——寧可本次不寫;評比表 `src/bench/report.mjs` 用之)、日誌(取自 w-data-pipeline `createLogger`,本套件不直接寫日誌檔)、`src/core/ops/runSummary.mjs`(執行摘要 `<stamp>-run.json`、開工標記 `<stamp>-run.start.json`,落 log 根目錄下按日分夾;失敗只回 null、不拋——摘要是附加產物,不承擔本輪成敗)、`src/stages/areaStage.mjs`(領域投影 `areas.md`,可由 areas 集合重建)、`src/core/util/jsonl.mjs`(帳之 append 共用件 `appendJsonlRow(s)`,委派 wsemi `fsAppendLine`:建目錄、檔尾非換行先補一個換行,失敗即拋;`src/core/stores/stockLedger.mjs` 之存量處置帳與回退列、`src/ops/refetchSources.mjs` 之原文回溯帳、`src/bench/benchKit.mjs` 之進度檔皆經之)、瀏覽器子行程之參數檔與輸出(`src/fetchers/browserFetcher.mjs`、`src/fetchers/fetch_web_cli.mjs`)、評分之產物(`src/bench/benchRoles.mjs` 子集檔、`src/bench/report.mjs` 之報表檔);真理檔(狀態)須原子寫,投影可重建。
  - 盤點:`git grep -nE "fs\.(writeFileSync|renameSync|copyFileSync|appendFileSync)\(|writeFile\(" -- src` 之非註解命中只應落在上列(JSDoc 範例內之寫檔不計);wsemi 之寫檔函數 `git grep -nE "from 'wsemi/src/fs(Write|Copy|Delete|Rename)[A-Za-z]*\.mjs'" -- src` → 只 `src/core/util/fileIo.mjs`(`fsWriteTextAtomic`);`git grep --untracked -n "fsAppendLine" -- src` → 只 `src/core/util/jsonl.mjs`。
  - 站點:上列各檔皆為合規落點 — 已套。
  - 測試:`test/unit-core-shared.test.mjs`(`writeFileAtomic`、`readJson`)、`test/unit-core.test.mjs`〈ops/runSummary〉、`test/unit-jsonl.test.mjs`、`test/unit-stock-ledger.test.mjs`。
