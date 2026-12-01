import { startViewer } from '../fresh-common/viewer.js';
import { build, view } from './owl.js';

startViewer({ build, ...view, species: 'owl' });
