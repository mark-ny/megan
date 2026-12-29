import Link from 'next/link';
import BrandIcon from '@/components/BrandIcon';
import {ArrowUpRight} from 'lucide-react';
export default function NotFound(){return <div className="megan-document"><header className="document-nav"><Link className="document-brand" href="/"><BrandIcon/> Megan.</Link><Link className="document-cta" href="/workspace">Workspace <ArrowUpRight size={15}/></Link></header><main className="document-content"><div className="document-kicker">MEGAN / 404</div><h1>Page not<br/>found.</h1><p>That page isn't available. Return to the homepage or carry on in your workspace.</p><Link className="document-cta" href="/">Back to Megan <ArrowUpRight size={15}/></Link></main></div>}
