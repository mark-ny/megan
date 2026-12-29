export const CLARIFICATION_OPEN='<<<MEGAN_CLARIFICATION_V1>>>\n';
export const CLARIFICATION_CLOSE='\n<<<END_MEGAN_CLARIFICATION>>>';
export const MAX_CLARIFICATION_ROUNDS=2;
const MAX_FRAME_CHARS=6500;
const secret=/(?:tvly-[A-Za-z0-9_-]{15,250}|sk-or-v1-[A-Za-z0-9_-]{24,200}|AIza[A-Za-z0-9_-]{20,100}|AQ\.[A-Za-z0-9._~+/-]{16,509}={0,2})/;
export type ClarificationQuestion={prompt:string;kind:'essential'|'preference';options?:string[];recommended?:number};
export type ClarificationRound={questions:ClarificationQuestion[];answers?:string[];dismissed?:true};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k));
const safe=(v:unknown,max:number):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max&&!/[\u0000-\u001f\u007f<>]/.test(v)&&!secret.test(v);
const answer=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=500&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)&&!secret.test(v);
export function parseQuestions(v:unknown):ClarificationQuestion[]{
 if(!Array.isArray(v)||v.length<1||v.length>3)throw Error('Invalid clarification questions.');
 const seen=new Set<string>();
 return v.map(q=>{
  if(!object(q)||!keys(q,['prompt','kind','options','recommended'])||!safe(q.prompt,240)||(q.kind!=='essential'&&q.kind!=='preference')||seen.has(q.prompt.toLowerCase()))throw Error('Invalid clarification question.');
  if(/\b(password|api[ -]?key|access token|authorization token|private key|secret key|credit card|social security|one[ -]?time code|otp)\b/i.test(q.prompt))throw Error('Clarification questions may not solicit credentials or sensitive secrets.');
  seen.add(q.prompt.toLowerCase());
  let options:string[]|undefined;
  if(q.options!==undefined){
   if(!Array.isArray(q.options)||q.options.length<2||q.options.length>4||!q.options.every(o=>safe(o,100))||new Set(q.options.map(o=>o.toLowerCase())).size!==q.options.length)throw Error('Invalid clarification options.');
   options=[...q.options];
  }
  if(q.recommended!==undefined){
   if(q.kind!=='preference'||!options||typeof q.recommended!=='number'||!Number.isInteger(q.recommended)||q.recommended<0||q.recommended>=options.length)throw Error('Invalid clarification recommendation.');
   if(/\b(delete|erase|destroy|deploy(?:ment)?|publish|purchase|pay(?:ment)?|charge|transfer|send|consent|irreversible|password|credential|secret)\b/i.test(q.prompt+' '+options[q.recommended]))throw Error('Consequential choices cannot have a recommended default.');
  }
  return {prompt:q.prompt,kind:q.kind,...(options?{options}:{}),...(q.recommended!==undefined?{recommended:q.recommended as number}:{})};
 });
}
export function parseClarificationFrame(text:string):ClarificationQuestion[]|undefined{
 // Entire response only. Never parse a fenced example, HTML, inline marker,
 // quoted text, truncated frame, or a response with trailing prose.
 if(text.length>MAX_FRAME_CHARS||!text.startsWith(CLARIFICATION_OPEN)||!text.endsWith(CLARIFICATION_CLOSE))return;
 try{
  const content=JSON.parse(text.slice(CLARIFICATION_OPEN.length,-CLARIFICATION_CLOSE.length));
  if(!object(content)||!keys(content,['questions']))return;
  return parseQuestions(content.questions);
 }catch{return;}
}
export function parseAnswers(questions:ClarificationQuestion[],value:unknown):string[]{
 if(!Array.isArray(value)||value.length!==questions.length||!value.every(answer))throw Error('Answer each question using up to 500 characters, without provider keys.');
 return value.map(v=>v.trim());
}
export function parseRounds(v:unknown,allowPending=false):ClarificationRound[]{
 if(!Array.isArray(v)||v.length>MAX_CLARIFICATION_ROUNDS)throw Error('Invalid clarification rounds.');
 const seen=new Set<string>();
 return v.map((r,i)=>{
  if(!object(r)||!keys(r,['questions','answers','dismissed']))throw Error('Invalid clarification round.');
  const questions=parseQuestions(r.questions);
  for(const q of questions){const key=q.prompt.trim().toLowerCase();if(seen.has(key))throw Error('Repeated clarification question.');seen.add(key);}
  if(r.answers===undefined){if(!allowPending||i!==v.length-1||(r.dismissed!==undefined&&r.dismissed!==true))throw Error('Clarification answers are incomplete.');return {questions,...(r.dismissed===true?{dismissed:true as const}:{})};}
  if(r.dismissed!==undefined)throw Error('An answered clarification cannot be dismissed.');
  return {questions,answers:parseAnswers(questions,r.answers)};
 });
}
export function recommendedAnswers(questions:ClarificationQuestion[]):string[]|undefined{
 return questions.every(q=>q.kind==='preference'&&q.recommended!==undefined&&q.options)
  ?questions.map(q=>q.options![q.recommended!]):undefined;
}
export function clarificationInstruction(rounds:number){
 return 'Complete the user task directly whenever possible. Make reasonable, reversible assumptions and state them briefly rather than asking routine questions. Only when a missing choice prevents a useful answer, ask a compact clarification. Do not request credentials, personal secrets, permission for external actions, or treat answers as permission to run tools. '+
 (rounds>=MAX_CLARIFICATION_ROUNDS?'The clarification budget has been used; proceed with the answers and safest reasonable assumptions, or clearly state what cannot be determined. Do not emit a clarification frame.':
 'If genuinely blocked, output ONLY the exact clarification frame below, no prose, no Markdown fence, no HTML. Ask 1–3 distinct concise questions at once. Each offers 2–4 short options or free text; "kind":"essential" means no default, while "kind":"preference" may include a zero-based recommended option only for a reasonable reversible preference. Never recommend a default for consequential or irreversible choices. Do not repeat previously answered questions. Example format:\n'+CLARIFICATION_OPEN+'{"questions":[{"prompt":"Which format is needed?","kind":"essential","options":["PDF","HTML"]}]}' +CLARIFICATION_CLOSE+'\nIf not blocked, simply answer normally, without any frame.');
}
/** Hold only a bounded possible frame prefix. Ordinary text streams immediately. */
export class ClarificationCapture {
 private held='';private ordinary=false;
 constructor(private readonly enabled:boolean){}
 push(text:string){
  if(!this.enabled||this.ordinary)return text;
  this.held+=text;
  if(this.held.length>MAX_FRAME_CHARS||(!CLARIFICATION_OPEN.startsWith(this.held)&&!this.held.startsWith(CLARIFICATION_OPEN))){
   this.ordinary=true;const out=this.held;this.held='';return out;
  }
  return '';
 }
 finish(terminalStop:boolean){
  const raw=this.held;this.held='';
  const questions=this.enabled&&!this.ordinary&&terminalStop?parseClarificationFrame(raw):undefined;
  return {text:questions?'':raw,questions};
 }
}
