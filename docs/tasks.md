# Tasks

The examples of this part run in their order, in a new folder. They use a project, `Notes.scriv`, with a folder and a page in it. The two compile to the files `guide/guide.md` and `guide/intro.md`. To make it, use these commands:

```
scriv-tools project new Notes
scriv-tools field add Notes.scriv TargetFile
mkdir -p chapters/guide
echo '# Intro' > chapters/guide/intro.md
scriv-tools item ingest Notes.scriv path:Draft chapters --field targetfile
```

The TargetFile field holds the path of the file that each item compiles to. For `scriv-tools`, see [Install scriv-tools for git](getting-started.md#install-scriv-tools-for-git).


## Name a project

Each command takes the path of one project. It finds the `.grimspec` of the project from that path:

* The `.grimspec` folder - the command works on the `.scriv` at its top, or on the `.scriv` that it tracks.
* The `.scriv` folder in a `.grimspec`, the `.scrivx` file in it, or a link to one - the command uses the files of that `.grimspec`.
* A `.scriv` beside its `.grimspec` - give the `.grimspec` with `--grimspec`, such as `--grimspec Notes.grimspec`. The command writes nothing into the `.scriv`. GrimSpec makes a `.grimspec` that tracks a `.scriv`.

A `.grimspec` can have more than one `.scriv`. A command on its path then stops with exit status 2. The error names each `.scriv`, and how to give it.

A `.scriv` with no `.grimspec` compiles in Scrivener's order. The command says so on stderr, unless you give `--quiet` to a command that has it. It does not look for a `.grimspec` that tracks the `.scriv`. A command that needs a `.grimspec` stops with exit status 2. The error names the four ways to give it one. `project convert` is one of them (see [Put a project in a .grimspec](#put-a-project-in-a-grimspec)). GrimSpec has the others.

This command compiles a `.scriv` with no `.grimspec`:

```
grim-tools project compile Notes.scriv -o draft
```

A command of scriv-tools takes the `.scriv` itself, such as `Notes.grimspec/Notes.scriv`.


## Put a project in a .grimspec

Look at what the command will do. It writes nothing:

```
grim-tools project convert Notes.scriv --dry-run
```

Then move the `.scriv` into a new `Notes.grimspec` beside it. The command asks first:

```
grim-tools project convert Notes.scriv
```

If a `.grimspec` beside the `.scriv` keeps files for it, the command warns you, and leaves them there. To take them along, name that `.grimspec` with `--grimspec`.

To leave the `.scriv` where it is, and put a copy in the `.grimspec`, add `--copy`. The command makes the same files as File > Convert to GrimSpec Project... in GrimSpec.


## Take a copy of the .scriv out

A copy of the `.scriv` alone has nothing that the `.grimspec` keeps. Scrivener opens it as a project of its own:

```
grim-tools project export Notes.grimspec -o Shared.scriv
```

The `.grimspec` stays as it is.


## Compile a project by its graph

A `.grimspec` keeps the compile graph in its `grimspec.compile-graph.json`. To compile the project in the order of the graph, use `project compile`:

```
grim-tools project compile Notes.grimspec -o docs
```

The project has a TargetFile field, so `docs` is a folder that gets a file for each path in the field. A project with no such field compiles to one file, and `-o` then names the file, such as `-o Notes.md`.

The compile of a `.grimspec` reads the compile graph in its `grimspec.compile-graph.json`, and stops on a fault in the graph. It runs the steps in the graph's order, and skips each step that is turned off. A graph that turns off a step that the compile needs, such as Write the files, stops the compile with exit status 1, as any other fault in the graph does. A `.grimspec` with no graph file compiles as its `.scriv` does. See [Change the compile graph](#change-the-compile-graph).

`project compile` runs the tools of the graph too: the pre-process nodes, each script in place of a step, and the nodes of After Compile. It asks before it runs them (see [Let the tools of a project run](#let-the-tools-of-a-project-run)). A pre-process node and a script can change the project itself, and the compile reads the project after them. The command stops with exit status 1 on a tool that fails where its chain stops, and on a script whose output is missing, broken or unsupported. The error says what the tools may have changed. The files that Write wrote before the failure stay.

* `--dry-run` and `--check` - run no tool, and ask nothing. The command names each tool that it left out, and says what of its result is not known without them. Each step with a script in its place runs as it is, without the script. `--check` compares the files as Write makes them, so a difference can be the work of a post node.
* A compile to stdout - runs the pre-process nodes and the scripts on copies in a folder of the `.grimspec`, and no node of After Compile. With a script in place of Write the files, it stops with exit status 2.
* A file with a place that reads in two ways - a Make Project node stops before it writes or replaces its project. The command names the file, both readings and the ID of the place. Run it again with `--reading PLACE_ID=item`, or with the reading that you choose (see [Say how a place in a file reads](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/tasks.md#say-how-a-place-in-a-file-reads) in scriv-tools).
* A file type that another tool makes - the compile writes the Markdown for it. To make the final file, add a post node that runs the tool. Where the graph has none, a compile that writes files says so. See [Compile for another file type](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/tasks.md#compile-for-another-file-type) in scriv-tools.
* A project that Scrivener has open - stops a compile that runs a pre-process node, or a script in place of a step. So does a node of After Compile whose folder, arguments or environment lead to the project. Close the project in Scrivener first.

The graph can keep a compile group, the part of the project to compile, on its box What to compile. `project compile` and `project uncompile` take that group, and their `--group` option wins over it. Where the graph keeps no group, they take the group that the project keeps, and name it on stderr. Where the project keeps none too, they take the whole Draft folder. The other commands go by the Draft folder, and say so on stderr. A graph that keeps chosen items as its group stops the two commands with exit status 2, since only GrimSpec compiles them.

The graph can also keep the language of the dates, the times and the number words, as the Language field of its Placeholders box. Each command takes it, and GrimSpec does too, so they write the same text. The `--language` option wins over it. With no Language in the graph, a command follows `LANG`, and GrimSpec goes by your computer's own languages.

A `.grimspec` can keep which files of a compile to many files end with the Document suffix of the format, in its `grimspec.compile.json`. `project compile`, `project uncompile` and Check the round trip take that choice, and the `--suffix-files` option of the two commands wins over it. `project uncompile` takes the choice as the last git commit has it. `item ingest` compares each file with a compile where every file ends with the suffix.

The same file can keep how the compile writes lists, the row of dashes under the heading of a table, and the marks of bold, italics and struck text beside code. A `.grimspec` puts those marks around the code too, where the file says nothing else. The first files that come in set it. With no such choice, a numbered list starts at its own number, also after a block in one of its items. An empty line then also stands after a table at the end of a section, where the format has a single return between two sections. Where the project has no text and keeps no style, `item ingest` keeps the style that most of the files have. `project compile`, `project uncompile`, `item ingest` and Check the round trip take that style. The options `--list-mark`, `--number-mark`, `--list-indent`, `--table-dashes`, `--left-colons`, `--dash-spaces` and `--looks-around-code` win over it. `project uncompile` takes it as the last git commit has it.

A `.grimspec` can also keep the folder of the compiled files, in its `grimspec.compile.json`, by its path from the `.grimspec`. The person chooses it in the Write the files box of GrimSpec's Compile tab. `project uncompile` takes that folder, and its `--output` option wins over it.


## Replace a file that something else changed

A compile never replaces a file that something else changed, such as another editor. That holds for many files and for one. The file stays, and `project compile` names it and exits with status 1. To bring the change into the project, use `project uncompile`. To lose the change, name the file:

```
grim-tools project compile Notes.grimspec -o docs --replace guide/intro.md
```

`guide/intro.md` is the path of the file from the output folder. A full path works too, and so does a path from the current folder. Where the path fits two files, the command stops and names both. Where it fits no file that the compile writes, the command exits with status 1. Give `--replace` once for each file. `--yes` alone replaces none of them.

A file that the system does not write, such as one with a name longer than the disk allows, stops no other file either. `project compile` names it at the end, and exits with status 1.

* What counts as changed - a file with other bytes than the last compile wrote or the last ingest took in. The `.grimspec` keeps the record that says so.
* No record - a file that the record does not have counts as changed, unless git has it committed as it is on the disk. So a first compile in a fresh clone replaces the committed files.
* The nodes after Write - the compile gives such a file to no node as its input. Where the one file of a compile to one file stays, no node runs. A tool that finds the file by itself can still change it. So can a script in place of Write, which writes its files itself.
* A change while the nodes run - it counts as a change of something else, unless a node took or made the file.
* A node with no inputs - a node that names no input, or takes its inputs from a script, can change any file. So the compile takes each change from the time of that run as the node's own, also one that a person made. The compile never offers to remove such a file. To avoid this, give the node its inputs.
* An edit that came in - `project uncompile` and an ingest put a file in the record once the project has all its changes. A file of which a change stayed out is not in it. Where git takes the project back to what it was before, the compile names the file again. Where someone then changes that same page too, the compile can't tell, and replaces the file.
* A `.scriv` with no `.grimspec` - it has no record, so its compile replaces the files at its output.

## Remove the files that no page writes any more

An item that moves to another file leaves its old file on the disk. So does an item that you delete, and a page that two items share once they take one file. After a compile to many files, `project compile` names each such file and asks whether to remove them all:

```
grim-tools project compile Notes.grimspec -o docs --yes
```

`--yes` removes them with no question. With `--no-input`, with `--json` or with no terminal, the command asks nothing. The files stay, and the command names them. `--dry-run` and `--check` remove nothing.

* What it offers - a file that a compile wrote or an ingest took in, with the bytes that it had then. The file of an item in the Trash counts too. A file that an item in the binder names stays, also where this compile leaves the item out.
* A file of an ingest - until a compile writes the file, the command offers it only while the project holds an item that the ingest made from it. So after an undo or a git restore of the ingest, your own files stay.
* A file that no item names - an image, or a file that a script in place of Write named. The command offers it only after a compile that wrote each page that has a file.
* What it never offers - a file that someone changed since, which stays, with why. Where git tracks the record, it offers none: another computer can have written the record. The files stay, and the compile names them, with the git command that takes the record out of git. It offers no file outside the output folder, and none that git ignores.
* Two projects - a file stays where another `.scriv` of the same `.grimspec` wrote it, or names it. The command does not look at the projects of another `.grimspec`. Where two of those write one file, set `leftFiles` to `leave` in both.
* The record - the `.grimspec` keeps the hash of each file that a compile wrote or an ingest took in, in its `grimspec.written-files.json`. It also keeps a hash of each block of a Markdown file. The record is for one computer, and git ignores it. A fresh clone has no record, so its first compile offers nothing.
* The setting - the Write the files box of the graph keeps `leftFiles`: `ask`, `remove` or `leave`. The default is `ask`. `--yes` wins over it.
* Links - a link to an item takes the new file of the item. A plain address stays as it is typed. So the question names each page that links to one of the files by an address. It shows each link and image, each link reference definition, and each HTML tag with a `href` or a `src`. With no question, the command names each link that a removal broke.
* Failures - where the system does not remove a file, the command removes the others. Then it names the file, says why, and fails.

`project uncompile` leaves out an old file that stays, and names it. So does `item ingest`, where the Ingest stage of the graph keeps settings. So the file does not come back as a new page. With no such settings, `item ingest` goes by the names of the files and takes it in. Delete the file, or give it another name to take it in.

`project uncompile`, `item export`, `item read` and `item ingest` follow the graph too. `project uncompile` reads the graph of the last commit. So keep a `.grimspec` beside the `.scriv` in the git repository of the `.scriv`, and commit it. The compiled files must be in a git repository too. For what each one does, see [Compile a project](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/tasks.md#compile-a-project) and [Edit text](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/tasks.md#edit-text) in scriv-tools.

`project uncompile` compares your files with the whole compile of the last commit. It runs the pre-process nodes, the scripts in place of a step, and the post nodes. It runs them as the last commit has them, once you let them run. So a change that a post node makes, such as that of a formatter, is no change of yours. A text that a compile wrote since the last commit is no change of the file either, so an edit that you made in the project after it stays. The command goes by the record for that, and asks as `item ingest` does where the record can't tell. `--side` answers it too. A formatter that you run outside the graph shows as changes. `item export` and `item read` run no tool. They stop on a script in place of a step, and on a pre-process node. `project uncompile --dry-run` runs no tool either, and names those that it left out. So a change that it shows can be the work of a post node.

* Copies - the tools work on a copy of the project and of the compiled files, in the folder `uncompile` of the `.grimspec`. While it runs, the `.gitignore` of the `.grimspec` lists the folder. When the command ends, it removes the folder, and takes that line out again.
* Paths - give a tool the placeholders `<$inputfile>`, `<$outputname>`, `<$outputfolder>`, `<$projectpath>` and `<$grimspecfolder>`. A node whose folder, arguments, environment, inputs or outputs lead to a folder of the real output, to a new file in it, to the real `.scriv` or the real `scripts/` folder of the `.grimspec` stops the command before the tool runs. So does a link, a pattern or a shell variable that can lead there, and a node with none of the placeholders whose folder holds the real output or the real `.scriv`. For a project that compiles to one file, the whole folder of that file counts as the real output. The command can't see a path that is written inside a script.
* Links - the `scripts/` folder of the `.grimspec` holds each script as a file of its own. A node that runs a script there that is a link stops the command before any tool runs. So does a script that is a link in the last commit, for `project uncompile`.
* Files - the tools get the text files that the compile writes. They also get a copy of each file of the output folder that a node names (see [Give a tool its files on copies](#give-a-tool-its-files-on-copies)). They get no images, and no other file of the real output folder.
* Your words - where you change text that a tool changed too, only your words come back. Where your change meets the tool's own words, the command asks. With no terminal, or with `--no-input`, it leaves that change out. The other changes in the same block stay out with it, and so does the other half of a move. Text that you move or copy takes the words that the compile wrote, not the tool's.
* A script in place of Write - it writes the files. The command compares its files with those that Write writes, and its own words don't come back.
* A failure - where a tool fails and its chain stops, the command prints the node and what the tool printed. It then changes nothing, and exits with status 1. Ctrl+C ends the tool, and changes nothing. A second Ctrl+C ends a tool that doesn't stop. While no tool runs, it ends the command at once.
* A Make Project node - it doesn't run.

## Let the tools of a project run

A project that you clone or get from someone else can hold a compile graph with tools of its own. So `project compile`, `project uncompile` and `item ingest` ask before they run the tools of a project. The question shows each tool that is on, with its node, its command, its folder, its environment variables and the files in the project that it runs. The command shows the placeholders as written.

1. Run the command in a terminal.
2. Read each command in the question. Read the scripts that the question names too.
3. Answer `yes`. Any other answer changes nothing, and the command exits with status 1.
* What a yes covers - the tools of the compile, or the steps around the ingest, as they are now. The next run asks nothing. The command asks again once a tool, its settings, its folder or a file in the project that it runs changes. The question then marks each tool that is new or changed. The command does not ask again for a changed Makefile that `make pdf` reads, or for a changed script that another script starts.
* A project that a node makes - a Make Project node can name any path on the computer. Where the path is outside the project's own folder and repository, the question lists the node too. It shows the path, where a link leads it, the template, and what the node does where the project is there. A yes holds until one of these changes. A project inside the repository asks nothing. A repository whose top is your home folder, or a folder above it, does not count as the project's own. Then only a path in the project's own folder asks nothing.
* Where the yes is - on this computer only, in the data folder of GrimSpec, as hashes. Nothing in a project can give it. GrimSpec keeps its own yes in the same file, so a yes in one counts in the other. A GrimSpec that runs with another data folder keeps its own.
* With no terminal, with `--no-input` or with `--json` - the command asks nothing. With no yes on this computer, it changes nothing, shows the tools, and exits with status 1.
* `--allow-tools` - lets the tools run, and lets the Make Project nodes write outside the project, for this one command. The command asks nothing, and keeps no yes. It lets each tool run as it is then, also one that changed. Use it in a script, only for a project whose tools you trust. `--yes` does not let them run, since it answers the other questions of a command.
* A tool that changes while the command runs - the command looks at each tool again right before it starts. Where a tool before it changed it, the command asks again.

## Give a tool its files on copies

A compile to stdout, `project uncompile` and `item ingest` run the tools of the compile on copies. So does the Preview of GrimSpec. There, a tool gets a copy of each file of the output folder that its node names, such as the config in `prettier --config ./.prettierrc`. The real file stays as it was, whatever the tool does to its copy. A `project compile` that writes its files gives the tool the real file.

A file outside the output folder gets no copy. The tool reads it in its real place, so a script finds the files and packages beside it. The command reads each such file that a node names before the tools run, and again after them. Where one changed, the command names it, does not put it back, and exits with status 6.

To give a tool a file, name the file in the node of the tool:

* By a relative path - it starts at the folder that the tool runs in, which is the output folder where the node gives none. The command leaves the words of the node as they are. A relative path from the output folder to a file outside it leads to no file on copies. The command says so, and a full path leads to the file.
* By a full path - in an argument, the value of an option after `=`, a word of a command line or an environment value. The command puts the path of the copy in its place.
* By an input - a file in the inputs of the node.
* By a copied file - the command also copies each file that a copied file names from its own folder, by a name that starts with `./` or `../`. It goes on so from file to file. An example is a config that extends another one. A name in a comment, in an ignore file or with no `./` brings no copy.

The command says on stderr what each tool got, and what it did not get:

* The copies - it names the real path of each file that it copied. A copy keeps its place in the output folder, and its mode.
* The files that a tool looks for by itself - no node names them, so the tool does not get them. The command names those in the folders of the compiled files, but not what they hold. They are the files whose name starts with a dot, `package.json`, `dprint.json`, `biome.json`, and those with `.config.` in their name. It leaves out `.DS_Store` and git's own files, but names `.gitignore`.
* The version - `project uncompile` copies a file as the last git commit has it. It says so where the file on the disk differs, or is gone. A file that git does not track comes from the disk.
* The files that a tool writes - a file after `-o`, `--out`, `--output` or `>` is one that the tool writes. The tool writes it in the folder of the run, and gets no copy of what the real one holds.
* A failure - where a tool fails, the error names the copies that it ran on. It also names each `./` or `../` name in them that leads to no file, such as `./base` for `base.json`.

These limits hold:

* Size - the copies of one node hold at most 10 MB together. The command leaves out a file that goes over that, and says so. Where the node can't run without the copy, as with a full path to the file, the command stops.
* Links - a file behind a link that leads out of the output folder gets no copy, and the command names the link. Where the node can't run without the copy, the command stops.
* Folders - a folder gets no copy. A tool can read and change a real folder that is outside the output folder and the project. The command does not check the files in it, and says so.
* Command lines - a name pattern or a shell variable can lead a tool to real files that the command does not check. It says so where the folder in front of the pattern is there.
* Paths that the command can't follow - it does not see a path that a script builds.
* Full paths in a copied file - they lead the tool to the real file. Where that file is in the output folder or the project, the command names it before the tools run, and checks it after them.
* Text that is not UTF-8 - the command copies the file, but none that it names, and says so.
* A new file outside the output folder - a tool that writes one writes it at its real place, and the command does not name it.

The command marks the folder of its copies. Where the command is killed, the folder stays. The next run on copies of the same `.grimspec` removes it, and leaves the folder of a run that still works.


## Take in Markdown files by the rules of the graph

The Ingest stage of the graph can keep rules, which say the section type and the styles of each Markdown file. When the stage keeps settings, `item ingest` takes the files in by them, as the Ingest button of GrimSpec does.

The Ingest stage of a new project keeps no settings. With none, and with no `--field`, `item ingest` makes new items, and puts the ID of each item in the name of its file. To give the stage settings, change the JSON that `graph show` prints, and give the changed file to `graph set` (see [Change the compile graph](#change-the-compile-graph)). In these nodes of the stage, `markdown-folder` keeps the folder, and a rule gives each file in `guide` its section type:

```
"markdown-folder": {
  "type": "markdown-folder",
  "bypassed": false,
  "settings": { "folder": "chapters" }
},
"rules": {
  "type": "rules",
  "bypassed": false,
  "nodes": {
    "rule:guide": {
      "type": "by-path",
      "bypassed": false,
      "settings": { "match": "path", "pattern": "guide/*.md", "sectionType": "SECTION_TYPE_ID" }
    }
  },
  "wires": {}
}
```

`SECTION_TYPE_ID` is the ID of a section type of the project, which `scriv-tools project lists` prints. The ID of a rule's node is `rule:` and then a name that you choose.

With these settings, `--dry-run` prints how each file classifies, and writes nothing:

```
grim-tools item ingest Notes.grimspec path:Draft chapters/ --dry-run
```

* Each new file gets an item for each of its sections, with the styles and the section types that the classification gives. The path of the file goes in the path field of each item, which is the TargetFile field unless the Ingest stage names another. No file gets a new name. Where `PATH` is in the folder that the Ingest stage keeps, or is that folder, the paths and the rules start from there. A file that comes in on its own then updates its own items, and a new one goes under the items of its folders. A link to that folder, or to a file in it, leads to the same items. For any other `PATH`, the command names the kept folder, changes nothing and exits with 2. Where the stage keeps no folder, the paths start from `PATH`, or from the folder of the one file.
* A file that the project compiles updates its items. See [Put a file in again](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/tasks.md#put-a-file-in-again) in scriv-tools.
* A file that the project does not compile goes to the one item that keeps its path, such as an item in the Research folder. Where several items keep the path, the command changes nothing, and names the file and the items. An item in the Trash does not count.
* A file that the `ignore` setting matches stays out, unless the project compiles it. The `.git` folder and the files that git ignores stay out too.
* A file that is not in UTF-8 stays out. The command names the file and the reason, such as UTF-16, and then fails. The other files come in.
* A link in the folder to a file that is not there stays out in the same way.
* A folder with no Markdown file to take in gets no item. A new item for a folder has Include in Compile off, so that the compile writes no file for the folder itself. The items in it compile. A folder item that the project has already keeps its setting.
* Where a file needs the raw markup style and the compile format has none, the command adds the style Raw Markup to that format. For HTML tags in a sentence, it adds the style Inline Markup. It says so, also with `--dry-run`. A format that is not the project's own can't take these styles, and the command then changes nothing.

A person can edit a page in the project while its file changes too. The `.grimspec` keeps a record of what the blocks of each file were when it last came in or went out. `item ingest` goes by it:

* Only the file changed - the change comes in.
* Only the project changed - the project keeps its text, and the command names the file. The next compile writes the text to the file.
* Both changed other blocks of the page - both changes stay.
* Both changed the same block - the project keeps its text there until you choose. So does the text of a paragraph that one side moved and the other took out. In a terminal, the command shows both texts and asks which one the page takes: the project's, the file's, or both. With no terminal, with `--no-input`, with `--json` or with `--dry-run`, it asks nothing. It names the page, gives both texts and the ID of the place, and exits with 1. The other changes of the file come in.
* No record of the file - the command can't tell which side changed. It asks of each block that differs, as where both changed. A fresh clone has no record.
* A record that is old - a pull can change the page and its file together, and a save can stop before the command writes the record. The record then proves nothing of the page, so the command asks.
* Something wrote the page since - a text of before can be back in a page that a sync folder or a checkout wrote. So the command asks before it replaces a page whose text is all as the record has it. Where the page has another change of its own, the change of the file comes in. The command then names the page, and a snapshot keeps its old text.

The record can't tell a text that you put back in such a page from one that nobody changed, so check a page that the command names.

A graph with no settings in its Ingest stage takes the text of a file in the place of the whole text of its item. The command then asks of the whole item: the project's text or the file's.

To answer on the command line, give the ID of the place with a side:

```
grim-tools item ingest Notes.grimspec path:Draft chapters/ --side PLACE_ID=file
```

`PLACE_ID` is the ID that the command gives. The sides are `project`, `file` and `both`. `both` puts the text of the file after that of the project. It fits no heading and no front matter. `all=file` takes the text of the file at each place with no answer of its own. An answer holds until either text changes.

A block is a paragraph, a list, a table or the like. The record has a hash for each one and no words, so two changes in one paragraph are changes of the same text. Until you choose, no compile replaces such a file. Where the command can't write its record, it saves nothing.

The graph can also keep steps of your own around the ingest. Each one runs a tool:

* Before ingest - runs before the ingest reads the folder. A step that fails stops the command, which then takes nothing in. A step that goes on after a failure prints a line on stderr. The command checks its selector, its field and the graph before the first step.
* After ingest - runs once the project is saved. It ends with Check the round trip, which compiles the project again and shows on stderr each file of the folder that differs. It also names each file that came in and that the compile does not write, such as one under an item outside the Draft folder. The ingest stays saved, and the command exits with status 6. The check leaves out line endings, a byte order mark, and blank lines and spaces at the end of a file. A file that only has its lines wrapped at other places passes. The check names it, with the count of these lines and the first one. After an ingest of one file, it compares that file alone. Where the Ingest stage keeps no settings and the command has no `--field`, no item keeps the path of its file. The check then compares nothing, and says so. Turn off `compileAgain` in its settings to leave the check out. An ingest that leaves out a change runs neither these steps nor the check, and says so.
* `--dry-run` - runs no step, no tool of the compile and no check. The command names each tool that it left out. `--quiet` leaves out the check after the save.
* `stopBeforeSave` - a setting of Check the round trip that compares before the save, and before the steps of After ingest. Where a file differs, or the compile does not write one that came in, the command does not save the project, and exits with status 6. Where the check can't compare, the command saves nothing either. `--quiet` does not turn it off.
* The tools of the compile - run on copies for the ingest and for the check, so the project gets no change of theirs.

To add a step, use `graph add-ingest`. To move one, skip it or take it out, use `graph move`, `graph bypass` or `graph remove`. A graph that lacks one of its stages does not match the schema. The error names each stage that the graph lacks, and the command that prints it.

For the rules, see [Classify a folder of Markdown files](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/tasks.md#classify-a-folder-of-markdown-files) in scriv-tools.


## Change the compile graph

The compile graph shows the steps of the compile as nodes, in stages, with wires between them. A `.grimspec` keeps it in the `grimspec.compile-graph.json` at its top, and the `graph` commands read and write that file. For a `.scriv` with no `.grimspec`, they keep it in the JSON file that `--graph` names. When the file is not there, they start from the graph of the compile settings and format of the project.

1. Print the graph, and find the ID of the node to change.
2. Turn off its step, or move it.
3. Put a script in place of a step.
4. Add a post node to After Compile. The command prints its ID.
5. Add a pre-process node to Before Compile. The command prints its ID.

The commands for steps 1 to 5:

```
grim-tools graph show Notes.grimspec
grim-tools graph bypass Notes.grimspec transformations
grim-tools graph script Notes.grimspec project ./fill-project.sh
grim-tools graph add-post Notes.grimspec /usr/local/bin/prettier -- --write .
grim-tools graph add-pre Notes.grimspec ./fetch-notes.sh
```

`transformations` is the box that changes smart punctuation and paragraph spacing. The compile skips it, and the project keeps its settings.

`./fill-project.sh` stands in for Your project, the first step of the compile. It reads the step's input as JSON on stdin, fills the project, and prints the state after the step as JSON. `project compile` runs the script in place of the step, and goes on from the state that it prints.

`./fetch-notes.sh` runs before the compile, and can change the project. The compile reads the project after it finishes. Pre-process nodes chain one after another, and take the settings of a post node. A wire between two of them can branch, as between post nodes. A branch goes on when it joins the chain again, or leads to the end of Before Compile. `project compile` runs the nodes before its first step.

Post nodes chain one after another. A node takes no files unless its inputs give some, so a chain can just run scripts. This chain runs `doprocessing.sh` on Write's files, then `dopost.sh` on the files it made. Then it forks to a script for a website and to a Pandoc PDF:

```
grim-tools graph add-post Notes.grimspec ./doprocessing.sh --input write --output-artifact processing.json
grim-tools graph add-post Notes.grimspec ./dopost.sh --input doprocessing.sh --output 'post/*.md'
grim-tools graph add-post Notes.grimspec ./site.sh --after dopost.sh --on success --input dopost.sh
grim-tools graph add-post Notes.grimspec /usr/local/bin/pandoc --after dopost.sh --on success --input dopost.sh --pattern 'post/*.md' --run-for all-files -- -o '<$outputname>.pdf'
```

`doprocessing.sh` writes its output artifact to `processing.json` in the output folder. `dopost.sh` makes the Markdown files in `post`.

The compile of the `.grimspec` reads the graph. It runs the steps in the graph's order, and skips each step that is off. The steps of Fill in and replace change the text in the order of the graph: the placeholders, the replacements, Placeholders again and Transformations. The other steps keep their places.

To make a change that no command makes, edit the JSON that `graph show` prints. Then give the changed file to `graph set`. Each command checks the graph before it writes, and stops on a fault that the change makes. It names each fault that the graph had before, and no compile runs until you correct them all.

```
grim-tools graph show Notes.grimspec > changed.json
grim-tools graph set Notes.grimspec changed.json
```

To add a Make Project node, which makes a project from Write's files, use `graph add-make-project`:

```
grim-tools graph add-make-project Notes.grimspec ./Copy.scriv
```

The command prints the ID of the node. To say how the files come in, change the `ingest` in the `settings` of the node, and give the changed file to `graph set`. In this node, a rule gives each file its section type:

```
"make-project": {
  "type": "make-project",
  "bypassed": false,
  "settings": {
    "inputs": [{ "node": "write" }],
    "project": "/projects/Copy.scriv",
    "ingest": {
      "rules": {
        "all": { "match": "path", "pattern": "**", "sectionType": "SECTION_TYPE_ID" }
      }
    }
  }
}
```

`SECTION_TYPE_ID` is the ID of a section type of the project, which `scriv-tools project lists` prints. The first `make-project` is the node's own ID. To run the node after another one, give the ID of that one with `--after`.

See [Compile graph](command-reference.md#compile-graph).


## Propose a change for review

A proposal keeps changes to a project as a git patch, for a person to review in GrimSpec. The project does not change. The person approves or denies each change in the Review layout of GrimSpec.

1. Copy the `.scriv` of the project. The copy keeps the identifier of the project, which `grimspec propose` checks.
2. Make your changes in the copy with scriv-tools.
3. Compare the copy with the project, to make sure that it holds only your changes.
4. Write the proposal.

```
mkdir -p proposals
cp -R Notes.grimspec/Notes.scriv proposals/
scriv-tools item add proposals/Notes.scriv path:Draft --title 'Chapter 2'
scriv-tools version compare Notes.grimspec/Notes.scriv proposals/Notes.scriv
grim-tools grimspec propose Notes.grimspec proposals/Notes.scriv --name chapter-2 --subject 'Add chapter 2'
```

`grimspec propose` writes the patch and prints its path. The patch is `proposals/chapter-2.patch` at the top of the `.grimspec`, and GrimSpec shows the proposals in that folder. The paths in the patch start from the root of the git repository of the project.

The patch holds each file that differs between the project and the copy. So where the project changed after you made the copy, the proposal takes those changes back too. The command says so on stderr, and names the documents. To keep the changes, make your edits in a new copy, or deny those changes in GrimSpec.

* The name can have letters, digits, dots, dashes and underscores.
* `--subject` gives one line about the proposal. GrimSpec uses it in its commit. Without `--subject`, the subject is the name.

See [grim-tools grimspec propose](command-reference.md#grim-tools-grimspec-propose).


## Start a repository for a project and commit

`git init` starts a git repository for a project that is in none, and makes a first commit of the project. The repository gets the same rules as from `git setup`, and the commit has their files too (see [Set up git for GrimSpec projects](#set-up-git-for-grimspec-projects)). With `--new-folder`, the `.scriv` first moves into a new folder with its name, so the repository holds no other file of yours.

```
grim-tools git init Shared.scriv --new-folder
```

`Shared.scriv` is the copy that `project export` made (see [Take a copy of the .scriv out](#take-a-copy-of-the-scriv-out)). Change the project, see what changed, and commit it:

```
scriv-tools item add Shared/Shared.scriv path:Draft --title 'Chapter 2'
grim-tools git changes Shared/Shared.scriv
grim-tools git commit Shared/Shared.scriv -m 'Add chapter 2'
```

The commit takes the changes to the project and nothing else. Where git has no name or no email for the commits, give both with `--name` and `--email`. The command keeps them in the config of that repository.

See [The git of a project](command-reference.md#the-git-of-a-project).


## Set up git for GrimSpec projects

GrimSpec writes temporary files beside a `.scriv` during a save. `git setup` keeps them out of commits. Git runs `scriv-tools` by name, so install it first (see [Install scriv-tools for git](getting-started.md#install-scriv-tools-for-git)). `git setup` also does all that the `git setup` of scriv-tools does (see [Set up git to merge projects](https://github.com/Magicians-Trunk/scriv-tools/blob/main/docs/tasks.md#set-up-git-to-merge-projects) in scriv-tools).

1. Go to the repository.
2. Run `git setup`, read what it will write, and agree.
3. Commit `.gitattributes` and `.gitignore`.

```
cd Notes.grimspec
grim-tools git setup
```

`Notes.grimspec` is a repository, since `project convert` started one in it. `git init` gave `Shared` these rules already. `git setup` adds this line to `.gitignore`, beside the line of scriv-tools:

```
**/*.scriv.*.grimspec-saving.tmp
```

You can run the setup of scriv-tools before it or after it. Each one keeps the lines of the other.
