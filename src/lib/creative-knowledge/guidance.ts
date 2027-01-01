import {CREATIVE_KNOWLEDGE,CREATIVE_KNOWLEDGE_VERSION,type CreativeCard,type CreativeCategory} from './catalog';
export type CreativeMode='chat'|'edit-plan'|'edit-review'|'marketing-agent'|'creative-agent'|'review-agent';
const norm=(s:string)=>s.toLowerCase().normalize('NFKC').replace(/[^a-z0-9]+/g,' ').trim();
const term=(q:string,t:string)=>(' '+q+' ').includes(' '+norm(t)+' ');
const media=/\b(?:reels?|tiktok|instagram|shorts|video|footage|clips?|image|images|illustration|picture|storyboard|cinematic|motion graphics?|animation|animated|anime|lip sync|3d|vfx|sfx|sound effects?|voiceover|voice over|sound design|color grade|editing|editor|b roll)\b/;
const marketing=/\b(?:marketing|campaign|promote|promotion|advertising|advert|ads?|brand|launch|outreach|lead generation|prospect|sales|conversion|analytics|retention|cta|hook|caption|customer journey)\b/;
export function matchesCreativeTask(query:string){const q=norm(query.slice(0,8000));return media.test(q)||marketing.test(q)}
export function searchCreativeCards(query:string,category?:CreativeCategory){const q=norm(query.slice(0,300));const cards=CREATIVE_KNOWLEDGE.filter(c=>!category||c.category===category);if(!q)return cards;const parts=q.split(' ').filter(Boolean);return cards.map(card=>({card,score:parts.reduce((n,t)=>n+(norm([card.title,card.summary,card.category,...card.tags,...card.principles].join(' ')).includes(t)?1:0),0)})).filter(x=>x.score===parts.length).map(x=>x.card)}
/** Only immutable curated cards are selected. User text is not copied into instructions. */
export function selectCreativeKnowledge(query:string,mode:CreativeMode='chat',limit=4):CreativeCard[]{
 const q=norm(query.slice(0,8000));const edit=mode==='edit-plan'||mode==='edit-review';const m=marketing.test(q),v=media.test(q);
 if((mode==='chat'||mode==='review-agent')&&(!m&&!v||!v&&/\b(?:react|javascript|typescript|python|useeffect|usestate|webhook|function|compiler)\b/.test(q)&&!/\b(?:marketing|campaign|outreach|brand|advertising|sales|lead generation)\b/.test(q)))return [];
 // Context-specific default cards ensure core guidance is present even for a short brief.
 const preferred:Record<CreativeMode,string[]>={chat:[], 'edit-plan':['reference-first','timeline-rhythm','hook-story','audio-sync'], 'edit-review':['quality-gate','reference-first','audio-sync','hook-story'], 'marketing-agent':['audience-intent','proof-and-cta','campaign-experiments'], 'creative-agent':['hook-story','reference-first','tool-selection'], 'review-agent':['quality-gate','proof-and-cta','campaign-experiments']};
 const pref=preferred[mode];
 return CREATIVE_KNOWLEDGE.map(c=>{const tagScore=c.tags.reduce((n,t)=>n+(term(q,t)?(t.includes(' ')?5:3):0),0);
  const categoryScore=(m&&c.category==='marketing'?2:0)+(v&&c.category!=='marketing'?2:0)+(mode==='marketing-agent'&&c.category==='marketing'?3:0)+(mode==='review-agent'&&c.category==='quality'?5:0);
  const i=pref.indexOf(c.id);const score=tagScore+categoryScore+(i>=0?(edit?14-i*2:5-i):0);
  // Edit planning/review always has a base shortlist and specifically relevant media rules.
  return {c,score:score+(edit&&c.category==='quality'?2:0)};
 }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.c.id.localeCompare(b.c.id)).slice(0,Math.min(5,Math.max(1,limit))).map(x=>x.c);
}
export function creativeGuidance(query:string,mode:CreativeMode='chat',maxChars=3600){
 const cards=selectCreativeKnowledge(query,mode);if(!cards.length)return '';
 const boundary=mode.startsWith('edit-')?' Apply only operations supported by the exact edit schema and worker profile. Do not emit new fields, add external audio or assets, simulate an unverified preview, or claim full visual/audio review from static samples.':' Apply relevant guidance to the user task, do not imply an action has happened or a tool is available unless verified.';
 const head=`Creative team playbook ${CREATIVE_KNOWLEDGE_VERSION} (original generalized practical guidance; not a claim of training, rights, or tool capability).${boundary}\n`;
 const lines:string[]=[];let used=head.length;
 for(const card of cards){const label=`[${card.id}] ${card.title}`,points:string[]=[];let length=label.length+3;
  for(const point of card.principles){const line='- '+point;if(used+length+line.length+1>maxChars)break;points.push(line);length+=line.length+1;}
  if(points.length){lines.push(label+'\n'+points.join('\n'));used+=length;}}
 return lines.length?head+lines.join('\n\n'):'';
}
