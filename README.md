# 💰 我的記帳本 (Accounting System)

一款輕量、溫暖配色且支援跨裝置雲端同步的**個人消費管理 Web 應用程式**。採用純原生 ES Modules 模組化架構，免安裝打包工具即可直接部署於 GitHub Pages；支援多帳本管理、表格標題欄直覺排序與篩選（多類別複選／內容／時間／價格區間）、類別圓餅圖視覺化、地圖選點定位、深淺色主題切換與自選時段 CSV/JSON 匯出入，並針對電腦與手機瀏覽器進行響應式（RWD）介面最佳化。

---

## ✨ 功能特色

### 1. 核心記帳與多帳本管理
- **多帳本切換**：支援建立、切換與刪除多個獨立帳本（例如：`預設`、`旅遊`、`日常開銷`），帳本結構會與雲端雙向同步，並自動修復幽靈帳本與舊版路徑資料。
- **完整 CRUD 操作**：支援新增、檢視詳情、編輯、一鍵複製（快速建立相似消費）與刪除記錄。
- **快捷輸入設計**：內建 `+100`、`+500`、`+1000` 快捷金額累加按鈕，自動帶入當下日期時間。
- **不計入總額標記**：可勾選「不計入消費總數」（顯示 `🚫 不計總和` 標籤），方便記錄代墊款、押金或特殊不列入統計的支出。
- **9 大預設類別**：涵蓋 `餐飲`、`交通`、`購物`、`娛樂`、`房租`、`醫療`、`生活費`、`學費`、`其他`，各配專屬柔和色系標籤。

### 2. 表格欄位標題欄直覺排序與篩選
- **精簡直覺介面**：移除多餘的外部篩選列，直接在「歷史消費記錄」欄位標題小字（`類別`、`消費內容`、`消費時間`、`消費金額`）旁整合**排序按鈕**與**下拉篩選面板**：
  - **📂 類別多選篩選**：支援**同時勾選多個消費類別**（附「全選」與「重設」快捷鍵），按鈕旁即時顯示已選類別數量。
  - **🔍 消費內容篩選**：即時過濾消費內容或地點關鍵字（與頂部搜尋框雙向同步），並可依文字排序。
  - **📅 消費時間篩選**：支援 `全部`、`今日`、`本週`、`本月`、**指定單一月份**或**自訂起訖日期區間**，並可切換時間升／降序。
  - **💰 消費金額（價格）篩選**：支援設定**最低金額 ～ 最高金額**區間與快捷金額範圍（`≤ 100`、`100 ~ 500`、`500 ~ 1000`、`≥ 1000`），並可依金額高低排序。
- **自訂月份選擇器**：解決各瀏覽器原生月曆預設直接按確認無法觸發的問題，喚出後預設選中當月，直接點擊「✔ 確認查看」即可立即篩選。
- **已套用篩選標籤列**：有套用篩選時自動於記錄表頭上方顯示條件標籤，支援單項移除或「↺ 清除全部篩選」。

### 3. 統計儀表板與圖表分析
- **即時數據卡片**：顯示當前篩選條件下的「總消費次數」、「總消費金額（NTD）」以及「本頁金額」。
- **消費類別圓餅圖**：整合 **Chart.js**，自動統計各類別支出佔比與金額（自動排除標記為「不計入總數」之項目）。

### 4. 地圖選點與 GPS 定位
- 整合 **Leaflet** 與 **OpenStreetMap** 地圖介面。
- 新增或編輯記錄時，可開啟地圖點擊選取消費位置，或點擊「📍 當前位置」使用瀏覽器 GPS 定位，並透過 Nominatim 反向地理編碼自動帶入詳細地址。

