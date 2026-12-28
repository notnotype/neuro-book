/**
 * nb-ui 自带目录（docs/specs/ui/i18n.md 的“目录与键”）的核对。
 *
 * 防止迁移改错文字：`LEGACY` 是迁移前组件里写死的中文，逐字抄自提交 e1cc7b22b 的对应文件（出处写在每行末尾）；
 * 带参数的按迁移前模板字符串里的写法给出参数，期望值是迁移前代入后的结果。目录里每个键都要在表里、表里每个键都要
 * 在目录里，中文值翻出来与旧字面量逐字相同。以后有意改文字时，同一次改动里同步改这张表；新加的键也登记在这里，行末写明是新增。
 *
 * 英文是迁移时新写的（迁移前不存在），这里只核对两种语言的键集与占位符一致。
 */

import {describe, expect, it} from "vitest";

import {flattenCatalog} from "../text";
import type {TextParams} from "../text";
import {createMinimalTranslator} from "../text/minimal";
import {NB_UI_CATALOGS, NB_UI_NAMESPACE, uiRef} from "./index";
import type {NbUiTextKey} from "./index";

interface Legacy {
    readonly key: NbUiTextKey;
    readonly params?: TextParams;
    readonly zh: string;
}

const LEGACY: readonly Legacy[] = [
    {key: "alertDialog.cancel", zh: "取消"}, // feedback/AlertDialog.vue 的 cancelLabel 缺省
    {key: "alertDialog.failed", zh: "没有完成，可以再试一次。"}, // 同上，run 被 reject 时写在正文里的通用失败文字
    {key: "breadcrumb.label", zh: "面包屑导航"}, // navigation/Breadcrumb.vue 模板里的 aria-label
    {key: "codeBlock.empty", zh: "无内容"}, // display/CodeBlock.vue 的 emptyText 缺省
    {key: "codeBlock.truncated", zh: "只公开了部分内容"}, // 同上，truncatedText 缺省
    {key: "copyButton.copy", zh: "复制"}, // controls/CopyButton.vue 的按钮文字（w00028 t04 新增）
    {key: "copyButton.copied", zh: "已复制"}, // 同上，复制成功的回执（新增）
    {key: "copyButton.failed", zh: "复制失败，请手动选择文字"}, // 同上，两条复制路径都失败（新增）
    {key: "dataTable.count", params: {from: 41, to: 60, total: 1284}, zh: "第 41 到 60 条，共 1,284 条"}, // display/DataTable.vue 页脚的条数（w00037 t10 新增）
    {key: "dataTable.countTotal", params: {total: 0}, zh: "共 0 条"}, // 同上，没有数据与窄于 480px 时的条数（新增）
    {key: "dataTable.countUnknown", zh: "—"}, // 同上，还不知道总数时的条数（新增）
    {key: "dataTable.retry", zh: "重试"}, // 同上，retryLabel 缺省（新增）
    {key: "detailDialog.copy", zh: "复制原文"}, // feedback/DetailDialog.vue 页脚的复制按钮（w00028 t04 新增）
    {key: "detailDialog.close", zh: "关闭"}, // 同上，页脚按钮（新增）
    {key: "detailDialog.truncated", zh: "原文过长，已截断"}, // 同上，原文被截断时块底的说明（新增）
    {key: "diffView.mode", zh: "显示方式"}, // display/DiffView.vue，切换行内与两栏的读屏名称
    {key: "diffView.inline", zh: "行内"}, // 同上
    {key: "diffView.split", zh: "两栏"}, // 同上
    {key: "diffView.unchanged", zh: "没有改动"}, // 同上，两段文字相同时标题行的说明
    {key: "diffView.foldedLines", zh: "展开 8 行没变的内容", params: {count: 8}}, // 同上，收起的连续行
    {key: "diffView.foldedChars", zh: "…（812 字）…", params: {count: 812}}, // 同上，一行之内收起的文字
    {key: "colorPicker.value", zh: "颜色值"}, // form/ColorPickerPanel.vue 颜色值输入的 aria-label
    {key: "colorPicker.presets", zh: "预设颜色"}, // 同上，预设色板的 aria-label
    {key: "colorSwatches.label", zh: "颜色"}, // form/ColorSwatches.vue 的 label 缺省
    {key: "dateInput.open", zh: "选择日期"}, // form/DateInput.vue 日历按钮的 openLabel 缺省（w00025 t10 新增）
    {key: "dateInput.previousMonth", zh: "上个月"}, // 同上，日历头的上一页（新增）
    {key: "dateInput.nextMonth", zh: "下个月"}, // 同上，日历头的下一页（新增）
    {key: "dialog.untitled", zh: "对话框"}, // feedback/Dialog.vue 标题为空时的 `props.title || "对话框"`
    {key: "dialog.cancel", zh: "取消"}, // 同上，cancelLabel 缺省
    {key: "dialog.close", zh: "关闭"}, // 同上，closeLabel 缺省
    {key: "dialog.discardTitle", zh: "放弃没保存的修改？"}, // ModalDialog、FloatingWindow 有改动（dirty）时关闭前的确认（w00063 t02）
    {key: "dialog.discard", zh: "放弃"}, // 同上，确认按钮
    {key: "dialog.keepEditing", zh: "继续编辑"}, // 同上，取消按钮
    {key: "drawer.untitled", zh: "面板"}, // feedback/Drawer.vue 没有 title 时只给读屏的标题（0.4 新增，原来没有）
    {key: "drawer.close", zh: "关闭"}, // 同上，closeLabel 缺省（0.4 新增，原来关闭按钮没有名字）
    {key: "emptyState.title", zh: "暂无数据"}, // display/EmptyState.vue 的 title 缺省
    {key: "filterBar.more", zh: "更多"}, // controls/FilterBar.vue 的 moreLabel 缺省（w00076 t15 新增）
    {key: "filterBar.moreMenu", zh: "更多筛选项"}, // controls/FilterBar.vue 溢出菜单的 aria-label（w00076 t15 新增）
    {key: "floatingShell.expand", zh: "展开浮窗"}, // feedback/FloatingShell.vue 收起胶囊的缺省展开文案（w00066 t09 新增）
    {key: "floatingWindow.resizeWidth", zh: "调整窗口宽度"}, // composables/useFloatingWindow.ts 右边手柄的 label
    {key: "floatingWindow.resizeHeight", zh: "调整窗口高度"}, // 同上，下边手柄
    {key: "floatingWindow.resize", zh: "调整窗口大小"}, // 同上，四个角
    {key: "imagePreviewDialog.close", zh: "关闭"}, // 自 nb-agent-ui 的 imagePreview.close 搬来（w00050 t11），feedback/ImagePreviewDialog.vue 的关闭按钮
    {key: "imagePreviewDialog.downloadOriginal", zh: "下载原图"}, // 同上，imagePreview.downloadOriginal
    {key: "imagePreviewDialog.loading", zh: "正在加载原图"}, // 同上，imagePreview.loading
    {key: "imagePreviewDialog.loadFailed", zh: "原图加载失败"}, // 同上，imagePreview.loadFailed
    {key: "imagePreviewDialog.retry", zh: "重试"}, // 同上，imagePreview.retry
    {key: "infoTip.label", zh: "说明"}, // feedback/InfoTip.vue 的 label 缺省
    {key: "input.clear", zh: "清空输入"}, // form/Input.vue 的 clearLabel 缺省
    {key: "notification.close", zh: "关闭通知"}, // feedback/Notification.vue 与 NotificationStack.vue 的 closeLabel 缺省
    {key: "notification.inProgress", zh: "进行中"}, // feedback/Notification.vue 不确定进度条的 aria-valuetext
    {key: "notification.detail", zh: "详情"}, // feedback/Notification.vue 的 detailLabel 缺省（w00028 t04 新增）
    {key: "notification.detailTitle", params: {title: "文件没有保存"}, zh: "文件没有保存：详情"}, // feedback/NotificationStack.vue 详情对话框的标题（新增；没有标题时用 notification.detail）
    {key: "notification.region", zh: "通知"}, // 同上，视口区域的可访问名称（新增）
    {key: "notification.folded", params: {count: 2}, zh: "还有 2 条较早的通知"}, // 同上，折叠小条（新增）
    {key: "notification.collapse", zh: "收起"}, // 同上，展开后的折叠小条（新增）
    {key: "numberInput.increase", zh: "增加"}, // form/NumberInput.vue 的 incrementLabel 缺省
    {key: "numberInput.decrease", zh: "减少"}, // 同上，decrementLabel 缺省
    {key: "pagination.prev", zh: "上一页"}, // navigation/Pagination.vue 的 prevLabel 缺省（w00037 t10 新增）
    {key: "pagination.next", zh: "下一页"}, // 同上，nextLabel 缺省（新增）
    {key: "pagination.nav", zh: "分页"}, // 同上，navLabel 缺省（新增）
    {key: "pagination.page", params: {page: 7}, zh: "第 7 页"}, // 同上，页码按钮的读屏名（新增）
    {key: "searchSelect.empty", zh: "没有匹配的选项"}, // form/SearchSelect.vue 的 emptyText 缺省
    {key: "searchSelect.clear", zh: "清除选择"}, // 同上，清空按钮的 aria-label（w00039 t37 新增）
    {key: "slider.thumb", params: {index: 2}, zh: "滑块 2"}, // form/Slider.vue 的 `滑块 ${index}`
    {key: "spinner.loading", zh: "加载中"}, // display/Spinner.vue 的 label 缺省
    {key: "table.empty", zh: "暂无数据"}, // display/Table.vue 的 emptyText 缺省
    {key: "tabs.more", zh: "更多"}, // controls/Tabs.vue 的 moreLabel 缺省
    {key: "tagInput.remove", params: {item: "北山"}, zh: "移除 北山"}, // form/TagInput.vue 每项 × 的读屏名（w00025 t10 新增）
    {key: "toolbar.label", zh: "工具栏"}, // controls/Toolbar.vue 的 ariaLabel 缺省
];

