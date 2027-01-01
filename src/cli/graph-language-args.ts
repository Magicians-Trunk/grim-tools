/** The language option of the commands that compile by the project's graph. */
import { projectCompileArgs } from 'scriv-tools/cli';

/** The language of a compile, which the graph can keep. */
export const languageArgs = {
  language: {
    ...projectCompileArgs.language,
    description:
      "The language and region of the dates, the times and the number words, such as fr-FR. The default is the Language that the compile graph keeps, which GrimSpec takes too. With none there, this command follows LANG, and GrimSpec goes by the computer's own languages.",
  },
};
