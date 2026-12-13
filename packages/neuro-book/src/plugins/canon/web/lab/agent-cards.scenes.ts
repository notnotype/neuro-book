/**
 * 对话里设定工具的行（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）的 Lab 场景：行的标题按调用的状态写，展开后是
 * 写了什么的一句话与新建的条目；折叠的思维链行写“改了设定”“查了设定”。夹具走真实的 `agent.toolCards` 接收者（`CanonWriteLineFixture.vue`），
 * 每个场景的调用、窗口绑定的书与摆法在 `agent-cards-samples.ts`。场景 id 以 `-english` 结尾的用英文界面；带 `narrow` 的看 390 宽：场景定不了画布尺寸，
 * 在工具栏把视口选成 phone（390 × 844）再看。
 */
import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type CanonWriteLine from "nbook/plugins/canon/web/components/CanonWriteLine.vue";

import {scenarios} from "./agent-cards-samples";

/** 场景输入：组件自己的属性，调用取这个场景第一个调用；整套摆法夹具按场景 id 取。 */
const input = (id: string) => ({props: {call: scenarios[id]!.calls[0]!, sessionId: null}});

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof CanonWriteLine>({
        component: "CanonWriteLine",
        scenes: [
            {id: "running", label: "运行中：正在改设定，展开后只有那句话", input: input("running")},
            {id: "success-same-book", label: "成功，窗口绑的就是被写的书：新建的条目是可点的名字", input: input("success-same-book")},
            {id: "success-other-book", label: "成功，窗口绑的是另一本书：名字只是文字", input: input("success-other-book")},
            {id: "success-unbound", label: "成功，窗口没绑书", input: input("success-unbound")},
            {id: "success-fields", label: "成功，只改字段：修订回执的入口", input: input("success-fields")},
            {id: "denied", label: "被拒：没改设定", input: input("denied")},
            {id: "error", label: "出错：改设定没成功，行尾是原因", input: input("error")},
            {id: "restore", label: "还原成功", input: input("restore")},
            {id: "read", label: "查设定：查了设定，展开是原始参数与结果", input: input("read")},
            {id: "collapsed-titles", label: "收起的几行：运行中、成功、被拒、出错", input: input("collapsed-titles")},
            {id: "chain", label: "折叠的思维链：改了设定、查了设定，不再算进“读了 N 个文件”", input: input("chain")},
            {id: "chain-denied", label: "折叠的思维链：只有被拒的写入时不写“改了设定”", input: input("chain-denied")},
            {id: "success-same-book-english", label: "英文界面：新建的条目", input: input("success-same-book-english")},
            {id: "chain-english", label: "英文界面：折叠的思维链", input: input("chain-english")},
            {id: "narrow-english", label: "390 宽（视口选 phone）、英文界面：长书名与长名字折行", input: input("narrow-english")},
        ],
        load: async () => (await import("./CanonWriteLineFixture.vue")).default,
    }),
];
