# The library

The package is also a TypeScript library, which runs on the desktop and in a browser. It reads a project through scriv-tools, and gives scriv-tools' compile the order of the graph.


## The .grimspec format

These functions find a project and its `.grimspec`. The second argument of the async ones is the file system that holds the project, a `FileCalls` of `@magicians/filesystem`.

* `projectPlace` - gives the place of the project that a path names: its `.scriv`, and its `.grimspec` if it has one. It is async. Its third argument is the `.grimspec` beside the `.scriv`. It stops with `GrimSpecContentsError` when a `.grimspec` has no `.scriv` or more than one. It stops with `NotTrackedError` when the third argument neither holds nor tracks the `.scriv`.
* `inGrimSpec` - gives a model whose project names its `.grimspec`.

These functions hold the rules of the format, and read no file:

* `isGrimSpecFolder` - says whether a name ends in `.grimspec`, in any case.
* `projectsInGrimSpec` - gives the `.scriv` folders among the names of the folders at its top.
* `proposalFile` - gives the path of a proposal.
* `featureText` - gives the text of a feature's file. The keys are sorted, with one entry to a line, so git merges most changes line by line.
* `isScrivList` and `placeOf` - say whether a file is the `grimspec.scriv.json`, and find where a `.scriv` on its list is now.
* `besideProject`, `inWindow` and `insideProject` - give the path of a file at the top of the `.grimspec` from inside the project, such as `../proposals/fix.patch`, and where a window holds it.
* `ownFolderIn` - gives the folder of a tracked `.scriv`'s own under `views/`, from its path from the `.grimspec`.
* `isWindowView` - says whether a name is a part of how a window shows its project, which the `.gitignore` lists.
* `isKeptBeside` - says whether a path from inside the project is a file that the `.grimspec` keeps as part of the project.
* `readPreviewPlace` and `placeInUse` - read this computer's choice of where the compile's preview writes its files, and give the place in use: this computer's, the project's, or the default.

These functions read and write the file of each feature, at the top of the `.grimspec`. Their first argument is the file system, and their second the project's folder as the window holds it. Each file goes when it keeps nothing.

* `readIgnoredWords` and `writeIgnoredWords` - the words that the spelling check ignores, in `grimspec.spelling.json`.
* `readStitchOrder` and `writeStitchOrder` - how the stitch orders its documents, in `grimspec.stitch.json`.
* `readChosenRoles`, `readSamples` and `writeSamples` - the styles that the person chose for roles, and each style's sample text, in `grimspec.styles.json`.
* `keptPreviewPlace`, `writePreviewPlace`, `keptSuffixFiles` and `writeSuffixFiles` - where the preview writes its files, and which files the Document suffix ends, in `grimspec.compile.json`.
* `keptMarkdownStyle`, `keepsMarkdownStyle` and `writeMarkdownStyle` - how the compile writes lists and the dashes of tables, in the same file. `takesFolderStyle` says whether the first files that come in set it.
* `keptCompiledFolder` and `writeCompiledFolder` - the folder of the compiled files in the repository, by its path from the `.grimspec`, in `grimspec.compile.json`.
* `readTypography` and `writeTypography` - the typography preset that the project names, and its changes to the font and size of each style, in `grimspec.typography.json`.
* `KeptFileError` - what stops these functions where a file holds no JSON object, such as after a merge conflict. The file stays as it is. Only `readChosenRoles` gives none, and only `writeStitchOrder` replaces the file.
* `brokenFiles` and `noneIfBroken` - `brokenFiles` names each such file, by its feature. `noneIfBroken` gives a default in place of what the file keeps, for an app that only shows it.
* `readView` and `readViews` - read how a window shows its project, from the folder that keeps it. A file that is not there or is no JSON counts as none.
* `writeView` - keeps one part of how a window shows its project. `viewFile` gives the path of a part's file, and `viewEntry` gives its name and bytes.
* `ignoreOwnFiles` - has the `.gitignore` of a `.grimspec` list every file that is one computer's, and keeps every line there.
* `journalText` and `readJournal` - give the text of the record of a save under way, and read it. `journalFile` gives the path of the record in a `.grimspec`.

These functions read and write the `grimspec.scriv.json` of a `.grimspec` beside its `.scriv` files. Their first argument gives the file system, its paths, and the write of its `.gitignore`.

* `trackedBy` - gives the `.scriv` files that the list names. It stops with `NotAListError` when the file is no list.
* `writeScrivList` and `trackScriv` - write the list, and add a `.scriv` to it. `trackScriv` stops with `SameOwnFolderError` when another `.scriv` on the list has the same own folder.
* `othersTracked` - gives where each `.scriv` on the list is now, but one.

