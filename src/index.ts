/**
 * The library of grim-tools, for what GrimSpec keeps beside a Scrivener project: the rules of the
 * `.grimspec` format, the projects of a `.grimspec`, the compile graph, its nodes, and the order that
 * it gives scriv-tools' compile. It runs on the desktop and in a
 * browser, and reaches each file through the files that the project holds.
 */
export type { AddedWords, AllowedPlace, ChangedStretch, ChangeParts } from './signature-types.ts';
export type { ChangeWords, Changing, CheckWords, CommittedReader } from './signature-types.ts';
export type { FileCopies, FileWay, GraphStage, GuardedPlaces } from './signature-types.ts';
export type { HeldProject, HeldReason, ItemParts } from './signature-types.ts';
export type { LinkReader, Marked, MovingNode, NamedFile, NodesWithin } from './signature-types.ts';
export type { OwnChange, OwnChanges, OwnLine, OwnNode, OwnPart } from './signature-types.ts';
export type { OwnTool, OwnToolType, PartCounts, PatchHunk, PatchLine } from './signature-types.ts';
export type { PatchWords, ProposalWords } from './signature-types.ts';
export type { CompilePlaces, CopyAsked, KeptVersion, LineGroup } from './signature-types.ts';
export type {
  MergedLines,
  NodeNames,
  OutputFile,
  ProjectPlaces,
  ProjectReads,
} from './signature-types.ts';
export type { QuotedPlaceProblem } from './signature-types.ts';
export type { ReadProject, RealFiles, RecordedProject, RecordPaths } from './signature-types.ts';
export type { RemovedWords, SectionWords, SideParts, StepGroup } from './signature-types.ts';
export type { StepNode, ToolNode, TypedDenied, TypedRun, WrittenFile } from './signature-types.ts';
export {
  COMPILE_GRAPH_FILE,
  featureText,
  GRIMSPEC_EXTENSION,
  grimspecAround,
  GrimSpecContentsError,
  isGrimSpecFolder,
  KEPT_FOLDERS,
  NotTrackedError,
  proposalFile,
  PROPOSALS_FOLDER,
  projectsInGrimSpec,
  scriptFile,
  scriptIdOf,
  SCRIPTS_FOLDER,
} from './grimspec/grimspec-format.ts';
export { inGrimSpec } from './grimspec/grimspec-project.ts';
export type { GrimSpecModel, GrimSpecProject } from './grimspec/grimspec-project.ts';
export { projectPlace } from './grimspec/project-place.ts';
export type { ProjectPlace } from './grimspec/project-place.ts';
export { isScrivList, placeOf } from './grimspec/scriv-list.ts';
export type { ScrivPlaces, TrackedScriv } from './grimspec/scriv-list.ts';
export {
  NotAListError,
  othersTracked,
  SameOwnFolderError,
  ScrivListFileError,
  trackedBy,
  trackScriv,
  writeScrivList,
} from './grimspec/track-scriv.ts';
export type { ListDoing, ListFiles, ListPaths } from './grimspec/track-scriv.ts';
export {
  aboveOf,
  besideProject,
  inWindow,
  insideProject,
  isKeptBeside,
  isWindowView,
  ownFolderIn,
  pathInGrimspec,
  POST_OUTPUT_FOLDER,
  PREVIEW_FOLDER,
  PROPOSALS,
  SCRIPTS,
  WRITTEN_FILES,
} from './grimspec/kept-files.ts';
export { ignoreOwnFiles } from './grimspec/ignored-files.ts';
export type { IgnoresPlace } from './grimspec/ignored-files.ts';
export { asideFile, journalFile, journalText, readJournal } from './grimspec/save-journal.ts';
export type { RecordedAs, SaveUnderWay } from './grimspec/save-journal.ts';
export { takeInScripts } from './grimspec/kept-scripts.ts';
export type { WindowView } from './grimspec/kept-files.ts';
export {
  brokenFiles,
  KeptFileError,
  noneIfBroken,
  keptPreviewPlace,
  keptCompiledFolder,
  GRIMSPEC_STYLE,
  inKeptMarkdownStyle,
  keepsMarkdownStyle,
  keptMarkdownStyle,
  keptSuffixFiles,
  readChosenRoles,
  readIgnoredWords,
  readSamples,
  readStitchOrder,
  readTypography,
  writeIgnoredWords,
  writePreviewPlace,
  writeSamples,
  writeStitchOrder,
  writeCompiledFolder,
  writeMarkdownStyle,
  writeSuffixFiles,
  writeTypography,
} from './grimspec/feature-files.ts';
export type { KeptFeature, KeptTypography, StitchOrder } from './grimspec/feature-files.ts';
export { hasDraftText, takesFolderStyle } from './grimspec/folder-markdown-style.ts';
export {
  COMPILE_CHOICES_FILE,
  IN_GRIMSPEC,
  placeInUse,
  PREVIEW_VIEW,
  readPreviewPlace,
} from './grimspec/preview-place.ts';
export type { PlaceInUse, PlaceLayer, PreviewPlace, SetLayer } from './grimspec/preview-place.ts';
export { readView, readViews, viewEntry, viewFile, writeView } from './grimspec/window-views.ts';
export type { ViewsPlace } from './grimspec/window-views.ts';
export { HIGHEST_EXIT_CODE, isGroup } from './graph/compile-graph.ts';
export type {
  Branch,
  CompileGraph,
  GraphNode,
  GroupNode,
  Level,
  Wire,
} from './graph/compile-graph.ts';
export {
  AFTER_COMPILE,
  AFTER_INGEST,
  BEFORE_COMPILE,
  BEFORE_INGEST,
  everyNode,
  FILL_IN,
  heldAt,
  nodeWithId,
  everyNodeOff,
  wiredOrder,
  isAroundIngest,
  ROUND_TRIP,
} from './graph/levels.ts';
export type { Held } from './graph/levels.ts';
export {
  COMPILE_STAGES,
  INGEST_STAGES,
  nodeType,
  STAGE_CATALOG,
  stageCatalogJsonSchema,
} from './graph/stage-catalog.ts';
export type { NodeSettings, NodeTypeName, NodeTypeSchema } from './graph/stage-catalog.ts';
export type {
  BoxType,
  FixedWire,
  FrameType,
  NodeKind,
  NodeType,
  SettingsHome,
  StepOrder,
} from './graph/node-type.ts';
export type { BoxOptions } from './graph/box-options.ts';
export { nodesRunBack } from './graph/node-runs-back.ts';
export type {
  BoxNoWayBack,
  CaptionNoWayBack,
  MakesProjectNoWayBack,
  NodeNoWayBack,
  NodeRunsBack,
  OwnToolNoWayBack,
} from './graph/no-way-back.ts';
export { layoutNodeId, ruleOfNode, sectionTypeNodeId, styleNodeId } from './graph/node-ids.ts';
export { stoppingStyles } from './graph/stopping-styles.ts';
export type { StoppingStyles } from './graph/stopping-styles.ts';
export { writtenParts } from './graph/written-parts.ts';
export { scrivenerGraph, WRITE_NODE } from './graph/scrivener-graph.ts';
export { readGraph, writeGraph } from './graph/graph-json.ts';
export { currentGraph, describeGoneBox } from './graph/kept-graph.ts';
export type { CurrentGraph, GoneBox } from './graph/kept-graph.ts';
export type { NamedBox } from './graph/node-ids.ts';
export { formatScript, keptScriptIn, sameScript } from './graph/format-script.ts';
export type { FormatScript } from './graph/format-script.ts';
export {
  graphFileBeside,
  graphFileIn,
  grimSpecGraphFile,
  keptGraph,
  readGrimSpecGraph,
} from './graph/grimspec-graph.ts';
export { addIngestNode, addMakeProjectNode, addPostNode, addPreNode } from './graph/add-nodes.ts';
export {
  branchWire,
  bypassNode,
  limitNode,
  scriptNode,
  withLanguage,
  withLeftFiles,
} from './graph/change-graph.ts';
export { drawMove, movedNode, moveNode } from './graph/move-node.ts';
export type { MovedNode } from './graph/move-node.ts';
export { isOwnStep, removeNode } from './graph/remove-node.ts';
export type { RemovedNode } from './graph/remove-node.ts';
export { putInOrder } from './graph/put-in-order.ts';
export { setTool } from './graph/change-tool.ts';
export { previewGraph, previewPreGraph } from './graph/preview-graph.ts';
export { chainEnds } from './graph/chain-ends.ts';
export { GraphChangeError, MissingNodeError } from './graph/graph-change-errors.ts';
export type { NodeNaming } from './graph/graph-change-errors.ts';
export type { AddedNode } from './graph/add-nodes.ts';
export type { BranchPlace, ChainStart, Followed, Place } from './graph/change-graph.ts';
export { collapseNodes, collapseProblem } from './graph/collapse-graph.ts';
export type { CollapseProblem } from './graph/collapse-graph.ts';
export { checkGraph, describeProblem } from './graph/check-graph.ts';
export type { GraphProblem } from './graph/check-graph.ts';
export { knownWrites, nodesToTakeFrom } from './graph/check-post-inputs.ts';
export type {
  KnownWrites,
  PostInputProblem,
  ScriptNodeType,
  TakerNodeType,
} from './graph/check-post-inputs.ts';
export { SUCCESS_EXIT_CODE } from './graph/branches.ts';
export { ingestScriptSettings } from './graph/ingest-script-settings.ts';
export { POST_RUNS, postSettings, TIME_LIMIT_MAX } from './graph/post-settings.ts';
export { makeProjectSettings, WHEN_THERE } from './graph/make-project-settings.ts';
export type { StepScript } from './graph/step-script.ts';
export { OWN_PLACES, POST_PLACES, shellQuoted } from './graph/post-arguments.ts';
export type { PostInputSource, SavedPlace } from './graph/post-inputs.ts';
export { compiledBy, compileGroupIn, graphOrder } from './compile/graph-order.ts';
export { startGroup } from './compile/start-group.ts';
export {
  ingestSettingsIn,
  keptIngestSettings,
  withIngestSettings,
} from './graph/ingest-settings.ts';
export { ruleMatchCounts } from './graph/rule-matches.ts';
export type { RuleMatchCount } from './graph/rule-matches.ts';
export { skippedBoxes } from './compile/skipped-boxes.ts';
export { isScripted, outputStep, plannedSteps } from './compile/planned-steps.ts';
export type { PlannedStep, ScriptedStep } from './compile/planned-steps.ts';
export { CompileGraphError, PreProcessError } from './compile/compile-graph-error.ts';
export {
  compareWithFolder,
  compileRoundTrip,
  roundTripTime,
  UNSEEN_CHANGES,
  withOwnTexts,
  withWrapsApart,
  whyUnchecked,
} from './compile/round-trip.ts';
export type {
  CheckedFolder,
  FileDifference,
  FolderComparison,
  RoundTripComparison,
  RoundTripTime,
  UnseenChange,
  UnseenDifference,
  WrappedFile,
} from './compile/round-trip.ts';
export { preProcessNodes } from './compile/pre-process.ts';
export type { PreProcessNode } from './compile/pre-process.ts';
export { makeProject } from './compile/make-project.ts';
export type { MadeProject, MakeProjectInput } from './compile/make-project.ts';
export type { ChainNode, Runs, ScriptRun } from './compile/chain-path.ts';
export { failedSteps, ingestTools, runIngestSteps } from './run/ingest-steps.ts';
export type { AroundIngest, FailedStep, IngestRun, IngestStepsPlace } from './run/ingest-steps.ts';
export { previewCopies } from './run/preview-copies.ts';
export type { PreviewCopies, PreviewNodes } from './run/preview-copies.ts';
export { filesOfNodes, knownFile } from './run/node-files.ts';
export type { KnownFile, NodeFiles } from './run/node-files.ts';
export { runPostNodes, runPreNodes } from './run/run-chain.ts';
export type { ChainRun, NodeRun, SavedCompile, ToolFailure } from './run/run-chain.ts';
export { changesIn, makeRunFolder, removeEndedRuns, runPlace } from './run/run-folder.ts';
export type { FolderChanges, RunFolder, RunMark, RunPlace } from './run/run-folder.ts';
export { postsReachProject } from './run/run-places.ts';
export {
  postsTakeGrimspec,
  postsTakeProject,
  runsPosts,
  toolNodes,
  withoutPreNodes,
} from './run/tool-nodes.ts';
export { settingLines, shownText, toolLines } from './run/tool-lines.ts';
export type { SettingLines, ToolLines } from './run/tool-lines.ts';
export { ownToolIds } from './run/own-tools.ts';
export { projectNodeIds } from './run/made-outside.ts';
export type { ProjectToAllow } from './run/made-outside.ts';
export { committedReader } from './run/committed-file.ts';
export { toolGate } from './run/tool-trust.ts';
export { aroundProject } from './run/around-project.ts';
export type { AroundProject } from './run/around-project.ts';
export { ALLOWED_TOOLS_FILE, allowedIn, withAllowed } from './run/allowed-tools.ts';
export type { ProjectCopy } from './run/project-copy.ts';
export type {
  NodeToAllow,
  Refused,
  ToolGate,
  ToolGateInput,
  ToolToAllow,
} from './run/tool-gate.ts';
export type { ToolsYes } from './run/tool-yes.ts';
export { isIn, isSamePlace, keptOffRealPaths, realPath } from './run/real-paths.ts';
export { TOOL_WORDS } from './run/tools.ts';
export type {
  ChainTools,
  EndedBy,
  Listed,
  NodeOutput,
  ToolCall,
  ToolEnd,
  ToolOutput,
  ToolPlace,
  ToolRunner,
  ToolWords,
} from './run/tools.ts';
export { watchedCopies } from './run/watched-copies.ts';
export type { CopiesWatch } from './run/watched-copies.ts';
export { UncommittedGraphError, uncompileOrder } from './run/uncompile-order.ts';
export { LEFT_FILES_DEFAULT, leftFilesChoice } from './left-files/left-choice.ts';
export { changedLook } from './left-files/changed-since.ts';
export type { ChangedLook } from './left-files/changed-since.ts';
export { keepIngested } from './left-files/ingested-files.ts';
export type { IngestedFile } from './left-files/ingested-files.ts';
export { keepWritten, oldFiles, settleLeft } from './left-files/left-files.ts';
export type { CompiledPages, FailedRemoval, SettledFiles } from './left-files/left-files.ts';
export { itemIds, madeItems, namedFiles, takenFiles } from './left-files/named-files.ts';
export type { NamedFiles } from './left-files/named-files.ts';
export { withoutOld } from './left-files/order-without-old.ts';
export { endSaving, lastTexts, markSaving } from './left-files/page-texts.ts';
export type { TextsChanged } from './left-files/page-texts.ts';
export { forgetUpdated, heldBefore, keepUpdated } from './left-files/updated-files.ts';
export type { FileTakenIn, HeldFile, RecordedBefore } from './left-files/updated-files.ts';
export { lastWrittenFolder, writtenPages, writtenPlace } from './left-files/written-record.ts';
export type { PageText, WrittenPlace } from './left-files/written-record.ts';
export { changedPages, isWritten, keepIfWhole, projectState } from './left-files/written-state.ts';
export type { PlainLink } from './left-files/plain-links.ts';
export { brokenLine, changedLine, failedLine, leftLines } from './left-files/left-words.ts';
export { leftQuestion, oldLine, trackedLine, unkeptLine } from './left-files/left-words.ts';
export type { LeftFilesChoice } from './graph/settings-stage.ts';
export type { UncompileOrder, UncompileOrderInput } from './run/uncompile-order.ts';
export { hashOf } from './run/hash-of.ts';
export { startWholeCompile } from './run/whole-compile.ts';
export type {
  StartedCompile,
  ToolChain,
  WholeCompileInput,
  WholeFiles,
} from './run/whole-compile.ts';
export type { Patch, PatchFile } from './proposal/patch-types.ts';
export { patchFile, writePatch } from './proposal/patch-write.ts';
export { chosenName, copyProposal, proposalTimes } from './proposal/proposal-files.ts';
export { placesIn, rearranged } from './proposal/binder-places.ts';
export type { ComingItem, PlacedItem } from './proposal/binder-places.ts';
export { changedStretch } from './proposal/changed-stretch.ts';
export { areAsIn, madeSides } from './proposal/file-sides.ts';
export type { FileSide } from './proposal/file-sides.ts';
export { proposeBroughtIn } from './proposal/made-proposal.ts';
export { keptFor } from './proposal/open-project.ts';
export type { Merged, OpenProject, ProposalTools } from './proposal/open-project.ts';
export { changesOf, editsTaken } from './proposal/proposal-changes.ts';
export type { ProposalChange } from './proposal/proposal-changes.ts';
export { denyTyped, typedOf } from './proposal/proposal-deny.ts';
export type { HeldDenial, TypedDenial } from './proposal/proposal-deny.ts';
export { markProposal, markTyped, stepTyped } from './proposal/proposal-marks.ts';
export type { TypedStep } from './proposal/proposal-marks.ts';
export { madeWith, proposed } from './proposal/proposal-merge.ts';
export type { Proposed } from './proposal/proposed.ts';
export { changesLeft } from './proposal/proposal-parts.ts';
export { ITEM_FILE, keepProposalIn, keptMarks } from './proposal/proposal-reading.ts';
export type { KeptMark, Mark } from './proposal/proposal-reading.ts';
export { settleShared, sharedVersions, takeVersion } from './proposal/proposal-shared.ts';
export type { Settled, SharedVersion } from './proposal/proposal-shared.ts';
export { typedKeys, wordsOf } from './proposal/proposal-typed.ts';
export type { ShownText } from './proposal/proposal-typed.ts';
export { writtenOf } from './proposal/proposal-view.ts';
export type { AddedItem, AppliedPart, NamedProposal } from './proposal/proposal-view.ts';
export type { ProposalListing, ProposalSummary } from './proposal/proposal-view.ts';
export {
  applyDecided,
  checkProposal,
  countProposal,
  isAlreadyHeld,
  listProposals,
  proposalOver,
  textOver,
  takeProposals,
} from './proposal/proposals.ts';
export type { ProposalCheck } from './proposal/proposal-check.ts';
export type { Decided, ProposalOver, TextOver } from './proposal/proposals.ts';
export { sameFiles } from './proposal/same-files.ts';
export { pairedInRun } from './proposal/typed-pairs.ts';
export type { FileWords, ProposalToolWords } from './proposal/words.ts';
export { matched, ownedText, shownChanges, typedRuns } from './proposal/owned-text.ts';
export type { Owned, ShownChange } from './proposal/owned-text.ts';
export { namesIn, removeIn, writeIn } from './grimspec/file-steps.ts';
export { grimspecBeside, isTaken } from './convert/convert-files.ts';
export type { ConvertFiles, ConvertPaths } from './convert/convert-files.ts';
export { checkConvert } from './convert/check-convert.ts';
export type { ConvertAsked, ConvertPlan, ConvertWay } from './convert/check-convert.ts';
export { convertScriv } from './convert/convert-scriv.ts';
export type { Converted } from './convert/convert-scriv.ts';
export { ConvertError } from './convert/convert-words.ts';
export type { ConvertWords } from './convert/convert-words.ts';
export { checkExport, exportScriv } from './convert/export-scriv.ts';
export type { ExportAsked } from './convert/export-scriv.ts';
export { isOutsideGit } from './convert/own-repository.ts';
export { trackersBeside } from './convert/tracked-beside.ts';
