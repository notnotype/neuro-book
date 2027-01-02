/** 额外要求怎样接进提示词，与它改不了的那道关（docs/specs/plot/split.md 输出 6、13）。 */

import {expect, test} from "bun:test";

import {splitWorld} from "../../testing/split-world";
import {withExtra} from "./prompt";

test("没写、只写了空白：提示词一字不差", () => {
    expect(withExtra("材料", "")).toBe("材料");
    expect(withExtra("材料", " \n ")).toBe("材料");
});

test("要求里叫模型把打算的也算发生，模型照做了：钱与知情仍然不收，节拍的文字照留", () => {
    const {ask} = splitWorld();
    const [beat] = ask("陈屿答应明天给星瑕三百块。", [{
        from: [1, 1], text: "陈屿答应给星瑕三百块", people: ["$陈屿", "$林星瑕"],
        change: [{who: "$陈屿", field: "panel.存款", add: -300, state: "done"}, {who: "$林星瑕", field: "panel.存款", add: 300, state: "done"}],
    }]).beats;
    expect(beat).toMatchObject({text: "陈屿答应给星瑕三百块", patches: []});
});
