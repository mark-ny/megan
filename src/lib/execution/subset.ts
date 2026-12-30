/** A real, deliberately limited JavaScript interpreter. No user source ever reaches eval/Function. */
export const SUBSET_LIMITS={sourceBytes:24_000,tokens:4000,nesting:32,steps:4000,totalSteps:24_000,events:50,lifetimeMs:90_000,text:2000,output:8000} as const;
type Token={v:string;k:'id'|'number'|'string'|'symbol'|'end'};
export type Expr={t:'literal';v:string|number|boolean|null}|{t:'name';n:string}|{t:'unary';op:string;e:Expr}|{t:'binary';op:string;a:Expr;b:Expr}|{t:'member';obj:Expr;n:string}|{t:'call';fn:Expr;args:Expr[]}|{t:'callback';body:Stmt[]};
export type Stmt={t:'declare';n:string;e:Expr}|{t:'assign';target:Expr;op:string;e:Expr}|{t:'expr';e:Expr}|{t:'if';e:Expr;yes:Stmt[];no:Stmt[]}|{t:'while';e:Expr;body:Stmt[]};
export function compileSubset(source:string):Stmt[]{
 if(typeof source!=='string'||!source.trim()||new TextEncoder().encode(source).byteLength>SUBSET_LIMITS.sourceBytes)throw Error('JavaScript subset supports 1–24,000 UTF-8 bytes.');
 const tokens:Token[]=[];let i=0;
 const fail=(v:string)=>{throw Error('Unsupported JavaScript subset syntax: '+v.slice(0,80));};
 while(i<source.length){
  const c=source[i];if(/\s/.test(c)){i++;continue;}
  if(source.startsWith('//',i)){const j=source.indexOf('\n',i+2);i=j<0?source.length:j+1;continue;}
  if(source.startsWith('/*',i)){const j=source.indexOf('*/',i+2);if(j<0)fail('unclosed comment');i=j+2;continue;}
  if(c==='"'||c==="'"){
   const q=c;let value='',closed=false;i++;while(i<source.length){const ch=source[i++];if(ch===q){closed=true;break;}if(ch==='\n'||ch==='\r')fail('newline in string');if(ch==='\\'){const x=source[i++];const escapes:Record<string,string>={n:'\n',r:'\r',t:'\t','\\':'\\',"'":"'",'"':'"'};if(!Object.hasOwn(escapes,x))fail('string escape');value+=escapes[x];}else value+=ch;if(value.length>SUBSET_LIMITS.text)fail('string exceeds limit');}if(!closed)fail('unclosed string');tokens.push({v:value,k:'string'});
  }else{
   const tail=source.slice(i);const num=/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(tail),ident=/^[A-Za-z_$][\w$]*/.exec(tail),symbol=/^(?:===|!==|\+\+|--|\+=|-=|\*=|\/=|<=|>=|==|!=|&&|\|\||=>|[=+\-*/%<>!().,;{}])/.exec(tail);
   const hit=num||ident||symbol;if(!hit)fail(tail);const v=hit![0];i+=v.length;tokens.push({v,k:num?'number':ident?'id':'symbol'});
  }
  if(tokens.length>SUBSET_LIMITS.tokens)fail('token limit exceeded');
 }
 tokens.push({v:'<end>',k:'end'});let cursor=0,depth=0;
 const peek=()=>tokens[cursor];const take=()=>tokens[cursor++];const accept=(v:string)=>{if(peek().k==='symbol'||peek().k==='id'){if(peek().v===v){cursor++;return true;}}return false;};const need=(v:string)=>{if(!accept(v))fail('expected '+v+', got '+peek().v);};
 const safeName=(v:string)=>/^[A-Za-z_$][\w$]{0,60}$/.test(v)&&!['__proto__','constructor','prototype','document','console','String','Number','Boolean','Math','window','globalThis','parent','top','self','location','fetch','XMLHttpRequest','localStorage','sessionStorage','eval','Function','Worker','WebSocket','navigator','import','export','this','new','class','function','return','await','async','delete','throw','try','catch','switch','for','do','break','continue','var','let','const','if','else','while','true','false','null','undefined'].includes(v);
 const name=()=>{const token=take();if(token.k!=='id'||!safeName(token.v))fail('invalid variable name '+token.v);return token.v;};
 const endStatement=()=>{if(accept(';'))return;if(peek().v!=='}'&&peek().k!=='end')fail('missing semicolon');};
 const inside=<T>(fn:()=>T):T=>{if(++depth>SUBSET_LIMITS.nesting)fail('nesting limit');try{return fn();}finally{depth--;}};
 const precedence:Record<string,number>={'||':1,'&&':2,'===':3,'!==':3,'==':3,'!=':3,'<':4,'>':4,'<=':4,'>=':4,'+':5,'-':5,'*':6,'/':6,'%':6};
 function atom():Expr{return inside(()=>{
  const token=take();let e:Expr;
  if(token.k==='number'){const v=Number(token.v);if(!Number.isFinite(v))fail('invalid number');e={t:'literal',v};}
  else if(token.k==='string')e={t:'literal',v:token.v};
  else if(token.k==='id'&&['true','false','null'].includes(token.v))e={t:'literal',v:token.v==='null'?null:token.v==='true'};
  else if(token.k==='id')e={t:'name',n:token.v};
  else if(token.k==='symbol'&&['!','-','+'].includes(token.v))return {t:'unary',op:token.v,e:atom()};
  else if(token.k==='symbol'&&token.v==='('){if(accept(')')){need('=>');e={t:'callback',body:block()};}else{e=expression();need(')');}}
  else{fail(token.v);throw Error();}
  while(true){if(accept('.')){const p=take();if(p.k!=='id'||p.v.length>60)fail('member');e={t:'member',obj:e,n:p.v};}
   else if(accept('(')){const args:Expr[]=[];if(!accept(')')){do{args.push(expression());if(args.length>12)fail('too many arguments');}while(accept(','));need(')');}e={t:'call',fn:e,args};}
   else break;
  }
  return e;
 });}
 function expression(min=1):Expr{return inside(()=>{let e=atom();while(peek().k==='symbol'&&(precedence[peek().v]??0)>=min){const op=take().v;const b=expression(precedence[op]+1);e={t:'binary',op,a:e,b};}return e;});}
 function block():Stmt[]{return inside(()=>{need('{');const out:Stmt[]=[];while(!accept('}')){if(peek().k==='end')fail('unclosed block');out.push(statement());}return out;});}
 function statement():Stmt{return inside(()=>{
  if(['let','const','var'].includes(peek().v)&&peek().k==='id'){take();const n=name();need('=');const e=expression();endStatement();return {t:'declare',n,e};}
  if(accept('if')){need('(');const e=expression();need(')');const yes=block();const no=accept('else')?block():[];return {t:'if',e,yes,no};}
  if(accept('while')){need('(');const e=expression();need(')');return {t:'while',e,body:block()};}
  const e=expression();if(['=','+=','-=','*=','/=','++','--'].includes(peek().v)&&peek().k==='symbol'){const op=take().v;const value:Expr=op==='++'||op==='--'?{t:'literal',v:1}:expression();endStatement();return {t:'assign',target:e,op:op==='++'?'+=':op==='--'?'-=':op,e:value};}
  endStatement();return {t:'expr',e};
 });}
 const result:Stmt[]=[];while(peek().k!=='end'){if(accept(';'))continue;result.push(statement());}return result;
}
/** Trusted interpreter source; the untrusted program is serialized data, never JavaScript source. */
export const TRUSTED_SUBSET_RUNTIME=String.raw`function runSubset(program,limits,doc){
 const variables=new Map(),elements=new Map(),listeners=[];let active=true,steps=0,total=0,eventCount=0,outputChars=0,depth=0;const started=Date.now();
 const status=doc.getElementById('__megan_run_status'),log=doc.getElementById('__megan_run_output');
 const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
 function fail(reason){throw Error(reason);}
 function stop(reason){if(!active)return;active=false;for(const [el,event,fn] of listeners)el.removeEventListener(event,fn);if(status)status.textContent=reason;}
 function tick(){if(!active||Date.now()-started>limits.lifetimeMs)fail('Run expired.');if(++steps>limits.steps||++total>limits.totalSteps)fail('Operation budget reached.');}
 function bounded(v){if(typeof v==='string'&&v.length>limits.text)fail('String limit reached.');if(typeof v==='number'&&!Number.isFinite(v))fail('Non-finite number.');return v;}
 function primitive(v){if(v!==null&&typeof v==='object')fail('Element and callback values cannot be converted.');return v;}
 function ref(id){if(typeof id!=='string'||!/^[A-Za-z][\w:-]{0,100}$/.test(id)||id.startsWith('__megan_'))fail('Only simple artifact element IDs are supported.');const el=doc.getElementById(id);if(!el||!doc.getElementById('__megan_artifact')?.contains(el))fail('Element not found: '+id);if(!elements.has(id))elements.set(id,{id,el});return elements.get(id);}
 function isRef(v){return v!==null&&typeof v==='object'&&elements.get(v.id)===v;}
 function read(v,n){if(!isRef(v))fail('Property access is limited to artifact elements.');if(n==='textContent')return bounded(v.el.textContent||'');if(n==='value'&&['INPUT','SELECT','TEXTAREA'].includes(v.el.tagName))return bounded(v.el.value);if(n==='checked'&&v.el.tagName==='INPUT')return v.el.checked;if(n==='disabled'&&['INPUT','SELECT','TEXTAREA','BUTTON'].includes(v.el.tagName))return v.el.disabled;fail('Unsupported element property: '+n);}
 function write(v,n,value){if(!isRef(v))fail('Can only update an artifact element.');const x=primitive(value);if(n==='textContent'){v.el.textContent=bounded(String(x??''));return;}if(n==='value'&&['INPUT','SELECT','TEXTAREA'].includes(v.el.tagName)){v.el.value=bounded(String(x??''));return;}if(n==='checked'&&v.el.tagName==='INPUT'){v.el.checked=Boolean(x);return;}if(n==='disabled'&&['INPUT','SELECT','TEXTAREA','BUTTON'].includes(v.el.tagName)){v.el.disabled=Boolean(x);return;}fail('Unsupported element property: '+n);}
 function binary(op,a,b){a=primitive(a);b=primitive(b);switch(op){case '+':return bounded(a+b);case '-':return bounded(a-b);case '*':return bounded(a*b);case '/':return bounded(a/b);case '%':return bounded(a%b);case '===':case '==':return a===b;case '!==':case '!=':return a!==b;case '<':return a<b;case '>':return a>b;case '<=':return a<=b;case '>=':return a>=b;default:fail('Unsupported operator.');}}
 function logValues(args){let text=args.map(x=>String(primitive(x))).join(' ');if(text.length>limits.text)fail('Output line too long.');outputChars+=text.length+1;if(outputChars>limits.output)fail('Output budget reached.');if(log)log.textContent+=text+'\n';}
 function getName(n){if(!variables.has(n))fail('Unknown or unavailable variable: '+n);return variables.get(n);}
 function call(fn,args){
   if(fn.t==='name'&&['String','Number','Boolean'].includes(fn.n)){if(args.length!==1)fail('Conversion requires one argument.');const x=primitive(evaluate(args[0]));return bounded(fn.n==='String'?String(x):fn.n==='Number'?Number(x):Boolean(x));}
   if(fn.t!=='member')fail('Only supported DOM, Math and console calls are available.');
   if(fn.obj.t==='name'&&fn.obj.n==='document'){
    if(args.length!==1||!['getElementById','querySelector'].includes(fn.n))fail('Only document.getElementById and querySelector with #id are supported.');let id=primitive(evaluate(args[0]));if(fn.n==='querySelector'){if(typeof id!=='string'||id[0]!=='#')fail('Only #id selectors are supported.');id=id.slice(1);}return ref(id);
   }
   if(fn.obj.t==='name'&&fn.obj.n==='console'&&['log','warn','error'].includes(fn.n)){logValues(args.map(evaluate));return null;}
   if(fn.obj.t==='name'&&fn.obj.n==='Math'&&['abs','round','floor','ceil','min','max','pow','sqrt'].includes(fn.n)){const vals=args.map(x=>Number(primitive(evaluate(x))));if(!vals.length||vals.length>12)fail('Math argument limit.');return bounded(Math[fn.n](...vals));}
   if(fn.n==='addEventListener'){
    const target=evaluate(fn.obj);if(!isRef(target)||args.length!==2||args[1].t!=='callback'||eventCount!==0||listeners.length>=24)fail('Unsupported or excessive event registration.');const event=primitive(evaluate(args[0]));if(!['click','input','change'].includes(event))fail('Only click, input and change events are supported.');
    const body=args[1].body;const handler=()=>{if(!active)return;if(++eventCount>limits.events){stop('Stopped: event budget reached.');return;}steps=0;try{execute(body);}catch(e){stop('Stopped: '+String(e.message||e).slice(0,250));}};target.el.addEventListener(event,handler);listeners.push([target.el,event,handler]);return null;
   }
   fail('Unsupported method: '+fn.n);
 }
 function evaluate(e){tick();if(++depth>limits.nesting)fail('Expression nesting limit.');try{switch(e.t){case 'literal':return bounded(e.v);case 'name':return getName(e.n);case 'unary':{const v=primitive(evaluate(e.e));return bounded(e.op==='!'?!v:e.op==='-'?-v:+v);}case 'binary':{const a=evaluate(e.a);if(e.op==='&&')return primitive(a)?evaluate(e.b):a;if(e.op==='||')return primitive(a)?a:evaluate(e.b);return binary(e.op,a,evaluate(e.b));}case 'member':return read(evaluate(e.obj),e.n);case 'call':return call(e.fn,e.args);default:fail('Unsupported expression.');}}finally{depth--;}}
 function assign(target,op,value){if(target.t==='name'){const previous=getName(target.n);variables.set(target.n,op==='='?value:binary(op[0],previous,value));return;}if(target.t==='member'){const el=evaluate(target.obj);write(el,target.n,op==='='?value:binary(op[0],read(el,target.n),value));return;}fail('Assignment requires a variable or supported element property.');}
 function execute(body){if(++depth>limits.nesting)fail('Statement nesting limit.');try{for(const s of body){tick();switch(s.t){case 'declare':if(variables.has(s.n)||variables.size>=60)fail('Duplicate variable or variable limit.');variables.set(s.n,evaluate(s.e));break;case 'assign':assign(s.target,s.op,evaluate(s.e));break;case 'expr':evaluate(s.e);break;case 'if':execute(primitive(evaluate(s.e))?s.yes:s.no);break;case 'while':while(primitive(evaluate(s.e))){tick();execute(s.body);}break;default:fail('Unsupported statement.');}}}finally{depth--;}}
 try{execute(program);if(status)status.textContent=listeners.length?'Running · limited interactive JavaScript':'Completed · limited JavaScript';if(!listeners.length)active=false;else setTimeout(()=>stop('Stopped: 90-second lifetime reached.'),limits.lifetimeMs);}catch(e){stop('Stopped: '+String(e.message||e).slice(0,250));}
}`;
