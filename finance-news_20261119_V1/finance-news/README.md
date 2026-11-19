# 每日財經新聞

每天自動抓取財經新聞 RSS，整理成標題加連結的卡片網頁，部署在 GitHub Pages（免費）。

- 範圍：台股與台灣財經、美股與國際市場（中文新聞）
- 功能：依來源或主題篩選、關鍵字搜尋、深色模式
- 更新：每天台灣時間 07:30 自動執行
- 只保存標題、連結、來源與發布時間，不保存文章內文

## 檔案結構

```
.github/workflows/update-news.yml   每日排程與部署設定
scripts/fetch_news.py               抓取 RSS 的程式
sources.json                        來源清單、主題關鍵字、保留天數
docs/index.html, style.css, app.js  網頁
docs/news.json                      抓取結果（由程式自動產生）
```

## 一、第一次上線

### 1. 建立 GitHub 儲存庫

1. 登入 GitHub，右上角點「＋」→「New repository」。
2. Repository name 自己取，例如 `finance-news`。
3. 選 **Public**（GitHub Pages 免費版需要公開儲存庫）。
4. 勾選「Add a README file」，按「Create repository」。

### 2. 上傳檔案

1. 解壓縮這份專案。
2. 在儲存庫頁面點「Add file」→「Upload files」，把解壓縮後的**所有檔案與資料夾**拖進去，按「Commit changes」。
3. 檢查儲存庫裡是否有 `.github/workflows/update-news.yml`。
   - Mac 的 Finder 預設會隱藏 `.github` 這類以點開頭的資料夾，按 `Command + Shift + .` 可以顯示。
   - 如果上傳後找不到：點「Add file」→「Create new file」，檔名欄輸入 `.github/workflows/update-news.yml`（輸入斜線會自動建立資料夾），再把檔案內容貼進去存檔。

### 3. 開啟 GitHub Pages

1. 進入儲存庫的「Settings」→「Pages」。
2. 「Build and deployment」的「Source」選 **GitHub Actions**。

### 4. 手動執行第一次

1. 點上方「Actions」分頁，左側選「Update news」。
2. 按右邊的「Run workflow」→「Run workflow」。
3. 等約 1 到 2 分鐘，出現綠色打勾表示完成。
4. 回到「Settings」→「Pages」，上方會顯示網站網址，通常是 `https://你的帳號.github.io/儲存庫名稱/`。

如果執行失敗，或頁面沒有出現新聞，請看「常見問題」。

## 二、日常使用

- 網站每天自動更新，不需要做任何事。
- 想立刻更新：到「Actions」→「Update news」→「Run workflow」。
- 網頁最下方的「來源抓取狀態」可以看每個來源最近一次是否成功。

## 三、調整設定

### 新增或停用來源

編輯 `sources.json` 的 `sources`：

```json
{
  "id": "my-source",
  "name": "顯示名稱",
  "market": "tw",
  "url": "RSS 網址",
  "enabled": true,
  "filter": "none",
  "color": "#2F7DD1"
}
```

- `market`：`tw` 是台股與台灣財經，`global` 是美股與國際。
- `filter`：`none` 全部保留；`finance` 只保留標題或摘要含財經關鍵字的文章（綜合新聞的國際版建議用這個）。
- `enabled`：`false` 就不會抓取。
- 清單中已有幾個「待驗證」的來源（鉅亨網、經濟日報、工商時報），找到可用的 RSS 網址後，填入 `url` 並改成 `enabled: true`。

### 調整主題與關鍵字

`sources.json` 的 `topics` 是主題標籤與對應關鍵字，可以自由增減。標題含關鍵字就會被貼上該主題。`finance_keywords` 是 `filter: finance` 用來判斷是否為財經新聞的額外關鍵字。

### 調整更新時間

編輯 `.github/workflows/update-news.yml` 的 `cron`。GitHub 使用 UTC 時間，台灣時間減 8 小時。例如台灣時間 15:00（收盤後）是 `0 7 * * *`。排程可能延遲數分鐘到數十分鐘，屬於正常現象。

### 調整保留天數

`sources.json` 的 `keep_days`（預設 14 天）與 `max_items_per_source`（每個來源每次最多取幾則）。

## 常見問題

**Actions 執行到「Save news.json」失敗，出現權限錯誤**
到「Settings」→「Actions」→「General」→「Workflow permissions」，選「Read and write permissions」後儲存，再重新執行。

**執行到「Deploy to GitHub Pages」失敗**
確認第 3 步 Pages 的 Source 已選「GitHub Actions」。

**網頁顯示「還沒有新聞資料」**
還沒成功執行過一次，請照第 4 步手動執行。

**某個來源顯示抓取失敗**
看網頁底部「來源抓取狀態」的錯誤訊息。可能是網址有變、網站暫時擋掉自動抓取，或網站沒有提供 RSS。其他來源不受影響。

**網頁更新後看到舊資料**
瀏覽器有快取，按重新整理，或用無痕視窗開啟。

## 注意事項

- 本站只整理標題與原文連結，文章版權屬於各新聞媒體。未來公開時，建議在各來源的使用條款允許的範圍內使用 RSS。
- 目前不支援訪客在網頁上自行貼網址新增來源，這需要後端與資料庫，之後公開時再評估。