Each of them stops with `ScrivListFileError` when the file system refuses a read, write or removal. The error names the file and what the call did.


## Convert and export

These functions put a `.scriv` in a `.grimspec`, and copy it out. Their first argument, a `ConvertFiles`, gives the file system and its paths, the write of a `.gitignore`, and the sync of a file to the disk. The second gives the project, and the words for each reason to refuse.

* `convertScriv` - moves a `.scriv` into a new `.grimspec` beside it, or puts a copy there. It gives the place of the `.scriv` in the `.grimspec`, the paths that are gone, and warnings for the person. `beside` names the `.grimspec` that keeps the files of the `.scriv` now. `git` says whether the new one gets a git repository. By default, it does outside any other repository.
* `exportScriv` - writes a copy of a `.scriv` alone to a new folder, and gives its path.
* `checkConvert` and `checkExport` - say what each of the two would do, or why it would refuse, and write nothing.
* `grimspecBeside` - gives the path of the `.grimspec` that a convert makes for a `.scriv`.
* `trackersBeside` - gives each `.grimspec` in the folder of a `.scriv` that tracks it.
* `isOutsideGit` - says whether a folder is in no git repository.

A refusal is a `ConvertError`. Its `kind` names the reason. Where the file system refuses a step, or the `stop` signal ends the call, each step before it goes back. Where one can't go back, the `kind` is `notBack`, and `scriv` is where the `.scriv` is now.


## The git of a project

`@magicians/grim-tools/project-git` runs only in Node, as it runs the git of the computer. Its calls take the disk, and the place of the project: its `.scriv`, and the `.grimspec` that keeps its files.

* `planGitSetup` - says where the repository would go, whether the project can move into a new folder, and what git needs first. It writes nothing.
* `setUpProjectGit` - moves the project where asked, starts the repository, and makes the first commit. `stopped` is why it stopped after the move or the start of the repository, and `place` is where the project is now.
* `uncommittedChanges` - gives each change to the project that no commit has, as `git status` finds them, or none for a project in no repository. `isIgnored` says that git ignores the project, and `missing` why the computer runs no git.
* `commitChanges` - commits those changes and nothing else, with the hooks of the repository, and gives them. Its `signal` stops git, each hook and the signer, and the index goes back as it was.
* `commitNeeds` - says whether the computer has git, whether git has a name and an email for the commits, and whether the repository is on no branch.
* `installAppleTools` - opens Apple's dialog, which installs its command line tools.

A refusal is a `ProjectGitError`. Its `kind` names the reason, and `said` holds what git and its hooks printed, or the files with a conflict.


## Proposals

A proposal is a git patch in the `proposals/` folder of the `.grimspec`. The marks of its changes are in a file beside it. These functions take an open project, an `OpenProject`: the project, its files and its documents. Its `proposals` holds a small set of functions that the program gives: the save, the images that the text links to, the format to compile with, and the words that a person reads.

* `listProposals` - gives each proposal, with its subject, its date and how many changes it makes. One that nothing can use has a reason in their place.
* `countProposal` and `checkProposal` - give how many changes a proposal makes, and what it breaks in the project. Where the compile group is Current Selection, or the contents filter goes by the selection, `checkProposal` compares no compile, and its `notCompiled` says why.
* `proposalOver` and `textOver` - give what a proposal makes of the project, with each of its changes, and the text of one document with and without it.
* `isAlreadyHeld` - says whether the project has every change of a proposal already.
* `sharedVersions`, `takeVersion` and `settleShared` - give the paragraphs that two proposals change, save one version of a paragraph, and settle the changes to it.
* `markProposal`, `markTyped` and `stepTyped` - approve or deny changes, keep that the person typed over one, and take that back.
* `typedOf` and `denyTyped` - give what the person typed in a change, and deny the change with or without it.
* `applyDecided` - makes the approved changes, drops the denied ones, and takes out each proposal that the project had already. It gives the subjects and the files that a commit needs.
* `keepProposalIn` and `proposeBroughtIn` - keep a patch as a proposal under the first free name, and make a proposal of changes to the compiled files.

The calls merge a proposal once, while no file of the project changes. Where the project changed since the patch, a call needs the files that the patch starts from. `listProposals` names them in `needs`, and each call takes them as its last argument.

These functions work on the patch itself, and on the disk:

