import { startViewer } from '../fresh-common/viewer.js';
import { build, view } from './raven.js';

startViewer({ build, ...view, species: 'raven' });
