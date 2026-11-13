# Design

## Context

參見 proposal.md 的 Why。專案目前只有 OpenSpec 與技能設定，沒有應用程式、測試或既有資料庫，故此設計為從零建置，不需相容既有 API。使用者指定 React 前端、Express 後端與 PostgreSQL；前端採 TypeScript、TailwindCSS、Socket.io-client，後端亦採 TypeScript。

探索已確認整組得標、逐級降低正確題數門檻、下一題組重設門檻、老師可覆核，以及錯誤格教師補正。其餘採探索中的預設：英文忽略大小寫、5 秒冷卻、最終得標組冷卻、完成版副本及單一 Express 實例。

已檢視使用者提供的「guided notes_題組_範例.xlsx」與「guided notes_單題_範例.xlsx」：前者為 2、2、1、1 小題的四回合，後者為六個單題；都沒有答案鍵。表格題組的小題標記在 G 欄，答案位置為相鄰 H 欄；單題使用 G:H 合併區。實作時將這兩種結構製成不含私人內容的測試樣本，不依賴使用者 Downloads 的絕對路徑。

## Goals / Non-Goals

**Goals:**
- 以單一活動內可重現的順序處理競速命令，已成功提交不因 UI 或網路狀態而遺失。
- 將題目結構、原始提交、正誤覆核、得標與回填分層，保留事後檢查依據。
- 透過角色專屬資料契約隔離答案，讓匯入、審核與匯出使用相同的穩定小題識別碼。
- 交付可在本機與單機伺服器部署的完整垂直流程，包含 Google Sheets 實際授權整合。

**Non-Goals:**
- 不提供分散式多實例競速、AI／模糊語意判分、離線排程提交或共同編輯草稿。
- 不建立學校 SSO、課程管理、積分排行榜或原稿多人共同編輯。
- 初版不回溯修改 FINALIZED 回合，避免已開始下一題後重算冷卻造成不公平。

## Decisions

### 1. 專案邊界與通訊

規劃 apps/web（React）、apps/server（Express）、packages/contracts（輸入驗證與角色 DTO）、db/migrations 及 tests/fixtures。後端分為匯入、教室、提交、審核、呈現、匯出模組，使用 PostgreSQL 交易及明確 SQL 約束，避免業務正確性依賴前端狀態。

REST 為所有寫入的唯一通道，Socket.io 僅通知狀態變更與重連同步；相比同時允許 HTTP 與 Socket 提交，單一路徑較容易驗證排序與冪等。每次命令攜帶 requestId；主持命令另含 expectedVersion。學生提交包含 roundId 與按 questionId 對應的答案，不因他組提交導致活動版本改變而拒收。

```text
Teacher / Student / Projector
             |
     REST commands + Socket events
             |
     Express authorization + DTO
             |
     Per-session ordered commands
             |
      PostgreSQL transaction
             |
    Outbox --> Role-specific events
```

### 2. 主持、加入與部署預設

無校務帳號需求，初版以伺服器產生的不可猜測主持憑證建立主持工作階段；主持復原憑證只顯示給建立者。學生使用教師分發的組別加入碼及名稱換取成員工作階段，投影使用獨立唯讀憑證，均可撤銷。憑證伺服器端保存雜湊，瀏覽器使用安全 HttpOnly cookie，公開加入碼不具主持權限。老師可在準備階段建立組別，開始後不允許學生自行換組。

初版同源部署，以 HTTPS、來源檢查及 CSRF 保護所有 cookie 授權寫入；Socket handshake 與訂閱同樣驗證角色／活動。建立活動與加入入口限流，隨機碼設到期／撤銷；上線不得把主機權杖、Google token 放入 URL、事件或日誌。此方案比建置完整帳號管理更符合一次課堂活動，但失去主持憑證無法透過電子郵件找回，操作文件須說明保管。

### 3. 匯入中介模型與映射

各來源 adapter 產出 DocumentSnapshot、Question、QuestionGroup、SourceLocator，再走同一預覽確認。Question_ID 為活動內穩定 ID；displayNumber、groupLabel、subLabel 只負責呈現。單題視為 N=1 的題組。

- TXT 掃描連續至少三個底線，保留原文字符區間；Markdown 採語法樹與原始位置，排除程式碼、分隔線與跳脫內容。
- XLSX 保留工作表、合併資訊、樣式與目標位置；Google Sheets 保留試算表與 sheetId、範圍、值及必要格式的快照。老師選擇要使用的工作表／範圍。
- 有「題號／題目／作答」表頭時依欄位解析；合併題號下的多題建立題組。「（1）」等標記是定位提示，不能用整張表的空白儲存格推定填空。表格文字儲存格內亦掃描連續三個以上底線，依所選工作表、列、欄順序編號並保留格內區間；與結構化答案位置去重，衝突交由預覽確認。
- 預覽可調整題組、排除誤判及確認答案位置；重複、覆蓋或模糊映射阻止啟用。未涵蓋的表格版型提供手動定位，不宣稱任意 XLSX 都能全自動辨識。
- 所有來源保留未改寫快照，開課時凍結題目、答案鍵與映射。答案不嵌入學生可讀的原稿 DTO。