* `writePatch` and `patchFile` - give the text of a git patch, and the part of a patch for one file.
* `copyProposal`, `chosenName` and `proposalTimes` - copy a patch from anywhere into `proposals/`, give the name that the copy takes, and give when the file of each proposal was made.
* `commitProject`, from `@magicians/grim-tools/project-commit` - commits the files that `applyDecided` changed, and no others. It opens the git repository, so it is for Node only.

## The compile graph

The compile graph shows the steps of the compile as nodes, with wires between them. It is one JSON document. An editor draws it, and a program or an agent reads and changes it. Each node has a type, a bypass flag that turns its step off, and settings. The document holds the stages of GrimSpec's Ingest tab and Compile tab in one chain: Input files, Before ingest, the Ingest stage, After ingest, then Your project and the other stages of the Compile tab. Your project ends the Ingest tab and starts the Compile tab. Each stage holds its frames and its boxes. An ID names one node, and stays the same each time the graph is built.

* `scrivenerGraph` - gives the graph of the compile settings and format that `readModel` read. It is async. It has a box for each section type of the project, also one that no document takes, for each layout of the format, and for each style of the format or the project. A style that only the project has carries `unwritten`, since the format writes nothing for it. `sectionTypeNodeId`, `layoutNodeId` and `styleNodeId` give the IDs of those boxes. `ruleOfNode` gives the ID of the rule that a box of the Ingest tab is for, and nothing for any other box. The steps are in the order that Scrivener's compile runs them. Write the files has the display flag.
* `writeGraph` - gives the text of the graph's file, `grimspec.compile-graph.json`. The keys are sorted, with one entry on each line, so git merges most changes line by line. The text has only the settings that the graph keeps: those of the boxes of the Ingest stage and of your own steps, a group's name, and the compile group. The project's own files hold the others.
* `readGraph` - reads that text, and checks it against the schema. It stops on a graph of more than 2000 nodes, or of more than 64 groups in one another.
* `currentGraph` - brings a kept graph up to its project. It adds a box for each section type, layout and style that the project gained. It also gives each skipped style, and each section type with a script in its place, that the project no longer has. `describeGoneBox` gives the words for one.
* `writtenParts` - gives the parts of a section that a layout writes in the style that it gives them, from the layout's settings and the format's. The text and the notes take a style only with Override text and notes formatting on.
* `stoppingStyles` - gives, by layout and part, the IDs of the paragraph styles that the compile stops on there. An empty ID stands for no style. The result is empty for a format that the compile stops on with any style. Its arguments are the project and the format.
* `checkGraph` - gives each problem in the graph: a wire to a node that is not there, a loop, an ID of two nodes, a node in a frame that does not hold its type, a step that is missing, steps that are not in one chain, a changed wire of a frame whose order is fixed, a branch on a wire that does not join two nodes of After Compile or two pre-process nodes, a Before Compile with nodes and no wire to its end, a bypass of a step that always runs, an After ingest that does not end with Check the round trip, or an order flag that is wrong. It also gives each input of a post node that names neither Write the files nor a node of After Compile that runs before it. It gives each input of a Make Project node that names neither Write the files nor a post node that runs before it, and each input of a pre-process node that names no pre-process node that runs before it. It gives an input from a node with no output artifact. It gives an input's pattern that matches none of its node's files, where those are known. It gives an input's pattern that is too long, or takes too many steps to match. It gives a placeholder in the quotes of a command line, too. `knownWrites` gives the files that Write makes for a project with a TargetFile field. It is async.
* `ownOrder` - a flag of the graph. It is on when the steps do not run in Scrivener's order, because Scrivener compiles the project in another order.
* `bypassNode`, `scriptNode`, `moveNode`, `removeNode`, `putInOrder`, `addPostNode`, `addMakeProjectNode`, `addPreNode`, `addIngestNode`, `branchWire`, `limitNode` and `withLanguage` - give a changed copy of the graph, with its `ownOrder` flag set to match. `scriptNode` puts a script in a step's place, or takes it out. `moveNode` joins the nodes on each side of the old place, and stops with `GraphChangeError` on a move that leaves a new fault. `movedNode` makes the same move, and also gives each way to the compile that the move adds or takes away. `drawMove` gives the moved graph with its faults, for an editor to draw. `removeNode` takes out a step of a person's own, and gives what each step after it follows then, and each way that goes with it. Both leave the compile a way to run where every tool works. The `told` of a `GraphChangeError` gives its reason with each node named as the caller names it. `putInOrder` puts the steps of Fill in and replace back in Scrivener's order. `addPostNode`, `addMakeProjectNode`, `addPreNode` and `addIngestNode` give the new node's ID too. `addIngestNode` puts a step in Before ingest or After ingest, and never after Check the round trip. `moveNode` takes a node of After Compile with the steps after it, into a chain, onto a branch, or to a chain of its own. `addPreNode` puts the node before or after a pre-process node, or at the end of Before Compile. A branch that it adds leads on to that end. With no place, `addPostNode` and `addMakeProjectNode` start a chain. The three can also put the node on a branch, `on`, from the node it follows. `branchWire` sets the branch of a wire, or takes it off with none. It stops with `GraphChangeError` when the graph has no such wire. It also does when the wire does not join two nodes of After Compile or two pre-process nodes, or the exit code is not a whole number from 0 to 255. `limitNode` sets the time limit of a post node, a pre-process node or an ingest script, or takes it off with none. It stops with `GraphChangeError` for any other node, and for minutes that are no whole number from 1 to `TIME_LIMIT_MAX`.

