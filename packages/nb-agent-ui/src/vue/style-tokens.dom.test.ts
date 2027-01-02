/// <reference types="node" />
/**
 * 渲染层样式只消费 nb-ui 的 token。规则与它们的理由在 `@notnotype/neuro-book-test-support/style-tokens`，与 nb-ui 共用；这里只写
 * 本包的豁免与声明来源。
 *
 * 放在渲染层、由 Vitest 运行：要读 nb-ui 的配色契约，它带 DOM 类型，核心的 tsconfig 没有 DOM。
 */

import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {dirname, join} from "node:path";

import {describe, expect, it} from "vitest";

import {
    findStaleExemptions,
    findStyleViolations,
    findUndeclaredVars,
    readVueSources,
    stripStyleComments,
    styleTokenRules,
    type StyleExemptions,
} from "@notnotype/neuro-book-test-support/style-tokens";
import {nbColorwayVarKeys} from "@notnotype/nb-ui/colorway";
import {nbTypographyTokens} from "@notnotype/nb-ui/theme";

/** 每条豁免都要写理由。 */
const EXEMPTIONS: StyleExemptions = {
    "literal-duration": [{file: "fallback/PlainMarkdown.vue", reason: "流式光标一秒闪一次，是固定节拍，不是随主题快慢的界面动效"}],
};

const RULES = styleTokenRules({typographyTokens: nbTypographyTokens});

describe("渲染层的样式 token", () => {
    const sources = readVueSources(import.meta.dirname);

    for (const rule of RULES) {
        it(rule.name, () => {
            expect(findStyleViolations(rule, sources, EXEMPTIONS)).toEqual([]);
        });
    }

    it("向导与小条的磨砂走浮层外框类，不自己写 backdrop-filter（packages/nb-ui/docs/ui-development-spec.md 的浮层表）", () => {
        const wizard = readFileSync(join(import.meta.dirname, "wizard/AgentWizard.vue"), "utf8") + readFileSync(join(import.meta.dirname, "wizard/AgentWizardFrame.vue"), "utf8");
        expect(wizard).toContain("nb-ui-popover-surface");
        expect(wizard).not.toContain("backdrop-filter");
    });

    it("用到的 CSS 变量都有声明", () => {
        const require = createRequire(import.meta.url);
        const nbUiSource = dirname(require.resolve("@notnotype/nb-ui/colorway").replace(/colorway[/\\]index\.ts$/u, "index.ts"));
        expect(findUndeclaredVars({
            sources,
            declaringTexts: ["theme.css", "tokens.css", "styles.css"].map((name) => stripStyleComments(readFileSync(join(nbUiSource, name), "utf8"))),
            declared: nbColorwayVarKeys,
            // 宿主给的，读的地方都带缺省值：自绘窗口头时的头高与右端让位（AgentConversationHead.md），视图段画在右边缘时顶上的让位（AgentMessages.md），
            // 视图段送进工作台侧轨时跟着侧轨的皮肤变量画（AgentMessagesSegment.md），停靠区单独挂时的限高与外边距（AgentDock.md），标题行里搜索框的宽（AgentListTools.md），
            // 紧凑排队区的列宽与间距（AgentQueuedMessages.md）。
            // 浮层放得下多高由 nb-ui 的定位原语逐帧写在外框上（AgentRoleModelPicker.vue）。
            hostVars: new Set(["--reka-popover-content-available-height", "--acv-dock-max-height", "--acv-dock-margin", "--acv-head-height", "--acv-head-inset-end", "--acv-segment-inset-top", "--acv-list-search-width", "--acv-queued-gap", "--acv-queued-icon", "--acv-queued-label", "--skin-activitybar-foreground", "--skin-activitybar-hover", "--skin-activitybar-active", "--skin-activitybar-surface"]),
            runtimePrefixes: ["--tw-"],
        })).toEqual([]);
    });

    it("豁免都还命中代码（防止豁免变成死条目）", () => {
        expect(findStaleExemptions(RULES, sources, EXEMPTIONS)).toEqual([]);
    });

    it("消息操作、模型铭牌与轮末用量不靠悬停才出现：触屏、键盘与截图看到的是同一份", () => {
        for (const file of ["stream/AgentConversationTurn.vue", "stream/AgentModelPlate.vue", "stream/AgentTurnFoot.vue", "stream/AgentMessageActions.vue"]) {
            const styles = stripStyleComments(readFileSync(join(import.meta.dirname, file), "utf8").split("<style scoped>")[1]!);
            expect([file, /opacity:\s*0\s*;/u.test(styles), /pointer-events:\s*none/u.test(styles)]).toEqual([file, false, false]);
        }
    });
});
