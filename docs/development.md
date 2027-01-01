# Develop grim-tools

The commands of this part run through `vp`, the command of Vite+.

1. Install Vite+. On macOS or Linux, run `curl -fsSL https://vite.plus | bash`. On Windows, run `irm https://vite.plus/ps1 | iex` in PowerShell.
2. Open a new shell, and go to the root of the repository.
3. Install the dependencies:

```
vp install
```

Run each check in the package folder. To lint the code, run this command:

```
vp run lint
```

To check the types, run this command:

```
vp run typecheck
```

To run the tests, run this command. The tests run the command line in process, and need 100% coverage.

```
vp run test
```

To build the package, run this command:

```
vp run build
```

The build writes the JavaScript and the types of the library and the command line into `dist`.

To find unused files, exports and dependencies, run this command:

```
vp run knip
```

To run the live checks, run this command. They run the real git in temporary folders. They check the patches that grim-tools and git give each other, and the setup, commit and merge of a project.

```
vp run live:check
```

`GrimTools.scriv`, the docs project of this package, holds no file that Scrivener saved. scriv-tools writes each of its files from what the project says, with `writeAnew` of its library.


## Make a release that runs alone

To make a release, run this command in the package folder:

```
vp run release ../releases
```

The release goes in `../releases/<version>-<short sha>`. It has the npm tarball of the package and the `bin` folder. In `bin`, `grim-tools.mjs` is the command line. The files beside it hold each group of commands and the modules that the groups share, with all their dependencies. The command line loads a group's file only when one of its commands runs. The `bin` folder needs only Node. `grim-tools --version` from a release prints its version and the commit that it came from.

The tarball holds the `LICENSE` and `NOTICE` files from the root of the repository. If the tarball doesn't hold them, the release stops. The `bin` folder holds the licence of Unicode's character names, which the command line holds.

* A checkout with changes that are not committed gives `-dirty` after the sha.
* The command never writes over a release that exists.
* A release that fails removes the folder that it made.

To put the release on your PATH, run `bin/grim-tools.mjs link` in the folder of the release. To move the link to a newer release, run `link --replace` from the newer release.
