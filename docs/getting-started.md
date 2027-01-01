# Get started

## Install grim-tools

grim-tools needs Node.js 22 or newer. Install it from npm:

```
npm install @magicians/grim-tools
```

To install it with pnpm, use this command:

```
pnpm add @magicians/grim-tools
```

The package `@magicians/grim-tools` installs the command `grim-tools`. Run `npx grim-tools` in the folder where you installed the package.

To see the list of commands, run `npx grim-tools --help`. To see the options and examples of one command, put `--help` after the command name.


## Run grim-tools by name

To run `grim-tools` by its name from each shell, put a link to it in a bin folder:

```
npx grim-tools link
```

The command shows the link and its target, and asks you to agree. The default folder is `.local/bin` in your home folder. To use a different folder, add `--dir`. If the folder is not on your PATH, the command tells you the line to add for your shell.

The examples in this guide run `grim-tools` by name.


## Install scriv-tools for git

Git merges and diffs a project with `scriv-tools`, which it runs by name. An install of grim-tools alone does not put `scriv-tools` on your PATH. Before you run `git init` or `git setup` of grim-tools, install scriv-tools and link it:

```
npm install scriv-tools
npx scriv-tools link
```
