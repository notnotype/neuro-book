/** nb-ui 自带的英文目录（命名空间 `nb-ui`），键与 `zh-CN.ts` 相同。 */

import type {Catalog} from "../text";

export default {
    alertDialog: {
        cancel: "Cancel",
        failed: "That didn't work. You can try again.",
    },
    breadcrumb: {
        label: "Breadcrumb",
    },
    codeBlock: {
        empty: "No content",
        truncated: "Only part of the content is shown",
    },
    copyButton: {
        copy: "Copy",
        copied: "Copied",
        failed: "Copy failed; select manually",
    },
    dataTable: {
        count: "{{from, number}}–{{to, number}} of {{total, number}}",
        countTotal: "Total: {{total, number}}",
        countUnknown: "—",
        retry: "Retry",
    },
    detailDialog: {
        copy: "Copy output",
        close: "Close",
        truncated: "Output too long; truncated",
    },
    diffView: {
        mode: "Display",
        inline: "Inline",
        split: "Split",
        unchanged: "No changes",
        foldedLines: "Show {{count}} unchanged lines",
        foldedChars: "… ({{count}} chars) …",
    },
    colorPicker: {
        value: "Color value",
        presets: "Preset colors",
    },
    colorSwatches: {
        label: "Color",
    },
    dateInput: {
        open: "Choose date",
        previousMonth: "Previous month",
        nextMonth: "Next month",
    },
    dialog: {
        untitled: "Dialog",
        cancel: "Cancel",
        close: "Close",
        discardTitle: "Discard unsaved changes?",
        discard: "Discard",
        keepEditing: "Keep editing",
    },
    drawer: {
        untitled: "Panel",
        close: "Close",
    },
    emptyState: {
        title: "No data",
    },
    filterBar: {
        more: "More",
        moreMenu: "More filters",
    },
    floatingShell: {
        expand: "Expand panel",
    },
    floatingWindow: {
        resizeWidth: "Resize window width",
        resizeHeight: "Resize window height",
        resize: "Resize window",
    },
    imagePreviewDialog: {
        close: "Close",
        downloadOriginal: "Download Original",
        loading: "Loading the original image",
        loadFailed: "Original image failed to load",
        retry: "Retry",
    },
    infoTip: {
        label: "Info",
    },
    input: {
        clear: "Clear input",
    },
    notification: {
        close: "Dismiss notification",
        inProgress: "In progress",
        detail: "Details",
        detailTitle: "{{title}}: details",
        region: "Notifications",
        folded: "Show {{count}} earlier",
        collapse: "Show less",
    },
    numberInput: {
        increase: "Increase",
        decrease: "Decrease",
    },
    pagination: {
        prev: "Previous page",
        next: "Next page",
        nav: "Pagination",
        page: "Page {{page}}",
    },
    searchSelect: {
        empty: "No matching options",
        clear: "Clear selection",
    },
    slider: {
        thumb: "Slider {{index}}",
    },
    spinner: {
        loading: "Loading",
    },
    table: {
        empty: "No data",
    },
    tabs: {
        more: "More",
    },
    tagInput: {
        remove: "Remove {{item}}",
    },
    toolbar: {
        label: "Toolbar",
    },
} satisfies Catalog;
