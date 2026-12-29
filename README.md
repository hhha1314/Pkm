# 李鹏飞知识管理 PKM（网页版 · 复刻微信小程序界面）

纯前端静态网页版 PKM，可部署到 **GitHub Pages**，数据保存在浏览器 `localStorage`（单设备、无需后端、无需登录）。
页面按微信小程序版复刻：底部 4 个 tab（首页 / 知识库 / 复习中心 / 我的）+ 复习答题、记录知识、知识详情、数据备份、使用说明。
原学习中心的计时、学习时长和日历入口已从用户界面移除；历史学习记录继续保留在本地数据中，并随备份导出/导入，不改变数据结构。

## 页面

| 页面 | 说明 |
|---|---|
| 首页 | 问候语、Hero、搜索、知识总量/本周新增/待复习、八大知识领域（双列卡片）、最近添加、记录知识 FAB |
| 知识库 | 搜索、领域 chips、筛选（标签）、排序、结果数、笔记卡片列表 |
| 我的 | 个人头像卡、知识统计、本地保存状态、复习入口、数据备份、使用说明 |
| 复习中心 | 五个模块：知识复习、每日选择题、豆包主观问答、错题重练、随时练；保留今日待复习、随时练、错题本、逾期、已掌握内部 tab 与每日题量设置 |
| 复习答题 | 七维出题、选择判分、显示正确答案/解析、下一题、本轮完成统计 |
| 记录 / 编辑知识 | 标题、所属领域、原文内容、七维内容（输入/沉淀/输出三组）、标签、下次复习日期 |
| 知识详情 | 七维完整度、复习这条知识（未掌握/需要巩固/已掌握/自定义日期）、原文、七维内容、标签 |
| 数据备份与恢复 | 导出 JSON、导入 JSON、清空本地数据 |
| 使用说明 | 七维模型说明、常见问题、数据隐私 |

## 目录

```
pkm-web/
  index.html       入口页
  style.css        页面样式（由小程序 wxss 等比转换并加页面作用域）
  taxonomy.js      8 大领域 + 七维模型 + 排期常量
  storage.js       localStorage 数据层 + JSON 导出/导入（兼容旧微信备份/NDJSON）
  questions.js     出题 / 判分 / 全文搜索
  app.js           路由与页面交互逻辑
  assets/tabbar/   底部 tabbar 图标（来自小程序 assets）
  icons/           专属桌面图标（favicon / apple-touch-icon / manifest 图标）
  manifest.webmanifest  PWA 清单（添加到主屏幕时使用）
  README.md
  smoke-test.js / storage-test.js / p5-test.js / p5-4-test.js / daily-quiz-test.js / nav-test.js  本地自测
```

## 本地运行

直接浏览器打开 `pkm-web/index.html`；或使用静态服务器：

```bash
cd pkm-web
python -m http.server 8080
# http://localhost:8080
```

## 部署到 GitHub Pages

1. 把 `pkm-web/` 里的**全部文件和 `assets` 目录**上传到 GitHub 仓库根目录（覆盖同名文件）。
2. 仓库 `Settings → Pages` → `Source: Deploy from a branch` → Branch `main` → `/ (root)`。
3. 等待 1~2 分钟，访问 `https://<用户名>.github.io/<仓库名>/`。
4. 手机/电脑如果还是旧页面，地址后加 `?v=2` 或强制刷新清缓存。

## 数据与导入说明

- 数据只保存在当前浏览器 `localStorage`（`pkm_web_v1`），换设备/清缓存前请先导出备份。
- 导出格式：`pkm-backup` JSON，含 `data.notes`、`data.review_records`、`data.learning_records`。
- 导入兼容：
  - 网页版/微信旧备份标准 JSON（`data.notes` / `data.review_records` / `data.learning_records`）
  - 纯 JSON 数组
  - 每行一条 JSON（NDJSON / JSONL，云数据库控制台导出常见）
  - 多个 JSON 拼接、带 BOM 头、单条知识对象
- 旧备份中的 `_id` 会自动转为 `id`；ISO 日期时间自动规范为 `YYYY-MM-DD`。
- 复习规则：答对 → 需要巩固（+7 天）；答错 → 未掌握（+1 天）；已掌握再答对 → +30 天。

## 本地自测

```bash
node pkm-web/smoke-test.js      # 出题/判分/搜索（23）
node pkm-web/storage-test.js    # 存储/导入导出/旧备份兼容（46）
node pkm-web/p5-test.js         # 关系类型（13）
node pkm-web/p5-4-test.js       # 知识关联页面（9）
node pkm-web/daily-quiz-test.js # 今日选择题（10）
node pkm-web/nav-test.js        # 第二期导航回归（14）
```

## 专属桌面图标

- 图标设计：采用用户提供的新 Logo（翻开的书 + 知识树/思维节点，蓝白渐变），已裁圆角外边并生成各尺寸。
- 源图保存在 `icons/logo-source.png`。
- 已接入：`index.html` 的 favicon / apple-touch-icon / manifest 元信息，`manifest.webmanifest`。
- 手机添加到主屏幕：iOS Safari 分享 → 添加到主屏幕；Android Chrome 菜单 → 添加到主屏幕/安装应用。
- 电脑快捷方式：可把快捷方式图标改为 `icons/favicon.ico`。
- 完整尺寸：`icons/icon-1024.png`、`icon-512.png`、`icon-192.png`、`apple-touch-icon.png`（180）、`favicon-32.png`、`favicon-48.png`、`favicon.ico`、`maskable-512.png`、`maskable-192.png`。
