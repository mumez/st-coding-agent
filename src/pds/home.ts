import type { ToolHomeSpec } from '../homes.js';

export const PDS_HOME_SPEC: ToolHomeSpec = {
  label: 'pharo-dev-spaces',
  envVar: 'PDS_HOME',
  dirName: 'pharo-dev-spaces',
  marker: 'pyproject.toml',
  repoUrl: 'https://github.com/mumez/pharo-dev-spaces.git',
  installCommand: 'install-pds',
  updateCommand: 'update-pds',
};
