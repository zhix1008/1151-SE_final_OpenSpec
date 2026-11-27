# Design

## Context

本系統包含 React／TypeScript／TailwindCSS 教室介面、Express REST API、Socket.io 通知與 PostgreSQL。開發模式下前後端在本機分別執行，Docker 提供 PostgreSQL 及 pgAdmin。

活動以題組為提交、得標與冷卻單位，以小題為核對、答對分與回填單位。

匯入測試採用兩種學習單結構。題組範例有四個回合，各含 2、2、1、1 小題，小題標記在 G 欄，作答位置在相鄰 H 欄。單題範例有六個單題，作答位置使用 G:H 合併區。兩者皆可在沒有答案鍵的情況下匯入。

## Goals / Non-Goals

**Goals:**
- 以單一活動內可重現的順序處理競速命令，已成功提交不因 UI 或網路狀態而遺失。
- 將題目結構、原始提交、正誤覆核、得標與回填分層，保留事後檢查依據。
- 透過角色專屬資料契約隔離答案，讓匯入、審核與匯出使用相同的穩定小題識別碼。
- 交付可在本機與單機伺服器部署的完整垂直流程，包含 Google Sheets 實際授權整合。

**Non-Goals:**
- 不提供分散式多實例競速、AI／模糊語意判分、離線排程提交或共同編輯草稿。
- 不建立學校 SSO、跨活動積分榜或原稿多人共同編輯。
- 初版不回溯修改 FINALIZED 回合，避免已開始下一題後重算冷卻造成不公平。

## Decisions

### 1. 專案邊界與通訊

apps/web 負責三種角色介面，apps/server 處理匯入、主持、提交、覆核與匯出。packages/contracts 提供共用契約，db/migrations 管理資料結構，tests 保存單元、PostgreSQL 整合及瀏覽器驗收案例。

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

教師登入與教室主持分開授權。首次設定建立管理員，管理員可新增老師、修改帳號或重設密碼；老師可用目前密碼修改自己的帳號與密碼。session_hosts 關聯教室與帳號，恢復主持時檢查所有權並發新教室憑證。教室清單支援搜尋、狀態篩選、分頁、清單／網格、查看結算及確認刪除；有效投影碼可點選複製，無有效碼時留白。

組別與投影各自使用六位數字邀請碼，有效期 24 小時，老師可顯示、收起及撤銷。學生用組碼／邀請連結和姓名加入；瀏覽器用角色與學生分頁識別隔離工作階段。HttpOnly cookie、來源與 CSRF 檢查保護授權操作。分組管理可換組、移除成員及停用組別；Excel 名單先預覽再合併同名組，重複匯入保留原分組。

### 3. 匯入中介模型與映射

各來源 adapter 產出 DocumentSnapshot、Question、QuestionGroup、SourceLocator，再走同一預覽確認。Question_ID 為活動內穩定 ID；displayNumber、groupLabel、subLabel 只負責呈現。單題視為 N=1 的題組。

- TXT 掃描連續至少三個底線，保留原文字符區間；Markdown 採語法樹與原始位置，排除程式碼、分隔線與跳脫內容。
- XLSX 保留工作表、合併資訊、樣式與目標位置；Google Sheets 保留試算表與 sheetId、範圍、值及必要格式的快照。老師選擇要使用的工作表／範圍。
- 有「題號／題目／作答」表頭時依欄位解析；合併題號下的多題建立題組。「（1）」等標記是定位提示，不能用整張表的空白儲存格推定填空。表格文字儲存格內亦掃描連續三個以上底線，依所選工作表、列、欄順序編號並保留格內區間；與結構化答案位置去重，衝突交由預覽確認。
- Google 授權返回 Drive 清單，可搜尋、貼連結或 ID，勾選工作表；省略範圍時讀取該表完整資料。題文、主要答案、可接受寫法和回填 locator 依小題 ID 綁定。預覽可增刪填空、改題文／定位；題組內拖曳或按箭頭移動小題，跨題組整組移動。儲存依畫面順序建立組序與組內序號，仍依原 locator 匯出。
- 尚未開放任何回合時，控制台可返回準備，重新編排並確認。首次開題後凍結題目結構。答案鍵只在教師端可見。
- 選用 AI 時後端呼叫 OpenAI Responses API，以結構化輸出檢查小題 ID。每批最多 20 題，只傳題文、識別／題組標記與教師背景。建議先進預覽；教師採用後仍須儲存。已有答案、已編修或刪除的小題受保護，未設金鑰或服務失敗時可手動填寫。

