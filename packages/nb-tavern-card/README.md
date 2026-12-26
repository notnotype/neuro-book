# @notnotype/nb-tavern-card

读酒馆（SillyTavern）角色卡与世界书的纯函数包，不发布。

```ts
import {matchLore, readCard} from "@notnotype/nb-tavern-card";

const result = readCard(bytes, "雾港来信.png");
if (result.ok) {
    result.card.openings; // 清洗过的开场
    result.card.variables; // 卡里写成数据的变量初值，脚本不执行
    result.card.regexScripts; // 卡附带的正则，译成“找什么、换成什么、什么时候用”；没有时没有这一项
    result.card.frontend; // 卡带来的网页：去掉外链的整页、要用的能力、去掉了几处；没有网页时没有这一项
    result.report.removed; // 去掉了哪些脚本、变量与网页
    matchLore(result.card.entries, "他推开旧邮局的门。").hits; // 这句话会带上哪些设定
}
```

认 PNG（`ccv3` 优先于 `chara`）与 JSON 的 V2、V3 卡，以及独立的世界书 JSON。CHARX 与没有 `spec` 的第一代卡交回 `unsupported-spec`。

卡带来的网页认两种写法，只当文字读，从不执行：

- 原生声明 `data.extensions.neurobook.frontend`：`title`、`html`、`css`、`js`、`capabilities`、`assets`（名字到 `data:` 地址，页面里写 `asset:名字`）、`slots`（`{id, title, prompt}`，给额外生成用的提示词）。
- 酒馆卡写在开场代码围栏里或正则替换里的整页 HTML；几处都有时取最长的一份，能力从脚本里用到的名字推断。

`data.extensions.regex_scripts` 里换成整页网页的那些归上面的网页；其余译成规则。停用的不带；只改提示词的、带裁剪或环视这类译不了的写进 `report.regexSkipped`。

`@notnotype/nb-tavern-card/samples` 有两张自造的重前端卡，给组件场景、测试与截图用。
