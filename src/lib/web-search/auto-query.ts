import {validSearchQuery} from './sources';

export type SearchPreference='auto'|'on'|'off';
const explicit=/\b(?:search (?:the |on the )?(?:web|internet|online|google)|web search|browse (?:the )?(?:web|internet|online)|look (?:it |this |that )?up online|look up|research online|find online|check online|google (?:for|the))\b/i;
const fresh=/\b(?:latest|current|today(?:['’]s)?|right now|this week|real[- ]time|up[- ]to[- ]date|recent(?:ly)?)\b/i;
const subject=/\b(?:news|weather|forecast|price|prices|stock|exchange rate|rates|release|version|updates?|results?|score|scores|schedule|events?|election|law|regulation|availability|hours|traffic|market|president|prime minister|ceo)\b/i;
const code=/```|\b(?:implement|write|build|create|develop|debug|test|integrate|design)\b.{0,80}\b(?:search (?:engine|api|function|bar|feature|component|endpoint|algorithm)|web search|tavily|browser|search tool)\b|\b(?:example|hypothetical|fictional|imagine|simulate|pretend|mock)\b/i;
const sensitive=/https?:\/\/|www\.|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|(?:\+?\d[\d ()-]{7,}\d)|\b(?:password|passphrase|secret|api[- ]?key|access token|bearer|private key|credential|account number|social security|passport|ssn|personal address|home address|my|our|date of birth|credit card|bank account|insurance number|medical records?|internal|confidential|private|personal details|customer data|patient record)\b|\b[A-Za-z0-9_-]{32,}\b/i;
export function isPublicSearchQuery(value:string):boolean {
 return value.length<=300&&validSearchQuery(value)&&!sensitive.test(value)&&!/[\n\r<>\{\}\[\]`]/.test(value);
}
export function wantsAutoSearch(prompt:string):boolean {
 if(code.test(prompt))return false;
 return explicit.test(prompt)||(fresh.test(prompt)&&subject.test(prompt))||/\b(?:weather forecast|weather in|weather for|exchange rate|stock price|sports scores|breaking news)\b/i.test(prompt);
}
export function publicQuery(prompt:string,override=''):string|undefined {
 if(override.trim())return isPublicSearchQuery(override.trim())?override.trim():undefined;
 const raw=prompt.trim();
 // Never extract a seemingly safe fragment from mixed/private prose.
 if(!isPublicSearchQuery(raw)||code.test(raw))return;
 const query=raw.replace(/^(?:please\s+)?(?:can you\s+|could you\s+|would you\s+)?(?:search (?:the |on the )?(?:web|internet|online|google)(?: for)?|web search(?: for)?|browse (?:the )?(?:web|internet|online)(?: for)?|look up|research online|find online|check online|google for)\s*/i,'').trim().replace(/[?.!]+$/,'');
 return isPublicSearchQuery(query)?query:undefined;
}