採中介模型而非每種格式各自實作搶答，讓回填與審核只依賴穩定 ID。上傳預設限制 10 MiB、解壓後 50 MiB、每活動 200 小題；拒絕巨型壓縮檔及無法保留必要結構的檔案，UI 顯示具體限制。

### 4. 資料模型與約束

| 實體 | 關鍵資料與關係 |
|---|---|
| sessions、credentials | 活動生命週期、設定、版本；主持／組別／投影權限與撤銷狀態 |
| teams、members | 活動組別、匯入名單、目前歸屬、移除或停用狀態 |
| documents、questions、question_groups | 原稿快照、hash、來源定位；題組順序與小題順序 |
| answer_keys | 主要答案、可接受寫法、大小寫模式；未設定時為空值 |
| rounds | 題組、嘗試、狀態、開關題時間、版本；cooldowns 保存各組開題時計算的毫秒數與截止點 |
| submissions | 原始提交組別、成員、requestId、收件時間與序號、Rank、取消資格及提交時的 member_names |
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

得標組正確格使用修剪後原答案（student），錯誤格優先教師補答、其次主要答案（teacher_correction），缺兩者時阻止定案。無得標組時，同樣優先採補答、其次主要答案（teacher_no_winner），缺答案的格子存空字串（unanswered）。老師亦可整組留白，略過所有教師答案。兩種定案都先檢查待核對格，補答與結果可在同一交易提交。

### 7. 回合、冷卻與故障恢復

正常回合依序為 PREPARED → OPEN → REVIEWING → FINALIZED。classroom/cooldown.ts 以最近最多五個已定案題組計算各組 p＝有效答對小題數／這些題組的小題總數。上一題得標冷卻 T＝基本秒數＋（上限秒數－基本秒數）×p²，上上題得標取 0.6T；同組取較長值，無得標仍占一個位置。基本／上限預設 5／8 秒，皆限 5～10 秒且上限不能低於基本值。開題時四捨五入至毫秒並保存各組 eligibleAt，receivedAt 達到截止點即可送出，耗時從開題起算。

瀏覽器斷線不停止回合。Socket 事件含角色／組別投影各自的 viewVersion，避免公開全域版本洩漏其他組活動；事件缺口或重連取得同範圍快照。outbox 可能重送，客戶端依事件 ID 與版本去重。收到舊快照／事件不得回退狀態。未送出的草稿不排程自動重送；已送出且結果未知的 requestId 可以查詢或冪等重試。

伺服器重啟時，OPEN 回合轉為 INTERRUPTED，REVIEWING 回合可繼續審核。老師可關閉中斷回合並審核現有作答，也可作廢後重開同一題組。重開時重新計時與排序，依最近兩個已定案題組的得標組別和最近最多五個已定案題組的答對率，從新的開題時間計算冷卻截止點。作廢回合不納入計算。FINALIZED 回合不能重開。

### 8. API、事件與角色畫面

| 操作領域 | REST 契約方向 | 可呼叫角色 |
|---|---|---|
| 建立／加入 | POST /api/sessions、/api/teacher/rooms/:id/resume、/api/join | 已登入老師／持有效組碼或投影碼者 |
| 匯入與準備 | 教室下的 imports、mapping、answer-keys、ai-answers、activate、return-to-preparation；Google 匯入及名單管理路由 | 主持 |
| 回合控制 | POST /api/sessions/:id/commands，action 為 open、close、finalize 或 recover | 主持 |
| 作答 | 同一 commands 端點，action 為 submit | 該活動學生 |
| 覆核／補答 | 同一 commands 端點，action 為 verdict、qualification 或 supplement | 主持 |
| 同步 | GET /api/sessions/:id/state、GET /api/requests/:requestId | 依身分縮減資料 |
| 輸出 | POST /api/sessions/:id/exports、GET /api/exports/:id | 主持 |

交易提交後 outbox 對相應角色／組別傳送 state.changed（eventId、viewVersion）。客戶端依權限取回快照。學生與投影開題後取得本題組題文；公開戰況只包含已送組別與耗時。答案鍵及未定案的他組答案只提供給教師。

