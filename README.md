# LifeLog

在线预览：https://sthowling.github.io/Pigg/ 。iPhone 请使用 Safari 打开，再通过分享菜单添加到主屏幕。

面向个人的训练记录 PWA。原生 JavaScript、IndexedDB、静态托管，无运行依赖、构建步骤、服务器数据库或 LLM API。

## 第一阶段进度

当前交付版本为 **v0.1.8**。核心训练记录闭环和 119 个中英文动作已实现，真实 Hevy 历史转换及手机导入已确认成功；当前重点为真机离线、安装更新、性能和至少四次实际训练验收。完整状态见 [第一阶段进度报告](doc/phase-i-progress.md) 与 [验收清单](doc/validation-checklist.md)。

## 本地启动

```shell
python -m http.server 8080
```

在电脑访问 http://localhost:8080。首页可开始空白训练，也可在数据页导入 [Day A 和 Day B 示例](examples/training_plan.json)。计划页支持上传 JSON 文件或粘贴内容，可导入单个计划对象或完整计划数据包；校验确认后保存，新编辑生成新版本。数据页可编辑 Profile 和动作定义；动作库默认折叠，点击标题展开。

训练页支持重量、次数、时长、距离、单侧记录、RIR 快选、热身组、临时增删和排序、取消完成、自动保存和恢复。历史页支持筛选、修正、补录、删除。数据页支持计划导出、分析导出、剪贴板复制、完整备份恢复。

训练结束可选择保存、放弃本次录入或继续训练。放弃会删除本次草稿及已录入组，不必先保存再删除；已单独保存的计划版本仍保留。

添加或替换动作时可搜索中文、英文和别名，并按器械与肌群筛选；可选插入位置，动作旁提供“在此后添加”和上下移动。数据页动作库也支持器械、肌群、状态组合筛选。

修改训练动作编排后会询问是否更新计划，也可选择仅本次训练；确认后保存计划新版本，历史训练仍引用原始版本。已有目标保留，新动作不从实际记录猜测目标重量、次数或 RIR。结束训练时也可同时保存编排。

按计划开始训练时可选择继承上次表现或使用计划目标。继承模式下兼容的历史重量、次数等优先；缺失字段回退计划目标。本次选择不更新计划，RIR 仍需重新记录。

同源只允许一个编辑标签页。查看“已保存”后再关闭页面；写入失败会明确提示。个人数据保留在当前浏览器，不会自动出现在另一个浏览器、设备或主屏幕应用中，跨环境先备份再恢复。

## iPhone Safari

应用必须托管于 HTTPS 静态地址，再通过 Safari 的分享菜单添加到主屏幕。电脑的 localhost 只用于电脑开发，手机上的 localhost 不指向这台电脑。首次联网加载后等待资源缓存，再验证离线启动与训练。

发布时上传 index.html、manifest.json、sw.js、icon.svg、PNG 图标以及 css、js、schemas；建议同时上传 examples 和 doc，便于查阅数据说明。可运行 `python scripts/package_release.py` 生成仅含公开应用资源和文档的 ZIP。生成包不会包含 IndexedDB 数据、测试输出或个人迁移文件。

页面顶部显示版本号和“检查更新”。检测到新版后点击“使用新版本”，应用会等待训练写入完成，再刷新到新版；进行中的训练会先请求确认。编辑中的 JSON 草稿会在当前标签页恢复。重新联网及回到前台时也会检查更新。

每次发布同步修改 updates.js 的 APP_VERSION 与 sw.js 的 CACHE。新版资源全部缓存成功后接管后续请求，当前训练页面由用户决定何时刷新；升级只清理旧应用资源缓存，不删除 IndexedDB。首次从缺少更新入口的旧版升级时，在原浏览器访问 https://sthowling.github.io/Pigg/update.html ，确认顶部显示最新版本号后使用新的更新入口。升级页不缓存，也不删除本地训练数据。

目前已在桌面 Chromium 和 WebKit 自动验证关键流程。WebKit 测试不等同于 iPhone 真机验收，后者仍需实际验证安装、Safari 文件下载、主屏幕启动和存储保留。

## 数据交换

- [中英文动作库](doc/exercise-library.md)
- [数据格式](doc/data-format.md)
- [JSON Schema](schemas/data.schema.json)
- [外部 LLM 工作流程](doc/llm-workflow.md)
- [Hevy 映射模板](examples/hevy-mapping.json)
- [验收状态](doc/validation-checklist.md)

Hevy 转换使用 Python 标准库，需核对实际文件列名与计数语义。无时区记录必须显式指定命名时区或历史 offset；跨夏令时优先按命名时区逐日期解析。真实文件、转换结果及备份保存在 Git 忽略的 data 目录或仓库外。未知 RIR、单侧口径及组完成时间不会推测补全。

## 开发验证

```shell
node --test tests/*.test.mjs
python -m unittest discover -s tests -p 'test_*.py'
```

可设置 `TEST_BASE_URL` 对已部署的 HTTPS 地址执行同一隔离测试。

浏览器流程测试使用开发机上的 Playwright 和相应浏览器，执行 `node tests/browser-smoke.mjs`。测试自建临时本机服务器、使用隔离浏览器上下文，不访问用户日常浏览器数据。通过 `TEST_BROWSER=webkit` 选择 WebKit；如安装位置特殊，可用 `PLAYWRIGHT_EXECUTABLE_PATH` 指定浏览器可执行文件。Playwright 仅用于开发验证，应用无需安装它。

PWA 跨版本升级验证运行 `node tests/updates-browser.mjs`，使用相同浏览器路径设置。

测试覆盖预填与实际值分离、RIR 空值、单侧记录、计划快照、导入冲突和幂等、事务失败回滚、刷新恢复、历史修正、编辑锁、离线启动、完整备份恢复及导入文本转义。

休息计时器和 CSV 导出按开发计划作为可后置 P1。真实 Hevy 历史已完成转换并由用户确认手机导入成功；主屏幕安装、整场离线、真机更新和备份恢复、性能、外部 LLM 完整闭环及至少四次真实训练仍待验收。
