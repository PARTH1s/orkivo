import { getDatabaseUrl } from '@orkivo/db';
import { runService } from './run-service.js';

getDatabaseUrl();
runService('scheduler');
