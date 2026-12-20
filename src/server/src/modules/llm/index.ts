import type { ServerModule } from '../types';
import { llmRouter } from './routes';

/**
 * The assistant: each person's monthly use, the gate every feature passes (`public.ts`) and the status the Settings
 * page shows. The model itself is `deps.llm`, from the wrapper in `src/llm`.
 */
export const llmModule: ServerModule = {
  id: 'llm',
  router: llmRouter,
};
