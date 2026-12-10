/**
 * nb-reader 自带的中文目录（命名空间 `nb-reader`，源语言），写法见同目录的 `index.ts`。引用的键类型从这份推出
 * （`ReaderTextKey`），引用写不带复数后缀的键加参数 `count`。
 *
 * 带数量的键写成 `<键>_other`、不写不带后缀的键：中文只有 other 这一种复数形；nb-ui 的最小实现带 `count` 时先沿回退链
 * 找各语言的复数形、最后才找不带后缀的键，中文这里只写不带后缀的键会取到英文的 `_other`。
 *
 * `stage` 一组是阅读舞台用的文字，舞台缺的键补在这一组里；`shell` 一组是装配外壳自己的文字（评论侧栏、回位标签）。
 */

import type {ReaderCatalog} from "./index";

export default {
    common: {
        prevChapter: "上一章",
        nextChapter: "下一章",
        prevPage: "上一页",
        nextPage: "下一页",
        pageOf: "第 {{page}} / {{total}} 页",
    },
    theme: {
        follow: "跟随",
        light: "浅色",
        dark: "深色",
    },
    panels: {
        toc: "目录",
        progress: "阅读进度",
        settings: "阅读设置",
    },
    chrome: {
        toolbarLabel: "阅读工具栏",
        back: "返回",
        toc: "目录",
        progress: "进度",
        comments: "评论",
        appearance: "外观",
        settings: "阅读设置",
        themeTooltip: "外观：{{theme}}，点击切换",
        listen: "听书",
        listenSoon: "听书即将上线",
        listenSoonLabel: "听书，即将上线",
        listenOpen: "打开听书条",
        listenClose: "收起听书条",
    },
    settings: {
        mode: {
            label: "阅读方式",
            scroll: "滚动",
            single: "单页",
            spread: "双页",
        },
        fontSize: {
            label: "字号",
            aria: "正文字号",
            decrease: "减小字号",
            increase: "增大字号",
            atMin: "已是最小字号",
            atMax: "已是最大字号",
        },
        lineHeight: {
            label: "行距",
            aria: "正文行距",
        },
        paraSpacing: {
            label: "段距",
            aria: "段落间距",
            compact: "紧凑",
            standard: "标准",
            loose: "宽松",
        },
        measure: {
            label: "正文列宽",
            narrow: "640 窄",
            medium: "700 适中",
            wide: "760 宽",
        },
        fontFamily: {
            label: "字体",
            aria: "正文字体",
            serif: "宋体",
            kai: "楷体",
            sans: "黑体",
        },
        theme: {
            label: "主题",
            aria: "阅读主题",
        },
        folio: {
            label: "章扉版式",
            centered: "居中典籍",
            left: "左齐轻扉",
        },
        paragraphComments: "显示段评",
        shortcuts: {
            title: "快捷键",
            pagingAction: "前后翻页 / 滚动",
            pagingKeys: "← / → / 空格",
            screenAction: "整屏翻动",
            screenKeys: "PgUp / PgDn",
            chapterAction: "切换上下章",
            chapterKeys: "Alt + ← / →",
            closeAction: "关闭浮层与抽屉",
            closeKeys: "Esc",
        },
        reset: "恢复默认",
        resetDisabled: "当前已是默认阅读设置",
    },
    progress: {
        sliderPage: "切换页码",
        sliderScroll: "调节章内阅读进度",
        returnToPosition: "回到刚才的位置",
        returnToPositionAt: "回到刚才的位置（{{label}}）",
    },
    toc: {
        count_other: "共 {{count}} 章",
        ascending: "正序",
        descending: "倒序",
    },
    listenBar: {
        label: "听书播放条",
        prevSentence: "上一句",
        play: "播放",
        pause: "暂停",
        nextSentence: "下一句",
        expand: "展开播放面板",
        stop: "停止",
    },
    stage: {
        loading: "正在加载章节",
        unsupported: {
            title: "暂不支持这种内容",
            description: "当前阅读器仅支持章节排版块内容。",
            action: "返回当前章节",
        },
        missing: {
            title: "未找到该章节",
            description: "该章节可能尚未发布或已被作者撤回。",
            action: "回到目录",
        },
        paragraphComments_other: "查看该段 {{count}} 条评论",
        writeParagraphComment: "发表段评",
        authorNote: "作者的话",
        chapterNav: "章节切换",
        chapterComments: "本章评论（{{total}}）",
        chapterEnd: "本章完",
        firstPageOfBook: "已是第一章第一页",
        lastPageOfBook: "已是最后一章最后一页",
        words_other: "{{count}} 字",
        wordsCompact: "{{value}}字",
    },
    shell: {
        chapterUnavailable: "章节不可用",
        commentsDock: "评论侧栏",
        commentsDockClose: "关闭评论侧栏",
        commentsScope: "评论范围",
        commentsTab: {
            paragraph: "段评（{{value}}）",
            chapter: "章评（{{value}}）",
        },
        commentsTitle: {
            paragraph: "段评",
            chapter: "章评",
        },
        anchorPage: "{{ordinal}} · 第 {{page}} 页",
        anchorPercent: "{{ordinal}} · {{percent}}%",
    },
} satisfies ReaderCatalog;
