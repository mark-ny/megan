import type {Metadata} from 'next';
import ReasoningStudio from '@/components/ReasoningStudio';
export const metadata:Metadata={title:'Reasoning studio · Megan',description:'Choose supported reasoning depth and get a reasoned answer with provider and quota controls.'};
export default function ReasoningPage(){return <ReasoningStudio/>;}
