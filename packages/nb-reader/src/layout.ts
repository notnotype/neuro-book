/** 阅读区的布局断点与桌面定宽，渲染层与调用方共用，数值来自设计评审里量过的画布。 */

/** 窄于它按手机排版：纸面铺满、正文列宽不可调、有左右热区。 */
export const MOBILE_BREAKPOINT_PX = 720;
/** 双页对开至少要这么宽，窄于它不提供对开选项。 */
export const SPREAD_MIN_WIDTH_PX = 1160;
export const DESKTOP_PAPER_WIDTH_PX = 960;
export const DESKTOP_SPREAD_PAPER_WIDTH_PX = 1260;
/** 桌面评论抽屉的宽度，与正文并排，正文列宽不变。 */
export const DESKTOP_DOCK_WIDTH_PX = 380;
/** 拖动进度或目录跳章后，“回到刚才的位置”按钮自动消失的时长。 */
export const JUMP_RETURN_TIMEOUT_MS = 15_000;
