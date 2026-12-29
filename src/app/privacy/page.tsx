import Link from 'next/link';
import BrandIcon from '@/components/BrandIcon';
import {ArrowUpRight} from 'lucide-react';

export default function Privacy(){return <div className="megan-document">
<header className="document-nav"><Link className="document-brand" href="/"><BrandIcon/> Megan.</Link><Link className="document-cta" href="/workspace">Workspace <ArrowUpRight size={15}/></Link></header>
<main className="document-content">
<div className="document-kicker">MEGAN / YOUR DATA</div>
<h1>Privacy and<br/>API keys.</h1>
<p className="document-lede">Megan supports guest use and individual accounts. Sign-in uses Neon Managed Better Auth to verify your email and maintain a session. A sign-in does not give other users access to your data.</p>
<section><span>01</span><div><h2>Connected providers</h2><p>When you explicitly request a model response, Megan sends the selected prompt and any attached context to that provider using your key. OpenRouter, Google AI Studio and the optional Cloudflare Workers AI connection have their own data policies and billing. Model requests are not automatically switched to paid models. Image or video prompts and any supported reference images go to the provider you explicitly select when you confirm a generation.</p></div></section>
<section><span>02</span><div><h2>Saved API keys</h2><p>You may choose to retain a key only in the current tab or save it encrypted to your verified account. Saved keys can be removed from Connections on any signed-in device. You can also revoke a key with its provider. Encryption protects database contents, while Megan's backend must decrypt the key to make the request you initiate.</p></div></section>
<section><span>03</span><div><h2>Media generation</h2><p>The optional Cloudflare token is entered in Image Studio and held only in page memory. Confirm your Free plan and remaining daily allowance before sending. Paid OpenRouter media jobs display an estimated price and require confirmation; the provider determines the actual final charge. Provider job references and output access are scoped to your connection. Download outputs before the provider’s access expires.</p></div></section>
<section><span>04</span><div><h2>Other information</h2><p>Skills you explicitly save are associated with your verified account. Skill instructions are encrypted in storage and sent to a model only when you select a skill and send a chat message. You can remove a saved skill from Skills. Signed-in chat history is saved privately to your account at the start and end of a response. A conversation retains an encrypted copy of its explicitly attached instructions so incomplete responses can be resumed, including after a model handoff. Deleting a saved skill does not delete its historical attachment; delete the conversation to remove that history. Conversation content and titles are encrypted in storage; you can delete chats from the sidebar. Unsigned guest chats remain browser-session-only and are not automatically imported. Documents, artifacts and Macro Skills catalogs do not automatically synchronize. Those remain subject to the workspace's displayed storage behavior. For account removal or a privacy request, contact the <a href="https://mak-portfolio23.vercel.app/">project operator</a>.</p></div></section>
<Link className="document-cta" href="/workspace">Open workspace <ArrowUpRight size={15}/></Link>
</main>
<footer className="document-footer"><span>MEGAN / ONE WORKSPACE</span><Link href="/">Back to home <ArrowUpRight size={13}/></Link></footer>
</div>}
