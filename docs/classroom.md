# 回合、提交與覆核 API

老師與學生先取得身分；GET `/api/sessions/:id/state` 取得自身角色快照。老師包含 `version`、rounds、候選、逐格判定及 audit；學生只有本組已提交答案與冷卻，投影顯示開題後的題文、各組提交狀態與耗時。學生與投影在定案前皆收不到答案鍵或其他組作答，定案後投影依小題顯示題文、最終答案及來源，活動結算時也可回顧。

所有回合寫入使用 POST `/api/sessions/:id/commands`，JSON 含 `requestId`（新 UUID）、`roundId`、`action`，老師另帶最新 state.version 作為 `expectedVersion`。所有寫入仍需 Origin、X-CSRF-Token 及身分 cookie。API 路徑以活動為單位，讓開題、提交、關題在任何非同步授權前進入同一佇列。不同教室各自排隊。

| action | 角色 | 額外內容／作用 |
|---|---|---|
| open | 老師 | 開啟指定 PREPARED 回合，前題必須已定案 |
| submit | 學生 | answers 為 questionId 到文字的完整對照；缺題、多題、空白或未允許的純符號拒收 |
| close | 老師 | OPEN 轉 REVIEWING，前序已排隊有效提交納入 |
| verdict | 老師 | submissionId、questionId、verdict=CORRECT 或 INCORRECT，另可附 reason |
| qualification | 老師 | submissionId、disqualified、非空 reason；可取消與恢復資格 |
| supplement | 老師 | `answers` 只更新列出的題目。清空一題可移除已儲存的教師補答，學生分數維持原判定。 |
| finalize | 老師 | 可用 `answers` 同時送出修改的補答。補答、得標組與最終答案在同一筆交易儲存，缺少必要的核對或補答時整筆回退。`leaveBlank` 會略過補答。 |
| recover | 老師 | recovery=review 保留提交續審；restart 作廢中斷嘗試並建立新 PREPARED attempt |

## 收件、重試與冷卻

完整且大小合規的 body 抵達 Express JSON 入口後，指派伺服器收件毫秒及單調序號，之後才驗證身分與資格。UTC 基準加單調時鐘避免時間回退；有效提交按入口順序保存，沒有採用客戶端時間。原始 Rank 永不因審核改寫。耗時為收件時間減開題時間，包含冷卻。

每組每回合一次，另一組員提交只取得本組既有 submissionId。接受的答案由 state.submission 查詢。網路回應遺失時，GET `/api/requests/:requestId` 可查自己的原結果；或用相同內容及 requestId 重送。即使關題後也回原成功結果。不得把新的內容搭配舊 requestId。若交易回滾，沒有成功收據，重新送達以新的收件時間處理。

得標只在定案後固定。新回合開題時，依最近最多五個已定案題組計算各組答對率 p＝該組答對小題數／這些題組總小題數（依小題加權，不是各題組百分比的平均）。未作答、取消資格不計入答對數，教師補答不計分，作廢與尚未定案回合不納入窗口。

完整冷卻 T＝cooldownSeconds＋(cooldownMaxSeconds－cooldownSeconds)×p²；預設 5～8 秒，老師準備時可在 5～10 秒範圍內調整兩個設定，上限不得低於基本值。上一題得標組適用 T，上上題得標組適用 0.6×T，其他組不冷卻；同組連續得標只取最大值、不相加。無人得標的題組仍占用窗口位置，因此上一題無得標時，上上題得標組仍有六成冷卻，連續兩題無得標後解除。

計算結果四捨五入到毫秒，連同 eligibleAt 存在 rounds.cooldowns 的各組快照；本回合不再動態重算。學生只收到自己的 round.cooldown（答對數、總小題數、答對率、冷卻時間與得標距離）和 eligibleAt，老師可看到 round.cooldowns 列表；投影不取得冷卻快照。冷卻中的組別可以看題，所有作答欄及送出按鈕到期才解鎖，伺服器從 eligibleAt 起接受提交。

