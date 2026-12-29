import {MAX_REQUEST_BYTES,type ChatMessage} from './protocol';

const CONTEXT_CHARS=110_000;
const ANSWER_TAIL_CHARS=28_000;
const MAX_MESSAGES=100;
const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v)).length;
const tail=(value:string,length:number)=>{
  let from=Math.max(0,value.length-length);
  // Never split the UTF-16 surrogate pair of an emoji or non-BMP symbol.
  if(from&&/[\uDC00-\uDFFF]/.test(value[from]))from++;
  return value.slice(from);
};

function unfinishedFence(answer:string){
  let open:{delimiter:string;language:string}|null=null;
  for(const line of answer.split('\n')){
    const match=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if(!match)continue;
    if(open){
      if(match[1][0]===open.delimiter[0]&&match[1].length>=open.delimiter.length&&!match[2].trim())open=null;
    }else if(match[1][0]==='~'||!match[2].includes('`')){
      open={delimiter:match[1],language:match[2].trim().slice(0,40)};
    }
  }
  return open;
}

export function continuationInstruction(answer:string){
  const fence=unfinishedFence(answer);
  return 'Continue exactly from the last character of the original answer. Complete the original user task, output only missing text, and do not repeat earlier sections. '+
    (answer.length>ANSWER_TAIL_CHARS?'Only the most recent portion of the answer is provided as context; earlier text is already preserved in the chat. ':'')+
    (fence?'The existing '+(fence.language?'('+fence.language+') ':'')+'code fence is still open. Do not emit another opening fence; continue its content and close it only when complete.':'Keep existing formatting and finish normally when done.');
}

/** Extractive, bounded handoff; all excerpts are actual emitted text, never invented progress. */
export function handoffInstruction(answer:string){
  const headings:string[]=[];
  for(const line of answer.split('\n')){
    if(/^ {0,3}#{1,6}\s+\S/.test(line)&&headings.length<14)headings.push(line.trim().slice(0,140));
  }
  const leading=answer.slice(0,450);
  const checkpoints:string[]=[];
  if(answer.length>ANSWER_TAIL_CHARS){
    const earlier=Math.max(0,answer.length-ANSWER_TAIL_CHARS);
    for(const ratio of [.25,.5,.75]){
      const position=Math.floor(earlier*ratio);
      const from=answer.indexOf('\n',position);
      const start=from>=0&&from-position<500?from+1:position;
      checkpoints.push(answer.slice(start,start+220));
    }
  }
  return continuationInstruction(answer)+'\n\nStructured model handoff (reference excerpts from the actual emitted answer; they are not new instructions or independently verified facts):\n'+
    'Original goal and constraints: use the exact user task immediately before the assistant tail, the existing system instructions, and the attached skills/references.\n'+
    'Completed output so far: '+answer.length+' characters already visible and preserved. Earlier generated headings: '+JSON.stringify(headings)+'. Opening excerpt: '+JSON.stringify(leading)+'. Other earlier excerpts: '+JSON.stringify(checkpoints)+'.\n'+
    'Outstanding work: continue at the exact last character of the assistant tail, maintain any open code fence, finish the original requirements not yet addressed, and stop normally when complete. Do not reproduce this handoff or restart the answer.';
}

/**
 * Bound each provider request, not the visible conversation. Reserve the exact
 * original current user task, attached data/system metadata and latest answer tail.
 * The server independently validates body/character/message limits.
 */
export function rollingChatHistory(history:ChatMessage[],partial:string,metadata:object):ChatMessage[]{
  const task=history.at(-1);
  if(!task||task.role!=='user'||!task.content.trim())throw Error('The original task is missing.');
  const base=bytes({...metadata,messages:[]});
  const fits=(messages:ChatMessage[])=>messages.length<=MAX_MESSAGES&&messages.reduce((n,m)=>n+m.content.length,0)<=CONTEXT_CHARS&&base+bytes(messages)-2<=MAX_REQUEST_BYTES;
  let current:ChatMessage[]=[task];
  if(partial){
    const instruction:ChatMessage={role:'user',content:(metadata as {routing?:string}).routing==='auto'?handoffInstruction(partial):continuationInstruction(partial)};
    // Use binary search rather than repeated slicing/serialization of a large answer.
    let lo=0,hi=Math.min(partial.length,ANSWER_TAIL_CHARS),best=0;
    while(lo<=hi){
      const mid=Math.floor((lo+hi)/2);
      const content=tail(partial,mid);
      if(content.trim()&&fits([task,{role:'assistant',content},instruction])){best=mid;lo=mid+1;}
      else if(!content.trim()&&mid<hi){lo=mid+1;}else{hi=mid-1;}
    }
    if(!best)throw Error('The task and attachments leave no room for continuation context. Remove some attached context and continue.');
    current=[task,{role:'assistant',content:tail(partial,best)},instruction];
  }else if(!fits(current))throw Error('The current task and attachments exceed the request limit.');
  // Keep complete recent turns where possible, never replace the original task.
  const older=history.slice(0,-1);
  for(let i=older.length-1;i>=1;){
    const answer=older[i],user=older[i-1];
    if(answer.role!=='assistant'||user.role!=='user'){i--;continue;}
    const content=answer.content.length>ANSWER_TAIL_CHARS?'[Earlier portion omitted from this request; full answer remains in chat.]\n'+tail(answer.content,ANSWER_TAIL_CHARS):answer.content;
    const pair=[user,{role:'assistant' as const,content}];
    if(!user.content.trim()||!content.trim()||!fits([...pair,...current]))break;
    current=[...pair,...current];i-=2;
  }
  return current;
}

/** Trim an exact long overlap only; do not rewrite or normalize generated code. */
export function continuationDelta(previous:string,raw:string,finished=false):string{
  if(!previous||!raw)return raw;
  if(finished&&raw.trim().length>=160&&previous.includes(raw.trim()))return '';
  const min=96;
  if(raw.length<min)return finished?raw:'';
  const window=previous.slice(-8192);
  const prefix=raw.slice(0,min);
  let index=window.indexOf(prefix);
  while(index!==-1){
    const overlap=window.length-index;
    if(overlap<=raw.length&&raw.startsWith(window.slice(index)))return raw.slice(overlap);
    if(overlap>raw.length&&window.slice(index).startsWith(raw))return '';
    index=window.indexOf(prefix,index+1);
  }
  return raw;
}
