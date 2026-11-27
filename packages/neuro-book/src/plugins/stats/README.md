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

服务端、项目与窗口的入口都可以依赖 `statsKey`（用 `required: false`：统计插件不在时拿不到服务就不记，业务照常），拿到的门面带着
自己的插件 id，只能记自己声明的指标：

```ts
const stats = context.services.require(statsKey);
stats.count("nbook.example.opened");               // counter 加 1
stats.countLabeled("nbook.example.kind", "x", 2);  // labeled 的 x 加 2
stats.daily("nbook.example.words", "2026-11-27", 1200);  // daily：那天的值，同一天留最后一次
```

三个方法同步返回、从不抛错。服务端的门面把记数攒在内存里，第一笔之后 5 秒写一次，服务端入口停止时写最后一批；没写下去的数读不到。

项目子进程与窗口里的门面是送数端（`client/`），每个调用方一个：

- 记数攒在本地，同一个“种类、指标、日、标签”的合并成一条（计数相加，每日数值留最后一次）；标签按声明放（列表模式没列出的放 `other`，
  开放标签一批里至多 50 个取值、之后的放 `$overflow`），所以一个同步循环里记再多次，攒着的条数也有上限；
- 这一批第一笔之后 5 秒、或合并后攒满 200 条时由计时器送给服务端（远程合同 `nbook.stats/record`），不在记数调用里同步发请求；
  超过一批的上限（1000 条）就切成几批送；
- 计数带着记数那一刻的本机日，服务端按它归日，不按送达的时间；
- 调用方入口停止（关项目、关窗口、整个应用正常退出）时，门面释放，送出最后一批并等它结算；
- 送失败（任何失败码，包括结果不明的 `unknown-outcome`）丢掉这一批、计入少计，不重试：结果不明时服务端可能已经收下，重发会重复计数；
  诊断 `stats.push-failed` 按失败码留，同一个码在下一次送成功之前只留一条；
- 送数以调用方的身份经统计插件代理，服务端从内核填的身份知道是谁记的；不经送数端直接调 `nbook.stats/record` 的批整批丢弃（统计插件自己送的错误码除外，见“错误码”）；
- 清除全部统计数据之前开始攒、清除之后才送到的批整批丢弃（诊断 `stats.push-before-clear`）。这道屏障只在服务端的内存里，按同一台
  机器的系统时钟比较；服务端重启后不再拦。

送数端在本地按与服务端同一份规则核对取值与声明（服务端照样再核一遍），本地丢弃与少计的次数随下一次送出的批报给服务端，计进它的
`status()`；没有下一批（例如只记了坏值就关窗口）时这些次数不报。送数端的门面没有可用状态，可用状态在服务端的只读接口上查。

不收的记数被丢弃，只计进只读服务 `status().dropped`：

- 指标没声明、声明被拒、声明者被停用或不在插件清单里；
- 不是声明者自己记；方法与 `kind` 不符；
- 取值不合下一节的范围。

## 错误码

统计插件自己声明开放标签的指标 `nbook.stats.error-codes`（stats/local.md 输出 10）。服务端、项目与窗口的统计入口都随启动激活，
激活时在本实例的诊断上登记本机观察者（补交登记之前还在缓冲里的记录，按记录序号去重；同一实例里入口失败后再激活也不重复计）：

- 级别为 `error` 或 `fatal`、带错误码的记录计一次，标签是 `<拥有者>:<错误码>`；拥有者是记录的来源插件，没有就是 `runtime`；
- 错误码取自诊断的本机观察（`data.code`、两类机制事件的 `data.reason`、错误对象的 `code`），所以插件想让某类错误被计数，就在
  记录里带上码；不带码的错误与警告级的记录不计。

服务端入口直接记进自己的攒批。项目与窗口里没有可代理的调用方，入口用同一个送数端实现，以统计插件自己的身份经入口自己的远程访问送；
服务端只收这种批里统计自己声明的指标，混进别的插件的指标时整批丢弃（诊断 `stats.push-foreign-metric`）。代价：入口收口时它自己的
远程访问已经取消，最后一批（至多 5 秒内的错误码）以 `cancelled` 送不出去，只留一条 `stats.push-failed`，这几次少计也报不到服务端。

## 取值的范围

| 取值 | 范围 |
|---|---|
| 增量 `by` | 1 到 1,000,000,000 的整数，缺省 1；累加的结果封顶在 `Number.MAX_SAFE_INTEGER` |
| 每日数值 `value` | 安全整数，可以为负（例如删得比写得多的那天净增为负），绝对值不超过 `Number.MAX_SAFE_INTEGER` |
| 每日数值的日期 `day` | 真实存在的 `YYYY-MM-DD`（本机日），在今天前 400 天到今天后 1 天之间 |
| 标签 | 1 到 128 个字符，不能是 `$overflow`；没声明标签的指标不能带标签，声明了的必须带 |
| 列表模式的标签 | 没列出的取值记到 `other` |
| 开放标签 | 每个本机日至多 50 个不同的取值，之后新出现的取值记到 `$overflow`（重启之后照样按当天已有的算） |

计数（`count`、`countLabeled`）落在记数那一刻的本机日；每日数值落在调用方给的日期。

## 读与清除

- 服务端：`statsReadKey` 的 `range(from, to, metrics?)`、`day(day)`、`status()`，读的是已经落盘的数。
- 窗口：远程合同 `nbook.stats/read`（同样三个方法）与 `nbook.stats/admin` 的 `clear`。
- 失败码：`metric_unknown`（按指标过滤时有一个没声明）、`invalid_day`（日期不存在，或 `from` 晚于 `to`）、`stats_unavailable`（存储读不了或清除中途失败，清除可以重跑）。
