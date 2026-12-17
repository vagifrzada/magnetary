// Allowed: another module's public file, and a file of its own module.
import { betaPublic } from '../beta/public';
import { alphaTable } from './schema';

export const allowed = [betaPublic, alphaTable];
