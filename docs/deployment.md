# 單機 HTTPS 部署與資料恢復

使用一個 Express 實例和獨立 PostgreSQL 資料庫。將資料庫放在持久磁碟，建立專用資料庫與角色，在根目錄 .env 設定 DATABASE_URL、NODE_ENV=production、APP_ORIGIN（學生實際開啟的 HTTPS 網址）。原稿、學生提交、審核及匯出工作均在 PostgreSQL。另行保管 TOKEN_ENCRYPTION_KEY 與 OAuth 設定。

直接提供 HTTPS 時，將 TLS_CERT_FILE 設為憑證鏈 PEM 路徑，TLS_KEY_FILE 設為私鑰 PEM 路徑，BIND_HOST 設為教室網卡位址，PORT 為同源網址的埠。也可由現有 HTTPS 反向代理轉送至 127.0.0.1:3000，包含 /api、/socket.io 的 WebSocket upgrade 與靜態資源。每次發佈保留 apps/server/dist、apps/web/dist、鎖檔、相符的依賴與 migration，避免混用版本。

1. `npm ci`、`npm run build`。首次建立老師帳號前，請在根目錄 `.env` 設定 `TEACHER_PASSWORD` 作為初始密碼，預設管理員帳號為 `teacher`。備份後執行 `npm run db:migrate`，停止舊程式，再從新發行目錄 `npm start`。之後可登入老師端的「帳號設定」新增老師或更改帳密。
2. 用教室裝置檢查 `/api/health` 回傳 database=connected，建立測試活動，確認老師、手機及投影均出現「即時連線中」。持鎖程序啟動時才可接受新的競速命令。
3. 使用 PostgreSQL 工具與已設定的登入資訊備份，例如 `pg_dump -Fc -d quiz -f quiz-backup.dump`。定期還原至新的空資料庫，例如先 `createdb quiz_restore`，再 `pg_restore --exit-on-error --no-owner -d quiz_restore quiz-backup.dump`。使用備份當時的加密金鑰。在隔離的還原環境驗證原稿、提交、已定案答案及身分。
4. 回退時先停止新程序，再從保留的相容前一版啟動，以相同資料庫與金鑰查健康狀態。重啟遇到搶答中回合，老師可選「保留作答並續審」或「作廢並重新開題」。已定案不受影響。應用回退保留既有資料；不相容的 schema 應用前向 migration 修正。

**測試環境演練。** 安裝 OpenSSL 與 PostgreSQL 工具，讓 PG_BIN 指向 pg_dump／pg_restore 所在目錄，OPENSSL_BIN 可指定 openssl。使用專用 TEST_DATABASE_URL 和兩份不同但相容的建置。在專案目錄執行：

```powershell
node --import tsx scripts/verify-deployment.mjs apps/server/dist/index.js <前版的完整入口路徑>
```

演練建立隨機測試 schema、本機測試憑證與 HTTPS 服務（預設 31443）。透過 API 建立活動、匯入、開題並提交；停止服務後做實際 dump／restore，切換前版，驗證原主持身分、INTERRUPTED 回合及續審時的學生原文，最後清除本次測試資料。