### 5. 雲端同步、離線快取與自選時段匯出入
- **Google 帳號雲端同步**：透過 **Firebase Authentication** 進行 Google 登入，每位使用者的記帳資料依專屬 `UID` 獨立儲存於 **Cloud Firestore**；亦提供「🔄 重新同步」按鈕可隨時手動拉取最新雲端帳目。
- **網路防卡死與本機雙模式**：
  - 內建 `experimentalAutoDetectLongPolling` 與連線逾時保護，解決校園網路／行動網路環境下 WebChannel 卡住讀不出資料的問題；網路異常時自動退回顯示本機快取。
  - **未登入本機模式**：即使不登入雲端帳號，也能直接在瀏覽器 `localStorage` 中新增、編輯、刪除與切換帳本。
- **自選時段與範圍匯出（CSV / JSON）**：
  - 點擊「📤 匯出」可自由選擇**匯出帳本範圍**（目前帳本／全部帳本合併）、**檔案格式**（Excel 相容 UTF-8 BOM CSV 或 JSON）以及**匯出時段**（`全部時間`、`指定單一月份`、`自訂起訖日期區間` 含今日／本週／本月／近 30 天／今年快捷鍵、或 `目前畫面篩選結果`），並即時預覽預計匯出筆數與總金額。
- **高速批次匯入**：支援匯入 `.csv` 或 `.json` 格式的歷史帳目（雲端模式採用 Firestore `writeBatch` 批次寫入，相容中文「上午／下午」時間格式）。

### 6. 個人化與手機版響應式體驗
- **深色 / 淺色模式**：一鍵切換護眼深色模式與暖米黃淺色模式，圖表配色自動同步。
- **字體大小調整**：桌面版提供 `14px` ～ `21px` 無段滑桿調整全域字級。
- **行動端專屬設計**：小螢幕自動轉換為兩行式頂欄、橫向可滑動欄位篩選列、卡片式帳目列表與底部抽屜式（Bottom Sheet）彈窗，並支援 iOS 安全區域（`safe-area-inset`）。

---

## 🛠️ 技術棧 (Tech Stack)

