import { startViewer } from '../fresh-common/viewer.js';
import { build, view } from './koala.js';

startViewer({ build, ...view, species: 'koala' });