採中介模型而非每種格式各自實作搶答，讓回填與審核只依賴穩定 ID。上傳預設限制 10 MiB、解壓後 50 MiB、每活動 200 小題；拒絕巨型壓縮檔及無法保留必要結構的檔案，UI 顯示具體限制。

### 4. 資料模型與約束

| 實體 | 關鍵資料與關係 |
|---|---|
| sessions、credentials | 活動生命週期、設定、版本；主持／組別／投影權限與撤銷狀態 |
| teams、members | 活動所屬組別、成員、顯示名稱與固定組別關係 |
| documents、questions、question_groups | 原稿快照、hash、來源定位；題組順序與小題順序 |
| answer_keys | 主要答案、可接受寫法、大小寫模式；未設定時為空值 |
| rounds | 題組的某次嘗試、狀態、openAt、closeAt、cooldownTeamId、eligibleAt、版本與有效性 |
| submissions | roundId、teamId、memberId、requestId、receivedAt、receiptSequence、rank、disqualified |
| submission_answers | questionId、rawAnswer、normalizedAnswer、autoVerdict、finalVerdict、reviewSource |
| adjudication_events | 覆核前後值、老師身分、原因、時間，不覆寫歷史 |
| round_results、final_answers | 得標組、最終門檻、結果版本；每格答案、來源、學生提交參照或教師補答 |
| command_receipts、outbox、export_jobs | 冪等結果、交易內事件、匯出版本與外部輸出識別 |

UNIQUE(round_id, team_id) 保證每組一次；UNIQUE(submission_id, question_id) 保證每格一次。完整題組與題號集合於交易內驗證。活動關聯使用外鍵或複合外鍵阻止跨活動關聯。同活動至多一個 OPEN／REVIEWING／INTERRUPTED 回合，以約束加鎖保證。round_results 每回合唯一，只有正確題數至少一題且未取消資格的成功提交可成為得標來源。

Is_Selected 由已定案 winner_submission_id 推導，不分散更新每格布林值。FINALIZED 結果與每格 final_answers 同一交易保存，因此不會只產生得標、漏掉補正。

### 5. 收件順序、交易及重試

初版僅一個 Express 實例承接活動命令，啟動時使用資料庫鎖阻止第二個活動命令處理者誤接流量。完整且大小合規的 HTTP body 抵達入口後，在任何非同步驗證前指派 receivedAt 與 receiptSequence，進入該活動的序列佇列。這個收件點不等於第一個 TCP 位元組到達時間，也不使用資料庫寫入完成時間。

open、submit、close 共用佇列，使用接收時的時間檢查冷卻，非排到執行時的時間。無效請求不占順位，前序無效請求處理完後繼續下個命令。交易鎖住活動／回合、檢查版本與資格、插入完整提交、指派有效 Rank、寫入 outbox，commit 後才回傳成功與廣播。DB 唯一約束為最後防線。收件序號跨重啟從持久化水位恢復；時間以啟動時 UTC 基準配合單調時鐘推進，避免時鐘倒退造成排序顛倒。

同 requestId 重試先查 command_receipts，即使已關題仍回傳原結果；不同內容重用識別碼回衝突。另一名組員的有效提交若組別已鎖定，回傳本組既有提交。DB 失敗不保留虛假的成功順位，未 commit 的請求重送以新收件時間處理。

只有按鈕停用不足以防同組雙送；只靠資料庫競爭取得鎖也可能變成以排程而非收件順序排名，因此採入口佇列加交易約束。

### 6. 判分、遞補與教師補正

輸入驗證與正誤判定分開。所有格子須非空，純標點或純符號預設拒收；當教師答案清單包含該符號時允許。非空錯誤答案照常消耗一次提交額度。正規化僅 trim Unicode 首尾空白，預設只折疊英文字母大小寫，不變更內部空白、標點、全半形、數值精度或同義詞。此確定性策略比模糊比對容易由老師預測與覆核。

有答案鍵產生自動 CORRECT／INCORRECT；無答案鍵為 PENDING。保存 autoVerdict，教師覆核更新 finalVerdict 並追加稽核事件。初版要求全部未取消資格的有效提交完成核對再定案，以簡化「待核對仍可能影響贏家」的判斷與教學操作。

