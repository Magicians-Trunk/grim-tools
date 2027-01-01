/** The examples in each command's help, by the command's whole name, each with what it does. */
import type { Example } from '@magicians/command-line/tool';

export const EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  'grim-tools item export': [
    [
      'Write a chapter to chapter.md and chapter.json.',
      "grim-tools item export Notes.grimspec 'path:Draft/Chapter 1' -o chapter",
    ],
    [
      'Write only the Setup section of the chapter.',
      "grim-tools item export Notes.grimspec 'path:Draft/Chapter 1' heading:Setup -o setup",
    ],
  ],
  'grim-tools item read': [
    [
      'Print the compiled text of one item. ITEM_ID is its ID, which scriv-tools binder show prints.',
      'grim-tools item read Notes.grimspec id:ITEM_ID',
    ],
    ['Print the notes of the item.', 'grim-tools item read Notes.grimspec id:ITEM_ID --notes'],
  ],
  'grim-tools item ingest': [
    [
      'Put the Markdown files in docs/ into the Draft folder.',
      'grim-tools item ingest Notes.grimspec path:Draft docs/',
    ],
    [
      'Show how the rules of the Ingest stage classify the files in docs/, and write nothing.',
      'grim-tools item ingest Notes.grimspec path:Draft docs/ --dry-run',
    ],
  ],
  'grim-tools project compile': [
    [
      'Compile the Draft folder to Notes.md.',
      'grim-tools project compile Notes.grimspec -o Notes.md',
    ],
    [
      'Write one file for each value of the custom field targetfile, under this folder.',
      'grim-tools project compile Notes.grimspec --field targetfile -o .',
    ],
  ],
  'grim-tools project uncompile': [
    [
      'Print where each change to Notes.md maps in the project, and change nothing.',
      'grim-tools project uncompile Notes.grimspec -o Notes.md --dry-run',
    ],
    [
      'Bring the changes to the files under this folder back into the project.',
      'grim-tools project uncompile Notes.grimspec -o .',
    ],
  ],
  'grim-tools project convert': [
    [
      'Say where Notes.scriv would go, and change nothing.',
      'grim-tools project convert Notes.scriv --dry-run',
    ],
    [
      'Move Notes.scriv into Notes.grimspec, and ask first.',
      'grim-tools project convert Notes.scriv',
    ],
    [
      'Put a copy in Notes.grimspec, and leave Notes.scriv as it is.',
      'grim-tools project convert Notes.scriv --copy',
    ],
  ],
  'grim-tools project export': [
    [
      'Write a copy of the .scriv alone to Shared.scriv.',
      'grim-tools project export Notes.grimspec -o Shared.scriv',
    ],
  ],
  'grim-tools graph show': [
    [
      "Print the compile graph that graph.json holds, or Scrivener's graph when it is not there.",
      'grim-tools graph show Notes.scriv --graph graph.json',
    ],
  ],
  'grim-tools graph set': [
    [
      'Check the changed graph in changed.json, and write it to graph.json.',
      'grim-tools graph set Notes.scriv changed.json --graph graph.json',
    ],
  ],
  'grim-tools graph bypass': [
    [
      'Skip Transformations, the box that changes smart punctuation.',
      'grim-tools graph bypass Notes.scriv transformations --graph graph.json',
    ],
    [
      'Turn it on again.',
      'grim-tools graph bypass Notes.scriv transformations --graph graph.json --undo',
    ],
  ],
  'grim-tools graph script': [
    [
      'Put a script in place of Your project. It fills the project, then prints the state after the step.',
      'grim-tools graph script Notes.scriv project ./fill-project.sh --graph graph.json',
    ],
    [
      'Take the script out, so the step runs as it is.',
      'grim-tools graph script Notes.scriv project --graph graph.json --undo',
    ],
  ],
  'grim-tools graph move': [
    [
      "Run the format's replacements before the project's.",
      'grim-tools graph move Notes.scriv format-replacements --before project-replacements --graph graph.json',
    ],
    [
      'Run Transformations before Placeholders.',
      'grim-tools graph move Notes.scriv transformations --before placeholders --graph graph.json',
    ],
  ],
  'grim-tools graph remove': [
    [
      'Say what follows what without the post node prettier, and write nothing.',
      'grim-tools graph remove Notes.scriv prettier --graph graph.json --dry-run',
    ],
    [
      'Remove the post node prettier.',
      'grim-tools graph remove Notes.scriv prettier --graph graph.json',
    ],
  ],
  'grim-tools graph add-make-project': [
    [
      "Make a Scrivener project from Write's files after the compile.",
      'grim-tools graph add-make-project Notes.scriv ./Made.scriv --graph graph.json',
    ],
    [
      'Make it when the post node tidy.sh works, and stop when the project is there.',
      'grim-tools graph add-make-project Notes.scriv ./Made.scriv --after tidy.sh --on success --when-there stop --graph graph.json',
    ],
  ],
  'grim-tools graph add-post': [
    [
      'Run Prettier on the compiled files after the compile.',
      'grim-tools graph add-post Notes.scriv /usr/local/bin/prettier --graph graph.json -- --write .',
    ],
    [
      'Run a script when the post node prettier fails.',
      'grim-tools graph add-post Notes.scriv ./report.sh --after prettier --on failure --graph graph.json',
    ],
    [
      'Make one PDF from all the compiled files with Pandoc.',
      "grim-tools graph add-post Notes.scriv /usr/local/bin/pandoc --run-for all-files --graph graph.json -- -o '<$outputname>.pdf' '<$inputfile>'",
    ],
    [
      "Run doprocessing.sh on Write's files. Its output artifact names the files it makes.",
      'grim-tools graph add-post Notes.scriv ./doprocessing.sh --input write --output-artifact processing.json --graph graph.json',
    ],
    [
      'Make a PDF with Pandoc from the Markdown files that doprocessing.sh makes.',
      "grim-tools graph add-post Notes.scriv /usr/local/bin/pandoc --input doprocessing.sh --pattern '*.md' --run-for all-files --output '<$outputname>.pdf' --graph graph.json -- -o '<$outputname>.pdf'",
    ],
  ],
  'grim-tools graph add-pre': [
    [
      'Run a script that fills the project before the compile reads it.',
      'grim-tools graph add-pre Notes.scriv ./fill-project.sh --graph graph.json',
    ],
    [
      'Run fetch-notes.sh first. Its output artifact names the files it fetched.',
      'grim-tools graph add-pre Notes.scriv ./fetch-notes.sh --before fill-project.sh --output-artifact fetched.json --graph graph.json',
    ],
    [
      'Run tidy.sh after fetch-notes.sh, on the Markdown files that it fetched.',
      "grim-tools graph add-pre Notes.scriv ./tidy.sh --after fetch-notes.sh --input fetch-notes.sh --pattern '*.md' --graph graph.json",
    ],
    [
      'Run a script when the pre-process node fetch-notes.sh fails.',
      'grim-tools graph add-pre Notes.scriv ./report.sh --after fetch-notes.sh --on failure --graph graph.json',
    ],
  ],
  'grim-tools graph add-ingest': [
    [
      'Fetch the Markdown files before the ingest reads their folder.',
      'grim-tools graph add-ingest Notes.grimspec ./fetch-docs.sh',
    ],
    [
      'Run a script on the project once the ingest is saved.',
      "grim-tools graph add-ingest Notes.grimspec ./tag-new-items.sh --before after-ingest -- '<$projectpath>'",
    ],
  ],
  'grim-tools grimspec propose': [
    [
      'Keep the edits in a copy as a proposal named new-intro.',
      "grim-tools grimspec propose Notes.grimspec .scratch/Notes.scriv --name new-intro --subject 'Write a new introduction'",
    ],
    [
      'Keep them in the .grimspec beside a .scriv that tracks it.',
      'grim-tools grimspec propose Notes.scriv .scratch/Notes.scriv --name new-intro --grimspec Notes.grimspec',
    ],
  ],
  'grim-tools git init': [
    [
      'Say where the repository of Notes.scriv would go, and change nothing.',
      'grim-tools git init Notes.scriv --new-folder --dry-run',
    ],
    [
      'Move Notes.scriv into a new folder Notes, start a repository there, and commit the project.',
      'grim-tools git init Notes.scriv --new-folder',
    ],
  ],
  'grim-tools git commit': [
    [
      "Commit the project's own changes.",
      "grim-tools git commit Notes.grimspec -m 'Write the first chapter'",
    ],
    [
      'List what the commit would have, and make none.',
      "grim-tools git commit Notes.grimspec -m 'Write the first chapter' --dry-run",
    ],
  ],
  'grim-tools git changes': [
    ['Print each change that no commit has.', 'grim-tools git changes Notes.grimspec'],
    ['Print them as JSON.', 'grim-tools git changes Notes.grimspec --json'],
  ],
  'grim-tools git setup': [
    ['Set up this repository, and ask first.', 'grim-tools git setup'],
    ['Set up this repository with no question.', 'grim-tools git setup --yes'],
  ],
  'grim-tools git status': [
    ['Print the setup of this repository.', 'grim-tools git status'],
    ['Print the setup as JSON.', 'grim-tools git status --json'],
  ],
};
