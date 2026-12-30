import {validSearchQuery} from './sources';

export type SearchPreference='auto'|'on'|'off';
const explicit=/\b(?:search (?:the |on the )?(?:web|internet|online|google)|web search|browse (?:the )?(?:web|internet|online)|look (?:it |this |that )?up online|look up|research online|find online|check online|google (?:for|the))\b/i;
// A direct search command is itself explicit permission to perform a public lookup;
// no extra 'the web' wording or predefined business category is required.
const searchCommand=/^(?:please\s+)?(?:(?:can|could|would) you\s+)?search\s+(?:(?:for\s+me|for|me)\s+)?\S/i;
const fresh=/\b(?:latest|current|today(?:['’]s)?|right now|this week|real[- ]time|up[- ]to[- ]date|recent(?:ly)?)\b/i;
const subject=/\b(?:news|weather|forecast|price|prices|stock|exchange rate|rates|release|version|updates?|results?|score|scores|schedule|events?|election|law|regulation|availability|hours|traffic|market|president|prime minister|ceo|deadlines?|tenders?|rfps?|procurement|vacanc(?:y|ies)|job openings?|consultanc(?:y|ies)|application dates?)\b/i;
const code=/```|\b(?:implement|write|build|create|develop|debug|test|integrate|design)\b.{0,80}\b(?:search (?:engine|api|function|bar|feature|component|endpoint|algorithm)|web search|tavily|browser|search tool)\b|\b(?:example|hypothetical|fictional|imagine|simulate|pretend|mock)\b/i;
// Recognize ordinary discovery requests without requiring the words “web search”.
// Keep discovery tied to public lookup subjects rather than arbitrary “find” tasks.
const lookupStart=/^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:search for|find|check|research|look for|show me|list)\s+/i;
const publicDiscovery=/\b(?:tenders?|rfps?|requests? for proposals?|procurement|vacanc(?:y|ies)|job openings?|freelance jobs?|consultanc(?:y|ies)|grants?|scholarships?|business listings?|public records?|official documentation|official docs|opening hours)\b/i;
const localTask=/\b(?:in (?:this|the|my|our) (?:code|file|document|repo(?:sitory)?|project|conversation|chat|attachment|spreadsheet|database|notes)|within (?:this|the|my|our) (?:code|file|document|repo(?:sitory)?|project|conversation|chat|attachment|spreadsheet|database|notes))\b/i;
const noWeb=/\b(?:(?:do not|don['’]t|never|avoid) (?:use |using )?(?:web search|search(?:ing)?(?: the| on the)? (?:web|internet|online)|brows(?:e|ing)(?: the)? (?:web|internet|online))|without (?:using )?(?:web search|searching(?: the)? (?:web|internet)|browsing(?: the)? (?:web|internet)))\b/i;
const sensitive=/https?:\/\/|www\.|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|(?:\+?\d[\d ()-]{7,}\d)|\b(?:password|passphrase|secret|api[- ]?key|access token|bearer|private key|credential|account number|social security|passport|ssn|personal address|home address|my|our|date of birth|credit card|bank account|insurance number|medical records?|internal|confidential|private|personal details|customer data|patient record)\b|\b[A-Za-z0-9_-]{32,}\b/i;
export function isPublicSearchQuery(value:string):boolean {
 return value.length<=300&&validSearchQuery(value)&&!sensitive.test(value)&&!/[\n\r<>\{\}\[\]`]/.test(value);
}
export function wantsAutoSearch(prompt:string):boolean {
 if(code.test(prompt)||localTask.test(prompt)||noWeb.test(prompt))return false;
 return explicit.test(prompt)||searchCommand.test(prompt.trim())||(lookupStart.test(prompt.trim())&&publicDiscovery.test(prompt))||(fresh.test(prompt)&&subject.test(prompt))||/\b(?:weather forecast|weather in|weather for|exchange rate|stock price|sports scores|breaking news)\b/i.test(prompt);
}
export function publicQuery(prompt:string,override=''):string|undefined {
 if(override.trim())return isPublicSearchQuery(override.trim())?override.trim():undefined;
 const raw=prompt.trim();
 // Never extract a seemingly safe fragment from mixed/private prose.
 if(!isPublicSearchQuery(raw)||code.test(raw))return;
 const query=raw.replace(/^(?:please\s+)?(?:can you\s+|could you\s+|would you\s+)?(?:search (?:the |on the )?(?:web|internet|online|google)(?: for)?|search for me|search for|search me|search(?=\s)|look for|web search(?: for)?|browse (?:the )?(?:web|internet|online)(?: for)?|look up|research online|find online|find(?=\s)|check online|google for)\s*/i,'').trim().replace(/[?.!]+$/,'');
 return isPublicSearchQuery(query)?query:undefined;
}
