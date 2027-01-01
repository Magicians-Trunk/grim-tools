# grim-tools

grim-tools compiles a Scrivener project by a graph, runs your own tools around the compile, takes Markdown files into the project, and keeps proposals of changes to it. It is a command line tool and a TypeScript library. [GrimSpec](https://grimspec.com), an editor for the documentation of a repository, uses its library.

> `grim-tools` is maintained by The Magicians Trunk. `grim-tools` is an independent tool and is not affiliated with, endorsed by, sponsored by, or officially connected to Literature & Latte Ltd. Scrivener is a trademark/product of Literature & Latte Ltd.
> 
GrimSpec, scriv-tools and grim-tools each have their own job:

* GrimSpec - the app, an editor for the documentation of a repository.
* scriv-tools - Scrivener's tool. It reads, edits and compiles projects in Scrivener's own format.
* grim-tools - the tool of the compile graph. It compiles a project by its graph, and keeps the graph and the proposals in a `.grimspec`.

The compile graph sets the steps of a compile and their order. grim-tools reads and changes the graph. It compiles a project in the order of its graph, and brings changes to the compiled files back.


## Install

grim-tools needs Node.js 22 or newer. The examples below also use scriv-tools and `@magicians/filesystem`. Install the three from npm:

```
npm install @magicians/grim-tools scriv-tools @magicians/filesystem
```

The package `@magicians/grim-tools` installs the command `grim-tools`. Run the commands on this page in the same folder.


## Compile your first project

These commands make a blank project, put it in a `.grimspec`, and take in a page of Markdown. Then they turn off a step of the compile graph, and compile the project:

```
npx scriv-tools project new Notes
npx grim-tools project convert Notes.scriv
echo 'These are my first words.' > first.md
npx grim-tools item ingest Notes.grimspec path:Draft first.md
npx grim-tools graph bypass Notes.grimspec transformations
npx grim-tools project compile Notes.grimspec -o Notes.md
```

`project convert` asks before it moves the project. `item ingest` puts the ID of the new item in the name of the file, so `first.md` becomes `first [ID].md`. A later ingest of that file updates the same item. `transformations` is the step that changes smart punctuation. `Notes.md` has the text of the page. The project is `Notes.grimspec`, in the current folder.

To see the list of commands, run `npx grim-tools --help`. To see the options and examples of one command, run `npx grim-tools <command> --help`.


## Use the library

This program compiles the same project in the order of its graph, and prints its text. Save it as `compile.mjs` beside `Notes.grimspec`, and run `node compile.mjs`:

```
import { disk } from '@magicians/filesystem/disk';
import { compileModel, readModel } from 'scriv-tools';
import { compiledBy, inGrimSpec, projectPlace, readGrimSpecGraph } from '@magicians/grim-tools';

const { scriv, grimspec } = await projectPlace('Notes.grimspec', disk);
const model = inGrimSpec(await readModel(scriv), grimspec);
const graph = await readGrimSpecGraph({ grimspec, files: { promises: disk } });
console.log(await compileModel(graph ? compiledBy(model, graph) : model));
```

## Limits

* Output - the compile writes Markdown. For another file type, add a post node that runs a tool of your own.
* The rest of the project - to change the binder, the styles or the compile formats, use scriv-tools.
* Proposals - grim-tools writes a proposal. To review one and take it in, use GrimSpec, or the library.
* Git - git merges and diffs a project with `scriv-tools`, so `scriv-tools` must be on your PATH.

## Documentation

* [Get started](docs/getting-started.md) - install grim-tools, and run it by name.
* [Concepts](docs/concepts.md) - the terms of this guide.
* [Tasks](docs/tasks.md) - put a project in a `.grimspec`, compile it by its graph, take files in, change the graph, propose a change and set up git.
* [Command reference](docs/command-reference.md) - each command, with its options and exit status.
* [The library](docs/library.md) - the functions behind the commands.
* [Develop grim-tools](docs/development.md) - check and build the package.

## License

Apache-2.0. See [LICENSE](https://github.com/Magicians-Trunk/grim-tools/blob/main/LICENSE).
