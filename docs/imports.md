# 匯入與準備 API

老師可使用準備畫面或以下 API。先依 identity.md 建立主持工作階段，所有授權寫入攜帶 Origin 與 X-CSRF-Token。

小題顯示標號依題組內順序自動為 1、2、3…；題組變更、合併或刪題後重新計算。準備頁的「第 N 筆題目」是整份編輯清單的位置，「小題標號」則是題組內的唯讀編號。題組在儲存後也按保留順序從 1 編排。穩定的題目 ID 與回填 locator 不因重新編號改變。

POST `/api/sessions/:sessionId/return-to-preparation` 傳 `{expectedVersion}` 可將 ACTIVE 活動退回 PREPARED，只允許老師且所有回合必須從未開啟並仍是 PREPARED。此操作刪除尚未使用的回合，保留題目、答案、分組與加入碼，並通知老師、學生及投影更新。與開題使用相同的活動資料列鎖，避免競爭時刪除已開始的回合。重新啟用會建立新的回合；一旦開放過搶答，即使目前沒有作答或下一回合尚未開啟，也不能返回。

1. POST `/api/sessions/:sessionId/imports`，multipart 的 `file` 放 TXT、Markdown 或 XLSX；XLSX 可附 `sheets` JSON 字串陣列指定工作表順序，也可附 ranges JSON 對照表指定每張的 A1 範圍。「選擇學習單」上傳 XLSX 時會先列出工作表供勾選。上限 10 MiB、解壓 50 MiB、200 小題、每工作表 100000 格。
2. 回應提供 documentId、questions、warnings；GET 同路徑可取得目前題目與文件版本。文字連續三個底線成一題；Markdown 排除程式碼、HTML、跳脫與分隔線。XLSX 辨識題號／題目／作答表頭、縱向合併題號、小題標記及儲存格內底線。公式不自動選作作答格。不保證任意表格自動辨識，請檢查預覽。
3. PUT `/api/sessions/:sessionId/mapping`：傳 `{documentId, questions}`；每題包含 `id`（UUID）、`label`、`prompt`、`groupKey`、`locator`。同一 groupKey 表示同題組，須保持連續及原稿順序。修改 groupKey 即可合併或拆分。可移除誤判題目，或新增 UUID 手動定位。文字 locator 為 `{kind:"text",start,end}`，使用 JavaScript UTF-16 索引；表格為 `{kind:"cell",sheet,address}`，格內填空另有 start/end。不得重疊、重複、選公式或合併區非左上角。Google 手動定位僅限已保存範圍。儲存後須重新確認。
4. PUT `/api/sessions/:sessionId/answer-keys`：`{keys:[{questionId,primaryAnswer,accepted,caseSensitive}],cooldownSeconds:5,cooldownMaxSeconds:8}`。主要答案與可接受寫法會 trim；主要答案為 null 且 accepted 為空表示老師核對。預設忽略英文大小寫，基本冷卻與上限可設 5～10 秒，上限不得低於基本值，預設 5／8 秒。未列出的題目保留原設定。
5. POST `/api/sessions/:sessionId/confirm` 傳 `{documentId}`，確認最新原稿及映射；POST `/api/sessions/:sessionId/activate` 啟用。未確認或沒有小題不能啟用，啟用後須先返回準備頁才能改題組、答案或重新匯入；首次開放搶答後不可返回修改。準備期間重新匯入保留舊快照，重建題目並取消確認。

準備畫面的「手動新增填空」會展開回填位置，請填入工作表與儲存格，或文字的起始／結束位置；不再預設覆寫 A1 或第一個字。「移除此填空」直接顯示在各小題上方。「儲存設定」保留未確認的設定，允許刪除至零題；「儲存設定並確認預覽」至少需要一題且所有位置有效。畫面會依原稿位置排列小題，題組仍須連續。儲存成功或失敗會在按鈕旁顯示訊息。

表格 locator 可另含 `promptAddress`（例如 `C5`），指定同工作表的題目回填位置。未指定時以「題目／作答」表頭推定。準備與確認會一併驗證題目位置，拒絕與答案重疊、公式、合併區非左上角及越界位置；共用同一題目位置的小題須有相同題文。

畫面以單次 PUT `/mapping` 傳入 `questions`、`keys`、`cooldownSeconds`、`cooldownMaxSeconds`、`confirm`，在同一資料庫交易儲存題目、答案與確認狀態；任一驗證失敗全部回退。未傳 `confirm` 預設為 false。GET `/imports` 的各題同時包含 `primary_answer`、`accepted` 與 `case_sensitive`，重新載入使用這次查詢的答案設定。檔案上傳會修正 multipart 的 UTF-8／Latin-1 檔名誤解碼；既有誤編碼的本機文件名稱也會在讀取時還原顯示。

