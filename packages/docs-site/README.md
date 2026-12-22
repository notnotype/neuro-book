# @notnotype/docs-site

NeuroBook 官方文档站（w00073）。VitePress 2 加 Vue 3 加 Tailwind v4，整站外壳自写，外观以定稿原型 r3-final 为唯一标准；正文页里的交互小组件直接挂 NeuroBook 的真组件。

## 命令

```sh
bun run dev        # 开发服务
bun run build      # 构建到 .vitepress/dist，同时写出 .md、llms.txt、llms-full.txt、skill.md、sitemap.xml 与 Pagefind 全文索引
bun run preview    # 预览构建产物（重建后要重启：预览服务启动时缓存了文件清单）
bun run test       # 小组件与等价块的配对、交互版内容与等价块逐条一致
bun e2e/check-links.ts .vitepress/dist <base> <站点地址>   # 构建产物的断链检查（HTML 与 AI、机器入口文件）
bun e2e/shots.ts <站点地址（含 base）> <输出目录>          # 三档视口截图与小组件交互断言，量控制台错误、溢出、斜体与左侧色条
```

## 部署到哪里

站点地址由两个环境变量决定，构建与预览都要带同样的值：

```sh
DOCS_BASE=/neuro-book/ DOCS_SITE_ORIGIN=https://notnotype.github.io bun run build   # GitHub Pages 项目页
bun run build                                                                       # 根路径，站点地址缺省是 https://docs.neurobook.net
```

`DOCS_BASE` 是路径前缀，`DOCS_SITE_ORIGIN` 是协议加主机，两者拼成站点地址：AI 文件里的绝对链接、sitemap、“在 AI 中打开”与正文里写死的 `https://docs.neurobook.net` 都换成它。GitHub Pages 的发布流水线是仓库根的 `.github/workflows/docs-site.yml`（手动运行或 master 上相关包有改动时），两个值取自 `actions/configure-pages`：仓库配了自定义域名时 base 自动为根路径。首次启用要在仓库 Settings → Pages 把 Source 设为 GitHub Actions。

## 目录

| 位置 | 内容 |
|---|---|
| `content/<分区>/<slug>.md` | 正文。frontmatter 的 `code` 是卷目编号；`placeholder: true` 的是还没实装或界面仍在重构的功能，只留标题 |
| `.vitepress/config.ts` | 站点配置、小组件配对门禁、markdown-it 插件、构建结束写 AI 文件 |
| `.vitepress/lib/` | 卷目读取、小组件写法的解析与转换、AI 文件生成（Node 侧；`catalog-model.ts` 两侧共用） |
| `.vitepress/theme/` | 外壳组件、样式（`styles/site.css` 移植自定稿原型）、小组件外壳与交互实现 |

## 小组件

正文里写 `:::widget{name="…"}`，后面必须紧跟一份 `<!-- ai-fallback:start -->…<!-- ai-fallback:end -->` 等价块，规则见 `.vitepress/lib/widgets.ts` 头注释；不配对时 dev 与 build 都会失败，构建结束还核对每份等价块原样写进了那一页的 .md 与 llms-full.txt。

交互实现登记在 `.vitepress/theme/widgets/registry.ts`（名单在 `names.ts`）。每个小组件把显示的内容放在 `widgets/data/` 的数据模块里，并交出一组“事实”（表格的行、卡片上的字、引擎算出的数）；`tests/widget-equivalence.test.ts` 核对两件事：正文用到的小组件都有交互版，事实都原样出现在紧跟的等价块里。改小组件显示的内容时，同一次改等价块。

接真实包的小组件：T6 两个、条目三视图走 nb-canon 的 `./service` 在浏览器里重放样书；时间约束走 nb-time；审批卡的红绿对照用 nb-ui 的 `./diff`；页顶 AI 按钮与 A1 的演示共用 `theme/ai-links.ts`。

## 全文检索

构建结束时 `lib/search-index.ts` 用 Pagefind 给稳定页正文建索引（`data-pagefind-body` 挂在 DocView 的正文上；交互小组件不进索引，进的是它隐藏着的那份等价块）。⌘K 检索框上半是卷目，下半是全文；开发服务下没有索引，只搜卷目。
