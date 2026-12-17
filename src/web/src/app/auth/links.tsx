import type { LinkView } from '@magnetary/shared';
import { Link, type LoaderFunctionArgs } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { AuthFrame } from './AuthFrame';
import { messages } from './messages';

/** What an invite or reset page gets from its loader: the link, or null when it is expired, used or unknown. */
export type LinkData = { link: LinkView | null };

export async function linkLoader({ params }: LoaderFunctionArgs): Promise<LinkData> {
  try {
    return { link: await api<LinkView>(`/api/auth/links/${encodeURIComponent(params.token ?? '')}`) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 410) return { link: null };
    throw error;
  }
}

/** The page for a link that no longer works. */
export function ExpiredLink() {
  const t = useT(messages);
  return (
    <AuthFrame>
      <p role="alert" className="text-base text-ink">
        {t.linkExpired}
      </p>
      <Link
        to="/login"
        className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-teal underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
      >
        {t.goToLogIn}
      </Link>
    </AuthFrame>
  );
}
