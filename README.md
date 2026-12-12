# 另存圖片類型

Chrome／Edge 桌面版擴充功能（Manifest V3）。在網頁圖片上按右鍵，選擇「另存圖片類型」，即可直接下載 **JPG、PNG、WebP 或 PDF**。所有轉檔都在瀏覽器本機完成，圖片不會上傳至第三方服務。

- 版本：3.0.0
- 授權：MIT License
- 支援：Chrome／Edge（Manifest V3，桌面版）

## 功能

- **多格式另存**：從圖片右鍵選單選擇 JPG、PNG、WebP 或 PDF，即可轉檔下載。
- **社群網頁**：支援 Instagram、Facebook、Threads、X 與 Facebook Messenger 的貼文或聊天圖片。遇到圖片覆蓋層時，可使用同名的「另存圖片類型」備援選單。
- **下載原圖**：單張圖片無法轉檔時，可選擇下載原圖。
- **本機轉檔**：所有轉檔在瀏覽器內完成，不經伺服器，兼顧隱私與速度。
- **輕量無依賴**：採用 JavaScript 與瀏覽器內建 API，無第三方套件。

## 安裝

### 從 GitHub Release 安裝

1. 下載 [GitHub Release](https://github.com/mark216tw/web-saveimgastype-01/releases/tag/v3.0.0) 中的 `web-saveimgastype-01-3.0.0.zip` 並解壓縮。
2. 在 Chrome 開啟 `chrome://extensions/`，或在 Edge 開啟 `edge://extensions/`。
3. 開啟「開發人員模式」，點選「載入未封裝項目」（Edge：「載入解壓縮」）。
4. 選擇解壓縮後的資料夾（內含 `manifest.json`）。

若已載入舊版，請以新版本檔案覆蓋原資料夾，再到擴充功能管理頁點選「重新載入」，並重新整理原本開啟的網頁。

### 從原始碼載入

1. 開啟 `chrome://extensions` 或 `edge://extensions`。
2. 開啟「開發人員模式」。
3. 選擇「載入解壓縮的擴充功能」，指定本專案根目錄。

## 使用

1. 在網頁圖片上按右鍵，選擇「另存圖片類型」→ JPG、PNG、WebP 或 PDF。
2. 在支援的社群網頁上，即使圖片有覆蓋層，也可以在圖片位置按右鍵，選擇「另存圖片類型」。

右鍵選單建立於擴充功能安裝或更新時；若剛載入擴充功能後看不到選單，重新整理目標網頁即可。詳細說明請見 [使用說明](docs/usage.md)。

## 專案結構

```text
manifest.json     Manifest V3 設定
background.js     背景 service worker：建立右鍵選單與下載
content.js        內容腳本：單張圖片轉檔
social-images.js  社群網站識別與圖片篩選
icons/            工具列與擴充功能圖示
docs/             使用說明與隱私權政策
```

## 隱私

本擴充功能只在轉檔時讀取來源圖片，轉檔全在本機完成，不會上傳圖片。詳見 [隱私權政策](docs/privacy-policy.md)。

## 授權

本專案以 [MIT License](LICENSE) 釋出，Copyright (c) 2026 mark216tw。

## 變更紀錄

請參閱 [CHANGELOG.md](CHANGELOG.md)。
