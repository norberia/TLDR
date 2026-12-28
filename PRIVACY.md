# TLDR Privacy Policy · 隐私政策

[English](#english) · [简体中文](#简体中文) · [繁體中文](#繁體中文)

## English

**Effective December 28, 2026 · TLDR by [norberia](https://github.com/norberia/TLDR)**

TLDR rewrites headlines and summarizes posts on supported sites. You choose the model service. TLDR has no developer-operated server, analytics, advertising, or tracking SDK. The developer does not receive your API key, reading history, or page content through the extension.

### What happens when you browse

- **Before setup** TLDR does not fetch articles or send page content to a model. **Test connection** sends a built-in weather example to the specified service with your API key and model name. It does not use your open tabs as test data.
- **After you enable TLDR** it reads relevant links and text on supported sites. A headline entering the viewport can trigger an article request and a model call without a click. Hovering or focusing a link can prioritize it. Calls, including tests and retries, may incur charges from your provider.
- **News sites** receive requests for articles whose text TLDR needs. An open article can be read directly. Background fetches omit cookies and the referrer. On Toutiao, TLDR can load a public article in a temporary credentialless frame. The site and resources it loads may receive ordinary network information such as your IP address. A site may count an article request as a visit.
- **Posts** are read from the loaded desktop timeline or post page. TLDR uses account handles, post IDs and numbering locally to identify adjacent parts of the same author's thread. It does not fetch unseen replies. It skips recognized private-message screens, editors and visibly protected posts. Page layouts can change, and these checks cannot guarantee that every restricted post will be recognized. Restrict site access in your browser if you do not want text from a particular site processed.

### Who receives the text

The HTTPS endpoint you configure receives your API key for authentication, model name, instructions specifying the output language, and up to 6,000 characters of extracted article or post text per request. TLDR does not append your browsing history, cookies, page URL, original headline or account handle as separate fields. Names, links and other personal information may appear in the text itself. Like any network service, the endpoint can receive connection information such as your IP address.

If you configure a gateway, it receives the request and may forward it to an upstream model service. Review their terms, retention and processing practices before enabling TLDR. The developer has no access to those systems and cannot delete their records for you.

### What stays in your browser

| Data | Purpose and retention |
| --- | --- |
| Model endpoint, model name and API key | Used to make requests. Encrypted locally until replaced, removed or the extension is uninstalled. |
| News cache | Up to 500 encrypted results with source excerpts. An opaque hash of the language and article URL identifies a result. Timestamps and configuration IDs support expiry. Entries stop being reused after 24 hours and are pruned on writes. Saving or removing settings clears the cache. |
| Post summaries and excerpts | Kept only in the background worker's memory, up to 250 entries. Complete results may be reused for 30 minutes, partial results for one minute. Closing the worker or changing configuration clears them. |
| Token usage | Local calendar date and aggregate counts only, with no request text. The display resets at local midnight. The next update replaces the previous day's record. |

TLDR uses AES-256-GCM for saved model settings and news results. A non-exportable Web Crypto key is stored in the extension's local IndexedDB. This protects the saved records in isolation. Someone who controls your running browser or the whole profile may still be able to use the key. Upgrades from the older plaintext format re-save your settings encrypted and discard the old news cache. TLDR does not sync these records through Chrome Sync.

### Control and deletion

Select **Remove key** in model settings to stop automatic processing and delete the local model configuration and news cache. This does not revoke a key at its provider, cancel requests already sent, or erase provider records. You can revoke the key with the provider, change site access in the browser, or uninstall TLDR to remove its extension storage.

**Limited Use.** TLDR uses and transfers data only to provide the user-facing reading features described here. TLDR does not sell data, use it for advertising or profiling, or use it to train models. Its use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements.

**Contact.** Use the [project issue tracker](https://github.com/norberia/TLDR/issues) for general questions. Issues are public. Never post a key, personal data or private page content. Material changes to these practices will be disclosed before they take effect.

## 简体中文

**2026 年 12 月 28 日生效 · 开发者 [norberia](https://github.com/norberia/TLDR)**

TLDR 在支持的网站上改写新闻标题、总结帖子。模型服务商由你选择。TLDR 没有开发者运营的后端、分析工具、广告或跟踪 SDK。开发者不会通过插件收到你的 API 密钥、浏览记录或网页内容。

### 浏览时会发生什么

- **配置前**，TLDR 不抓取新闻正文，也不向模型发送网页内容。点击「测试连接」时，插件会使用你的密钥、模型名称和一条内置天气示例请求指定的服务，不会使用你打开的网页作为测试数据。
- **启用后**，TLDR 在支持的网站上读取相关链接和文字。标题进入视野就可能触发文章请求和模型调用，无需点击。鼠标悬停或键盘聚焦可让条目优先处理。模型服务商可能对调用收费，测试和重试也可能计费。
- **新闻网站**会收到获取正文所需的文章请求。已经打开的文章可以直接读取。普通后台请求不带 Cookie 和来源页信息。今日头条的公开文章可能通过临时、无凭据的内嵌页面加载。网站和页面加载的资源可能收到 IP 地址等常规网络信息。网站也可能把文章请求计为一次访问。
- **帖子**来自桌面版时间线或帖子页已加载的内容。插件在本机根据账号名、帖子编号和串帖序号关联相邻的同作者续帖，不会请求尚未加载的回复。插件会跳过能识别出的私信页面、编辑框和带保护标志的帖子。网页结构可能变化，无法保证识别所有受限内容。如果不希望处理某个网站的文字，请在浏览器中限制插件对该网站的访问。

### 谁会收到正文

你配置的 HTTPS 接口会收到用于认证的 API 密钥、模型名称、包含输出语言的指令，以及每次最多 6,000 个字符的新闻或帖子正文。插件不会把浏览历史、Cookie、页面网址、原标题或账号名单独附入请求。正文自身可能包含姓名、链接或其他个人信息。接口也可能收到 IP 地址等连接信息。

如果你使用中转服务，中转站会收到请求，并可能转发给上游模型服务商。启用前请了解这些服务的使用条款和数据保留方式。开发者无法访问这些系统或代你删除其中的记录。

### 哪些数据保存在本机

| 数据 | 用途和保留期限 |
| --- | --- |
| 接口地址、模型名称和 API 密钥 | 用于发起请求。加密保存在本机，直至你替换、移除配置或卸载插件。 |
| 新闻缓存 | 最多 500 条加密结果及原文依据。使用输出语言和文章网址的哈希值查找结果，另存时间和配置标识用于判断有效期。24 小时后停止复用，写入时清理。保存或移除配置会清空缓存。 |
| 帖子摘要和原文依据 | 仅缓存在后台进程内存中，最多 250 条。完整摘要最多复用 30 分钟，部分摘要最多复用 1 分钟。后台进程结束或配置改变时清空。 |
| Token 用量 | 只保存本机日期和汇总计数，不含请求正文。显示值在本地午夜归零，下次更新时覆盖前一天的记录。 |

模型配置和新闻结果使用 AES-256-GCM 加密。不可通过 Web Crypto 导出的加密密钥保存在插件自己的 IndexedDB 中。单独取得加密记录无法直接读取内容，但控制整个浏览器配置或运行环境的人仍可能使用密钥。旧版升级时会自动加密保存原配置，并清理旧版未加密的新闻缓存。TLDR 不通过 Chrome 同步这些数据。

### 控制和删除

点击模型设置里的「移除密钥」，即可停止自动处理，并删除本机模型配置和新闻缓存。这不会撤销服务商端的密钥、取消已发出的请求或删除服务商的记录。你可以在服务商处撤销密钥，在浏览器中调整站点权限，或卸载插件以删除其本机存储。

**有限使用承诺。** TLDR 仅为提供上述阅读功能使用和传输数据，不出售数据，不将数据用于广告、用户画像或训练模型。TLDR 对信息的使用遵守 [Chrome 应用商店用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/policies)，包括其中的有限使用要求。

**联系。** 可在 [GitHub 项目反馈区](https://github.com/norberia/TLDR/issues)提出一般问题。反馈区公开可见，请勿发布密钥、个人信息或私人网页内容。若数据处理方式有重大变化，我们会在生效前说明。

## 繁體中文

**2026 年 12 月 28 日生效 · 開發者 [norberia](https://github.com/norberia/TLDR)**

TLDR 會在支援的網站改寫新聞標題、摘要貼文。模型服務商由你選擇。TLDR 沒有開發者營運的後端、分析工具、廣告或追蹤 SDK。開發者不會透過擴充功能收到你的 API 金鑰、瀏覽紀錄或網頁內容。

### 瀏覽時會發生什麼事

- **設定前**，TLDR 不會擷取新聞內文或將網頁內容傳送給模型。「測試連線」會使用你的金鑰、模型名稱和內建的天氣範例向指定服務發出請求，不會以你開啟的網頁作為測試資料。
- **啟用後**，TLDR 在支援的網站讀取相關連結與文字。標題一進入畫面，就可能觸發文章請求及模型呼叫，無需點擊。將滑鼠移到連結上或用鍵盤聚焦，可讓該項目優先處理。模型服務商可能會收費，測試與重試也可能計費。
- **新聞網站**會收到擷取內文所需的文章請求。已開啟的文章可直接讀取。一般背景請求不帶 Cookie 和來源網頁資訊。今日頭條的公開文章可能透過暫時、不帶憑證的內嵌網頁載入。網站和網頁載入的資源可能收到 IP 位址等一般網路資訊。網站也可能將請求計為一次瀏覽。
- **貼文**來自桌面版時間軸或貼文頁已載入的內容。擴充功能在本機根據帳號名稱、貼文編號和串文序號辨識同一作者相鄰的續文，不會請求尚未載入的回覆。擴充功能會略過能辨識的私訊頁面、編輯區和帶有保護標誌的貼文。網頁結構可能改變，無法保證辨識全部受限內容。如果不希望處理某個網站的文字，請在瀏覽器中限制擴充功能存取該網站。

### 誰會收到內文

你設定的 HTTPS 端點會收到用於驗證的 API 金鑰、模型名稱、包含輸出語言的指令，以及每次最多 6,000 個字元的新聞或貼文內文。擴充功能不會另行附上瀏覽紀錄、Cookie、網頁網址、原標題或帳號名稱。內文本身可能包含姓名、連結或其他個人資訊。端點也可能收到 IP 位址等連線資訊。

如果你使用轉接服務，該服務會收到請求，並可能轉傳給上游模型服務商。啟用前請瞭解這些服務的使用條款和資料保留方式。開發者無法存取這些系統或代你刪除其中的紀錄。

### 哪些資料保存在本機

| 資料 | 用途與保留期限 |
| --- | --- |
| API 網址、模型名稱和 API 金鑰 | 用於發出請求。加密儲存在本機，直到你更換、移除設定或解除安裝擴充功能。 |
| 新聞快取 | 最多 500 筆加密結果與原文依據。以輸出語言和文章網址的雜湊值查找結果，另存時間和設定識別碼判斷有效期限。24 小時後停止重用，寫入時清理。儲存或移除設定會清空快取。 |
| 貼文摘要與原文依據 | 只暫存在背景工作程序的記憶體中，最多 250 筆。完整摘要最多重用 30 分鐘，部分摘要最多重用 1 分鐘。背景工作程序結束或設定變更時清空。 |
| Token 用量 | 只儲存本機日期和加總計數，不含請求內文。顯示值在當地午夜歸零，下次更新時覆寫前一天的紀錄。 |

模型設定和新聞結果使用 AES-256-GCM 加密。無法透過 Web Crypto 匯出的加密金鑰儲存在擴充功能自己的 IndexedDB 中。單獨取得加密紀錄無法直接讀取內容，但控制整個瀏覽器設定檔或執行環境的人仍可能使用金鑰。從舊版升級時會自動加密儲存原設定，並清除舊版未加密的新聞快取。TLDR 不會透過 Chrome 同步這些資料。

### 控制與刪除

選取模型設定中的「移除金鑰」，即可停止自動處理，並刪除本機模型設定和新聞快取。這不會撤銷服務商端的金鑰、取消已送出的請求或刪除服務商的紀錄。你可以向服務商撤銷金鑰、在瀏覽器中調整網站權限，或解除安裝擴充功能以刪除本機儲存資料。

**有限使用承諾。** TLDR 僅為提供上述閱讀功能使用和傳輸資料，不出售資料，不將資料用於廣告、建立使用者輪廓或訓練模型。TLDR 對資訊的使用遵守 [Chrome 線上應用程式商店使用者資料政策](https://developer.chrome.com/docs/webstore/program-policies/policies)，包括其中的有限使用要求。

**聯絡。** 可以到 [GitHub 專案回報區](https://github.com/norberia/TLDR/issues)提出一般問題。回報區公開可見，請勿發布金鑰、個人資訊或私人網頁內容。若資料處理方式有重大變更，我們會在生效前說明。
