// Allowed: a schema file may import another module's schema file, for a foreign key.
import { betaTable } from '../beta/schema';

export const alphaTable = `alpha references ${betaTable}`;
