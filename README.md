# Guided Notes 課堂即時搶答

React／TypeScript／TailwindCSS 前端、Express 後端與 PostgreSQL 資料庫。
老師可匯入學習單、主持逐題搶答並匯出結果。學生以組別加入碼在手機作答；投影端顯示各組提交狀態，定案後公布答案與補正來源。

## 本機開發：React／Express 在主機，資料庫工具在 Docker

需要 Node.js 22 以上、npm 與支援 Compose v2 的 Docker。以下指令在專案根目錄的 PowerShell 執行。Windows 可以使用 Docker Desktop（Linux containers），也可以使用 Ubuntu WSL 2 的 Docker Engine。若 Windows 沒有 Docker CLI，資料庫的 npm 指令會自動使用 `wsl -d Ubuntu`。其他發行版可先設定 `$env:QUIZ_WSL_DISTRO`。

若使用已啟用 systemd 的 Ubuntu 24.04 WSL 2，首次安裝 Docker 可在 PowerShell 執行以下三行。已安裝 Docker 的環境可直接進入專案設定。

```powershell
wsl -d Ubuntu -u root -- apt-get update
wsl -d Ubuntu -u root -- apt-get install -y docker.io docker-compose-v2
wsl -d Ubuntu -u root -- systemctl enable --now docker
```

用 `wsl -d Ubuntu -- docker info` 確認 WSL 預設使用者可連上 Docker Engine。

