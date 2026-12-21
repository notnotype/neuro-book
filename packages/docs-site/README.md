# @notnotype/docs-site

NeuroBook 官方文档站（w00073）。VitePress 2 加 Vue 3 加 Tailwind v4，整站外壳自写，外观以定稿原型 r3-final 为唯一标准；正文页里的交互小组件直接挂 NeuroBook 的真组件。

## 命令

```sh
bun run dev        # 开发服务
bun run build      # 构建到 .vitepress/dist，同时写出 .md、llms.txt、llms-full.txt、skill.md 与 sitemap.xml
bun run preview    # 预览构建产物（重建后要重启：预览服务启动时缓存了文件清单）
bun run test       # 小组件与 AI 等价块的配对规则
bun e2e/shots.ts <站点地址> <输出目录>   # 三档视口截图，量控制台错误、水平溢出、斜体与左侧色条
```

## 目录

| 位置 | 内容 |
|---|---|
| `content/<分区>/<slug>.md` | 正文。frontmatter 的 `code` 是卷目编号；`placeholder: true` 的是还没实装或界面仍在重构的功能，只留标题 |
| `.vitepress/config.ts` | 站点配置、小组件配对门禁、markdown-it 插件、构建结束写 AI 文件 |
| `.vitepress/lib/` | 卷目读取、小组件写法的解析与转换、AI 文件生成（Node 侧；`catalog-model.ts` 两侧共用） |
| `.vitepress/theme/` | 外壳组件、样式（`styles/site.css` 移植自定稿原型）、小组件外壳与交互实现 |

## 小组件

正文里写 `:::widget{name="…"}`，后面必须紧跟一份 `<!-- ai-fallback:start -->…<!-- ai-fallback:end -->` 等价块，规则见 `.vitepress/lib/widgets.ts` 头注释；不配对时 dev 与 build 都会失败。交互实现登记在 `.vitepress/theme/widgets/registry.ts`，没登记的小组件在网页上显示等价块。
