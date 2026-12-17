import { Link } from 'react-router';
import { useT } from '../lib/i18n';
import { messages } from './messages';

/** What an address no module owns shows, inside the app shell. */
export function NotFoundPage() {
  const t = useT(messages);

  return (
    <div className="flex flex-col items-start gap-3 pt-6">
      <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ink">{t.notFoundTitle}</h1>
      <p className="text-base text-ink/72">{t.notFoundText}</p>
      <Link
        to="/"
        className="inline-flex min-h-11 items-center rounded-full bg-teal px-5 text-base font-semibold text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
      >
        {t.goHome}
      </Link>
    </div>
  );
}
