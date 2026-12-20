/**
 * `@notnotype/nb-canon` 的主入口：前后端共用，不引用 `node:*`（tests/architecture.test.ts）。
 * 行为合同见 docs/specs/canon/。
 */

export * from "./core/schema";
export {valueAt, type ViewValue} from "./core/view-value";
export {addressKey, addressesOverlap, formatPath, parsePath, type ParsedPath} from "./core/address";
export {addExact, exactProblem, subtractExact, EXACT_DECIMALS, EXACT_LIMIT, type ExactProblem} from "./core/decimal";
export {compareIds, IdAllocator, ID_PREFIX, LOCAL_ID_PREFIX, splitId} from "./core/ids";
export {ENABLE_FIELD, isIdentifierName, isNamespaceName, RESERVED_ROOTS} from "./core/identifiers";
export {parseChineseNumber, readNumbers} from "./core/numerals";
export {idListsOf} from "./core/id-lists";
export {applyChanges, diffValues, parseSegments, type FieldChange, type IdListMatcher, type PathSegment} from "./core/paths";
export {
    allPositions,
    chapterEnd,
    chapterStart,
    ChapterOrder,
    changeRank,
    compareRanks,
    defaultPosition,
    INITIAL_RANK,
    rankBefore,
    type Rank,
} from "./core/position";
export {isValidKey, keyBetween, keysBetween, type OrderExhausted} from "./order/keys";
export {KeyIndex} from "./order/key-index";
export {mainOrder, type MainOrder, type TellingClass} from "./order/main-order";
export {isLost, pointLine, resolvePoint, type PointLost} from "./order/points";
export {compareOrdinals, timeGroups, type TimeGroups} from "./order/groups";
export {landingAt, keyIndexOf} from "./world/landing";
export {changeLine, lineTable, MAIN_LINE, type LineEntry, type LineTable} from "./lines/table";
export {newReferences, referencesOf, type Reference, type ReferenceContext} from "./world/references";
export {TellingLocator} from "./world/tellings";
export {canonicalJson, sameJson, stableStringify} from "./core/stable-json";
export {buildRegistry, effectiveFields, fieldsProblem, generateFieldId, type ComponentDeclaration, type ComponentRegistry, type ComponentType, type RegistryDiagnostic} from "./components/registry";
export {buildRecordRegistry, EMPTY_RECORD_REGISTRY, recordProblem, recordStatus, type RecordDeclaration, type RecordProblemCode, type RecordRegistry, type RecordRegistryDiagnostic, type RecordType} from "./components/records";
export {MAX_REQUEST_OBJECTS} from "./core/limits";
export {MAX_MERGE_STEPS, resolveRecord, type ResolvedRecord} from "./world/records";
export {buildMarkRegistry, EMPTY_MARK_REGISTRY, type MarkDeclaration, type MarkRefKind, type RefDeclaration, type MarkRegistry, type MarkRegistryDiagnostic, type MarkTarget, type MarkType} from "./components/marks";
export {buildTagRegistry, tagDeclarationProblem, TagDeclarationSchema} from "./components/tags";
export type {RegisteredTag, TagAttributeSpec, TagDeclaration, TagRegistry, TagRegistryDiagnostic} from "./grammar/registry";
export {buildDiagnosticRegistry, EMPTY_DIAGNOSTIC_REGISTRY, stableKeyProblem, type DiagnosticDeclaration, type DiagnosticKeyPart, type DiagnosticRegistry, type DiagnosticRegistryDiagnostic} from "./components/diagnostics-registry";
export type {PluginContribution} from "./components/declarations";
export {assetPathProblem, listItemProblem, semanticText, valueProblem, type ValueProblem} from "./components/values";
export {createIncrementalEngine, type ChangedRefs, type IncrementalEngine} from "./engine/incremental";
export {createReferenceEngine} from "./engine/reference";
export type {ChangedAt, ChangeOutcome, Engine, EngineInputs, EntryView, FieldState, Mode, NamespaceView, OriginStep, PendingItem, PositionFailure, ReductionInput, ReductionLookup, TouchedBy, UpcomingNamespace, WorldData} from "./engine/types";
export {World, type ChapterLine, type ConflictDetail, type Problem, type RevertFailure, type RevertMeta, type WorldOptions, type WriteFailure, type WriteResult} from "./world/world";
export {authorizationBinds, fieldsDigest, requestDigest, signedContent, type NeededAuthorization, type RevertRequest} from "./world/authorization";
export {NO_REASON, type DecisionView, type Transition} from "./world/decisions";
export {editInPlace, previewEdit, recordDelta, recordNote, replaceOnce, type DeltaRecord, type EditFailure, type EditPreview, type EditPreviewInput, type EditResult, type EditRoute, type InPlaceEdit, type NoteRecord} from "./world/edits";
export {editEntries, ENTRY_EDITS_MAX, previewEntries, staleRead, type EntryEditFailure, type EntryEditResult, type EntryEdits, type EntryOp, type NewEntry, type StaleRead} from "./world/entry-edits";
export {textBlocks, type TextBlockInfo, type TextBlocksRead} from "./world/text-blocks";
export {analyzeBlock, bindTags, blockProblem, existingCustomTags, MAX_BLOCK_LENGTH, normalizeBlockSource, type BlockAnalysis, type BlockCheckOptions, type FieldReference, type SyntaxCode, type SyntaxProblem} from "./render/syntax";
export {displayText, evaluate, renderBlockForAgent, renderBlockForAuthor, renderBlockPlain, resolverFor, type AgentBlock, type AuthorBlock, type AuthorValue, type Evaluated, type PlainBlock, type PlainProblem, type RenderContext, type Resolve, type Resolved} from "./render/render";
export {renderEntryForAgent, renderEntryForAuthor, splitBlocks, type EntryRender, type PlainOptions} from "./render/entry";
