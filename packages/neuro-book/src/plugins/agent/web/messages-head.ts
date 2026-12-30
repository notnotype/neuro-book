import type {ViewRailBounds} from "nbook/plugins/workbench/shared/contracts";

/**
 * 消息视图浮成窗口时自绘的头那一条有多高（docs/specs/workbench/views.md 输出 19 的“自绘头”，docs/specs/agent/conversation.md 消息视图）：
 * 实现上声明的 `VIEW_OWN_HEAD` 的 `band`（`plugin.ts`）与宿主给 nb-agent-ui 的 `--acv-head-height`（`MessagesHost.vue`）都用它。
 */
export const MESSAGES_HEAD_BAND = 44;

/** 消息视图首次浮出时的默认 QQ 式双栏独立浮窗尺寸（CSS px，宽于 640px 展开左栏 236px + 右主区）。 */
export const MESSAGES_FLOAT_SIZE = {width: 840, height: 620} as const;

/**
 * 对话的最小宽（叶宽，CSS px；docs/specs/agent/conversation.md 输出 57）：右栏放着它时到这里就停，窗口再窄就收走整个右栏。侧轨展开时聊天区的下限是同一个数。
 */
export const MESSAGES_MINIMUM_WIDTH = 320;

/**
 * 消息视图段展开的宽度（docs/specs/agent/conversation.md 输出 57 的“展开”）：缺省 300，200 到 420，展开时聊天区至少 320。常驻：切到同一栏的
 * “会话”视图时 bot 头像还在侧轨上（docs/specs/ui/workbench-layout.md 输出 50 的“常驻的视图段”）。
 * 独立浮窗态由消息视图自持 QQ 式双栏布局（`floatingEdge: false`），不再挂旧的右缘 48px 窄条。
 */
export const MESSAGES_RAIL_BOUNDS: ViewRailBounds = {width: 300, minimum: 200, maximum: 420, chatMinimum: MESSAGES_MINIMUM_WIDTH, persistent: true, floatingEdge: false};
