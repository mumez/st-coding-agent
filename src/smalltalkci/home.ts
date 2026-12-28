import type { ToolHomeSpec } from '../homes.js';

export const SMALLTALK_CI_HOME_SPEC: ToolHomeSpec = {
  label: 'smalltalkCI',
  envVar: 'SMALLTALK_CI_HOME',
  dirName: 'smalltalkCI',
  marker: 'bin/smalltalkci',
  repoUrl: 'https://github.com/hpi-swa/smalltalkCI.git',
  installCommand: 'install-smalltalkci',
  updateCommand: 'update-smalltalkci',
};
