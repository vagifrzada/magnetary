import type { LlmStatus } from '@magnetary/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

export const LLM_STATUS_KEY = ['llm', 'status'] as const;

/** The assistant's state for the Settings page; asked only while the server has a model. */
export function useLlmStatus(enabled: boolean) {
  return useQuery({ queryKey: LLM_STATUS_KEY, queryFn: () => api<LlmStatus>('/api/llm/status'), enabled });
}