**首次設定。** 已有 `.env` 時保留原檔，尤其是 Google OAuth 設定及加密金鑰。新環境可執行：

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm ci
```

在根目錄 `.env` 設定 `POSTGRES_PASSWORD`、`PGADMIN_DEFAULT_EMAIL` 與 `PGADMIN_DEFAULT_PASSWORD`。資料庫帳號及資料庫名稱皆為 `quiz`；`DATABASE_URL` 和 `TEST_DATABASE_URL` 使用相同資料庫密碼及主機位址 `127.0.0.1:55432`。若密碼包含特殊字元，需在 URL 中做百分比編碼。pgAdmin 網頁登入與資料庫登入是兩組憑證。這些初始化設定在第一次建立各自的資料卷時生效。

在同一份 `.env` 設定 `TEACHER_PASSWORD` 作為第一位管理員的初始密碼。預設帳號為 `teacher`，首次建立前也可用 `TEACHER_USERNAME` 自訂。`npm run db:migrate` 會在尚無老師帳號時建立管理員。之後帳號資料儲存在 PostgreSQL，更名或換密碼請在老師端的「帳號設定」操作，重啟與再次 migration 都會保留修改。

**啟動與開發。**

```powershell
npm run db:start
npm run db:migrate
npm run dev
```

`db:start` 只啟動 PostgreSQL 17 和 pgAdmin 4。兩者的資料分別存於 Docker 具名資料卷。`db:migrate` 在本機執行資料庫 migration；`dev` 同時啟動 Vite 與 Express 的檔案監看。也可以用兩個終端機分別執行 `npm run dev -w @quiz/web` 和 `npm run dev -w @quiz/server`，取代最後一行。

| 用途 | 本機入口 |
| --- | --- |
| React 前端 | [http://localhost:5173](http://localhost:5173)，Vite 會代理 API 與 Socket.io 到後端 |
| Express 健康檢查 | [http://localhost:3000/api/health](http://localhost:3000/api/health)，正常時回傳 `database: connected` |
| pgAdmin | [http://localhost:5050](http://localhost:5050)，以 `.env` 的 `PGADMIN_DEFAULT_EMAIL` 和 `PGADMIN_DEFAULT_PASSWORD` 登入 |
| 主機資料庫連線 | `127.0.0.1:55432`，帳號 `quiz`、資料庫 `quiz` |

在 pgAdmin 展開 **Servers → Guided Notes 開發資料庫**，輸入 `.env` 的 `POSTGRES_PASSWORD`。若需手動註冊，Host 填 Compose 的服務名稱 `postgres`，Port 填容器內的 `5432`，Maintenance database 與 Username 皆填 `quiz`。

**狀態與停止。** 以 `npm run db:status` 查看容器。在執行 `npm run dev` 的終端按 Ctrl+C 停止前後端，再執行 `npm run db:stop` 停止資料庫與 pgAdmin 並保留資料卷。下次重複啟動步驟即可。若使用既有的原生 PostgreSQL，須先備份並還原到容器，且同一主機埠不能同時交給兩個實例。

## 建置與測試

```powershell
npm run typecheck
npm run build
npm test
npm run test:integration
npx playwright install chromium
npm run test:e2e
```

整合測試會在 `TEST_DATABASE_URL` 指定的資料庫建立隨機 schema，完成後清除該 schema；不使用 SQLite 或記憶體模擬 PostgreSQL。瀏覽器測試自動啟動 3100 埠服務並於結束時停止。`npm run check` 依序執行全部檢查；首次須先安裝 Playwright Chromium。

正式 build 可用 `npm start` 在 3000 埠提供前端與 API。`GET /api/health` 實際查詢資料庫，失敗回 503。正式環境使用單一 Express 實例。支援直接提供 HTTPS 或在同源代理後執行，詳見[部署、備份與回退](docs/deployment.md)。

## 上課操作

1. 在[首頁](http://localhost:5173)選「我是老師」，輸入老師帳號與密碼後按「建立教室」。老師可在「帳號設定」輸入目前密碼來修改自己的帳號名稱或密碼。管理員也可以新增老師、修改其他老師的帳號名稱或重設密碼。新密碼至少 8 個字元。「我的教室」會列出帳號開過的教室。換裝置後選取教室並按「恢復主持」即可接續原進度。「刪除教室」會永久刪除該教室的分組、學習單和作答紀錄。按「返回主頁」會登出老師端，再次登入可繼續原教室。「選擇學習單」支援 TXT、Markdown 與 XLSX，Google Sheets 可指定工作表範圍。核對題號與回填位置，連續小題填相同題組編號。主要答案可留空，有設定時可加入其他可接受寫法。
2. 老師在準備頁新增組別，取得 **6 位數字加入碼**。學生可從首頁選「我是學生」，輸入組碼和姓名。老師也可按該組的「複製學生加入連結」，學生點連結後只需填姓名。若要讓學生從自己的手機點連結，老師須從學生也能連到的站點網址開啟教室；`localhost` 只適用於同一台裝置。在建立組別時或恢復主持後，都可開啟「分組管理」查看學生姓名、新增或刪除組別，或將學生移至另一組。點「顯示加入碼」可再次取得相同的有效碼；到期或舊版只有雜湊的組別會取得新碼。學生換組後畫面會自動更新，之前的作答仍歸原組。刪組後該組加入碼失效，仍在組內的學生會返回加入頁。投影裝置從首頁選「開啟教室投影」，輸入老師產生的六位投影碼。組碼與投影碼有效 24 小時。
3. 老師可在準備頁核對或修改各小題的題目文字，再按「儲存設定並確認預覽」、「啟用活動，進入控制台」、「開放搶答」。學生會在每個輸入框上方看到小題號及題目，填滿後按「送出本組答案」。送出後可逐題對照本組答案，老師審核與定案結果也會列出題文。投影顯示提交數和耗時。
4. 按「結束搶答，開始審核」。老師逐格核對待判答案，也可修正自動判定。三題的題組依序找答對 3、2、1 題的最快組；全零分時沒有得標組。若取消候選資格，系統按相同規則遞補。缺少最終答案時先「儲存教師補答」，再「確認定案」。
5. 開放下一個題組時，重新從該組總題數開始評選。上一題最終得標組在開題後的 5～10 秒內可以先打字。所有回合定案後，從「活動結果匯出」下載完成版、作答紀錄及最終答案表。參見[匯出說明與欄位字典](docs/exports.md)。

同一瀏覽器可開啟多個學生分頁，分別輸入不同組別的加入碼與姓名。各分頁會保留自己的學生身分，開放搶答、即時同步與重新整理不會切換成其他分頁的組別；重新開啟新分頁時須再次加入。老師透過「分組管理」調整組別時，對應學生的畫面仍會自動更新。

準備學習單時，按「手動新增填空」後填寫題目及展開的回填位置（表格的工作表／儲存格，或文字的起始／結束位置）。各題上方的「移除此填空」可刪除該題。按「儲存設定」保存變更；確認位置與答案後，再按「儲存設定並確認預覽」啟用活動。儲存時依原稿位置排序，成功或失敗訊息會顯示在按鈕旁。刪除全部小題後仍可儲存，但須新增至少一題才能確認與啟用。

## 外部整合設定

開題後，老師與學生可看到「目前題組／總題組」及「目前小題範圍／總小題數」。刪題後依實際保留的題目計算，作廢重開不會增加總題數。「組別排名」按各組累計答對的小題數排序，老師確認定案後即時更新；所有有效組別的正確作答都計分，不限得標組。同分並列名次，教師補答、審核中的答案、取消資格及作廢回合不計分。學生會看到本組標記；重新整理或重新連線仍保留累計排名。

老師可在準備頁的「建立組別」或「分組管理」展開「Excel 批次匯入分組」，下載範本並查看格式範例。在「分組名單」工作表保留「組別名稱／學生姓名」表頭，每位學生填一列，同組使用相同組名；姓名留白可只建立空組。請將範例姓名換成自己的名單。同組同名學生請加上座號以區分。上傳 `.xlsx` 後先核對預覽，再按「確認匯入分組」。同名組別會合併，同組同名學生略過，不會移動或刪除既有成員；新組別自動產生六位加入碼。學生使用組碼及名單上的完整姓名加入時，會沿用匯入的學生紀錄。上限為 2 MiB、100 組、1000 筆資料。更新程式後先執行 `npm run db:migrate`，套用分組名單欄位。

各題組的小題標號會自動從 1 開始；修改題組或刪題後會重新連號，學生端也使用更新後的題組與小題順序。啟用活動後，只要尚未開放過任何搶答，可按控制台的「返回準備頁」繼續調整題目，原有組別與答案設定會保留；學生同步回到等待畫面。首次開放搶答後，返回準備功能停用。

Excel 與 Google Sheets 完成版會同步回填系統內修改或新增的題目：題文寫回「題目」欄，答案寫回「作答」欄。標準表頭會自動辨識；特殊版面可在每題的「回填位置與可接受寫法」指定「題目儲存格」。Google 原檔覆寫預覽會列出題目與答案的所有寫入位置。

**從 Google Drive 選擇學習單**。在老師準備頁展開「從 Google Sheets 匯入」，按「授權 Google」。允許讀取試算表與查看 Drive 檔案資訊後，頁面會自動回到選檔清單。點選試算表名稱，勾選要匯入的工作表。範圍留白會匯入該工作表的全部題目，也可以填入 `A4:H15` 等範圍，只匯入其中的題目。按「匯入選定工作表」即可檢查預覽。已經用舊版授權的教室，再授權一次就能開啟清單，也可以直接貼上試算表連結或 ID。

Google Sheets 的真實授權驗收需要教師自己的 Google OAuth 專案與測試試算表。`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_REDIRECT_URI` 及加密金鑰應放在根目錄未提交的 `.env`。回呼預設為 `http://localhost:3000/api/google/callback`，金鑰限定為 64 個 hex 字元（32 bytes）。不要將憑證貼到紀錄或提交到版本控制。

