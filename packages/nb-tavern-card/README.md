# @notnotype/nb-tavern-card

读酒馆（SillyTavern）角色卡与世界书的纯函数包，不发布。

```ts
import {matchLore, readCard} from "@notnotype/nb-tavern-card";

const result = readCard(bytes, "雾港来信.png");
if (result.ok) {
    result.card.openings; // 清洗过的开场
    result.card.variables; // 卡里写成数据的变量初值，脚本不执行
    result.report.removed; // 去掉了哪些脚本、变量与网页
    matchLore(result.card.entries, "他推开旧邮局的门。").hits; // 这句话会带上哪些设定
}
```

认 PNG（`ccv3` 优先于 `chara`）与 JSON 的 V2、V3 卡，以及独立的世界书 JSON。CHARX 与没有 `spec` 的第一代卡交回 `unsupported-spec`。
