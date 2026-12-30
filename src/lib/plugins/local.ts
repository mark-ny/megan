// Bounded data-only arithmetic parser: no eval, functions, variables or code execution.
export function calculate(input:string):string {
 if(input.length>512)throw Error('Use an expression of up to 512 characters.');
 input=input.replaceAll('−','-').replaceAll('×','*').replaceAll('÷','/');
 let tokens:string[]=[];let i=0;
 while(i<input.length){if(/\s/.test(input[i])){i++;continue}const m=input.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|^[()+\-*/%]/);if(!m)throw Error('Only numbers, parentheses and + − × ÷ remainder (%) are supported.');tokens.push(m[0]);i+=m[0].length;if(tokens.length>256)throw Error('Expression is too complex.')}
 let p=0;const check=(n:number)=>{if(!Number.isFinite(n))throw Error('Result is undefined or outside the numeric range.');return n};
 function atom(depth:number):number{if(depth>32)throw Error('Expression is nested too deeply.');const t=tokens[p++];if(t==='+'||t==='-')return check((t==='-'?-1:1)*atom(depth+1));if(t==='('){const v=expr(depth+1);if(tokens[p++]!==')')throw Error('Expected a closing parenthesis.');return v}if(t===undefined||!/^\d|^\.\d/.test(t))throw Error('Expected a number.');return check(Number(t))}
 function term(depth:number):number{let n=atom(depth);while(['*','/','%'].includes(tokens[p])){const op=tokens[p++],next=atom(depth);n=check(op==='*'?n*next:op==='/'?n/next:n%next)}return n}
 function expr(depth:number):number{let n=term(depth);while(tokens[p]==='+'||tokens[p]==='-'){const op=tokens[p++],next=term(depth);n=check(op==='+'?n+next:n-next)}return n}
 const value=expr(0);if(p!==tokens.length)throw Error('Unexpected input.');return String(value);
}
export function formatJson(input:string,compact=false):string{
 if(input.length>12000)throw Error('JSON input is limited to 12,000 characters.');
 try{JSON.parse(input)}catch{throw Error('Invalid JSON. Check brackets, commas and quoted keys.')}
 // Preserve original numeric lexemes, duplicate keys, string escapes and key order.
 let out='',depth=0,inString=false,escaped=false;
 const line=()=>compact?'':'\n'+'  '.repeat(depth);
 for(let i=0;i<input.length;i++){const ch=input[i];
  if(inString){out+=ch;if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')inString=false;continue}
  if(/\s/.test(ch))continue;
  if(ch==='"'){out+=ch;inString=true}
  else if(ch==='{'||ch==='['){out+=ch;depth++;if(depth>64)throw Error('JSON nesting is limited to 64 levels.');const next=input.slice(i+1).trimStart()[0];if(next!==(ch==='{'?'}':']'))out+=line()}
  else if(ch==='}'||ch===']'){depth--;if(!['{','['].includes(out.trimEnd().slice(-1)))out+=line();out+=ch}
  else if(ch===',')out+=ch+line();
  else if(ch===':')out+=compact?':':': ';
  else out+=ch;
  if(out.length>24000)throw Error('Formatted output exceeds 24,000 characters.');
 }
 return out;
}