The render reads the contents, the section types, the layouts, the styles and Text to Markdown at once. So those stages keep their places, and no step moves among them. The steps of Fill in and replace change the text one after another, and move among themselves. The placeholders run twice: before the replacements, and again after them. Around the text and Join and write keep their places too.

`STAGE_CATALOG` holds each type of node: the stages, and the frames and boxes in each. `nodeType` gives a type by its name. `COMPILE_STAGES` gives the stages of the Compile tab in order, and `INGEST_STAGES` those of the Ingest tab. Each type has a zod schema of its settings, and says these things:

* `runsBack` - whether its step runs back.
* `canSkip` - whether the compile or the ingest can skip it. A box with no settings can't be skipped.
* `step` - the step of the compile that it is, from scriv-tools' `STEP_CATALOG`.
* `inGraph` - the settings that the graph's file keeps where the project keeps the others, such as the compile group and the language.
* `options` - the options that a box holds, each with the keys of the settings that hold its value. A box of the Compile tab holds options of Scrivener's compile, by their IDs in scriv-tools' register. A box of the Ingest tab holds options of the ingest, by their IDs in scriv-tools' list of ingest options. An option with no key has no field in the box.
* `holds` - the types inside a stage or a frame.
* `stepOrder` - whether those move among themselves, keep a fixed order or have no order.
* `repeats` - whether a frame holds any number of the type, such as a box for each style.
* `wires` - the wires between the types inside a frame whose steps keep a fixed order. A wire of the Ingest stage that only one way of a file takes names that way: `new-file` or `changed-file`.

The Ingest stage holds the ingest's own steps. Markdown folder keeps the folder that the ingest reads, and the files that it leaves out. Is it in the project already? finds whether a file is new or one that the project holds, and keeps how a moved file pairs. A new file goes through the rules, Split into sections, Give each thing a style and Make the documents. A changed file goes through Find where each change came from, which keeps the two style settings of the uncompile, then Changes that can not go back and Put it in the project. The rules hold a box for each rule, of its kind: By path, By front matter, By shape or By paragraph start. Each rule's box has the rule's ID, and the rules run in the order of their IDs. A rule that is off stays in the graph, and the ingest leaves it out. The ingest skips no other box.

Before ingest and After ingest hold ingest scripts, `ingest-script`, each a tool of a person's own. Its settings are those of a post node, with no files: the tool, its arguments, the shell, the folder, the environment, the time limit, and whether a failure stops the chain. The steps of a stage make one chain, with no branch and no group. A step can move from one of the two stages to the other. After ingest ends with Check the round trip, whose settings are `compileAgain`, on without a value, and `stopBeforeSave`, off without a value.

Each box of the Ingest tab holds the options that change its step: Scrivener's options of an import and of a folder sync, and the ingest's own.

* Markdown folder - the folder, the files that the ingest leaves out, and Scrivener's options of which files an import or a sync reads, when, and how.
* Is it in the project already? - the path field and the pairing of moved files, which the ingest reads from their settings, and what the ingest does with a new, changed or missing file.
* A rule's box - its rule.
* Split into sections - Scrivener's ways to split a Markdown file.
* Give each thing a style - the style mapping, which the ingest reads from its setting, and Scrivener's options of the font, the Markdown and the footnotes of the text.
* Make the documents - where the new documents go, which the ingest reads from its setting as the binder ID of an item.
* Find where each change came from - the two style settings of the uncompile, its two settings for a new heading, and Scrivener's option that takes the styles out of a synced file.
* Changes that can not go back - what the ingest does with a change that maps back to no document.
* Put it in the project - the changed title, and the snapshot.
* Your project - the project, its compile format, and the options of what the command writes and prints.

