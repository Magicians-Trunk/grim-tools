# Command reference

The examples of this part run in their order, in a new folder with a `Notes.scriv` in it. The commands at the start of [Tasks](tasks.md) make one.


## grim-tools

Prints the help or the version of grim-tools, or runs a command.

**Synopsis**

```
grim-tools --help
grim-tools --version
```

**Description**

`grim-tools` prints what an option asks for to stdout. With no option, it says on stderr that it needs a command, and prints the help there. A command or an option that it does not have stops it, with an error on stderr.

**Options**

* `-h`, `--help` - print the help.
* `--version` - print the version of grim-tools.

**Exit status**

0 when it printed the help or the version, and 2 when the command line is wrong.

**Examples**

```
grim-tools --version
```

## Compile and read

These commands take the arguments and options of the scriv-tools command with the same name. They write the same output, and give the same exit status. `item ingest` also exits with status 6 where a file differs from the compile of the project (see [Take in Markdown files by the rules of the graph](tasks.md#take-in-markdown-files-by-the-rules-of-the-graph)). They also take a `.grimspec` as the project, and `--grimspec FOLDER`, which gives the `.grimspec` beside a `.scriv` (see [Name a project](tasks.md#name-a-project)). When the `.grimspec` of the project keeps a compile graph, each one runs the compile in the order of the graph. On any other project, each one runs it in Scrivener's order. See [Command reference](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/command-reference.md) in scriv-tools.

* `grim-tools project compile` - compiles a project. Without `--group`, it compiles the group that the graph keeps, or the Draft folder. It runs the pre-process nodes, the scripts and the nodes of After Compile (see: Compile a project by its graph). It asks before it runs them, and `--allow-tools` lets them run with no question (see: Let the tools of a project run). With `--dry-run` or `--check`, it runs none of them. It stops with exit status 1 on a fault in the graph, and on a tool that fails where its chain stops. It leaves each file that something else changed, names it, and exits with status 1. `--replace` names one to replace all the same (see: Replace a file that something else changed). After a compile to many files, it asks whether to remove each file that no page writes any more. `--yes` agrees to that alone, and `--no-input` asks nothing (see: Remove the files that no page writes any more).
* `grim-tools project uncompile` - brings changes to the compiled files back into the project. Without `--output`, it takes the folder of the compiled files that the `.grimspec` keeps. Without `--group`, it takes the group that the graph keeps, as `project compile` does. The default of `--fitting-style` is the `fittingStyle` setting of the Ingest stage. The `movedFiles` setting of that stage says how moved files pair. It runs the pre-process nodes, the scripts and the post nodes of the graph, on copies (see: Compile a project by its graph). It asks before it runs them, takes `--allow-tools`, and runs none with `--dry-run`. It stops with exit status 2 when the last commit of the `.scriv` does not hold the graph of the `.grimspec` beside it.
* `grim-tools item export` - writes items to files to edit, with their compiled text. `scriv-tools item import` puts the files back.
* `grim-tools item read` - prints the text of one item as the compile writes it, or its notes.
* `grim-tools item ingest` - takes Markdown files into a project. It runs the steps of Before ingest and After ingest, then shows each file that no longer matches the compile of the project. It asks before it runs the steps and the tools of the compile, takes `--allow-tools`, and runs none with `--dry-run`.

When the Ingest stage of the project's compile graph keeps settings, the files come in by the rules of the stage. `item ingest` renames nothing. Each section of a new file becomes an item, with the path of the file in its path field. A file that the project compiles updates its items, and the command names each change that cannot map back. A file that moved updates its items too, and they take its new path. The settings of Is it in the project already? say how it pairs, and the command asks about one that also has other text. The command also prints how many items it makes and changes, and each title before and after. With `--quiet`, it leaves out the counts, and still prints each title. Where a file needs a raw markup style and the compile format has none, the command adds one to the format. The files that the `ignore` setting matches and the files that git ignores stay out. The path field is the field that Is it in the project already? keeps, else the TargetFile field, and `--field` wins over it. The style mapping is the one that Give each thing a style keeps, and `--mapping` wins over it. A selector names the item that new documents go under. Without one, they go under the item that Make the documents keeps. The command stops with exit status 2 where that box keeps no item, an item that the project does not have, or an item in the Trash. See [Take in Markdown files by the rules of the graph](tasks.md#take-in-markdown-files-by-the-rules-of-the-graph).


## Convert and export

### grim-tools project convert

Puts a `.scriv` in a new `.grimspec` beside it, with the same name.

**Synopsis**

```
grim-tools project convert PROJECT [--grimspec FOLDER] [--copy] [--dry-run] [--json] [--yes] [--no-input]
```

**Description**

`project convert` moves the `.scriv` into the `.grimspec`, and prints its new place. It asks first, and with no yes it changes nothing. With `--copy`, the `.scriv` stays, and a copy without Scrivener's lock goes in the `.grimspec`. The command then asks nothing.

A `.grimspec` outside any git repository gets one of its own, on the branch that git's `init.defaultBranch` names.

With `--grimspec`, the files that this `.grimspec` keeps for the `.scriv` go into the new one, and the `.scriv` comes off its list. Where other `.scriv` files share them, the command copies them. A `.grimspec` with the name of the `.scriv`, beside it, becomes the one that holds it.

The question, `--dry-run` and `--json` name each file and folder that leaves the other `.grimspec`. Without `--grimspec`, the command looks in the folder of the `.scriv` for a `.grimspec` that tracks it. It warns of each one, and leaves the files there.

The command replaces nothing. When it stops, on an error or on Ctrl+C, it takes back each change, and the `.scriv` is where it was. If it can't take one back, the error says where the `.scriv` is now.

The command removes only what it can prove that it wrote, by a hash of each file. When the system ends it, the next `project convert` takes away what is left, where nothing in it changed. It names any other folder that a convert left, and does not touch it. An old file that it can't remove stays, with a warning.

A copy takes only files, so a link to a folder stops it. A link that leads out of the `.scriv` stops it too, since the copy would hold a file from outside. A link that leads out of the `.grimspec` that `--grimspec` names stops a move as well. The error names the link, and where it leads. A move warns of each relative link that leads out of the `.scriv`, since the move breaks the link.

**Options**

* `PROJECT` - the `.scriv` folder, the `.scrivx` file in it, or a `.grimspec` that tracks it. See [Name a project](tasks.md#name-a-project).
* `--grimspec FOLDER` - the `.grimspec` beside the `.scriv` that keeps its files now.
* `--copy` - put a copy in the `.grimspec`, and leave the `.scriv` where it is.
* `--dry-run` - write nothing, and print the paths that the command would write and remove.
* `--json` - print the paths as JSON, with the `.grimspec` and whether it gets a git repository.
* `--yes` - agree to the move, with no question.
* `--no-input` - ask no question.

**Exit status**

1 in these conditions:

* The move got no yes.
* Scrivener has the `.scriv` open, and the command would move it.
* A link that the command would copy leads to no file, or leads out of the `.scriv` or the `.grimspec` that holds it.
* The command could not take back each change.
* You stopped the command.

2 when the `.scriv` is in a `.grimspec` already, or when it is a link and the command would move it. Also 2 when its `.grimspec` tracks other projects too, or when the one that `--grimspec` names holds a `.scriv`. 7 when something is there already.

**Examples**

```
grim-tools project convert Notes.scriv --copy
```

**See also**

[Put a project in a .grimspec](tasks.md#put-a-project-in-a-grimspec)

### grim-tools project export

Writes a copy of the `.scriv` of a project to a new folder.

**Synopsis**

```
grim-tools project export PROJECT --output PATH [--grimspec FOLDER] [--dry-run] [--json]
```

**Description**

`project export` prints the path of the copy. The copy has nothing that the `.grimspec` keeps, and no lock of Scrivener's. The project does not change. The copy gets its name once it is whole, so no part of it stays when the command stops.

**Options**

* `PROJECT` - the project. See [Name a project](tasks.md#name-a-project).
* `-o`, `--output PATH` - the new `.scriv` folder. A name with no `.scriv` gets it. Necessary.
* `--grimspec FOLDER` - the `.grimspec` beside the `.scriv`.
* `--dry-run` - write nothing, and print the path of the copy that the command would write.
* `--json` - print the path as JSON.

**Exit status**

1 when you stopped the command, or when a link in the project leads to no file or out of the project. 2 when the path is in the project or in its `.grimspec`, which holds one project. 7 when something is there already.

**Examples**

```
grim-tools project export Notes.grimspec -o Shared.scriv
```

**See also**

[Take a copy of the .scriv out](tasks.md#take-a-copy-of-the-scriv-out)


## GrimSpec projects

### grim-tools grimspec propose

Keeps the changes in a copy of a project as a git patch in its `.grimspec`, for review in GrimSpec.

**Synopsis**

```
grim-tools grimspec propose PROJECT COPY --name NAME [--grimspec FOLDER] [--subject TEXT] [--dry-run] [--json]
```

**Description**

`grimspec propose` writes the patch to `proposals/NAME.patch` at the top of the `.grimspec`, and prints its path. It does not change the files of the project. The paths in the patch start from the root of the git repository of the project. Where the project changed after the copy was made, the proposal takes those changes back too. The command then names the documents on stderr, or in the `warnings` of the JSON.

**Options**

* `PROJECT` - the project. See [Name a project](tasks.md#name-a-project).
* `COPY` - the copy that holds the changes, made from the project.
* `--name NAME` - the name of the proposal: letters, digits, dots, dashes and underscores. Necessary.
* `--grimspec FOLDER` - the `.grimspec` beside the `.scriv`.
* `--subject TEXT` - one line about the proposal, which the GrimSpec commit uses. The default is the name.
* `--dry-run` - write nothing, and print the path of the patch that the command would write.
* `--json` - print the files that the command wrote, and its warnings, as JSON.

**Exit status**

2 in these conditions:

* The project has no `.grimspec`.
* The copy is a different project.
* The copy has no changes.
* The project or the copy holds a link, whose file a patch can't hold.
* The name has other characters.

7 when a proposal with that name exists.

**Examples**

```
mkdir -p proposals
cp -R Notes.grimspec/Notes.scriv proposals/
scriv-tools item add proposals/Notes.scriv path:Draft --title 'Chapter 2'
grim-tools grimspec propose Notes.grimspec proposals/Notes.scriv --name chapter-2 --subject 'Add chapter 2'
```

**See also**

[Propose a change for review](tasks.md#propose-a-change-for-review)


## The git of a project

These commands take a project, and work on the git repository that holds it. They run the git of the computer. The project is the `.scriv` and its `.grimspec`: the one that holds it, or the one that `--grimspec` names.

### grim-tools git init

Starts a git repository for a project that is in none, with the rules for its merges and a first commit.

**Synopsis**

```
grim-tools git init PROJECT [--grimspec FOLDER] [--new-folder] [--name NAME] [--email EMAIL] [--dry-run] [--json] [--yes] [--no-input]
```

**Description**

The repository goes in the `.grimspec` that holds the `.scriv`, or in the folder that the `.scriv` is in. It gets all that `grim-tools git setup` writes. The first commit has the project, `.gitattributes` and `.gitignore`, and nothing else. Where one of these two files is there already, the command asks first. The file keeps its lines, and gets the rules after them.

Where scriv-tools does not run, the command says so in a warning, with the install that fixes it (see [Install scriv-tools for git](getting-started.md#install-scriv-tools-for-git)). It also warns where only the folder that `scriv-tools link` uses has scriv-tools, as an app that no shell started does not look there. It refuses a `.gitattributes` or `.gitignore` that is a link. It refuses a project that is in a repository. For that one, run `grim-tools git setup` in the repository.

With `--new-folder`, the `.scriv` first moves into a new folder beside it, with its name, and the `.grimspec` that tracks it goes along. The command asks before the move, and with no yes it changes nothing. It refuses a `.scriv` in a `.grimspec`, and one whose `.grimspec` tracks other `.scriv` files. If the move stops, the `.scriv` is whole, where it was or in the new folder.

If git or a hook refuses the first commit, the move and the repository stay, and the error says why.

**Options**

* `PROJECT` - the project. See [Name a project](tasks.md#name-a-project).
* `--grimspec FOLDER` - the `.grimspec` beside the `.scriv` that keeps its files.
* `--new-folder` - move the `.scriv` into a new folder first.
* `--name NAME`, `--email EMAIL` - the name and the email that each commit shows. The command keeps them in the config of this repository. Git needs them where its config has none.
* `--dry-run` - write nothing, and print the path of the `.git` folder and of each file of the rules.
* `--json` - print the paths, the place of the project and the files of the commit as JSON.
* `--yes` - agree to the move and to the change of a file that is there, with no question.
* `--no-input` - ask no question.

### grim-tools git commit

Commits the changes to a project, and nothing else in its repository.

**Synopsis**

```
grim-tools git commit PROJECT -m TEXT [--grimspec FOLDER] [--name NAME] [--email EMAIL] [--dry-run] [--json]
```

**Description**

`git commit` prints each file that it commits. Any other change in the repository stays as it is, also one that is staged. The hooks of the repository run. If git or a hook refuses, each file stays as it is, and the error gives what they said. With no change to commit, the command makes no commit and says so. It refuses a project that git ignores. It also refuses while a merge, a rebase, a cherry-pick, a revert or a bisect is in progress, or while a file has a conflict.

It takes the options of `git init`, but for those of the move. `-m TEXT`, or `--message TEXT`, says what the commit is for.

### grim-tools git changes

Prints each change to a project that no commit has, as `added`, `changed` or `removed`, with its path from the top of the repository. It takes them from `git status`, and says so where git ignores the project.

**Synopsis**

```
grim-tools git changes PROJECT [--grimspec FOLDER] [--json]
```

See [Start a repository for a project and commit](tasks.md#start-a-repository-for-a-project-and-commit).


## Git setup

These commands take the options of the scriv-tools command with the same name, and give the same exit status. They work on the git repository of the current folder, and take no project. See [Command reference](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/command-reference.md) in scriv-tools.

* `grim-tools git setup` - sets up the repository as `scriv-tools git setup` does, and adds the `.gitignore` line for the temporary files of GrimSpec.
* `grim-tools git status` - shows each rule and key of that setup as `ok`, `absent` or `differs`, and writes nothing.

See [Set up git for GrimSpec projects](tasks.md#set-up-git-for-grimspec-projects).


## This install

### grim-tools link

Puts a link to this grim-tools in a bin folder, so that a shell runs it by name.

**Synopsis**

```
grim-tools link [--dir FOLDER] [--remove] [--yes] [--replace] [--dry-run] [--json] [--quiet] [--no-input]
```

**Description**

`link` links the file that runs, from a release or an installed package. It shows the link and its target, and asks first. The question goes to stderr. When there is no terminal, or with `--no-input`, it changes nothing without `--yes`. When the folder is not on the PATH, it says so, and gives the line to add for the shell. It never replaces a folder.

**Options**

* `--dir FOLDER` - the bin folder. The default is `.local/bin` in the home folder.
* `--remove` - remove the link, when it points at this grim-tools.
* `--yes` - go ahead without a question.
* `--replace` - replace, or with `--remove` remove, a different file or link at that place.
* `--dry-run` - change nothing, ask nothing, and print what the command would do.
* `--json` - print the result as JSON: the target of the link, the links that the command writes and removes, and its warnings.
* `-q`, `--quiet` - print nothing of what the command does. Warnings and errors still go to stderr.
* `--no-input` - ask no question, also in a terminal. Without `--yes`, the command then changes nothing.

**Exit status**

0 when the link is there, or with `--remove` gone.

1 when nobody agreed, so nothing changed. Also 1 when `--remove` finds a file or another link at that place, without `--replace`.

2 when the command line is wrong.

7 when a folder is at that place, or a file or another link without `--replace`.

**Examples**

```
npx grim-tools link --dir "$HOME/bin"
```

Run it in the folder where you installed `@magicians/grim-tools` (see [Install grim-tools](getting-started.md#install-grim-tools)).

**See also**

[Run grim-tools by name](getting-started.md#run-grim-tools-by-name)


## Compile graph

The `graph` commands print and change the compile graph. See [The compile graph](library.md#the-compile-graph). The graph lives in the file that `--graph FILE` names. Without the option, a command uses the `grimspec.compile-graph.json` at the top of the project's `.grimspec`. `--grimspec FOLDER` gives the `.grimspec` beside a `.scriv` (see [Name a project](tasks.md#name-a-project)). A command that changes the graph of a `.scriv` with no `.grimspec` needs `--graph`. When the file is not there, the command starts from the graph of the compile settings and format of the project. The compile of a `.grimspec` reads its graph. See [Compile a project by its graph](tasks.md#compile-a-project-by-its-graph).

An empty `--graph` names no file, so it stops a command with exit status 2. So does an empty `TOOL` or `--folder` of `graph script`, `graph add-post`, `graph add-pre` and `graph add-ingest`.

Each command that changes the graph checks it first. It stops on a fault, such as a loop or a bypass of a step that always runs, and writes nothing. It sets the graph's `ownOrder` flag to match the order of the steps. The graph's file has no settings that the project keeps, and a graph that gives some stops the command.

A graph has a box for each section type of the project, also one that no document takes, for each layout of the format, and for each style of the format or the project. The box of a style that only the project has changes nothing in the output, since the format writes nothing for it. When the project gained one after the graph was written, the commands add its box, and the next change writes it to the file. A box can also name a style that the format no longer has. When the graph skips such a box, the skip does nothing, and the command warns of it.

### grim-tools graph show

Prints the compile graph as JSON.

**Synopsis**

```
grim-tools graph show PROJECT [--graph FILE] [--grimspec FOLDER] [--format FORMAT] [--file-type TYPE]
```

**Description**

The command prints the graph in the file that `--graph` names, or in the `grimspec.compile-graph.json` of a `.grimspec`. When there is no such file, it prints the graph of the compile settings and format of the project. It warns on stderr of each fault in the graph.

**Options**

* `--graph FILE` - the graph's file.
* `--format FORMAT` - the compile format of the project's graph.
* `--file-type TYPE` - the file type that the format compiles to, as for `scriv-tools project compile`.

**Exit status**

2 when the file does not hold valid JSON, and 1 when the JSON is not a compile graph.

**Examples**

```
grim-tools graph show Notes.scriv --graph graph.json
```

### grim-tools graph set

Checks a changed compile graph, and writes it to the graph's file.

**Synopsis**

```
grim-tools graph set PROJECT CHANGED [--graph FILE] [--grimspec FOLDER] [--dry-run] [--json] [--quiet]
```

**Description**

`CHANGED` is a JSON file with the whole graph, in the form that `graph show` prints. It gives no settings for the steps that the project keeps. Change those settings with `project choices` and the `format` commands.

**Exit status**

2 when the file does not hold valid JSON, or the command line gives no `--graph` for a `.scriv` with no `.grimspec`. 1 when the graph has a fault, gives settings that the project keeps, holds more than 2000 nodes, or holds more than 64 groups in one another. 7 when the graph's file is there and is no compile graph, with `--graph` and without it. The command never replaces such a file. It does replace a compile graph that a merge or an edit broke.

**Examples**

```
grim-tools graph show Notes.scriv --graph graph.json > changed.json
grim-tools graph set Notes.scriv changed.json --graph graph.json
```

### grim-tools graph bypass

Turns off the step of a node, and writes the graph's file. In the Ingest stage, a rule is the only box that turns off.

**Synopsis**

```
grim-tools graph bypass PROJECT NODE [--graph FILE] [--grimspec FOLDER] [--undo] [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet]
```

**Options**

* `--undo` - turn the step on again.

**Exit status**

2 when the command line gives no `--graph` for a `.scriv` with no `.grimspec`. 3 when no node has the ID. 1 when the graph has a fault, such as a bypass of a step that always runs.

**Examples**

```
grim-tools graph bypass Notes.scriv transformations --graph graph.json
```

### grim-tools graph script

Puts a script in place of a step, and writes the graph's file.

**Synopsis**

```
grim-tools graph script PROJECT NODE [TOOL] [--graph FILE] [--grimspec FOLDER] [--undo] [--folder FOLDER] [--env NAME=VALUE]... [--shell yes|no] [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet] [-- ARGUMENT...]
```

**Description**

The script stands in for the step. It reads the step's input as JSON on stdin, and prints the step's output as JSON on stdout. `project compile` and `project uncompile` run it. The node keeps the tool's full path, and the arguments after `--`. A script can stand in for each node that is a step of the compile, such as Your project, Assemble Binder, Styles, Transformations or Write the files. It can't stand in for any other node. See [The compile graph](library.md#the-compile-graph).

**Options**

* `--undo` - take the script out, so the step runs as it is. Give no `TOOL` with it, and no arguments after `--`.
* `--folder FOLDER` - the folder that the script runs in. The node keeps its full path.
* `--env NAME=VALUE` - an environment variable for the script. Give it once for each variable.
* `--shell yes|no` - run the script through `/bin/sh -c`. The default is no. With yes, the script and its arguments make one command line, so pipes and redirects work. On Windows, a node with yes does not run, since Windows has no `/bin/sh`.

**Exit status**

2 when the command line gives neither `TOOL` nor `--undo`, or both, or arguments after `--` with `--undo`. Also 2 for a node that is no step, or no `--graph` for a `.scriv` with no `.grimspec`. 3 when no node has the ID.

**Examples**

```
grim-tools graph script Notes.scriv project ./fill-project.sh --graph graph.json
grim-tools graph script Notes.scriv project --graph graph.json --undo
```

### grim-tools graph move

Moves a node to another place in its chain, and writes the graph's file.

**Synopsis**

```
grim-tools graph move PROJECT NODE [--graph FILE] [--grimspec FOLDER] (--after NODE [--on success|failure|CODE] | --before NODE | --new-chain) [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet]
```

**Description**

The nodes on each side of the old place join up, as they do after `graph remove`. Where every tool works, the compile still runs after the move. The steps of Fill in and replace move among themselves. A step of your own moves in its stage, or to the other of Before Compile and After Compile. A step around the ingest moves in its stage, or to the other of Before ingest and After ingest, and can't become a step of the compile. Every other node keeps its place, and Check the round trip stays last.

In After Compile, a step moves with the steps after it. So it can't go after one of those. With `--on`, it goes on a way on from a step, beside any other step there. With `--new-chain`, it starts a chain. `before-compile`, `after-compile`, `before-ingest` and `after-ingest`, the IDs of the stages, stand for the end of each stage. The end of `after-ingest` is before Check the round trip. A move between the stages takes one step, with no steps after it. The command stops on a move that leaves a fault, such as a step that takes the output of one that no longer runs before it.

Where the move adds or takes away a way to the compile, the command says so on stderr. With `--json`, `follows` lists each of those ways.

**Options**

* `--after NODE` - the ID of the node to put it after.
* `--on success|failure|CODE` - put it on a branch from the node that `--after` names. `CODE` is an exit code from 0 to 255.
* `--before NODE` - the ID of the node to put it before.
* `--new-chain` - start a chain in After Compile with it.

**Exit status**

2 when the command line gives none of `--after`, `--before` and `--new-chain`, or more than one, `--on` without `--after`, a place that the node can't move to, or no `--graph` for a `.scriv` with no `.grimspec`. 3 when no node has an ID.

**Examples**

```
grim-tools graph move Notes.scriv format-replacements --before project-replacements --graph graph.json
grim-tools graph add-post Notes.scriv /usr/local/bin/prettier --graph graph.json
grim-tools graph add-post Notes.scriv ./report.sh --graph graph.json
grim-tools graph move Notes.scriv report.sh --before before-compile --graph graph.json
grim-tools graph move Notes.scriv report.sh --after prettier --on failure --graph graph.json
```

### grim-tools graph remove

Removes a step of your own, with its settings, and writes the graph's file.

**Synopsis**

```
grim-tools graph remove PROJECT NODE [--graph FILE] [--grimspec FOLDER] [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet]
```

**Description**

Each step after the removed one follows the step before it. A step that followed on a failure or on an exit code keeps that branch. Any other takes the branch of the wire to the removed step. The compile takes no branch. So where the removed step led on to it, the step before leads on to it once it works. A way to the compile after a failure goes with the step. The command says on stderr what each step then follows, and on what, and each way that goes. `--json` gives the same in `follows`, with `gone` on a way that goes. With `--dry-run`, it says so and writes nothing. A step that waits for a failure can't start a chain, since it would always run. So the command stops where no step comes before the removed one.

**Exit status**

2 when the node is not a step of your own, or another step takes its output. Also 2 when a step waits for its failure or exit code and no step comes before it, or when the command line gives no `--graph` for a `.scriv` with no `.grimspec`. 3 when no node has the ID.

**Examples**

```
grim-tools graph remove Notes.scriv report.sh --graph graph.json
grim-tools graph remove Notes.scriv prettier --graph graph.json --dry-run
grim-tools graph remove Notes.scriv prettier --graph graph.json
```

### grim-tools graph add-make-project

Adds a Make Project node to After Compile, and prints its ID.

**Synopsis**

```
grim-tools graph add-make-project PROJECT MADE [--graph FILE] [--grimspec FOLDER] [--after NODE [--on success|failure|CODE] | --new-chain] [--input NODE]... [--template FILE] [--when-there ingest|make-again|stop] [--stop-on-failure yes|no] [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet]
```

**Description**

The node makes the project `MADE` from the Markdown files that it takes. `MADE` ends with `.scriv`, or with `.grimspec` for a project that keeps the style of the files' lists and tables. The node keeps its full path. `graph set` sets how the files come in. See [The compile graph](library.md#the-compile-graph).

**Options**

* `--after NODE` - the ID of the node to follow. The default is the end of the chain in After Compile. In an empty stage, the node starts the chain.
* `--on success|failure|CODE` - put the node on a branch. `CODE` is an exit code from 0 to 255.
* `--new-chain` - start a chain with the node, beside the chains that are there.
* `--input NODE` - the ID of Write, `write`, or of a post node that runs before this one, whose Markdown files the node takes. The default is `write`. Give it once for each node.
* `--template FILE` - the project template that a new project starts from, with `.scrivtemplate` at its end. The node keeps its full path.
* `--when-there ingest|make-again|stop` - what to do when the project is there. The default is ingest.
* `--stop-on-failure yes|no` - stop the chain on a failure. The default is yes.

**Exit status**

2 when a path ends with anything else, when `--on` comes without `--after`, or when After Compile ends at more than one node and the command line gives no place. Also 2 when it gives no `--graph` for a `.scriv` with no `.grimspec`. 3 when no node has the ID of `--after`. 1 when `--input` names no node that runs before this one and makes files.

**Examples**

```
grim-tools graph add-make-project Notes.scriv ./Made.scriv --graph graph.json
grim-tools graph add-post Notes.scriv ./tidy.sh --graph graph.json
grim-tools graph add-make-project Notes.scriv ./Made.scriv --after tidy.sh --on success --when-there stop --graph graph.json
```

### grim-tools graph add-post

Adds a post node, and writes the graph's file.

**Synopsis**

```
grim-tools graph add-post PROJECT TOOL [--graph FILE] [--grimspec FOLDER] [--after NODE [--on success|failure|CODE] | --new-chain] [--folder FOLDER] [--env NAME=VALUE]... [--shell yes|no] [--run-for each-file|all-files] [--stop-on-failure yes|no] [--input-file PATH]... [--input NODE [--pattern PATTERN]]... [--input-script SCRIPT]... [--output-artifact FILE | --output PATH...] [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet] [-- ARGUMENT...]
```

**Description**

A post node runs a script in After Compile, on the files it takes, if any. `project compile` and `project uncompile` run it. The node keeps the tool's full path, and the arguments after `--`. Its ID is the tool's file name, with a number after it when another node has that ID. The command prints the ID on stdout, and the graph's file on stderr.

The arguments take five placeholders. `<$inputfile>` is the full path of a file that the node takes. When the arguments leave it out, it goes at the end. A node that takes no files runs once, and each argument that holds it drops out. `<$outputname>` is the path and name that the compile saves to, without its extension. `<$outputfolder>` is the output folder. `<$projectpath>` is the full path of the project's `.scriv`, or of its copy where the run works on one. `<$grimspecfolder>` is the full path of the project's `.grimspec`. Where the run works on copies, it is a folder with a copy of the `scripts/` folder alone, as that run holds it. The preview of GrimSpec gives copies. Any other placeholder stays as it is written.

Without `--on`, the node goes into the chain after the node that `--after` names. With `--on`, it goes on a branch from that post node, and runs only when the tool ends that way.

Where the tool is a shell itself, such as `/bin/sh`, its script is your own text. Take the name of a file as `"$1"` there, and give `<$inputfile>` after the script, as the last example does. A placeholder in the script puts the name into the text that the shell runs.

A node with no inputs takes no files, so a chain can just run scripts one after another. Each input gives files, in the order of the command line. `--input-file` sets a file by hand. `--input` takes the output artifact of Write, or of a post node or a Make Project node that runs before this one. `--input-script` takes the artifact that a script prints. So one tool's output feeds the next. The node's own artifact comes from the file that `--output-artifact` names, or else from the files that `--output` sets by hand. See [The compile graph](library.md#the-compile-graph).

**Options**

* `--after NODE` - the ID of the node to follow. The default is the end of the chain in After Compile. In an empty stage, the node starts the chain.
* `--on success|failure|CODE` - put the node on a branch. `CODE` is an exit code from 0 to 255.
* `--new-chain` - start a chain with the node, beside the chains that are there.
* `--folder FOLDER` - the folder that the tool runs in. The node keeps its full path.
* `--env NAME=VALUE` - an environment variable for the tool. Give it once for each variable.
* `--shell yes|no` - run the tool through `/bin/sh -c`. The default is no. With yes, the tool's path and its arguments, joined by spaces, make one command line, so pipes and redirects work. Each placeholder fills in as one quoted word, and the shell takes its value beside the command line. So no file name is ever a part of what the shell runs. Write a placeholder outside quotes, and not after `<<` or `eval`. The command stops on one that is in them. On Windows, a node with yes does not run, since Windows has no `/bin/sh`. No node runs through `cmd.exe`, which can read the name of a file as a command.
* `--run-for each-file|all-files` - how the tool runs when the compile writes several files. With `each-file`, the default, it runs once for each file, and `<$inputfile>` is that file. With `all-files`, it runs once, and each argument that holds `<$inputfile>` comes once for each file.
* `--stop-on-failure yes|no` - stop the chain on a failure. The default is yes. After a failure, only the post nodes on a branch for it run.
* `--input-file PATH` - a file that the tool takes, set by hand: a path or a name pattern under the output folder. `<$outputname>` in it is the path and name that the compile saves to, without its extension. Give it once for each file.
* `--input NODE` - the ID of Write, `write`, or of a node of After Compile that runs before this one, whose output files the tool takes. Give it once for each node.
* `--pattern PATTERN` - after an `--input`, take only the files of that node's output whose path under the output folder matches this name pattern, such as `docs/*.md`. A pattern has 4096 characters or fewer. A command stops, and names the node, at a pattern that takes too many steps to match a file.
* `--input-script SCRIPT` - a script that prints an output artifact, whose files the tool takes. The node keeps its full path. Give it once for each script.
* `--output-artifact FILE` - the file under the output folder that the tool writes its output artifact to. `<$outputname>` in it is the path and name that the compile saves to, without its extension.
* `--output PATH` - a file that the tool makes, set by hand in place of an output artifact: a path or a name pattern under the output folder. `<$outputname>` stands for the same as in `--input-file`. Give it once for each file.

**Exit status**

2 when After Compile ends at more than one node and the command line gives neither `--after` nor `--new-chain`, or when it gives no `--graph` for a `.scriv` with no `.grimspec`. Also 2 when `--pattern` comes other than once after an `--input`, or the command line gives both `--output-artifact` and `--output`. Also 2 when `--on` comes without `--after`, or gives other than success, failure or an exit code from 0 to 255. 3 when no node has the ID of `--after`. 1 when the node is not in After Compile. Also 1 when `--input` names neither Write nor a node of After Compile that runs before this one, or a post node that makes no artifact. Also 1 when a pattern matches none of the files that its node makes, where those are known.

**Examples**

```
grim-tools graph add-post Notes.scriv /usr/local/bin/prettier --graph graph.json -- --write .
grim-tools graph add-post Notes.scriv ./report.sh --after prettier --on failure --graph graph.json
grim-tools graph add-post Notes.scriv /usr/local/bin/pandoc --run-for all-files --graph graph.json -- -o '<$outputname>.pdf' '<$inputfile>'
grim-tools graph add-post Notes.scriv ./doprocessing.sh --input write --output-artifact processing.json --graph graph.json
grim-tools graph add-post Notes.scriv /usr/local/bin/pandoc --input doprocessing.sh --pattern '*.md' --run-for all-files --output '<$outputname>.pdf' --graph graph.json -- -o '<$outputname>.pdf'
grim-tools graph add-post Notes.scriv /bin/sh --input write --graph graph.json -- -c 'wc -w "$1" >> words.txt' sh '<$inputfile>'
```

**See also**

[Change the compile graph](tasks.md#change-the-compile-graph)

### grim-tools graph add-pre

Adds a pre-process node, and writes the graph's file.

**Synopsis**

```
grim-tools graph add-pre PROJECT TOOL [--graph FILE] [--grimspec FOLDER] [--before NODE | --after NODE [--on success|failure|CODE]] [--folder FOLDER] [--env NAME=VALUE]... [--shell yes|no] [--run-for each-file|all-files] [--stop-on-failure yes|no] [--input-file PATH]... [--input NODE [--pattern PATTERN]]... [--input-script SCRIPT]... [--output-artifact FILE | --output PATH...] [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet] [-- ARGUMENT...]
```

**Description**

A pre-process node runs a script in Before Compile, on the files it takes, if any. The script can change the project, and the compile reads the project after the pre-process nodes finish. `project compile` and `project uncompile` run it. The node keeps the tool's full path, and the arguments after `--`. Its ID is the tool's file name, with a number after it when another node has that ID. The command prints the ID on stdout, and the graph's file on stderr.

A pre-process node takes the settings of a post node, and its arguments take the same placeholders. See [grim-tools graph add-post](#grim-tools-graph-add-post). Pre-process nodes chain one after another, and lead to the end of Before Compile. With `--on`, the node goes on a branch from the pre-process node that `--after` names, and runs only when that tool ends that way. The branch then leads on to the end of Before Compile. Without `--before` or `--after`, the node goes at the end of the chain. `--input` takes the output artifact of a pre-process node that runs before this one.

**Options**

* `--before NODE` - the ID of the pre-process node that the node goes before. `before-compile`, the default, stands for the end of the stage.
* `--after NODE` - the ID of a pre-process node that the node goes after.
* `--on success|failure|CODE` - put the node on a branch. `CODE` is an exit code from 0 to 255.
* `--folder FOLDER` - the folder that the tool runs in. The node keeps its full path.
* `--env NAME=VALUE` - an environment variable for the tool. Give it once for each variable.
* `--shell yes|no` - run the tool through `/bin/sh -c`. The default is no. Placeholders go outside quotes, as for `graph add-post`. On Windows, a node with yes does not run, since Windows has no `/bin/sh`.
* `--run-for each-file|all-files` - how the tool runs when the node takes several files. The default is `each-file`.
* `--stop-on-failure yes|no` - stop the chain on a failure. The default is yes. After a failure, only the pre-process nodes on a branch for it run. With none, the compile does not run.
* `--input-file PATH` - a file that the tool takes, set by hand: a path or a name pattern under the output folder. Give it once for each file.
* `--input NODE` - the ID of a pre-process node that runs before this one, whose output files the tool takes. Give it once for each node.
* `--pattern PATTERN` - after an `--input`, take only the files of that node's output whose path under the output folder matches this name pattern.
* `--input-script SCRIPT` - a script that prints an output artifact, whose files the tool takes. Give it once for each script.
* `--output-artifact FILE` - the file under the output folder that the tool writes its output artifact to.
* `--output PATH` - a file that the tool makes, set by hand in place of an output artifact. Give it once for each file.

**Exit status**

2 when the command line gives both `--before` and `--after`, or no `--graph` for a `.scriv` with no `.grimspec`. Also 2 when `--pattern` comes other than once after an `--input`, or the command line gives both `--output-artifact` and `--output`. Also 2 when `--on` comes without `--after`, or gives other than success, failure or an exit code from 0 to 255. 3 when no node has the ID of `--before` or `--after`. 1 when the node is not in Before Compile. Also 1 when `--input` names no pre-process node that runs before this one, or one that makes no artifact. Also 1 when a pattern matches none of the files that its node makes, where those are known.

**Examples**

```
grim-tools graph add-pre Notes.scriv ./fill-project.sh --graph graph.json
grim-tools graph add-pre Notes.scriv ./fetch-notes.sh --before fill-project.sh --output-artifact fetched.json --graph graph.json
grim-tools graph add-pre Notes.scriv ./tidy.sh --after fetch-notes.sh --input fetch-notes.sh --pattern '*.md' --graph graph.json
grim-tools graph add-pre Notes.scriv ./report.sh --after fetch-notes.sh --on failure --graph graph.json
```

**See also**

[Change the compile graph](tasks.md#change-the-compile-graph)

### grim-tools graph add-ingest

Adds a step around the ingest, and writes the graph's file.

**Synopsis**

```
grim-tools graph add-ingest PROJECT TOOL [--graph FILE] [--grimspec FOLDER] [--before NODE | --after NODE] [--folder FOLDER] [--env NAME=VALUE]... [--shell yes|no] [--stop-on-failure yes|no] [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet] [-- ARGUMENT...]
```

**Description**

The step runs a tool in Before ingest or After ingest, on the project and the folder themselves. `item ingest` runs it. The step keeps the tool's full path, and the arguments after `--`. Its ID is the tool's file name, with a number after it when another node has that ID. The command prints the ID on stdout, and the graph's file on stderr.

In the arguments, `<$outputfolder>` is the folder that the ingest reads, `<$projectpath>` is the full path of the `.scriv`, and `<$grimspecfolder>` is the full path of the `.grimspec`. The step takes no files of the compile and names no outputs. Without `--before` or `--after`, it goes at the end of Before ingest.

**Options**

* `--before NODE` - the ID of the step of Before ingest or After ingest that the new one goes before. `before-ingest`, the default, stands for the end of that stage. `after-ingest` stands for the end of the other, which is before Check the round trip.
* `--after NODE` - the ID of a step of Before ingest or After ingest that the new one goes after.
* `--folder FOLDER` - the folder that the tool runs in. The default is the folder that the ingest reads. The step keeps the full path.
* `--env NAME=VALUE` - an environment variable for the tool. Give it once for each variable.
* `--shell yes|no` - run the tool through `/bin/sh -c`. The default is no. Placeholders go outside quotes, as for `graph add-post`. On Windows, a node with yes does not run, since Windows has no `/bin/sh`.
* `--stop-on-failure yes|no` - stop the chain on a failure. The default is yes. A step that stops before the ingest takes nothing in.

**Exit status**

2 when the command line gives both `--before` and `--after`, a place that is not around the ingest, a place after Check the round trip, or no `--graph` for a `.scriv` with no `.grimspec`. 3 when no node has the ID of `--before` or `--after`.

**Examples**

```
grim-tools graph add-ingest Notes.grimspec ./fetch-docs.sh
grim-tools graph add-ingest Notes.grimspec ./tag-new-items.sh --before after-ingest -- '<$projectpath>'
```

**See also**

[Change the compile graph](tasks.md#change-the-compile-graph)
