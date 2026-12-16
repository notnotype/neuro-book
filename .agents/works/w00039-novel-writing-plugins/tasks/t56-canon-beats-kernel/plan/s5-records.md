# 第 5 片：插件记录

依据 model 输出 1、47，状态与转换；revisions 输出 12、20、32；components 输出 18、26、27，场景 7；project 方法表 `object`、`records`，model 输出 36 的 `registry.records`。

## 内核

- `src/components/records.ts`：`buildRecordRegistry`，声明校验复用 `components/declarations.ts` 的前缀与重复两步判定、`components/marks.ts` 的 schema 白名单与 `refs` 路径检查（`kind` 多一个 `record`，`recordKinds` 只与它同用；标注种类的 `refs` 也认 `record`）。诊断 `record-declaration-invalid`。
- `RecordSchema` 与 `ObjectKind` 的 `record`、`TABLE`、`OBJECT_SCHEMAS`、id 前缀（`core/ids.ts`）、`WorldData.records`。
- 写入（`src/world/records.ts`）：种类已登记可用（`record-kind-unknown`）、版本相等（`record-version-unsupported`）、载荷过 schema 且规范 JSON ≤ 64 KiB（`record-invalid`）、引用（`ref-invalid` 的 `record-missing`、`record-deleted`、`record-kind-mismatch`）、`mergedInto` 只和墓碑同用且同种类、存在、没删除、不是自己；`kind` 不能改；`after: null` 拒收 `not-deletable`。
- 引用：`world/references.ts` 加第六类，临时 id 替换、`refs` 存下、依赖（引用了被还原修订新建的记录；改过同一条记录按同一地址）。
- 读取：`object` 认 `record`；`records(kind, includeDeleted, cursor, limit)` 按 id 数值排、带读取戳；种类不在或版本不对的记录照给并带 `record-kind-unknown`、`record-version-unsupported`（也进提示）；`mergedInto` 的解析（环或超过 100 步按已删除）给引用读取用。
- 读取输入摘要的 `registry.records`；登记变了发 `inputChanged`（沿用 `marks` 的通道，不加新种类时就用 `components`，以 project 输出 34 为准）。
- 形状：`ObjectKindSchema` 的 `record` 与上面的表、schema、id 前缀在本片一起加（第 1 片没有加枚举）。

## 应用

`backend/points.ts` 加贡献点 `canon.records`（照 `canon.marks`），`world-host.ts` 把登记交给世界服务；`shared/contracts.ts` 加 `records` 方法（只加方法；合同版本在第 8 片一起升）。

## 测试

新 `tests/records.test.ts`（model 场景 15 全段，含停用插件后 `record-kind-unknown`、改它被拒、还原新建得 `has-dependents`）；`tests/components.test.ts` 加 components 场景 7；`tests/references.test.ts` 加记录引用的临时 id 与依赖、引用类别里的记录（model 输出 28）；`tests/service.test.ts` 加 `registry.records` 进读取输入摘要、登记变了发 `inputChanged`（project 输出 34）；应用 `backend/world-host.test.ts` 加贡献点登记。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
cd ../neuro-book && bun test src/plugins/canon/backend && bun scripts/perf/canon-scale.ts
```

规模脚本加 s1“规模脚本”表第 5 行的形状（插件记录），记发布中位数。

## 第 4 片发现的回归（本片第一项）

`src/service/views.ts` 的 `positionWithin`：第 1 片改成只按先后比读取位置与视图上限，空书（或这几章都还没有主序讲述）里“第 2 章开头”与“第 3 章末尾”都换算到初值点，截到第 2 章开头的视图读第 3 章末尾被放行（应用 `canon.test.ts` 的 view-denied 用例，project 输出 24、场景 8）。改法：上限与读取位置都是章位置时，另要求读取位置按章序与边（开头早于末尾）不晚于上限；其余组合仍按先后比。在 nb-canon 的视图测试里补“空书、上限第 2 章开头、读第 3 章末尾得 view-denied”与“上限第 2 章末尾、读第 2 章开头放行”，并跑应用的 `canon.test.ts` 确认那一条转绿。
