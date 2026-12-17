# 頭家 LINE AI 客服：第一版原型

一家店用一份 Google 試算表加一支 Apps Script，就能讓 LINE 官方帳號有 AI 小幫手。試算表的分頁就是 AI 的資料庫，頭家看得懂也改得動。

## 它會做什麼

- 客人在 LINE 私訊店家，AI 只根據試算表裡的資料回答（營業時間、商品公開價、FAQ、預約流程）。
- 遇到殺價、客訴、退款、健康或法律問題、資料裡沒有的事，AI 會說「我請老闆親自回覆」，並寄 Email 通知老闆。之後 2 小時內 AI 不再回這位客人，讓老闆在 LINE 官方帳號的「聊天」親自回。
- 客人打「真人」「老闆」之類的短句，直接轉真人。
- 每則對話寫進「對話紀錄」分頁，最後一欄「答錯？」讓你每週勾選、補 FAQ。
- 每月 AI 費用有上限（`MONTHLY_BUDGET_USD`，對應月租額度或預付點數），用完 AI 自動暫停、全部轉真人，不會爆預算。
- 回覆客人用 LINE 的 reply，不算進官方帳號的訊息則數。

## 檔案

| 檔案 | 用途 |
| --- | --- |
| `Code.gs` | 貼進 Apps Script 的全部程式 |
| `test/run-mock.js` | 本機模擬測試，不會呼叫 LINE 或 Claude：`node line-ai-cs/test/run-mock.js` |

## 設定步驟（第一次約 30 分鐘，之後每家約 15 分鐘）

### 1. 建立店家試算表

1. 新增一份 Google 試算表，檔名用店名（通知信的標題會用到）。
2. 點「擴充功能 › Apps Script」，把 `Code.gs` 全部內容貼上，存檔。
3. 上方函式選單選 `setupSheets`，按「執行」，第一次會要你授權。執行完試算表會多出 5 個分頁和範例資料（虛構的保養廠）。
4. 把範例換成這家店的資料。來源就是需求盤點表的答案。

### 2. 設定密碼類資料（不放試算表）

Apps Script 左邊「專案設定 › 指令碼屬性」，新增：

| 屬性 | 填什麼 |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude API 金鑰，在 [Claude Console](https://platform.claude.com) 建立 |
| `LINE_CHANNEL_ACCESS_TOKEN` | 第 4 步拿到的 Channel access token |
| `WEBHOOK_KEY` | 自己打一串 20 字以上的亂碼 |
| `OWNER_EMAIL` | 轉真人時通知誰（可多個，逗號分隔） |
| `MONTHLY_BUDGET_USD` | 選填，每月 AI 費用上限，預設 30 |
| `MODEL` | 選填，預設 `claude-opus-5-5` |
| `EFFORT` | 選填，預設 `low` |
| `HANDOFF_HOURS` | 選填，轉真人後 AI 暫停幾小時，預設 2（最多 6） |

### 3. 先在編輯器測試

- 執行 `previewPrompt`：看 AI 收到的完整指令，不花錢。確認沒有底價、成本這類資料混進去。
- 執行 `testAsk`：改函式裡的 `question` 測不同問題，會花一點 API 費用。
- 執行 `showMonthlyUsage`：看本月用了多少。

### 4. 接上 LINE

1. Apps Script 右上「部署 › 新增部署」，類型選「網頁應用程式」，執行身分「我」，存取權「所有人」。複製網址。
2. LINE 官方帳號管理後台：「設定 › Messaging API › 啟用 Messaging API」，建立或選擇服務提供者。
3. 到 [LINE Developers](https://developers.line.biz/console/) 找到這個 Channel，在「Messaging API」頁簽發 Channel access token（long-lived），填回第 2 步的屬性。
4. Webhook URL 填 `部署網址?key=你的WEBHOOK_KEY`，打開「Use webhook」。
5. 回到官方帳號後台「回應設定」：Webhook 開啟、自動回應訊息關閉、聊天保持開啟（老闆才能自己回）。
6. 用自己的手機加好友，實際問 20 題。

### 一鍵複製給下一家店

把一份設定好的試算表當「範本」。下一家店時用「檔案 › 建立副本」，Apps Script 會跟著複製；接著只要換資料、重設指令碼屬性、重新部署、接 LINE。指令碼屬性和部署不會跟著複製，每家都要重做，這也確保每家的金鑰分開。

## 模型與費用

預設用 Claude Opus 5.5，`effort` 設 `low`（客服回覆不需要深度思考）。店家資料那段有開快取，重複的部分只收約 5% 的價格。

粗估每則回覆（店家資料約 5,000 tokens、新內容 300 tokens、回覆含思考約 300 tokens）。快取只保留 5 分鐘，所以要看客人是不是連續在聊：

| 模型 | 快取有中（同一段對話接著問） | 快取沒中（隔很久才有人問） | 每月 1,500 則約 |
| --- | --- | --- | --- |
| `claude-opus-5-5` | US$0.008 | US$0.032 | US$15–45（約 NT$500–1,450） |
| `claude-haiku-5-5` | US$0.0002 | US$0.0008 | US$0.3–1.2（約 NT$10–40） |

實際用量看「對話紀錄」的 tokens 欄位或 `showMonthlyUsage`。試辦時可以兩種模型各跑一週比較回答品質，再決定預設用哪個（改 `MODEL` 屬性即可）。匯率以 1 美元約 32 元台幣估算，價格以 [Claude 官方價目](https://platform.claude.com/docs/en/about-claude/pricing) 為準。

## 已知限制（原型階段可以接受，量大再升級）

- **無法驗證 LINE 簽章**：Apps Script 讀不到 HTTP header，所以改用網址上的 `WEBHOOK_KEY` 擋陌生請求。網址不要外流。
- **LINE 後台「驗證」按鈕可能顯示錯誤**：Apps Script 網頁應用程式的回應會經過轉址，有些情況驗證按鈕會報錯，但實際收發訊息正常。以手機實測為準。
- **速度與量**：每則回覆約 3–8 秒。Apps Script 免費帳號適合每天幾百則以內；超過或要服務很多家，改搬到 Cloud Run 這類雲端主機，程式邏輯可以沿用。
- **只處理文字私訊**：貼圖、圖片、群組訊息不回。
- **轉真人暫停最多 6 小時**（Apps Script 快取上限）。