備課分「匯入學習單」與「分組與名單」。老師與學生控制台分「題目」「組別排名」「題目答案」。排行榜從 FINALIZED 判定彙總，每答對一格加 1 分，在當回合答對最多且至少一題的合格組內按 Rank 給前二名 +2／+1。總積分同分並列；學生另見本組最近得分拆解。答案分題組呈現，最近定案者在前。兩分頁以深淺藍色、文字與邊框區分層級及來源。

投影將狀態、題組及小題進度放在上方，中間放大題文，下方顯示各組提交與耗時。活動完成時三端按第三、第二、第一名依序揭曉，並列者一起公布；可跳過、重播，減少動態模式直接顯示結算。

錯誤以穩定 code 與可讀訊息回應，包含 ROUND_NOT_OPEN、COOLDOWN_ACTIVE、INVALID_ANSWERS、VERSION_CONFLICT、REVIEW_INCOMPLETE、FINAL_ANSWER_MISSING、BLANK_NOT_ALLOWED。同組已送出時可回傳既有提交；網頁以字面文字呈現原始輸入。

### 9. 完成版與 CSV

文字來源依原始區間由後往前替換以避免位移，Markdown 先轉義答案再加粗。XLSX／Google Sheets 根據 locator 更新答案儲存格或字串片段，保留其餘內容／格式；答案以文字寫入，不執行學生提供的公式。原工作表含公式的儲存格預設不得作為答案回填位置，須於匯入預覽改選可寫位置。

表格答案以高亮及儲存格 note 標註來源，另依題目定位回填教師編修的題文。無獨立題目欄的文字填空只替換答案區間。Markdown／TXT 保留文字來源標記，留白以底線與未補答註記呈現。Google 權杖由後端加密保存；讀取、瀏覽 Drive 與寫入副本依操作取得授權。

Google 原檔覆寫為顯式匯出模式，需預覽範圍與再次確認、檢查來源／目標指紋及相關版本。Google 外部共同編輯未必能與檢查組成原子操作，因此有競爭疑慮時提供副本，不宣稱能保證原檔合併；寫後驗證，無法確認成功時標記需核對，不盲目重試覆蓋。副本 export_jobs 使用結果版本與 requestId 去重，保存外部文件 ID；逾時先查找既有工作結果再重試。

主 submissions.csv 每成功提交小題一列，包含規格列出的必要與擴充欄位。Rank 是 round attempt 內有效提交原始順位；Is_Selected 僅當該 submission 為已定案得標者時為 true；取消資格與作廢嘗試仍留存但不選中。Final_Answer／Answer_Source 表示同一 round/question 的實際最終回填，不表示該列學生答對；未定案留空。Review_Source 使用 auto／teacher／pending，Is_Correct 待核對留空。

作答表在 Team_ID 後依序放 Question_Number、Team_Name、Team_Members；最終答案表在 Winning_Team_ID 後放 Question_Number、Winning_Team_Name、Winning_Team_Members。題號由題組與小題 ordinal 產生，例「題組 2 · 小題 1」。提交時保存有效成員姓名快照，匯出以頓號連接；舊提交缺快照時由匯出當下名單補足。無得標組仍保留題號、空組別欄與實際答案來源。四種來源為 student、teacher_correction、teacher_no_winner、unanswered。兩份表皆使用 UTF-8 BOM、CSV 引號與可逆的公式前綴保護。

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

1. 在專案根目錄設定本機環境，啟動 PostgreSQL、執行 npm run db:migrate，再啟動前後端。008～012 涵蓋老師帳號、教室管理、題文與名單；013 支援未補答，014 保存各組冷卻，015 增加提交時組員快照。
2. 在全新 PostgreSQL 套用 migration，啟動單一命令處理者、快照／outbox 與匯出工作處理，驗證健康檢查。
3. 以測試活動走完兩份版型、三角色、審核降門檻、教師補正及全部匯出流程；完成限流、權限、重啟恢復與 50 連線基線測試。
4. 部署前備份資料庫與原稿儲存，先以測試教室確認 Google 授權與副本輸出，再開放課堂使用。
5. 發生故障時停止新活動／新提交，保留資料與匯出工作狀態，回退應用版本。初版 migration 回退只用於空測試資料庫；已有學生紀錄不得破壞性降版或刪除，應採前向修復並驗證恢復。

## Open Questions

部署網域、Google OAuth 用戶端及授權回呼網址由各部署環境設定。