| code | 意義 |
|---|---|
| UNAUTHORIZED／FORBIDDEN | 身分失效／角色或活動不符 |
| ROUND_NOT_OPEN | 尚未開題或已關題 |
| COOLDOWN_ACTIVE | 尚未到 eligibleAt，保留草稿 |
| INVALID_ANSWERS | questionIds 列出缺漏／不合法格，extraQuestionIds 列出多餘題號 |
| REQUEST_CONFLICT | 相同 requestId 搭配不同內容 |
| VERSION_CONFLICT | 老師更新快照後再操作 |
| REVIEW_INCOMPLETE | 待核對或前回合未完成 |
| FINAL_ANSWER_MISSING | 需要教師補答 |
| ROUND_FROZEN | 已定案或作廢不能修改 |

## 核對案例

三題只有一題答對時，候選先看正確題數再看原始順位；最高只有一題則最快的一分組整組得標。正確格保留學生 trim 後文字，錯誤格用教師主要答案，標記 teacher_correction。若無主要答案，先 supplement 才能 finalize。

無標準答案的格子為 PENDING；老師逐格 verdict。必須核對完全部未取消資格的提交才可定案，較晚組的待核對格也不能忽略。老師改錯一格不等於取消整組資格，原自動結果及學生原文保留，修改前後值與操作者寫入 audit。

全零分或無提交時沒有得標組，每格使用主要答案或補答，標記 teacher_no_winner。補答不回頭改變學生分數。下一題組重新從自己的總題數 N 判定。

## 即時及故障恢復

Socket 僅發送 `state.changed`，內含不透明 eventId 與該角色／組別專屬 viewVersion；客戶端收到後取 state。重複、舊版本忽略，版本缺口或重連必須取快照。不同組別的提交不增加本組 viewVersion。原始全域 outbox ID 不送給學生。

斷線時保留本機草稿，不離線排程搶答。重新連線先取快照，若已鎖定改顯示伺服器接受的答案；冷卻依 eligibleAt 與 serverTime 恢復。回應未知的已送出請求可以同 requestId 重試，不能當成新作答。

服務啟動先取得 PostgreSQL 專用 advisory lock；另一實例拒絕啟動。重啟會把 OPEN 轉 INTERRUPTED，已提交資料保留。老師可 recover review 直接續審，或 recover restart 保留作廢紀錄、建立新 attempt，再 open 重計時；冷卻仍由最近五個已定案題組計算，作廢重開不增加歷史樣本，開題時間重新起算。FINALIZED 永不重開。

# 題目進度與組別排名

`GET /api/sessions/:sessionId/state` 的 `progress` 包含 `currentGroup`、`totalGroups`、`questionStart`、`questionEnd`、`totalQuestions`、`completedGroups`。題數依現有題組與小題計算，重試不重複計數。當控制台移至下一個待開題組時，進度顯示該題組；活動完成後保留最後題組與完整進度。

老師與學生的快照另包含 `leaderboard`，另含總積分 `points`、最近定案題組的答對數 `lastCorrect` 與速度獎 `lastBonus`。總積分等於累計答對數加上各回合速度獎。每回合答對數最高且大於零的組別中，按原提交順位給前兩組 2 分、1 分。累計答對數 `correctCount` 計算所有 FINALIZED 回合中未取消資格之提交的 CORRECT 小題，包含非得標組，排除教師補答、作廢及尚未定案的作答。名次依總積分採競賽排名，同分並列，例如 1、1、3。已刪除但有已定案提交的組別保留歷史分數並標註；未作答的現行組別顯示零分。

定案後沿用 `state.changed` 通知同步排名；新增、匯入或刪除組別也通知現行學生更新名單。排行榜僅包含累計分數，不包含目前回合的提交狀態或其他組答案。學生的本題作答保密規則不變。
