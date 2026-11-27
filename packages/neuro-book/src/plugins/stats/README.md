# nbook.stats：本机使用统计

行为合同见 [`docs/specs/stats/local.md`](../../../../../docs/specs/stats/local.md)。本文写给要记数的插件作者：怎么声明指标、怎么记、取值的范围。

## 声明指标

指标是贡献点 `nbook.stats.metrics` 上的一条**顶层**声明，写在插件描述（`plugin.ts` 的 `descriptor`）的 `contributions` 里，不写在入口上：
只有顶层声明会在服务端、项目与窗口三处都登记（`plugin-platform/shared/definitions.ts` 的 `definitionAt`），统计的服务端只认这一份。

```ts
import {METRICS_POINT} from "nbook/plugins/stats/shared/contracts";

export const descriptor = {
    id: "nbook.example",
    // ……
    contributions: [
        {capability: METRICS_POINT, id: "nbook.example.opened", declaration: {kind: "counter", title: {kind: "text", key: "metrics.opened.title"}, description: {kind: "text", key: "metrics.opened.description"}}},
    ],
};
```

- 指标 id 以声明者的插件 id 加 `.` 开头，否则这一条被拒。同一个 id 被两条声明占用时内核把两条都拒掉，这个指标不收数。
- `kind`：`counter` 计数；`labeled` 带标签的计数；`daily` 每日数值（一天一个值，可以按标签分）。
- `labels`：`labeled` 必写，`daily` 可写，`counter` 不写。写一个列表（至多 50 个，不重复，不能有 `$overflow`），或写 `"open"`（取值事先列不全）。
- `local: true`：标签是本机标识（项目的内部 id、服务商与模型名）。只有带标签的指标能写。
- `unit`：`count`、`tokens`、`micro-usd`、`words`，给统计视图显示用。
- `title`、`description` 是文字引用，没写命名空间时补成声明者的插件 id，键要在自己的消息目录里。

声明被拒的原因（不合 schema、违反上面的规则、前缀不对、重复）在插件诊断里。

## 记数

服务端入口依赖 `statsKey`，拿到的门面带着自己的插件 id，只能记自己声明的指标：

```ts
const stats = context.services.require(statsKey);
stats.count("nbook.example.opened");               // counter 加 1
stats.countLabeled("nbook.example.kind", "x", 2);  // labeled 的 x 加 2
stats.daily("nbook.example.words", "2026-11-27", 1200);  // daily：那天的值，同一天留最后一次
```

三个方法同步返回、从不抛错。记数先攒在内存里，第一笔之后 5 秒写一次，服务端入口停止时写最后一批；没写下去的数读不到。
目前只有服务端入口能记数。

不收的记数被丢弃，只计进只读服务 `status().dropped`：

- 指标没声明、声明被拒、声明者被停用或不在插件清单里；
- 不是声明者自己记；方法与 `kind` 不符；
- 取值不合下一节的范围。

## 取值的范围

| 取值 | 范围 |
|---|---|
| 增量 `by` | 1 到 1,000,000,000 的整数，缺省 1；累加的结果封顶在 `Number.MAX_SAFE_INTEGER` |
| 每日数值 `value` | 非负的安全整数 |
| 每日数值的日期 `day` | 真实存在的 `YYYY-MM-DD`（本机日），在今天前 400 天到今天后 1 天之间 |
| 标签 | 1 到 128 个字符，不能是 `$overflow`；没声明标签的指标不能带标签，声明了的必须带 |
| 列表模式的标签 | 没列出的取值记到 `other` |
| 开放标签 | 每个本机日至多 50 个不同的取值，之后新出现的取值记到 `$overflow`（重启之后照样按当天已有的算） |

计数（`count`、`countLabeled`）落在记数那一刻的本机日；每日数值落在调用方给的日期。

## 读与清除

- 服务端：`statsReadKey` 的 `range(from, to, metrics?)`、`day(day)`、`status()`，读的是已经落盘的数。
- 窗口：远程合同 `nbook.stats/read`（同样三个方法）与 `nbook.stats/admin` 的 `clear`。
- 失败码：`metric_unknown`（按指标过滤时有一个没声明）、`invalid_day`（日期不存在，或 `from` 晚于 `to`）、`stats_unavailable`（存储读不了或清除中途失败，清除可以重跑）。
