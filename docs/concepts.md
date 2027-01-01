# Concepts

This guide uses these terms:

* Scrivener project - a `.scriv` folder. It holds the text of a project, in Scrivener's own format.
* GrimSpec project - a `.grimspec` folder. It keeps GrimSpec's own files for a Scrivener project: a `grimspec.<feature>.json` for each feature, a `proposals/` folder, and a `scripts/` folder for the scripts of its compile formats. The `.scriv` is at its top, or beside it. See [Name a project](tasks.md#name-a-project).
* Tracked project - a `.scriv` beside a `.grimspec` that lists it in its `grimspec.scriv.json`. The `.scriv` holds nothing of GrimSpec's.
* Proposal - a git patch of changes to a project, for a person to review in GrimSpec.
* Busy project - a project that another program of yours writes now. A command waits 10 seconds for it. Then it stops and writes nothing. See [Saves and Scrivener](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/concepts.md#saves-and-scrivener) in scriv-tools.
* Compile graph - the steps of the compile as nodes, and the wires between them, in one JSON document. See [The compile graph](library.md#the-compile-graph).
* Stage - one part of the compile graph, such as Before Compile, Sections or Settings. The stages run in one order, which never changes.
* Box - one step of a stage, or one list of rows, with its settings.
* Frame - a node that holds others: a stage, or a part of one, such as Fill in and replace.
* Node - a box, a frame, or a group of steps that you make. It has a type, and a bypass flag that turns it off.
* Ingest script - a step of your own in Before ingest or After ingest, the stages before and after the Ingest stage. It runs a tool. `item ingest` runs it. See [Take in Markdown files by the rules of the graph](tasks.md#take-in-markdown-files-by-the-rules-of-the-graph).
* Ingest stage - the stage of the Ingest tab that holds the ingest's own steps, from Markdown folder to the project. Its boxes keep the ingest's settings: the folder of Markdown files, the rules that classify them, and more (see [The compile rules](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/library.md#the-compile-rules) in scriv-tools). It is no part of the compile.
* Post node - a node of the After Compile stage, which runs a script on the files it takes, if any. `project compile` and `project uncompile` run it. See [The compile graph](library.md#the-compile-graph).
* Make Project node - a node of the After Compile stage, which makes a Scrivener project from the Markdown files of Write or of a post node. The files come in as an ingest takes them, by rules of the node's own. See [The compile graph](library.md#the-compile-graph).
* Pre-process node - a node of the Before Compile stage, which runs a script on the files it takes, if any. The script can change the project. Pre-process nodes are in a chain, and a wire between two of them can branch, as between post nodes. `project compile` and `project uncompile` run the nodes. See [The compile graph](library.md#the-compile-graph).
* Script in a step's place - a person's own tool that stands in for a step of the compile graph. It reads the step's input on stdin, and prints the step's output on stdout. The compile graph keeps it on the step's node, and the compile takes its output in place of the step. `project compile` and `project uncompile` run it. See [The compile graph](library.md#the-compile-graph).
* Output artifact - the JSON document that says which files a step wrote and removed, with its warnings (see [The compile rules](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/library.md#the-compile-rules) in scriv-tools).
* File layer - `@magicians/filesystem`, which reads and writes files on the disk, in memory and in a browser. grim-tools reads each file through it.
* Exit status - the number that the command line gives when it stops.