各回合從 N 降至 1 找第一個存在候選的門檻；同門檻依原始 Rank 取最早組。計算上等價於按 finalCorrectCount 降序、Rank 升序，排除零分與取消資格者。老師把某格判錯不刪除該組；明確取消資格才排除，恢復資格後重新計算。預覽候選可隨覆核變動，finalize 前不得產生冷卻。

得標組正確格使用其修剪後原答案，來源 student；錯誤格取主要標準答案或教師手動補答，來源 teacher_correction。無得標組每格使用教師答案或補答，來源 teacher_no_winner。教師新補入的文字不回溯改變學生分數。全格答案就緒才可 finalize；只有這次定案的得標組成為下一回合冷卻來源。

### 7. 回合、冷卻與故障恢復

正常狀態為 PREPARED -> OPEN -> REVIEWING -> FINALIZED。定案後下一題的門檻重新由 N 開始，cooldownTeamId 只來自緊鄰上一個已定案題組，eligibleAt=openAt+設定秒數。伺服器以 receivedAt >= eligibleAt 允許提交，毫秒耗時始終為 receivedAt-openAt。

瀏覽器斷線不停止回合。Socket 事件含角色／組別投影各自的 viewVersion，避免公開全域版本洩漏其他組活動；事件缺口或重連取得同範圍快照。outbox 可能重送，客戶端依事件 ID 與版本去重。收到舊快照／事件不得回退狀態。未送出的草稿不排程自動重送；已送出且結果未知的 requestId 可以查詢或冪等重試。

進程重啟時，持久化 OPEN 轉 INTERRUPTED；原 REVIEWING 保持可續審。老師可將中斷回合關閉進入審核，或作廢並建立同題組的新 attempt。新 attempt 重新開題、排序與計時，冷卻仍由上一個已定案題組決定。此為初版故障處理預設，避免在不同學生恢復時間不一致時自動繼續競速。FINALIZED 不允許重開。

### 8. API、事件與角色畫面

| 操作領域 | REST 契約方向 | 可呼叫角色 |
|---|---|---|
| 建立／加入 | POST /api/sessions、/api/join、/api/projector/join | 建立者／持正確組碼或投影憑證者 |
| 匯入與準備 | POST /api/sessions/:id/imports、PUT /mapping、/groups、/answer-keys、POST /activate | 主持 |
| 回合控制 | POST /api/rounds/:id/open、/close、/finalize、/recover | 主持 |
| 作答 | POST /api/rounds/:id/submissions | 該活動學生 |
| 覆核／補答 | PATCH /api/submissions/:id/verdicts、/qualification；PUT /api/rounds/:id/final-answers | 主持 |
| 同步 | GET /api/sessions/:id/state、GET /api/requests/:requestId | 依身分縮減資料 |
| 輸出 | POST /api/sessions/:id/exports、GET /api/exports/:id | 主持 |

事件分為 round.opened／closed／finalized、team.submitted（僅該組）、projector.progress（無答案）、teacher.review.updated（僅主持）。不先廣播完整提交再靠前端隱藏。OPEN 與 REVIEWING 階段學生／投影不接收答案鍵與他組答案；FINALIZED 僅公布最終答案與來源，不公布各組錯誤原文。

老師端依序為建立活動、匯入預覽、題組與答案設定、組別加入、控制台、審核定案、結果匯出。學生端為加入、等待、編輯、冷卻、送出確認、鎖定、審核中及結果。投影端為待開始、無劇透戰況、審核中與定案結果。所有狀態以文字搭配顏色，手機可操作且鍵盤可送出。

錯誤回應含穩定 code 與可讀訊息：UNAUTHORIZED、FORBIDDEN、ROUND_NOT_OPEN、COOLDOWN_ACTIVE（含 eligibleAt）、INVALID_ANSWERS（含格子）、ALREADY_SUBMITTED（僅本組結果）、VERSION_CONFLICT、REVIEW_INCOMPLETE、FINAL_ANSWER_MISSING。原始文字視為不可信輸入，以字面安全呈現，不注入 HTML。

### 9. 完成版與 CSV

文字來源依原始區間由後往前替換以避免位移，Markdown 先轉義答案再加粗。XLSX／Google Sheets 根據 locator 更新答案儲存格或字串片段，保留其餘內容／格式；答案以文字寫入，不執行學生提供的公式。原工作表含公式的儲存格預設不得作為答案回填位置，須於匯入預覽改選可寫位置。

