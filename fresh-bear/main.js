import { startViewer } from '../fresh-common/viewer.js';
import { build, view } from './bear.js';

startViewer({ build, ...view, species: 'bear' });
