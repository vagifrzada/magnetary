// Disallowed: the aggregate schema, which no module may import.
import { aggregateTable } from '../../db/schema';

export const aggregateSchema = aggregateTable;
