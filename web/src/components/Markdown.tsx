import type { ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { tr } from '../lib/i18n';
import { messages } from './messages';

const LINK = 'text-teal underline underline-offset-2 hover:decoration-2';

type HeadingLevel = 'h3' | 'h4' | 'h5' | 'h6';

/** A heading two levels lower than written, below the page's own h1 and the tile's h2. */
function heading(Tag: HeadingLevel) {
  return function Heading({ children }: { children?: ReactNode }) {
    return <Tag className="mt-3 text-[17px] leading-snug font-bold first:mt-0">{children}</Tag>;
  };
}

/** A link that opens in a new tab; an address the URL transform cleared is shown as plain text instead. */
function ExternalLink({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {children}
    </a>
  );
}

const COMPONENTS: Components = {
  a: ({ href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
  // An image is never loaded: it is a link to the picture, named by its alt text.
  img: ({ src, alt }) => <ExternalLink href={typeof src === 'string' ? src : undefined}>{alt || tr(messages).image}</ExternalLink>,
  // A task list item's box is a static glyph: nothing here can be ticked.
  input: ({ checked }) => (
    <span role="img" aria-label={checked ? tr(messages).done : tr(messages).notDone} className="mr-1.5">
      {checked ? '☑' : '☐'}
    </span>
  ),
  h1: heading('h3'),
  h2: heading('h4'),
  h3: heading('h5'),
  h4: heading('h6'),
  h5: heading('h6'),
  h6: heading('h6'),
  p: ({ children }) => <p className="mt-2 first:mt-0">{children}</p>,
  ul: ({ children, className }) => (
    <ul className={`mt-2 first:mt-0 ${className === 'contains-task-list' ? 'list-none' : 'list-disc pl-5'}`}>
      {children}
    </ul>
  ),
  ol: ({ children }) => <ol className="mt-2 list-decimal pl-5 first:mt-0">{children}</ol>,
  blockquote: ({ children }) => (
    <blockquote className="mt-2 border-l-2 border-teal/55 pl-3 first:mt-0">{children}</blockquote>
  ),
  code: ({ children }) => <code className="rounded bg-ink/5 px-1 font-mono text-[0.9em]">{children}</code>,
  pre: ({ children }) => (
    <pre className="mt-2 overflow-x-auto rounded-[14px] bg-ink/5 p-3 text-sm first:mt-0 [&_code]:bg-transparent [&_code]:p-0">
      {children}
    </pre>
  ),
  hr: () => <hr className="my-3 border-ink/15" />,
  table: ({ children }) => (
    <div className="mt-2 overflow-x-auto first:mt-0">
      <table className="border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border border-ink/15 px-2 py-1 font-semibold">{children}</th>,
  td: ({ children }) => <td className="border border-ink/15 px-2 py-1">{children}</td>,
};

/** Renders a note: remarkPlugins [remarkGfm, remarkBreaks], skipHtml, the default URL transform. */
export function Markdown({ source, className }: { source: string; className?: string }): ReactNode {
  return (
    <div data-markdown="" className={`text-base text-ink [overflow-wrap:anywhere] ${className ?? ''}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} skipHtml components={COMPONENTS}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
