/** 从时间轴的一拍去别处（docs/specs/plot/timeline-worldlines-ui.md 输出 19）；宿主没给的那一项按钮点了没有动作，只在测试与场景里出现。 */
import type {ForkTarget} from "./desk";

export interface TimelineJumps {
    readonly openCausalNet?: (beat: string) => void;
    /** 章节编排；还没讲进哪一章时不带章。 */
    readonly openArrange?: (chapter: string | null) => void;
    readonly openChapter?: (chapter: string) => void;
    readonly openEntry?: (entry: string) => void;
    readonly openLedger?: () => void;
    /** 这一拍有没有埋或收着伏笔。 */
    readonly hasForeshadow?: (beat: string) => boolean;
}

/** 打开时间轴的命令要页面做的事：定位到一拍、把世界线那一条展开，或打开分叉浮窗。 */
export interface TimelineAsk {
    readonly beat?: string;
    readonly rail?: boolean;
    readonly fork?: ForkTarget;
}
