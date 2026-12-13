# 切片 1 与 3：共用格式、构建预设与 `nbooke pack`

计划正文见 [`../plan.md`](../plan.md)。本文件只写这两片的文件、签名、测试与验证。

## 切片 1：共用格式（`packages/nb-plugin-format`）

### 新文件 `src/catalog-fields.ts`，经 `./package` 导出

放在已有的 `./package` 子路径里（`package.ts` 加一行 `export * from "./catalog-fields"`），不新开子路径：构建预设、`nbooke pack`、市场检查器都已经引 `./package`；SDK 类型打包的路径映射（`plugin-sdk/pack.ts` 第 87 行逐个列子路径）不用动。文件本身不依赖 Node 与 typebox。

```ts
/** site.market 的分类表；顺序就是公开目录分类计数的顺序。改表是 Spec 的修订。 */
export const PLUGIN_CATEGORY_IDS = ["writing", "review", "worldbuilding", "plotting", "research", "translation", "agents", "models", "media", "import-export", "appearance", "productivity", "integrations", "other"] as const;
export type PluginCategoryId = (typeof PLUGIN_CATEGORY_IDS)[number];
export const CATALOG_FIELD_LIMITS = {categories: 3, keywords: 10, keywordChars: 24} as const;

/** NFKC → 去首尾空白 → toLowerCase()（与语言区域无关）→ /^[\p{L}\p{N}][\p{L}\p{N}-]*$/u，1 到 24 个码位；不合写法为 null。 */
export function normalizeKeyword(raw: string): string | null;

export interface CatalogFieldRead {
    /** 规范化、去重、截断之后的值，顺序同输入。 */
    readonly values: ReadonlyArray<string>;
    /** 不合写法（标签）或不在表里（分类）的原值，按出现顺序。 */
    readonly dropped: ReadonlyArray<string>;
    /** 超出个数上限被截掉的部分。 */
    readonly overflow: ReadonlyArray<string>;
    /** 整个字段不是字符串数组。为 true 时 values 为空。 */
    readonly malformed: boolean;
}
export function readCategories(value: unknown, table: ReadonlyArray<string> = PLUGIN_CATEGORY_IDS): CatalogFieldRead;
export function readKeywords(value: unknown): CatalogFieldRead;
```

先后只有一种：丢掉不合写法的，再去重（静默），最后截到上限。构建、pack、`parsePackageInfo`、市场的检查器、索引与公开目录都调这两个函数，不各写一份。`table` 参数只是为了让市场在写索引、回答公开目录时传“当时的表”；代码里“当时的表”就是部署的那一版常量，测试拿它模拟“表里删掉了某个分类”。

已知的边角（不处理）：`İ` 小写后带组合附加符（`\p{M}`），整个标签判为不合写法丢掉。同类的还有含空格或下划线的（`world building`）、`C++`、`c#`、日文中点、泰文与天城文的元音符号，都整条丢掉、空格不转成连字符，写进了 site.market 的已知限制（设计审查 F12，规则不改）。

### `src/package-format.ts`

- `PackageInfo` 加 `readonly categories?: ReadonlyArray<string>`、`readonly keywords?: ReadonlyArray<string>`。
- `packageInfoSchema` 里两者写 `Type.Optional(Type.Unknown())`。不能写成 `Type.Array(Type.String())`：写成那样，一个写错的标签就会让 `parsePackageInfo` 拒收整个版本，应用读第三方索引（`marketplace-format.ts` 的 `readVersion`）和市场检查器读包说明（`github.ts` 的 `readPackageInfo`）两处都会受影响。
- `parsePackageInfo` 原来返回 `value as PackageInfo`，改成返回一份副本：两个字段换成 `readCategories(...).values`、`readKeywords(...).values`，值为空或整个字段形状不对时不带这个键。这样调用方拿到的总是规范后的值，市场检查器的白名单可以直接抄。
- 调用方都只读认识的字段，改返回副本不影响它们：`plugin-package.ts` 的自检、`github.ts`、`marketplace-format.ts` 的 `readVersion`（逐个字段挑，不会带出新字段）、应用 `plugin-platform/backend/sources/`。

### 搜索分档挪进共用包

应用 `src/plugin-platform/backend/markets/search.ts` 里的 `TIER` 与 `tierOf` 挪到 `nb-plugin-format/src/search-tier.ts`，经 `./marketplace` 导出：

```ts
export const SEARCH_TIER = {exact: 0, prefix: 1, name: 2, keyword: 3, description: 4, all: 5} as const;
/** query 已去首尾空白并 toLowerCase；空串为 SEARCH_TIER.all；没命中为 null。 */
export function searchTier(fields: {readonly id: string; readonly displayName?: string | null; readonly keywords: ReadonlyArray<string>; readonly description?: string | null}, query: string): number | null;
```

