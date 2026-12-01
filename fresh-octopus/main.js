import { startViewer } from '../fresh-common/viewer.js';
import { build, view } from './octopus.js';

startViewer({ build, ...view, species: 'octopus' });
