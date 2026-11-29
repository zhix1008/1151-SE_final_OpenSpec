# 教室身分與加入

Excel 分組名單：GET `/api/sessions/:sessionId/teams/template` 下載範本；POST `/api/sessions/:sessionId/teams/imports` 使用 multipart，傳入 `file` 與 `mode=preview` 取得分組預覽及 `previewHash`，再傳相同檔案、`mode=commit` 和 `previewHash` 確認匯入。兩者僅限主持老師，POST 仍驗證 Origin 與 CSRF。名單只新增與合併，不覆蓋現有分組；確認前若名單改變，回傳 `ROSTER_CHANGED` 要求重新預覽。匯入時只比對現有組別。同名組別若已刪除，確認匯入會建立新組別並核發新加入碼。格式錯誤或活動已完成時會拒絕匯入，整批寫入採單一交易。

匯入的成員以 `members.roster_imported` 標記。學生以有效組別加入碼與完整姓名加入時，若同組有符合的匯入成員且未被移除，沿用該成員 ID，可跨分頁／裝置重新加入而不重複列名。此機制仍以組碼作為加入憑證，姓名並非個人密碼；同組同名學生需由老師以座號等方式區分。

首頁 `/` 讓使用者選擇身分，老師、學生及投影頁分別使用 `/teacher`、`/student` 與 `/projector`。老師先以 `POST /api/teacher/login` 傳入 `username` 與 `password`，由伺服器核對 PostgreSQL 帳號及加鹽的 scrypt 密碼雜湊。登入有效 12 小時。同一瀏覽器的每個老師視窗各自登入並選擇教室，重新整理可接續主持。從頁首返回首頁會登出目前視窗。兩個視窗若主持同一間教室，都會收到該教室的即時更新。

執行 migration 時，若尚無老師帳號，會以 `TEACHER_USERNAME`（預設 `teacher`）和 `TEACHER_PASSWORD` 建立管理員。後端啟動或 migration 時會檢查環境密碼，若有變更就更新該管理員並撤銷其既有登入。老師可在「帳號設定」驗證目前密碼，更改自己的名稱或密碼；環境密碼未改時會保留網頁設定。管理員可新增老師，也能更名或重設其他老師的密碼。舊版首次同步與忘記密碼的操作見根目錄 README。

老師以 `POST /api/sessions` 傳入 `title` 建立教室。寫入請求的 Origin 必須等於 APP_ORIGIN。登入後以 `GET /api/teacher/rooms` 查看「我的教室」，`POST /api/teacher/rooms/:id/resume` 接續主持，`DELETE /api/teacher/rooms/:id` 永久刪除該教室。這些操作檢查老師帳號的主持權限。舊教室依原主持帳號列入列表，共用密碼時期的教室由管理員接續。老師、學生及投影的教室身分各自使用 cookie，工作階段有效 12 小時。頁面透過 `X-Quiz-View` 指定身分，寫入時須以該身分的 CSRF 值設定 `X-CSRF-Token`。

老師以 POST /api/sessions/:sessionId/teams 建立組別（name），取得六位數字組碼。「分組管理」透過 GET /api/sessions/:sessionId/groups 取得分組名單。「顯示加入碼」使用 POST /api/sessions/:sessionId/teams/:teamId/code 並傳入 `reuse: true`。有效的新版組碼會原樣顯示，已過期或只有舊版雜湊時才會補發。老師可直接分享該組的學生加入連結，學生開啟後只需填姓名。
學生頁以 POST /api/join 傳入組碼 code、姓名 name。其 API 請求帶 `X-Quiz-View: student`，Socket 握手帶 `auth.view = "student"`。伺服器核對學生憑證後決定活動與組別。同組不同裝置可各自加入。
學生分頁另將隨機 UUID 存在 `sessionStorage`，API 帶 `X-Quiz-Student-Tab`、Socket 帶 `auth.studentTab` 選取該分頁專用的 HttpOnly 憑證 Cookie 與 CSRF Cookie。分頁識別碼本身不是登入憑證；後端仍驗證 Cookie、有效期及撤銷狀態。指定分頁的憑證不存在或失效時不會退回其他學生的 Cookie。重新整理保留身分，新的獨立分頁須各自加入；未傳分頁識別碼的舊 API 呼叫仍沿用原本的 Cookie 流程。
活動進行中學生要換到同教室其他組別，由老師以 PATCH /api/sessions/:sessionId/members/:id 指定 `teamId`。學生的現有分頁會同步換組，歷史提交及得標仍保留原組。DELETE /api/sessions/:sessionId/teams/:teamId 會移除現行分組並撤銷組碼及組員的教室身分，保留歷史作答。

老師以 POST /api/sessions/:sessionId/projector 取得投影加入碼。點「開啟此場投影」可用該碼直接開啟對應教室。從首頁開啟投影或在投影頁選「切換投影場次」時，可手動輸入另一場的碼。投影使用 /api/join，無須學生姓名。每次成功加入後，該投影畫面的即時連線與重新整理都沿用同一場次。
六位數字投影碼與組別加入碼有效 24 小時。先前核發的長碼在各自有效期間仍可使用。

GET /api/me 可確認目前身分，不回傳憑證雜湊。
GET /api/sessions/:sessionId/members 僅供主持查詢成員及 credential_id。
DELETE /api/sessions/:sessionId/members/:id 移除學生，回傳 `{deleted:true}`。需有效老師登入、該教室主持身分、同源 Origin 與 CSRF；不存在、跨教室或已移除的學生回傳 404，非該教室主持回傳 403。操作以教室交易鎖序列化，將 `members.removed_at` 設為移除時間並撤銷該學生所有憑證。分組與學生列表不再顯示該學生，現有 Socket 會斷線；歷史作答及其外鍵保留。若持有效組碼重新加入，會建立新學生身分。
POST /api/credentials/:id/revoke 撤銷工作階段，現有 Socket 會被斷線。
POST /api/sessions/:sessionId/codes/revoke 傳入 code 可撤銷加入碼；不會自動撤銷已加入成員，需另撤銷其工作階段。

API 與 Socket 都驗證活動與角色。Socket 不提供自由指定房間訂閱；學生只能加入後端指定的本組房間。
服務正式部署使用 HTTPS、同源 APP_ORIGIN 與安全 cookie。不能使用永久寫入程式碼的主持密碼。

API 與 Socket 的身分驗證涵蓋於 `tests/integration/auth.test.ts`。首頁分流、老師登入和學生加入流程另由 `tests/e2e` 的瀏覽器測試驗證。