An option that the ingest does not take, or that no source proves, has no field, and the list gives its reason. An option that changes no ingest is in no box.

A person can put steps that are next to each other in one chain into a group, with `collapseNodes`. A group can stand in each frame whose steps move, and takes one place in its order. `collapseProblem` says why some nodes can't go into one.

A skipped box keeps its settings. The compile runs as if the project set none of them. A box in a skipped group is skipped too. `skippedBoxes` gives the IDs of the skipped boxes that hold some.

The preview of a compile runs only the nodes with Include in preview on. `previewGraph` and `previewPreGraph` give the graph with each other post node or pre-process node skipped, or nothing when none of them runs with the preview.

A skip leaves the settings that other boxes use. So a skip of Rich text to Markdown leaves Use Pandoc syntax as it is, since the metadata, the contents and the links between files use it. A skip of Footnotes & Comments leaves the footnotes, the comments and the annotations out of the text. A skip of a style also takes it out of its role, such as the block quote style.

`nodesRunBack` takes a whole graph, and gives how each node runs back, by its ID: what becomes of a person's change to a compiled file at that node (see [The compile rules](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/library.md#the-compile-rules) in scriv-tools). `noWayBack` says why each part that can't come back can't. A box goes by its own settings, and by those of the boxes that it depends on. A section type goes by its layout, and the notes go by the switches of General Options. The marks of a style go by the other styles, and by what the format uses it for. A node that runs a person's own tool runs forward only: a pre-process node, a post node, or a script in a step's place. A box in a frame with a script does too, unless the box is a step of its own. A Make Project node makes another project, so it runs forward only too. A group runs back both ways when each of its nodes does, and one way only when none of them runs back. Otherwise it runs back in part. Its `noWayBack` holds the reasons of all its nodes, each once. A skipped box runs back as the compile without its settings does. So a skipped Rich text to Markdown leaves out bold and italics. The nodes of the Ingest tab only read files in, so the map holds none of them.

These functions give scriv-tools' compile the order of a graph:

* `readGrimSpecGraph` - reads the graph that a project's `.grimspec` keeps, and stops on a fault in it. It is async. `grimSpecGraphFile` gives the path of the graph's file. `keptGraph` reads the graph in a file, and does not look for faults in its nodes and wires.
* `compiledBy` - gives a model that compiles by one graph: in its order, and without the settings of each box that it skips. A project whose `.grimspec` keeps no graph compiles by its own model, in Scrivener's order.
* `graphOrder` - gives the order that one graph gives a model, for the `order` of the model.
* `ingestSettingsIn` - gives the settings of the ingest that the boxes of a graph's Ingest stage keep, joined as scriv-tools' Source step takes them. It leaves out each rule that is off. `keptIngestSettings` gives them with those rules.
* `ruleMatchCounts` - gives how many files of a classification each rule matches, and in how many of them it applies, by the rule's ID. A rule that matches no file has no count.
* `withIngestSettings` - gives a graph whose Ingest stage keeps the settings of the ingest: each part in its box, and each rule in a box of its kind. A rule keeps its bypass flag. The ID of a rule's box is `rule:` and then the ID of the rule.
* `compileGroupIn` - gives the compile group that a graph keeps, or none. `startGroup` gives the group that a compile starts from, for the `group` of the compile's options. It is the graph's group, else the group that the project keeps, else the Draft folder. A kept selection takes the items that the caller gives.
* The language - a graph can keep one for the dates, the times and the number words. A model that the graph orders takes it. The `language` of the compile's options wins over it.
* `plannedSteps` - gives the steps of the compile in the graph's order. `outputStep` gives the step whose output a node shows.

Every compile of scriv-tools' library takes such a model, `runSteps` and `uncompile` included. A graph that bypasses a step that the compile needs stops the compile with `CompileGraphError`.