应用的 `search.ts` 改成调用它，行为不变，由现有的 `search.test.ts` 兜底。市场公开目录调用同一个函数，site.market 输出 23 写的“相关度分档同 plugin-marketplace 输出 14”于是由同一份代码保证。分档说明（含 Spec 表里没有单列的第 2 档）随函数搬过去。

### 测试（切片 1）

- 新增 `catalog-fields.test.ts`：
  - plugin-manifest 场景 19 的输入：`["writing","nope","writing"]` 得 `values=["writing"]`、`dropped=["nope"]`；`["Fantasy","fantasy"," 世界观 ","a b"]` 得 `["fantasy","世界观"]`、`dropped=["a b"]`。
  - 全角 `ＦＡＮＴＡＳＹ` 规范成 `fantasy`；25 个码位的丢掉、24 个的收；第 11 个标签进 `overflow`。
  - `[1]`、`"x"`、`null` 记为 `malformed`；`-abc` 不以字母或数字开头，丢掉。
- `package-format.test.ts`：`categories: [1]`、`keywords: "x"` 不让包说明不合格，读出来没有这两个键；合法值读出来是规范后的样子。
- `marketplace-format.test.ts`：版本项带 `keywords: [1]` 照收；插件条目的 `categories`、`keywords`、`firstIncludedAt` 能读，不认识的字段不报问题。
- 应用的 `search.test.ts` 原样通过。

### 验证（切片 1）

```bash
cd packages/nb-plugin-format && bun test && bun run typecheck
cd packages/neuro-book && bun test src/plugin-platform/backend/markets/search.test.ts
bun run test:affected        # 在 worktree 根；按 --since master 选
```

`bun test` 与 typecheck 分两条命令跑，各看各的退出码，下同。

## 切片 3：构建预设与 `nbooke pack`（`packages/neuro-book`）

### 构建预设 `src/plugin-platform/build/build-plugin.ts`

- `AuthorPackage` 加 `readonly categories?: unknown; readonly keywords?: unknown`。
- 两个字段不经内核的 `ManifestSource`：在 `final` 建好之后补写，`const manifest = {...final.json, ...catalogFieldsOf(author)}`。理由有两条：Spec 写明内核不读这两个字段；`manifestSchema` 的根对象没有设 `additionalProperties: false`（`nb-runtime/src/plugin-manifest/schema.ts`，manifestSchema 末尾的 `Type.Object(...)`），本来就接受 npm 的其它字段。照 `license` 的路子改内核 `build.ts`，等于让内核包为它不读的字段多一个公开输入。
- 补写放在 `JSON.stringify(manifest)` 写盘之前；构建结果里交回的 `manifest` 是补写之后的这一份。
- 警告与 `repositoryWarnings` 同列，各一条：
  - `dropped` 的每一项一条，例如“package.json 的 categories 里的 nope 不在分类表里，没有写进清单”；
  - `overflow` 合成一条，例如“categories 超过 3 个，第 4 个起没有写进清单”；
  - `malformed` 一条。
- 没有这两个字段时清单逐字节不变：用条件展开，空数组不写。

### `plugin-sdk/plugin-package.ts` 的 `packPlugin`

- 照 `licence` 的取法，从 `raw` 读 `categories`、`keywords`，再调 `readCategories`、`readKeywords`。
- 值非空时写进 `info`，放在 `repository` 之后、`contributes` 之前；警告追加进 `warnings`，退出码仍是 0。
- 不带这两个字段的插件，包说明逐字节不变（plugin-sources 场景 14）。
- `parsePackageInfo` 自检照旧。

### 测试（切片 3）

- `plugin-sdk/build-plugin.test.ts`，在“作者项目”下加 plugin-manifest 场景 19：清单的两个字段、两条警告、退出码 0。
- “手改清单 `categories: [1]` 后插件照常登记”：用 `nb-plugin-format` 的 `installedManifest` 读手改的构建目录（同安装与市场检查器的读法），断言读得成，放在 `manifest-file.test.ts` 或构建测试里，挑写起来近的一处。
- `plugin-sdk/plugin-package.test.ts`，plugin-sources 场景 14：
  - 带两个字段的包说明；
  - `keywords: ["A B"]` 给一条警告、包说明里没有 `keywords`；
  - 不带字段的插件，包说明与改动前现有用例给出的一样；
  - 写出的包说明能被 `parsePackageInfo` 读回。

### 文档（切片 3）

- `docs/specs/runtime/plugin-api.md` 的 `nbooke build` 一条补一句：“清单的 `categories`、`keywords` 见 plugin-manifest 字段表，不合规则时警告”。
- `CHANGELOG.md` 的 `[Unreleased]` 补：SDK 构建与打包支持 `categories`、`keywords`。

### 验证（切片 3）

```bash
cd packages/neuro-book && bun test plugin-sdk/build-plugin.test.ts plugin-sdk/plugin-package.test.ts
cd packages/neuro-book && bun run typecheck      # 类型面变了（AuthorPackage、PackageInfo）；走 heavy 锁
bun run test:affected
```
