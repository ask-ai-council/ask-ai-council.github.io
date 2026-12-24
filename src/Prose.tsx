import { useRef, useState, type ComponentProps } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';

/** A picture in an AI's text would be loaded from a stranger's server without asking, so it becomes a link. */
const Picture = ({ src, alt }: ComponentProps<'img'>) => (typeof src === 'string' && /^https?:/.test(src) ? <a href={src} target="_blank" rel="noopener noreferrer nofollow">{alt || 'Picture'}</a> : <>{alt}</>);
/** Links open beside the conversation instead of replacing it. */
const Link = ({ href, children }: ComponentProps<'a'>) => (href?.startsWith('#') ? <a href={href}>{children}</a> : <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>);
function Code({ children }: ComponentProps<'pre'>) {
  const box = useRef<HTMLPreElement>(null);
  const [done, setDone] = useState(false);
  const copy = () => navigator.clipboard.writeText(box.current?.innerText ?? '').then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }, () => {});
  return <div className="code"><pre ref={box} tabIndex={0}>{children}</pre><button className="soft" onClick={copy}>{done ? 'Copied' : 'Copy code'}</button></div>;
}
const Table = ({ children }: ComponentProps<'table'>) => <div className="sheet" tabIndex={0} role="region" aria-label="Table"><table>{children}</table></div>;

export default function Rich({ text }: { text: string }) {
  return <div className="prose"><Markdown remarkPlugins={[gfm]} components={{ img: Picture, a: Link, pre: Code, table: Table }}>{text}</Markdown></div>;
}
