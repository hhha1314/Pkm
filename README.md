# 李鹏飞知识管理 PKM（网页版 · 复刻微信小程序界面）

纯前端静态网页版 PKM，可部署到 **GitHub Pages**，数据保存在浏览器 `localStorage`（单设备、无需后端、无需登录）。
页面按微信小程序版复刻：底部 4 个 tab（首页 / 知识库 / 复习中心 / 我的）。主要页面和入口还包括知识详情、知识图谱、复习答题、每日选择题、错题本与错题重练、主观问答训练记录、待确认知识关联、记录/编辑知识、数据备份与恢复、使用说明。
功能覆盖知识记录与七维整理、知识关联与待确认关联、每日知识探索、今日复习总览、薄弱知识优先复习、每日选择题、错题重练、豆包主观问答训练及训练记录。
知识图谱从知识详情的“关系图”入口进入，不是底部导航 tab。
历史学习记录继续保留在本地数据中，并随备份导出/导入。

## 页面

| 页面 | 说明 |
|---|---|
| 首页 | 问候语、Hero、搜索、知识总量/本周新增/待复习、八大知识领域（双列卡片）、每日知识探索、最近添加、记录知识 FAB |
| 知识库 | 搜索、领域 chips、筛选（标签）、排序、结果数、笔记卡片列表 |
| 我的 | 个人头像卡、知识统计、本地保存状态、复习入口、数据备份、使用说明 |
| 复习中心 | 今日复习总览、薄弱知识优先复习、待确认知识关联入口；五个模块：知识复习、每日选择题、豆包主观问答、错题重练、随时练；保留今日待复习、随时练、错题本、逾期、已掌握内部 tab 与每日题量设置。“豆包主观问答”模块进入主观问答训练记录 |
| 复习答题 | 七维出题、选择判分、显示正确答案/解析、下一题、本轮完成统计 |
| 每日选择题 | 每日题组、选项判分、答题记录；答错加入错题本，并写入独立的每日选择题记录 |
| 错题本 / 错题重练 | 错题查看、独立重练和历史记录；重练结果独立保存，不修改正式复习记录 |
| 主观问答训练记录 | 由复习中心“豆包主观问答”模块进入；记录独立的主观问答训练，可新增、编辑、删除，不改变正式复习计划 |
| 待确认知识关联 | 从复习中心入口进入；对待确认知识关联执行确认或拒绝 |
| 记录 / 编辑知识 | 标题、所属领域、原文内容、七维内容（输入/沉淀/输出三组）、标签、下次复习日期 |
| 知识详情 | 七维完整度、复习掌握程度（未掌握/需要巩固/已掌握/自定义日期）、原文、七维内容、标签、关联知识、“关系图”入口、豆包主观问答训练卡（发起训练） |
| 知识图谱 | 从知识详情“关系图”入口进入，不是底部导航 tab；以当前知识为中心展示一跳/两跳关系、领域筛选、节点信息，只读 |
| 数据备份与恢复 | 导出 JSON、导入 JSON、清空本地数据 |
| 使用说明 | 七维模型说明、常见问题、数据隐私 |

## 目录

```
仓库根目录/
  index.html
  style.css / p4.css / p5.css / network.css / daily-quiz.css
  taxonomy.js / relationTypes.js / storage.js / questions.js / doubao.js
  network.js / network-ui.js / app.js
  assets/tabbar/
  icons/
  manifest.webmanifest
  README.md
  *-test.js       18 个本地测试文件
```

## 本地运行

直接打开 `index.html`；或在仓库根目录启动静态服务器：

```bash
python -m http.server 8080
# http://localhost:8080
```

## 部署到 GitHub Pages

1. 将仓库根目录中的全部文件和 `assets/`、`icons/` 等静态资源部署到 GitHub 仓库根目录。
2. 仓库 `Settings → Pages` → `Source: Deploy from a branch` → Branch `main` → `/ (root)`。
3. 等待 1~2 分钟，访问 `https://<用户名>.github.io/<仓库名>/`。
4. 如仍看到旧页面，强制刷新或使用带查询参数的页面 URL。静态资源已通过 `?v=` 查询参数区分版本。

## 数据与导入说明

- 数据只保存在当前浏览器 `localStorage`，使用以下命名空间：
  - `pkm_web_v1`：知识、复习记录、训练记录、关联、设置等主数据。
  - `dailyQuizRecords`：每日选择题记录。
  - `wrongBookRetrySessions`：错题重练独立会话和历史。
- 导出格式为 `pkm-backup` JSON，包含：
  - `data.notes`
  - `data.review_records`
  - `data.brief_review_records`
  - `data.qa_records`
  - `data.relations`
  - `data.learning_records`
  - `web.settings`
  - `web.dailyTask`
  - `web.dailyQuizRecords`
  - `web.wrongRetrySessions`
- 历史学习记录保留在数据中，并随备份导出/导入。
- 导入兼容：
  - 网页版/微信旧备份标准 JSON（`data.notes` / `data.review_records` / `data.learning_records`）
  - 纯 JSON 数组
  - 每行一条 JSON（NDJSON / JSONL，云数据库控制台导出常见）
  - 多个 JSON 拼接、带 BOM 头、单条知识对象
- 旧备份中的 `_id` 会自动转为 `id`；ISO 日期时间自动规范为 `YYYY-MM-DD`。
- 复习规则：答对 → 需要巩固（+7 天）；答错 → 未掌握（+1 天）；已掌握再答对 → +30 天。

## 本地自测

在仓库根目录执行：

```bash
node smoke-test.js                        # 出题/判分/搜索（23）
node storage-test.js                      # 存储/导入导出/旧备份兼容（46）
node p5-test.js                           # 关系类型（13）
node p5-4-test.js                         # 知识关联页面（9）
node daily-quiz-test.js                   # 每日选择题（20）
node nav-test.js                          # 导航与豆包/详情回归（17）
node wrong-book-test.js                   # 错题本记录（41）
node wrong-book-ui-test.js                # 错题本页面（24）
node wrong-retry-test.js                  # 错题重练（16）
node daily-exploration-test.js             # 每日知识探索（19）
node learning-evidence-test.js             # 学习证据（33）
node learning-priority-test.js             # 薄弱知识优先（43）
node learning-priority-cache-test.js       # 薄弱优先缓存（15）
node learning-priority-ui-test.js          # 薄弱优先页面（16）
node today-review-overview-test.js         # 今日复习总览（34）
node network-test.js                      # 知识图谱数据（66）
node network-ui-test.js                   # 知识图谱布局（47）
node network-page-test.js                 # 知识图谱页面集成（127）
```

合计 18 个测试文件、609 项。

## 专属桌面图标

- 图标设计：采用用户提供的新 Logo（翻开的书 + 知识树/思维节点，蓝白渐变），已裁圆角外边并生成各尺寸。
- 源图保存在 `icons/logo-source.png`。
- 已接入：`index.html` 的 favicon / apple-touch-icon / manifest 元信息，`manifest.webmanifest`。
- 手机添加到主屏幕：iOS Safari 分享 → 添加到主屏幕；Android Chrome 菜单 → 添加到主屏幕/安装应用。
- 电脑快捷方式：可把快捷方式图标改为 `icons/favicon.ico`。
- 完整尺寸：`icons/icon-1024.png`、`icon-512.png`、`icon-192.png`、`apple-touch-icon.png`（180）、`favicon-32.png`、`favicon-48.png`、`favicon.ico`、`maskable-512.png`、`maskable-192.png`。
