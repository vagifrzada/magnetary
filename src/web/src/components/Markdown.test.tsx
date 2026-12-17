import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from './Markdown';

describe('Markdown', () => {
  it('renders emphasis, lists and links, and opens links in a new tab', () => {
    render(<Markdown source={'**Buy** milk\n\n- one\n- two\n\n[site](https://example.com)'} />);

    expect(screen.getByText('Buy').tagName).toBe('STRONG');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    const link = screen.getByRole('link', { name: 'site' });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('keeps a plain note’s single line breaks', () => {
    const { container } = render(<Markdown source={'Çay, şəkər\nCall Elvin'} />);

    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]!.querySelectorAll('br')).toHaveLength(1);
    expect(paragraphs[0]).toHaveTextContent('Çay, şəkər Call Elvin');
  });

  it('shows no raw HTML', () => {
    const { container } = render(
      <Markdown source={'<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\nHi <b>there</b>'} />,
    );

    expect(container.querySelector('script, img, b, [onerror]')).toBeNull();
    expect(screen.getByText(/there/)).toBeInTheDocument();
  });

  it('never keeps a javascript: link target', () => {
    const { container } = render(<Markdown source="[x](javascript:alert(1))" />);

    const targets = [...container.querySelectorAll('[href]')].map((element) => element.getAttribute('href'));
    expect(targets.filter((href) => href?.startsWith('javascript:'))).toEqual([]);
  });

  it('shows a link whose address was cleared as plain text, not an empty link', () => {
    const { container } = render(<Markdown source="[click me](javascript:alert(1)) and ![pic](javascript:alert(2))" />);

    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByText('click me').tagName).toBe('SPAN');
    expect(screen.getByText('pic').tagName).toBe('SPAN');
  });

  it('shows a task list with static glyphs and one padding rule, and no checkboxes', () => {
    const { container } = render(<Markdown source={'- [x] Call Elvin\n- [ ] Buy milk\n\nThen\n\n- plain'} />);

    expect(container.querySelector('input')).toBeNull();
    expect(screen.getByRole('img', { name: 'Done' })).toHaveTextContent('☑');
    expect(screen.getByRole('img', { name: 'Not done' })).toHaveTextContent('☐');
    expect(screen.getByText(/Call Elvin/)).toBeInTheDocument();
    const [tasks, plain] = container.querySelectorAll('ul');
    expect(tasks).toHaveClass('list-none');
    expect(tasks).not.toHaveClass('pl-5');
    expect(tasks).not.toHaveClass('pl-0');
    expect(plain).toHaveClass('list-disc', 'pl-5');
  });

  it('turns a bare address into a link', () => {
    render(<Markdown source="See https://example.com" />);

    expect(screen.getByRole('link', { name: 'https://example.com' })).toHaveAttribute('href', 'https://example.com');
  });

  it('shows an image as a link with its alt text and loads nothing', () => {
    const { container } = render(<Markdown source="![receipt](https://example.com/r.png)" />);

    expect(container.querySelector('img')).toBeNull();
    const link = screen.getByRole('link', { name: 'receipt' });
    expect(link).toHaveAttribute('href', 'https://example.com/r.png');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('names an image link Image when it has no alt text', () => {
    render(<Markdown source="![](https://example.com/r.png)" />);

    expect(screen.getByRole('link', { name: 'Image' })).toBeInTheDocument();
  });

  it('lowers headings below the page’s own', () => {
    render(<Markdown source={'# Plan\n\n## Two\n\n### Three\n\n#### Four\n\n###### Six'} />);

    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Plan' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Two' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 5, name: 'Three' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 6, name: 'Four' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 6, name: 'Six' })).toBeInTheDocument();
  });

  it('puts a table in a box that scrolls sideways', () => {
    const { container } = render(<Markdown source={'| a | b |\n| - | - |\n| 1 | 2 |'} />);

    expect(container.querySelector('table')?.parentElement).toHaveClass('overflow-x-auto');
  });

  it('marks its root and takes a class', () => {
    const { container } = render(<Markdown source="Hi" className="extra" />);

    expect(container.firstElementChild).toHaveAttribute('data-markdown');
    expect(container.firstElementChild).toHaveClass('extra');
  });
});