const strict = createMinimalTranslator({catalogs: {[NB_UI_NAMESPACE]: NB_UI_CATALOGS}, strict: true});

describe("nb-ui 目录", () => {
    it("中文值与迁移前写死的字面量逐字相同", () => {
        for (const entry of LEGACY) {
            expect(strict.translate(uiRef(entry.key, entry.params), "zh-CN"), entry.key).toBe(entry.zh);
        }
    });

    it("目录里的每个键都在对照表里，对照表里的每个键都在目录里", () => {
        const catalogKeys = Object.keys(flattenCatalog(NB_UI_CATALOGS["zh-CN"] ?? {})).sort();
        expect(LEGACY.map((entry) => entry.key).sort()).toEqual(catalogKeys);
    });

    it("英文目录与中文目录的键、占位符一致，每个键都能翻出非空文字", () => {
        const zh = flattenCatalog(NB_UI_CATALOGS["zh-CN"] ?? {});
        const en = flattenCatalog(NB_UI_CATALOGS["en-US"] ?? {});
        expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
        const placeholders = (text: string): string[] => [...text.matchAll(/\{\{\s*(\w+)/gu)].map((match) => match[1] ?? "").sort();
        for (const [key, text] of Object.entries(zh)) {
            expect(placeholders(en[key] ?? ""), key).toEqual(placeholders(text));
            expect((en[key] ?? "").trim(), key).not.toBe("");
        }
        for (const entry of LEGACY) {
            // 严格模式下缺键、缺参数会抛错，所以这一步同时核对英文每个键带参数都能翻出来。
            expect(strict.translate(uiRef(entry.key, entry.params), "en-US"), entry.key).not.toBe("");
        }
    });
});