文字與表格定位測試見 tests/unit/import.test.ts；準備流程與手動定位見 tests/integration/prepare.test.ts。題組樣本的預期大小是 2／2／1／1，單題樣本為六回合。

## Google 授權及匯入

根目錄 `.env` 設定 GOOGLE_CLIENT_ID、GOOGLE_CLIENT_SECRET、GOOGLE_REDIRECT_URI、TOKEN_ENCRYPTION_KEY。OAuth client 類型為 Web application，啟用 Sheets API 與 Drive API；本機回呼精確設定為 `http://localhost:3000/api/google/callback`。APP_ORIGIN 預設 `http://localhost:5173`。正式環境應改為 HTTPS 同源網址。

TOKEN_ENCRYPTION_KEY 必須是密碼學安全隨機產生的 32 bytes，以 64 個 hex 字元表示。可在自己的終端使用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 產生後存入 .env。資料庫使用 AES-256-GCM 加密 token，並以活動 ID 綁定；金鑰遺失會無法解密，需重新授權。不要把金鑰或權杖放進 Git、聊天、網址或日誌。

1. POST `/api/google/authorize` 傳 `{purpose:"import"}`，在同一瀏覽器開啟回傳的 URL。匯入請求 `spreadsheets.readonly` 讀取內容，以及 `drive.metadata.readonly` 列出試算表。Google Auth Platform 的 Data Access 可設定這兩個 scope。寫入與建立副本在匯出時另行授權。OAuth 使用 10 分鐘有效、綁定瀏覽器且只能用一次的 state 與 PKCE。
2. 匯入授權返回後，老師準備頁會自動展開 Drive 選檔區。清單由 `POST /api/google/spreadsheets` 提供，可傳 `query` 搜尋名稱，或用 `pageToken` 接續讀取。只列出授權帳號可見的原生 Google 試算表，排除垃圾桶。點選檔案後，`POST /api/google/worksheets` 以 `{spreadsheetId}` 讀取工作表。只有舊版 Sheets 權限時，可再次授權或貼上試算表連結或 ID。Drive 裡的 XLSX 可用檔案上傳，或先在 Google 試算表另存為原生格式。
3. POST `/api/google/import` 傳 `{spreadsheetId,selections:[{sheetId:0,title:"學習單"}]}`。省略 `range` 或留白會讀取該工作表的全部題目。指定 `range:"A1:H20"` 則只解析該範圍。畫面預設勾選所有工作表，取消勾選可略過該表。系統按 selections 順序解析，保存原始 Google 快照、查詢範圍與回填位置，供預覽與匯出使用。
4. POST `/api/google/revoke` 撤銷 Google token 並刪除本機加密授權；外部撤銷未確認時顯示錯誤，可重試。既有原稿快照保留，後續 Google 操作需重新授權。

本機未配置 Google 憑證時，Google API 回 GOOGLE_NOT_CONFIGURED／GOOGLE_AUTH_REQUIRED，不影響文字與 XLSX 匯入。自動化測試以 Google adapter 驗證失敗與成功契約；另以教師真實 OAuth 和獨立試算表驗證匯入、副本、衝突與撤銷，結果見 [README 驗收紀錄](../README.md#驗收紀錄2026-11-11)。

實作依據見 [Google Web Server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)、[Drive files.list](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list) 與 [Sheets spreadsheets.get](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get)。

## AI 答案建議

老師在準備階段可讀取 `GET /api/sessions/:sessionId/ai-settings`，取得 configured、model 與 batchSize，不回傳金鑰。`POST /api/sessions/:sessionId/ai-answers` 接受 documentId、context 與 1～20 個草稿 questions（id、prompt、groupKey、label），經主持權限、CSRF、活動狀態、最新原稿、題號唯一性及長度驗證後呼叫 OpenAI Responses API。每位老師每分鐘最多 12 個請求，同教室一次只能執行一批。

API 僅回傳 model 與 suggestions（questionId、primaryAnswer、accepted、note），不修改映射、標準答案、確認狀態或活動資料。生成後再次驗證活動及原稿狀態。前端保存題目快照，採用時只合併未編輯且原答案留白的題目，再透過原 mapping 儲存交易完成確認。模型無法判斷時 primaryAnswer=null，accepted=[]，保留 note 供老師核對。