已提供 Google OAuth、加密 token、撤銷、範圍匯入、完成版副本及原檔覆寫預覽。真實授權驗收由任務 8.9 追蹤。詳見 [匯入、映射與 Google 設定](docs/imports.md) 及 [身分操作](docs/identity.md)。

回合、重試、冷卻、判分與復原 API 見 [課堂 API 操作](docs/classroom.md)。

## 驗收紀錄（2026-11-11）

| 項目 | 實測結果 |
| --- | --- |
| 完整自動檢查 | `npm run check` 通過型別檢查、前後端正式建置、13 個單元、22 個 PostgreSQL 整合與 3 個 Playwright 測試，共 38 個。 |
| 課堂流程 | 兩組、同組雙裝置與投影完成三個題組。核對拒收保留草稿、接受後全組鎖定、改判與取消資格遞補、降至一題得標、下題全對優先與冷卻、零提交教師補正；下載的兩份 CSV 與已定案資料一致。 |
| 負載 | Windows x64、i5-1235U（12 邏輯核心）、16 GiB、Node 24.22、PostgreSQL 17，同機 loopback。10 組各 5 個 Socket 連線、另 1 個投影連線，同時送出 50 份作答。成功保存 10 份並依收件順序重現 Rank。單獨量測的 p95 為同組 **224 ms**、投影 **205 ms**，均在 1 秒目標內。起點採 PostgreSQL 延遲觸發器於交易提交前的時間，終點為收到通知後取得角色快照；未計入教室 Wi-Fi 或瀏覽器繪製時間。 |
| 故障與部署 | 已用本機 HTTPS、兩份不同的正式 build 與隔離 PostgreSQL schema，演練 pg_dump／pg_restore、應用回退及保留學生原文續審。 |
| Google Sheets（真實帳號） | 先取得 Sheets 唯讀授權，將原 Excel 文件轉存成原生 Google 試算表後，成功匯入「學習單」A4:H15 並保存六題。追加 Sheets 寫入及 Drive 建檔授權後，建立獨立驗收副本，重新讀回 G5、G7、G9、G11、G13、G15，核對六份測試答案、粗體、高亮及教師來源註記，並確認再次查詢得到同一份副本。 |
| Google 衝突與撤銷 | 在驗收副本上更改一格註記，使用與原稿覆寫相同的快照檢查取得 `GOOGLE_SOURCE_CHANGED`。還原註記後，副本及原稿範圍分別與各自快照一致。Google 確認撤銷，本機已移除該教室的連線，後續讀取回 403 `GOOGLE_AUTH_REQUIRED`。 |

重現負載數值可執行 `npm run test:integration -- tests/integration/classroom.test.ts -t 五十位 --reporter=verbose --silent=false`。若要再做真實 Google 驗收，先用獨立測試教室匯入原生試算表並取得寫入授權，執行 `node --env-file=.env --import tsx scripts/verify-google.mjs <教室ID> <試算表ID>`。腳本只在標為「驗收副本（測試答案）」的文件寫入測試內容，使用已匯入原稿快照，不變更學生作答。驗收後從老師頁面撤銷 Google 授權。


無組別答對（含無人作答）時，老師可按「留白定案（不補答）」，略過標準答案與已儲存補答，將本題組答案保留空白並標示「未補答」。仍須先核對所有待判定作答；有得標組時維持原補正規則。一般「確認定案」仍優先採教師補答、其次標準答案，兩者皆無且無得標組時可直接留白。留白不加分，匯出保留空答案及來源註記（CSV source 為 unanswered；文字學習單保留底線）。更新後執行 `npm run db:migrate` 套用 013_unanswered_results.sql。
