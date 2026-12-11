# 另存圖片類型

Chrome／Edge 桌面版擴充功能（Manifest V3）。在網頁圖片上按右鍵，即可將圖片另存為 **JPG、PNG、WebP 或 PDF**，並提供放大預覽、縮放、拖曳、旋轉、複製、下載與全螢幕等工具。所有轉檔都在瀏覽器本機完成，圖片不會上傳至第三方服務。

- 版本：1.1.0
- 授權：MIT License
- 支援：Chrome／Edge（Manifest V3，桌面版）

## 功能

- **多格式另存**：在圖片上按右鍵，選擇「另存圖片類型」，再選 JPG、PNG、WebP 或 PDF。
- **放大檢視**：右鍵選單提供「放大檢視圖片」，可重設大小、旋轉、複製、選擇格式下載、全螢幕與關閉。
- **縮放與平移**：預覽時可用滑鼠滾輪縮放，並按住滑鼠左鍵拖曳圖片。
- **本機轉檔**：所有轉檔在瀏覽器內完成，不經伺服器，兼顧隱私與速度。
- **輕量無依賴**：純 HTML／JavaScript 實作，無第三方套件。

## 安裝

### 從 GitHub Release 安裝

1. 下載 Release 中的 `web-saveimgastype-01-1.1.0.zip` 並解壓縮。
2. 在 Chrome 開啟 `chrome://extensions/`，或在 Edge 開啟 `edge://extensions/`。
3. 開啟「開發人員模式」，點選「載入未封裝項目」（Edge：「載入解壓縮」）。
4. 選擇解壓縮後的資料夾（內含 `manifest.json`）。

### 從原始碼載入

1. 開啟 `chrome://extensions` 或 `edge://extensions`。
2. 開啟「開發人員模式」。
3. 選擇「載入解壓縮的擴充功能」，指定本專案根目錄。

## 使用

1. 在網頁圖片上按右鍵，選擇「另存圖片類型」。
2. 選擇 JPG、PNG、WebP 或 PDF，瀏覽器會自動下載轉檔後的圖片。
3. 或選擇「放大檢視圖片」，使用右上角工具列重設大小、旋轉、複製、選擇格式下載、全螢幕或關閉。

右鍵選單建立於擴充功能安裝或更新時；若剛載入擴充功能後看不到選單，重新整理目標網頁即可。詳細說明請見 [使用說明](docs/usage.md)。

部分圖片受跨來源（CORS）限制而無法讀取，此時會提示改用預覽工具或下載原圖。

## 專案結構

```text
manifest.json     Manifest V3 設定
background.js     背景 service worker：建立右鍵選單、轉檔與下載
content.js        內容腳本：圖片預覽、縮放、拖曳、旋轉與轉檔
icons/            工具列與擴充功能圖示
docs/             使用說明與隱私權政策
```

## 隱私

本擴充功能不需要額外的網路權限，轉檔全在本機完成，不收集、不傳送或分享任何瀏覽資料。詳見 [隱私權政策](docs/privacy-policy.md)。

## 授權

本專案以 [MIT License](LICENSE) 釋出，Copyright (c) 2026 mark216tw。

## 變更紀錄

請參閱 [CHANGELOG.md](CHANGELOG.md)。
