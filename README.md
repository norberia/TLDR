# <img src="extension/icon48.png" width="32" alt=""> TLDR · 新闻直说

让 AI 先读正文，再决定一篇新闻值不值得点开。TLDR 是一个用于 Chrome 和 Brave 的中文新闻扩展，使用你自己的模型。

> **原标题**　明天突然减 12℃，发生了什么？<br>
> **正文**　市气象台预计，受冷空气影响，明天全市平均气温将下降 12℃，最低气温预计为 5℃。<br>
> **改写示例**　市气象台预计明天全市平均气温下降 12℃

改写后的标题前会显示 <img src="extension/icon16.png" width="14" alt="TLDR 已改写"> 绿色标记。标题在原位置更新，链接保持不变。鼠标停在新标题上可以查看原标题和作为依据的正文片段。没有评分或风格选择。

![Brave 中带有 TLDR 标记的模拟新闻标题](docs/headlines.png)

## 安装

1. [下载源码](https://github.com/norberia/TLDR/archive/refs/heads/main.zip)并解压，或者用 GitHub Desktop 克隆本仓库。
2. 打开 Chrome 的 `chrome://extensions` 或 Brave 的 `brave://extensions`，开启「开发者模式」。
3. 点「加载已解压的扩展程序」，选择仓库里的 **`extension`** 文件夹，其中有 `manifest.json`。无需构建。
4. 从扩展菜单点击 TLDR，填写接口地址、API Key 和模型名称。点击「测试连接」，确认浏览器请求的域名属于你选择的服务，再点「保存」。测试可能产生一次模型费用。
5. 新打开[新浪新闻](https://news.sina.com.cn/)试用。安装前就已打开的新闻页需刷新一次。

更新时，在 GitHub Desktop 拉取最新代码，然后在浏览器的扩展管理页重新加载 TLDR 并刷新新闻页。

<details>
<summary>查看设置页面和接口格式</summary>

<img src="docs/settings.png" width="520" alt="TLDR 设置页，依次填写接口地址、API Key、模型名称">

接口须支持 OpenAI 兼容的 Chat Completions，接受 system 和 user 消息并返回非流式文本。若服务地址为 `https://example.org/v1`，扩展会请求 `https://example.org/v1/chat/completions`。也可以直接粘贴完整的 Chat Completions 地址。

本地服务可用 `http://127.0.0.1:11434/v1` 等地址，填写已安装的模型 ID。服务无需鉴权时密钥留空。服务需允许来自扩展的访问。远程接口要求 HTTPS。
</details>

## 支持范围

第一版适配以下桌面站点的部分新闻链接和文章主标题。首页只识别已知格式的文章地址，不会尝试读取所有外链。

| 站点 | 列表和文章页入口 | 文章路径示例 |
| --- | --- | --- |
| 新浪 | www.sina.com.cn、news.sina.com.cn | …/doc-….shtml |
| 搜狐 | www.sohu.com、news.sohu.com | /a/数字_数字 |
| 网易 | www.163.com、news.163.com | /news/article/….html |

正文不足、站点拒绝请求、需要登录、页面结构变化或模型结果未通过检查时，标题保持原样。部分搜狐和网易正文请求在开发环境中返回过 403。直接打开支持的文章页时，扩展也可以从已显示的正文提取内容。视频、仅图片的新闻和部分动态页面暂不支持。

## 注意力、费用与隐私

- 标题进入视野约 350 毫秒后才开始排队，每页最多同时处理 10 条。快速滚过的标题会跳过。浏览密集的新闻首页仍可能触发多次付费请求。
- 后台获取正文时不带登录 Cookie。已打开的文章页从页面正文取材。最多发送前 6,000 个字符给你配置的模型，未单独附上原标题、链接或浏览历史。只在愿意把相应正文交给服务商时启用。
- 密钥保存在浏览器本机的扩展存储中，未额外加密。结果缓存包括文章地址、生成标题、证据和时间，最多 500 条，24 小时后失效，写入时清理。重新保存配置会清空缓存。卸载扩展可清除本地配置。
- 扩展没有自建后端或遥测。可选网站权限用于连接你指定的模型域名。模型返回的文字不会作为 HTML 执行。
- 证据必须能在正文中找到。程序还会检查部分数字、单位和温度变化表达。这些检查无法证明标题的完整性与正确性，重要信息请核对原文。

## 开发和验证

扩展使用原生 JavaScript 和 Manifest V3，没有运行时依赖。测试需要 Node.js 22 或更高版本。

```sh
npm ci
npx playwright install chromium
npm test
```

测试在隔离的 Chromium 配置中运行，以本地模拟模型和新闻页面验证配置、懒加载、缓存、动态链接、正文提取和失败回退。测试副本预先授予回环地址访问权限，不使用真实密钥，不会访问新闻站点。测试不代表真实模型的生成质量或实时站点可用性。

可设置环境变量 `TLDR_BROWSER` 为 Brave 可执行文件的绝对路径，用临时配置重复同一组测试。

添加站点时，同步检查 [URL 白名单](extension/sites.js)、[页面提取逻辑](extension/content.js)和 [Manifest 权限](extension/manifest.json)，并补充测试。

[MIT License](LICENSE)