A post node holds a tool, by its full path. It also holds the tool's arguments, the folder that the tool runs in, and environment variables of its own. The tool, the folder and each script among its inputs take a full path, so a graph that gives one without it doesn't read: no reader searches a PATH or a folder for one. With `shell` on, `/bin/sh -c` runs the tool and its arguments as one command line, so pipes and redirects work. On Windows, `machineTools` refuses such a node with the words of `noShell`, since `cmd.exe` can read the name of a file as a command. Its `inputs` are optional, and each one gives files. They are a list set by hand, the output artifact of Write the files or of a node of After Compile that runs before it, or a script that prints an artifact. A pattern can take only some of a node's files. Its `output` says where its own artifact comes from: a file that its tool writes, or a list of files set by hand. With no `output`, it makes no artifact. "Stop the chain on a failure", `stopOnFailure`, is on by default. `runFor` says how the tool runs when the compile writes several files: once for each file, `each-file`, the default, or once with every file, `all-files`. `timeLimit` is the limit of the node's whole run, every run of its tool together, in whole minutes. It has none by default. It is at most `TIME_LIMIT_MAX`, 35,791 minutes, about 24.8 days: the longest a JavaScript timer waits, since a timer set longer fires at once. "Include in preview", `includeInPreview`, is off by default: GrimSpec's preview of the whole compile runs the node too, and skips it while it is off.

A pre-process node holds the same settings as a post node. It runs in Before Compile, and its tool can change the project. Its `inputs` take the output artifact of a pre-process node that runs before it, not that of Write the files or of a post node. Pre-process nodes chain one after another, and a wire leads from the last one to the end of the stage, `before-compile`. A wire between two of them can have a branch, as between post nodes. After a failure, with "Stop the chain on a failure" on, only the pre-process nodes on a branch for it run. A branch goes on when it joins the chain again, or leads to the end of the stage. When no branch goes on, the compile does not run.

A Make Project node makes a Scrivener project from the Markdown files that it takes. It runs in After Compile, in a chain with the post nodes. These are its settings:

* `inputs` - where its files come from, in order: the output artifact of Write the files, or of a post node that runs before it. A pattern can take only some of a node's files. With no inputs, the node fails.
* `project` - the full path of the project that it makes, with `.scriv` or `.grimspec` at its end (required). For a `.grimspec` that is not there, the node makes one, with a `.scriv` of the same name in it. The `.grimspec` keeps the style of the files' lists and tables, as the first ingest into a new project does. Where a `.scriv` of that name is beside it, the node takes the files into that one, and moves it into the `.grimspec`. It makes no second. It then takes the style where nothing else changed the project since the node made it. The output says so where the style of the files stays out, since the Draft had text already. A `.scriv` alone has no place for that style.
* `template` - the full path of a project template, with `.scrivtemplate` at its end, which a new project starts from. It gives the project its styles and section types, and the documents of its Draft stay out. With none, a new project takes the styles, section types, custom fields and compile format of the project that the compile reads.
* `whenThere` - what the node does when the project is there already. `ingest`, the default, takes the files into it again. Where a file takes the place of a text that something else changed since, the node names the item, and a snapshot keeps the text. `make-again` puts a new project in its place. It stops, and changes nothing, where something else changed the project since the node made it. With no record of the project, that is any project that git does not have committed as it is. `stop` fails with an error that names the project, and changes nothing.
* `ingest` - how the files come in, by the settings of the Ingest stage with no folder and no destination: the rules, the files to ignore, the field and the styles (see [The compile rules](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/library.md#the-compile-rules) in scriv-tools). New documents go in the Draft. They are the node's own, and the Ingest stage's do not apply. With no rules, no file gets a section type from a rule.
* `stopOnFailure` - "Stop the chain on a failure", on by default.

Post nodes run in After Compile, and a node that no wire comes to starts a chain. One stage can hold more than one chain. A wire from one node of the stage to another can have a branch, `on`: `success`, `failure` or an exit code. The next node then runs only when the first ends that way. So a failure can go on to another node, and the chain goes on from there. A chain never loops back on itself. `stageCatalogJsonSchema` gives the catalog with each schema as JSON Schema. A setting has the `default` that Scrivener gives it in a new project or a new format, or that the graph takes without it. A setting with no one value to start from, such as a title, has none.

A step's node can name a script in its place, in `script`, with a post node's tool, arguments, folder, environment and shell. A script can stand in for each node that is a step of the compile, a stage such as Styles included. A step that the compile needs is never bypassed, but a script can stand in for it. So a script can fill an empty project before the compile, and a post node can run an agent after it. `startWholeCompile` runs the scripts as part of the whole compile. A program that runs them itself uses these pieces:

* `readScriptOutput`, from scriv-tools - reads and checks what a script printed.
* `runs` - an argument of `compiledBy` and `graphOrder`: the output of each script, by its step's ID. The compile carries on from each output in place of its step. A script can change the project, so the runner reads the model again after each script. With a script in place of Write the files, the script's output artifact goes to the post nodes, and the runner writes no files of its own.

A compile that meets a script with no output stops with a `CompileGraphError`.

`runPreNodes` runs the pre-process nodes. A program that runs them itself uses these pieces:

* `preProcessNodes` - gives every pre-process node that is on, in the graph's order. The next node to run is the first on the chain's path that the compile has no run of. The path goes on from each node that ran, along each wire that carries the chain on.
* The wires - a wire from a pre-process node or a node of After Compile carries the chain on by the node's exit code, the wire's branch and the node's "Stop the chain on a failure".
* `runs` - also holds the run of each pre-process node that ran, by the node's ID: its tool's exit code, and its output artifact, when there is one. A tool that fails can make none. The runner makes the artifact as for a post node: `readStepOutput`, from scriv-tools, reads the one that the tool wrote. For a node with no `output`, it is an artifact with no files.

The runner runs the pre-process nodes, then reads the model again, since the compile reads the project as they left it. A compile stops with `PreProcessError`, a `CompileGraphError`, while a pre-process node on the chain's path has no run. It also stops when the path stops before the end of Before Compile, and the error names the nodes where it stops. For each one, it says whether the tool failed or no wire leads on. The command line gives it exit status 1.

`runPostNodes` gives each run of a post node's program its arguments, from the files that the node takes, the path that the compile saves to, and the output folder. It fills in the placeholders of the arguments. The program is the tool, or `/bin/sh` for a node with `shell` on. For such a node, a run's arguments are `-c` and one command line, with each placeholder filled in as a quoted word. A node takes its files from the artifacts of the steps before it and the files in the output folder. Its own artifact is the one that its tool writes, or the files set by hand. `runPreNodes` does the same for a pre-process node. `formatScript` gives how a node runs the script that a compile format holds: its file in the `.grimspec`, its program and its arguments. `keptScriptIn` gives the kept script that a node's arguments name, and `sameScript` tells whether a kept script is a format's, apart from its line ends. See [grim-tools graph add-post](command-reference.md#grim-tools-graph-add-post) and [grim-tools graph add-pre](command-reference.md#grim-tools-graph-add-pre).

The next node of After Compile to run is a post node or a Make Project node: the first node on the path through After Compile that has no run. The path goes on from each node that ran, along each wire that carries the chain on for its exit code. `runPostNodes` also gives the nodes where the path stops: each node that failed, and from which no wire carries the chain on. With no next node, the chain is done.

The library also runs the nodes, through the tools that its caller gives:

* `runPostNodes` and `runPreNodes` - run the nodes of After Compile, or of Before Compile, as the wires lead. Both are async. They take the graph, where the compile saves, the tools and a stop. They give how each node ended, and the nodes where the chain stopped. With no `makeProject` in the tools, the chain passes each Make Project node.
* `runIngestSteps` - runs the steps of Before ingest or After ingest in the same way, on the project and the folder that the ingest reads. `ingestTools` gives the steps of a stage that are on, and `failedSteps` gives those that failed in a run, each with whether it stopped the chain. The run names the tool of each step that it had. Where a step takes `<$grimspecfolder>` and the project has no `.grimspec`, no step runs.
* `startWholeCompile` - starts the whole compile of a project on copies, as `project uncompile` does. It gives the project as the pre-process nodes and the scripts left it, and what each of them gave. Its `finish` takes the text of each file that Write writes, and gives the text of each file after the post nodes. Its `write` takes the compiled files as `project compile` has them, images too, and gives each as the post nodes left it. On copies, a tool gets a copy of each file of the output folder that its node names, and `warn` takes a line for the copies of each node. `realChange` takes the line of each real file that changed while the tools ran. With none, `warn` takes it. `mark` marks the folder of the copies, so a program can remove the folders of its ended runs. With `committedFile`, those files come from the last git commit. With `inPlace`, the tools run on the project itself and its real output, and there are no copies. Its `remove` removes the copies, and calls the `warn` that you give where a folder stays. It gives nothing for a graph that runs no tool.
* `uncompileOrder` - gives the order of an uncompile, for scriv-tools' `folderDrift` and `readUncompile`. It is Scrivener's order, or the graph of the last commit, whose tools run on copies. `language` is the language of a compile whose graph keeps none. `end` removes the copies. It throws an `UncommittedGraphError` where the last commit does not hold the graph.
* `roundTripTime`, `compileRoundTrip` and `compareWithFolder` - check the round trip of an ingest. The first tells when the box Check the round trip checks it, before the save or after it, and gives none where it does not. The second compiles the project to the files of the folder. The third compares those with the folder, by the list of the files that came in. It gives the count of the files that have each byte of the compile, and both texts of each file that differs. It also gives each file whose line endings, byte order mark, or last blank lines or spaces a write changes, which is no difference. It gives the reason in place of the texts for a file that the compile does not write, that the folder no longer holds, or that is not in UTF-8. `whyUnchecked` gives why a check could not run.
* `postsTakeProject`, `runPlace` and `makeRunFolder` - tell whether a post node that is on names the project, and make a copy of the project and of its formats' scripts in a folder of the `.grimspec`. `postsTakeGrimspec` tells whether one names the `.grimspec`, as a node that runs a format's script does. `takeInScripts` takes the kept scripts into a project's files in memory, which the copy comes from. The `remove` of that folder removes the copy, and calls the `warn` that you give where the folder stays.
* `previewCopies` and `watchedCopies` - run the tools of a preview on copies. The first plans the copies of the files of the output folder that its nodes name. It also gives the graph that leads to them, and a sentence for each node that can't run there. `isOnCopies` tells whether a node names such a file, or leads to a compiled one there. Give the folder where the tools run with no copies as `runsIn`. `isInOutput` then tells whether that folder is the output folder. `places` are the real places that the tools must not reach, for `keptOffRealPaths`. `lacksOutput` tells whether one can name such a file while no output folder is known. The second runs the tools, and gives a line for each file that they had no copy of, and for each real file that changed.
* `machineTools`, from `@magicians/grim-tools/machine-tools` - the tools of the computer, for Node only. It runs each tool by its full path, with the environment of the process and the node's own variables over it. A stop ends the tool and each process that it started. `TOOL_WORDS`, from `@magicians/grim-tools`, gives its messages in English.
* `toolGate` - asks a person before the tools of a graph run. The caller gives the graph, whether the tools run around the compile or around the ingest, where the compile saves, the folders that hold the project, the files that git tracks there, a way to ask, and a way to keep the yes. It also gives `committedReader`, which reads what the last commit holds. A yes covers a tool as it is now, and as the last commit holds it, each once the person gave it. `runsCommitted` says that the run takes the tools of the last commit, as an uncompile does. `allowed` tells whether the tools of some nodes may run, and asks where one is new, changed or moved to another stage, or runs in another folder. `guarded` gives the tools of a chain, and checks each run right before its start, with its real command, folder and environment. `ownToolIds` gives the nodes that run a tool, and `toolLines` gives a tool as a question shows it. `scripts` says that the run starts the scripts in place of a step too, so the question lists them. `aroundProject` gives the folders that hold a project, and the files that git tracks there. The file `ALLOWED_TOOLS_FILE` in the data folder of GrimSpec keeps each yes, for GrimSpec and for the command line. `allowedIn` reads the yeses from its JSON, and `withAllowed` puts one in.

`makeProject` runs a Make Project node, and is async. It takes the node's settings, the files that the node takes, the output folder, the project that the compile reads, the file system and the name of the machine. A new project is whole in memory before the function writes any of it. `readings` gives the reading of each place of a file that reads in two ways, by the ID of the place (see [Say how a place in a file reads](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/tasks.md#say-how-a-place-in-a-file-reads) in scriv-tools). A place whose two readings conflict stops the run without one. Each file keeps its path under the output folder in the field that the settings name, or in the TargetFile field, so a later run finds its item again. The function gives a `MadeProject`: the exit code, the output artifact, what the run says, and the ID of each reading whose place it found. The exit code is 1 when a change to a file did not come in. The function throws, and writes nothing, on what stops the run. Examples are a node with no Markdown file, a rule whose section type or style the project does not have, a field that it does not have, a project that Scrivener has open, and a project that is the one the compile reads.

This example compiles a project in the order of its graph, and prints its text. It imports scriv-tools and `@magicians/filesystem` by name, so install them beside grim-tools:

```
npm install @magicians/grim-tools scriv-tools @magicians/filesystem
```

Then, in an ES module:

```
import { disk } from '@magicians/filesystem/disk';
import { compileModel, readModel } from 'scriv-tools';
import { compiledBy, inGrimSpec, projectPlace, readGrimSpecGraph } from '@magicians/grim-tools';

const { scriv, grimspec } = await projectPlace('Notes.grimspec', disk);
const model = inGrimSpec(await readModel(scriv), grimspec);
const graph = await readGrimSpecGraph({ grimspec, files: { promises: disk } });
console.log(await compileModel(graph ? compiledBy(model, graph) : model));
```
