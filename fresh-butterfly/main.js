import { startViewer } from '../fresh-common/viewer.js';
import { build, view } from './butterfly.js';

startViewer({ build, ...view, species: 'butterfly' });
