/**
 * `@notnotype/nb-markdown/editor`：Markdown 富文本编辑器的扩展组（语言的全部语法扩展，加作品内链接的小块装饰、图片的节点视图、
 * 占位、行内代码快捷输入与保持的选区高亮）、编辑动作与 frontmatter 的属性面板。编辑器实例、文档绑定与工作台对接归宿主（neuro-book 的 `MarkdownControl.vue`）。
 */

export {blockAt, blockTextRange, canConvertTo, insertSlashBlock, removeSlashBlock, selectBlock, selectBlockText, selectWholeBlock} from "./block-actions";
export type {BlockKind, BlockTarget} from "./block-actions";
export {markdownEditingActions} from "./editing-actions";
export {canInsertImages, insertImages} from "./images";
export type {ImageToInsert} from "./images";
export {isAllowedHref, isSafeHref, MARKDOWN_HOST_TRANSACTION} from "./link-policy";
export {linksTouching, sharedHref} from "./links";
export type {LinkRange} from "./links";
export type {EditingAction, EditingArgs} from "./editing-actions";
export {addBlockComment, canCommentBlockAt, commentsAt, commentsAtPos, commentsEndingAt, commentTouchedByRanges, findComment, gotoComment, listComments, markShownComment, MarkdownCommentMarkers, MarkdownShownComment, matchComment, nextTerritory, preserveUnresolvedCommentsInTransaction, refOf, removeComment, resolveComment, resolveCommentInTransaction, SHOWN_COMMENT_CLASS, setCommentBody, territoryAt, territoryOf} from "./comments";
export type {CommentInfo, CommentRef, PreserveCommentsResult} from "./comments";
export {clearFind, FIND_CLASS, FIND_CURRENT_CLASS, findState, moveFind, placeCaretAtFound, replaceAllFound, replaceFound, selectFound, setFind} from "./find";
export type {FindMatch, FindState} from "./find";
export {PARAGRAPH_HERE_CLASS, PARAGRAPH_NEAR_CLASS, setParagraphFocus} from "./paragraph-focus";
export {holdBlock, holdCaret, holdSelection, releaseSelection} from "./held-selection";
export {draftPlain} from "./draft-voice";
export {chapterDraftCovers, chapterDraftLands, chapterDraftShown, landChapterDraft, MarkdownChapterDraft, paintChapterDraft} from "./chapter-draft";
export type {ChapterDraftCovers, ChapterDraftPaint} from "./chapter-draft";
export {applyInlineDraft, closeInlineDraft, decideInlineDraft, DRAFT_ATOM, findInlineDraftPlace, hoverInlineDraft, inlineDraftPlace, inlineDrafts, inlineDraftSource, markInlineDrafts, openInlineDraft, plainInlineDraft, resetInlineDraft, reviewInlineDraft, streamInlineDraft} from "./inline-draft";
export type {ApplyInlineDraftOptions, InlineDraftApplied, InlineDraftKind, InlineDraftLabels, InlineDraftPlace, InlineDraftRejectReason, InlineDraftSource, InlineDraftView} from "./inline-draft";
export {selectRubyAt, selectedRubyText} from "./ruby-text";
export {createMarkdownEditorExtensions} from "./markdown-editor-extensions";
export type {MarkdownEditorExtensionOptions} from "./markdown-editor-extensions";
export {imageFilesOf} from "./image-paste";
export {createSelectionAnchor} from "./selection-anchor";
export {activeSlash, dismissSlash, markdownSlashKey, removeSlashQuery} from "./slash-trigger";
export type {SlashMatch} from "./slash-trigger";
export {activeSticker, canInsertSticker, dismissSticker, insertSticker, insertStickerAtTrigger, markdownStickerKey} from "./sticker-trigger";
export type {StickerMatch} from "./sticker-trigger";
export {REFRESH_REFERENCE_LINKS} from "./reference-links";
export {default as MarkdownProperties} from "./properties/MarkdownProperties.vue";
export type {PropertyDescription} from "./properties/model";
export {FRONTMATTER_REQUEST, setFrontmatterEol, setFrontmatterHidden} from "./frontmatter";
export type {ImageFailure, ImageUploadResult, MarkdownViewAssets, MarkdownViewHost, MarkdownViewImages} from "./view-host";