表格答案以高亮及儲存格 note 標註來源，Markdown／TXT 以明確文字來源標記。Google 授權僅在老師選擇該來源時需要，保存 token 需加密並可撤銷；匯入與建立副本分別取得必要權限。完成版由匯入快照生成，避免外部原稿後續編輯悄悄變更匯出內容。

Google 原檔覆寫為顯式匯出模式，需預覽範圍與再次確認、檢查來源／目標指紋及相關版本。Google 外部共同編輯未必能與檢查組成原子操作，因此有競爭疑慮時提供副本，不宣稱能保證原檔合併；寫後驗證，無法確認成功時標記需核對，不盲目重試覆蓋。副本 export_jobs 使用結果版本與 requestId 去重，保存外部文件 ID；逾時先查找既有工作結果再重試。

主 submissions.csv 每成功提交小題一列，包含規格列出的必要與擴充欄位。Rank 是 round attempt 內有效提交原始順位；Is_Selected 僅當該 submission 為已定案得標者時為 true；取消資格與作廢嘗試仍留存但不選中。Final_Answer／Answer_Source 表示同一 round/question 的實際最終回填，不表示該列學生答對；未定案留空。Review_Source 使用 auto／teacher／pending，Is_Correct 待核對留空。

final-answers.csv 每個已定案小題一列，含來源、得標組及最終答案，解決零提交時主 CSV 無列卻仍有教師答案的情況。Answer_Source 固定為 student／teacher_correction／teacher_no_winner。匯出採 UTF-8、標準 CSV quoting；可能形成公式的文字及原本以前置單引號開頭者加一個單引號，匯出說明規定移除恰一個保護單引號以還原，資料庫不存保護字元。

### 10. 驗收與運作基線

單元測試驗證解析、正規化、每題組門檻重設及補正。PostgreSQL 整合測試驗證同組競爭、命令排序、關題邊界、冪等、原子定案與 outbox。三角色瀏覽器端到端測試涵蓋兩個以上題組、冷卻、人工覆核、重新連線及輸出，並直接檢查學生／投影的 REST 與 Socket payload。

本機測試基線為一間教室 10 組、每組 5 位同時在線、同回合 50 個競爭提交；保證每組至多一筆並驗證順位。健康網路與服務下以成功 commit 至已連線同組／投影更新 p95 不超過 1 秒為驗收目標，測試紀錄硬體與條件；跨網路實際延遲不保證相同。Google 整合以 adapter 測試加獨立測試試算表的授權、匯入、副本及衝突測試驗收，不能只用 mock 宣稱整合完成。

## Risks / Trade-offs

- [人工核對成本] 無答案鍵需逐格核對；採所有有效提交完成核對的保守定案門檻，UI 提供清楚待核對清單及逐格操作。
- [單服務公平性與吞吐] 每活動序列化易於重現順序，但慢操作會延遲同教室命令；競速路徑不得呼叫 Google 或處理大檔，設定 body／答案長度與速率限制。
- [網路差異] 以伺服器收件公平排序不等於消除學生網路延遲；畫面明確顯示此時間基準，不採客戶端自報補償。
- [表格版型差異] 自動解析僅保證所列結構與預覽確認的映射；遇到不明確版型要求老師修正位置，不默默猜測。
- [Google 外部編輯與限流] 快照、副本、明確覆寫、衝突檢查及持久 export job 降低誤寫與重複輸出風險。
- [教師答案矛盾] 老師可以推翻自動判定，最後答案允許教師明確補答；保留稽核來源，不改寫原始學生作答。
- [匯出文字保護] CSV 安全編碼會使原文字面顯示多一個保護前綴；明示可逆規則並保留資料庫原文，避免以「原樣輸出」造成公式執行。

## Migration Plan

1. 建立前後端、資料庫及環境變數範例；鎖定實作時選定的套件版本，新增 Google OAuth callback、加密金鑰及持久檔案儲存設定。
2. 在全新 PostgreSQL 套用 migration，啟動單一命令處理者、快照／outbox 與匯出工作處理，驗證健康檢查。
3. 以測試活動走完兩份版型、三角色、審核降門檻、教師補正及全部匯出流程；完成限流、權限、重啟恢復與 50 連線基線測試。
4. 部署前備份資料庫與原稿儲存，先以測試教室確認 Google 授權與副本輸出，再開放課堂使用。
5. 發生故障時停止新活動／新提交，保留資料與匯出工作狀態，回退應用版本。初版 migration 回退只用於空測試資料庫；已有學生紀錄不得破壞性降版或刪除，應採前向修復並驗證恢復。

## Open Questions

無阻擋規劃的行為問題。正式部署網域、Google OAuth 專案識別與測試帳號為部署輸入，於實作整合階段配置，不改變上述規格。
