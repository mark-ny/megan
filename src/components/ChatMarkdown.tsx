'use client';
import Markdown, {type Components} from 'react-markdown';
import remarkGfm from 'remark-gfm';
import React, { memo, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied,setCopied] = useState(false);
  let content = '';
  function collect(node: ReactNode): void {
    if (typeof node === 'string' || typeof node === 'number') content += String(node);
    else if (Array.isArray(node)) node.forEach(collect);
    else if (node && typeof node === 'object' && 'props' in node) collect((node.props as {children?: ReactNode}).children);
  }
  collect(children);
  return <div className="my-3 rounded-xl border p-3" style={{borderColor:'var(--line)',background:'var(--panel)'}}>
    <div className="mb-2 flex justify-end"><button className="copy-button" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(content); setCopied(true); setTimeout(()=>setCopied(false),1500); } catch { /* Clipboard permission denied. */ }
    }}>{copied?<Check size={14}/>:<Copy size={14}/>} {copied?'Copied':'Copy code'}</button></div>
    <pre className="overflow-x-auto whitespace-pre text-sm" tabIndex={0}>{children}</pre>
  </div>;
}
function safeUrl(url: string) {
  try { const parsed = new URL(url); return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : ''; } catch { return ''; }
}
const components:Components={
      a: ({href,children}) => href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
      img: ({alt}) => <span>[Image: {alt || 'image'}]</span>,
      pre: ({children}) => <CodeBlock>{children}</CodeBlock>,
      code: ({children,className}) => <code className={className || 'rounded bg-slate-500/10 px-1 whitespace-pre-wrap'}>{children}</code>,
      table: ({children}) => <div className="max-w-full overflow-x-auto"><table className="my-3 w-full text-sm border-collapse">{children}</table></div>,
      th: ({children}) => <th className="p-2 text-left border-b">{children}</th>,
      td: ({children}) => <td className="p-2 border-b">{children}</td>,
    };
const plugins=[remarkGfm];
function ChatMarkdown({ content }: { content: string }) {
  return <div className="break-words text-[inherit] leading-relaxed whitespace-normal [&_p]:my-2 [&_h1]:text-xl [&_h2]:text-lg [&_h3]:text-base [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_h1]:my-3 [&_h2]:my-3 [&_h3]:my-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:opacity-80 [&_hr]:my-4 [&_code]:break-normal [&_a]:underline [&_a]:underline-offset-4">
    <Markdown skipHtml remarkPlugins={plugins} urlTransform={safeUrl} components={components}>{content}</Markdown>
  </div>;
}

export default memo(ChatMarkdown);
