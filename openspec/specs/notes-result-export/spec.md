# notes-result-export Specification

## Purpose

將課堂已定案結果準確填回原學習單結構，讓閱讀者辨識學生答案與教師補正，同時提供完整且可追溯的長表格作答紀錄，避免格式轉換或教師修正破壞原始提交與順位資訊。

## Requirements

### Requirement: 正規化回填與原稿保留
系統 SHALL 依已確認映射將最終答案去除首尾空白後填入原位置，保留其他內容、順序與表格合併結構。預設 SHALL 產生完成版副本而非覆寫原稿。僅已定案回合可回填；活動未完成的匯出 SHALL 明確標為部分結果並保留其餘填空。

#### Scenario: 多格替換
- **WHEN** 同一文字段落有多個長度不同的最終答案
- **THEN** 每個答案只替換自己的原始填空，後續定位不因前一答案長度改變而偏移

#### Scenario: 題組表格回填
- **WHEN** 題組作答欄含 G 欄小題標記與 H 欄答案位置
- **THEN** 回填保留小題標記與題號合併，在已定案且定位明確的「題目」和「作答」欄分別寫回編修題文與最終答案

### Requirement: 格式相容的強調與來源註記
系統 SHALL 在 XLSX／Google Sheets 高亮答案並以儲存格註記標示來源，在 Markdown 使用粗體與來源文字註記，在 TXT 使用可讀的文字來源標記。教師補正 SHALL 顯示「教師補正」，無得標組的教師答案 SHALL 顯示「教師提供答案（無組別答對）」。

#### Scenario: 純文字完成版
- **WHEN** 老師匯出 TXT
- **THEN** 下載 UTF-8 文字，保留答案與來源文字，不宣稱具有粗體或背景色

#### Scenario: 含格式字元的答案
- **WHEN** 學生正確答案包含 Markdown 特殊字元或以等號開頭
- **THEN** 輸出維持字面答案，不使其成為額外 Markdown 結構或試算表公式

### Requirement: Google Sheets 輸出與原檔保護
系統 SHALL 使用教師授權建立完成版副本。教師明確選擇覆寫原試算表時 SHALL 顯示目標與待變更範圍、檢查匯入後相關內容與映射是否變更，衝突時拒絕覆寫。外部失敗 SHALL 不影響已定案結果，可重試且避免產生重複完成版。

#### Scenario: 原檔內容衝突
- **WHEN** 教師要求覆寫但題目或目標範圍已在外部變更
- **THEN** 系統拒絕覆寫並保留可匯出副本的選項，不將舊位置答案寫入新內容

### Requirement: 長表格提交紀錄
系統 SHALL 以每個成功提交的小題一列匯出，包括錯誤、未得標、取消資格及作廢嘗試。欄位依序為 Question_ID、Rank、Team_ID、Question_Number、Team_Name、Team_Members、Submitted_Answer、Submit_Time_Offset、Is_Selected、Group_ID、Round_ID、Round_Status、Is_Correct、Final_Answer、Answer_Source、Review_Source、Disqualified。耗時以毫秒計，Submitted_Answer 保留原文。

#### Scenario: 題組展開
- **WHEN** 某組一次提交三小題
- **THEN** CSV 有三列，使用不同 Question_ID，但相同 Group_ID、Round_ID、Rank 及毫秒耗時

#### Scenario: 得標組含錯誤格
- **WHEN** A 部分答對而整組得標
- **THEN** A 該回合各列 Is_Selected 為 true，錯誤格 Is_Correct 為 false，Submitted_Answer 保留原文，Final_Answer 為教師補正且 Answer_Source 為 teacher_correction

#### Scenario: 作廢與尚未定案
- **WHEN** 匯出包含作廢嘗試或尚未定案回合
- **THEN** Round_Status 明確標示，Is_Selected 為 false，尚待核對的 Is_Correct 留空而非 false，未定案的 Final_Answer 與 Answer_Source 留空

### Requirement: 最終答案與零提交匯出
系統 SHALL 另提供每個已定案小題一列的最終答案 CSV，欄位依序為 Round_ID、Group_ID、Question_ID、Winning_Team_ID、Question_Number、Winning_Team_Name、Winning_Team_Members、Final_Answer、Answer_Source。沒有提交的題組不在主作答 CSV 建立資料列。

#### Scenario: 無任何提交
- **WHEN** 本回合沒有提交，老師補答並定案
- **THEN** 主作答 CSV 不新增隊伍列；最終答案 CSV 保留題號，得標組 ID、名稱與姓名欄留空，來源依教師答案或留白為 teacher_no_winner 或 unanswered

### Requirement: CSV 文字完整性與匯出授權
系統 SHALL 正確處理引號、逗號、換行及 Unicode，對可能被試算表當成公式的文字採可逆的安全編碼並說明解碼規則，資料庫保留未編碼原文。匯出及來源檔案 SHALL 僅供主持人存取，不向學生或投影端提供下載權限。

#### Scenario: 特殊內容與未授權下載
- **WHEN** 答案含逗號、換行或公式前綴，且學生嘗試下載活動紀錄
- **THEN** 主持人 CSV 可安全讀取且還原字面內容，學生下載被拒絕

### Requirement: 可辨識的題號與歷史名單
兩份 CSV SHALL 顯示課堂使用的「題組 2 · 小題 1」格式。作答表使用提交組別，最終答案表使用得標組別。新提交的組員姓名取自送出當下並以頓號分隔；舊提交缺少名單快照時使用匯出時的組員。

#### Scenario: 學生送出之後換組
- **WHEN** A 組提交時有兩位組員，定案前其中一位移至 B，而 A 最終得標
- **THEN** A 的原提交與該題組的最終答案均列出 A 組當時的兩位姓名

### Requirement: 題文及留白回填
系統 SHALL 在 XLSX／Google Sheets 使用確認過的題文與答案位置，支援合併格與手動指定題目儲存格。無獨立題目位置時只替換作答內容。來源為 unanswered 時保留留白與未補答註記。

#### Scenario: 調序後寫回原表
- **WHEN** 老師調整出題順序、編修題文後定案匯出
- **THEN** 已定案題文與答案各寫回對應原格；Google 原檔覆寫預覽涵蓋這兩類目標