| 類別 | 使用技術 |
| :--- | :--- |
| **前端核心** | HTML5、CSS3（CSS Variables / Grid / Flexbox）、原生 JavaScript（ES Modules） |
| **雲端後端 (BaaS)** | Firebase v11.6.1（Firebase Authentication、Cloud Firestore） |
| **資料視覺化** | [Chart.js v4.4.7](https://www.chartjs.org/) |
| **地圖與地理編碼** | [Leaflet v1.9.4](https://leafletjs.com/) + OpenStreetMap + Nominatim Reverse Geocoding API |
| **部署平台** | GitHub Pages（純靜態部署，免建置編譯步驟） |

---

## 📂 專案目錄結構

專案採用原生 ES Modules 模組化拆分架構，各檔案職責清晰且可直接部署至靜態伺服器：

```text
accouting/
├── index.html          # 主頁面 HTML 結構、表格標題篩選面板與各功能彈窗 (Modals)
├── README.md           # 專案中文詳細說明文件
├── css/
│   └── style.css       # 全域主題變數、深淺色模式、表格篩選 Popover 與手機響應式 (RWD) 設計
└── js/
    ├── config.js       # Firebase 設定、消費類別與配色常數、分頁與儲存鍵值設定
    ├── firebase.js     # Firebase 初始化（含 Long-Polling 與逾時保護）、Google 登入與 Firestore 讀寫封裝
    ├── ui.js           # 全域狀態管理、localStorage 快取、多選類別/價格/時間/內容篩選引擎與 DOM 渲染
    ├── widgets.js      # Chart.js 圓餅圖繪製、Leaflet 地圖選點定位、自選時段 CSV/JSON 匯出與匯入解析
    └── main.js         # 應用程式入口：啟動流程、自訂月份選擇器、匯出預覽與所有互動事件綁定
```

---

## 🚀 快速開始

### 本地端執行
由於專案使用了原生 ES Modules（`<script type="module" src="./js/main.js">`），瀏覽器基於 CORS 安全規範不允許直接以 `file://` 雙擊開啟模組，請透過任意本地 HTTP 伺服器啟動：

1. **使用 VS Code Live Server 擴充套件**（推薦）：
   - 在 `index.html` 按右鍵 → 選擇 **Open with Live Server**。
2. **或使用 Python 內建伺服器**：
   ```bash
   python -m http.server 5500
   ```
   接著在瀏覽器開啟 `http://localhost:5500`。

### 部署至 GitHub Pages
1. 將所有檔案（`index.html`、`css/`、`js/`、`README.md`）推送至 GitHub 儲存庫。
2. 前往 GitHub Repo → **Settings** → **Pages**。
3. 在 **Build and deployment** 選擇 `Deploy from a branch`，分支選擇 `main`（目錄 `/ (root)`）並儲存。
4. 到 **Firebase Console** → **Authentication** → **Settings** → **Authorized domains（已授權網域）**，確保已加入 `<你的帳號>.github.io`。

---

## 🔐 Firebase 設定與資安防護指南

### 1. 啟用 Firebase 服務
1. 前往 [Firebase Console](https://console.firebase.google.com/) 建立或開啟專案。
2. **Authentication**：進入 `Sign-in method`，啟用 **Google** 登入提供者。
3. **Firestore Database**：建立資料庫，並設定下方的安全性規則。

### 2. Firestore 安全性規則 (Security Rules)
`js/config.js` 中的 `FIREBASE_CONFIG`（含 `apiKey`）屬於公開的專案識別資訊，必須保留於前端檔案中以便手機與各裝置瀏覽器連線；**真正的資料存取權限是由 Firestore Security Rules 嚴格把關**。請在 Firebase Console → **Firestore Database** → **Rules** 設定以下規則，確保只有登入者本人能讀寫自己的資料：

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // 僅允許已登入使用者讀寫自己 UID 底下的所有帳本與記錄
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

### 3. Google Cloud API Key 網域白名單（建議開啟）
為了防止他人將你的 Firebase Web `apiKey` 複製到其他網站呼叫，可至 [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials)：
1. 點選對應的 **Browser key (auto created by Firebase)**。
2. 在 **Application restrictions** 選擇 **Websites**。
3. 新增允許的網域：
   - `https://yyyyyy-kc.github.io/*`
   - `http://localhost:*`
   - `http://127.0.0.1:*`

---

## 🗄️ Firestore 資料結構

```text
users (集合)
 └── {uid} (使用者 ID)
      └── books (子集合)
           └── {bookName} (帳本文件，例如 "預設", 欄位: { name: "預設", createdAt })
                └── records (子集合)
                     └── {recordId} (單筆消費記錄文件)
                          ├── amount: Number           // 消費金額 (NTD)
                          ├── category: String         // 消費類別 (如 "餐飲")
                          ├── content: String          // 消費內容描述
                          ├── time: String             // 消費時間 (ISO 8601 字串)
                          ├── location: String         // 消費地點或地址
                          ├── excludeFromTotal: Boolean// 是否不計入總額統計
                          ├── createdAt: String        // 建立時間 (ISO 8601)
                          └── updatedAt: String        // 最後修改時間 (選填)
```

---

## 📥 匯入格式說明

支援匯入 **CSV** 或 **JSON** 檔案：

### CSV 格式範例
第一列須為標題列（支援與匯出格式相同之中文欄位名稱，時間欄位亦相容 `YYYY/MM/DD 上午/下午HH:mm`）：
```csv
消費內容,消費金額,消費時間,消費地點,消費類別,不計入總數
午餐便當,120,2026/09/25 12:30,台北市大安區,餐飲,否
捷運通勤,35,2026/09/25 08:50,台北車站,交通,否
幫朋友代墊門票,800,2026/09/26 19:00,台北小巨蛋,娛樂,是
```

### JSON 格式範例
須為物件陣列（支援英文鍵名 `content` / `amount` / `time` / `location` / `category` / `excludeFromTotal` 或對應中文鍵名）：
```json
[
  {
    "content": "午餐便當",
    "amount": 120,
    "time": "2026-09-25T04:30:00.000Z",
    "location": "台北市大安區",
    "category": "餐飲",
    "excludeFromTotal": false
  }
]
```
