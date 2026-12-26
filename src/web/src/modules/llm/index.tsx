import { textOf } from '../../lib/i18n';
import { page } from '../../lib/page';
import type { NavIcon, WebModule } from '../types';
import { messages } from './messages';

/** A four-pointed sparkle. */
const AssistantIcon: NavIcon = ({ className }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M10 3c.6 3.4 2.6 5.4 6 6-3.4.6-5.4 2.6-6 6-.6-3.4-2.6-5.4-6-6 3.4-.6 5.4-2.6 6-6Z" />
    <path d="M15.5 2.5v2.5M14.25 3.75h2.5" />
  </svg>
);

/** The assistant: for now its Settings page; the chat and the reviews come in later plans. */
export const llmModule: WebModule = {
  id: 'llm',
  routes: [page('/settings/assistant', () => import('./AssistantPage').then((m) => m.AssistantPage))],
  settings: [
    {
      id: 'assistant',
      get label() {
        return textOf({ en: messages.en.assistant, az: messages.az.assistant });
      },
      get description() {
        return textOf({ en: messages.en.assistantDescription, az: messages.az.assistantDescription });
      },
      to: '/settings/assistant',
      order: 16,
      icon: AssistantIcon,
    },
  ],
};
