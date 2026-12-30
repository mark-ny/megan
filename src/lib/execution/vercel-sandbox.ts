import type {Sandbox} from '@vercel/sandbox';
import {SANDBOX_LIMITS,type SandboxPlan} from './sandbox';
import type {ManagedResult} from './managed-sandbox-http';
import {ChatError} from '../intelligence/protocol';
export const MANAGED_POLICY={resources:{vcpus:1},timeout:SANDBOX_LIMITS.lifetimeMs,networkPolicy:'deny-all' as const,persistent:false,ports:[] as number[],env:{}};
/** Fixed wrapper bounds child output inside VM before host log collection. No shell interpolation. */
const WRAPPER=`import os,sys,subprocess,selectors,signal,shutil
cmd={'javascript':['node','/vercel/sandbox/main.mjs'],'python':['python3','-I','/vercel/sandbox/main.py']}[sys.argv[1]]
executable=shutil.which(cmd[0])
if not executable: raise RuntimeError('Runtime unavailable in sandbox image')
cmd[0]=executable
child=subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True,env={'PATH':os.path.dirname(executable)+':/usr/local/bin:/usr/bin:/bin','HOME':'/tmp','LANG':'C.UTF-8'})
sel=selectors.DefaultSelector()
sel.register(child.stdout,selectors.EVENT_READ,sys.stdout.buffer)
sel.register(child.stderr,selectors.EVENT_READ,sys.stderr.buffer)
remaining=16000
try:
 while sel.get_map():
  for k,_ in sel.select(timeout=.25):
   data=os.read(k.fileobj.fileno(),min(4096,remaining+1))
   if not data: sel.unregister(k.fileobj);continue
   k.data.write(data[:remaining]);k.data.flush();remaining-=min(remaining,len(data))
   if not remaining:
    os.killpg(child.pid,signal.SIGKILL);sys.exit(125)
 sys.exit(child.wait())
finally:
 if child.poll() is None:
  try: os.killpg(child.pid,signal.SIGKILL)
  except ProcessLookupError: pass
`;
/** Production adapter; credentials used by the SDK caller only, never passed into VM. */
type Box=Awaited<ReturnType<typeof Sandbox.create>>;
type Create=typeof Sandbox.create;
export async function runVercelSandbox(plan:SandboxPlan,signal:AbortSignal,create?:Create):Promise<ManagedResult>{
 const abort=new AbortController();const requestSignal=AbortSignal.any([signal,abort.signal]);let box:Box|undefined;
 let stdout='',stderr='',bytes=0,truncated=false;const decoder=new TextDecoder();
 try{
  const factory=create??(await import('@vercel/sandbox')).Sandbox.create;
  box=await factory({...MANAGED_POLICY,image:'vercel/sandbox/universal',signal:requestSignal});
  const session=box.currentSession();if(box.persistent||box.routes.length||box.networkPolicy!=='deny-all'||session.networkPolicy!=='deny-all'||!Number.isFinite(session.timeout)||session.timeout<1||session.timeout>SANDBOX_LIMITS.lifetimeMs||Object.keys(box.mounts??{}).length||Object.keys(box.credentials??{}).length)throw Error('Provider did not confirm the required isolation policy.');
  await box.writeFiles([{path:'/vercel/sandbox/'+plan.filename,content:Buffer.from(plan.source,'utf8')},{path:'/vercel/sandbox/megan-runner.py',content:Buffer.from(WRAPPER,'utf8')}],{signal:requestSignal});
  const command=await box.runCommand({cmd:'python3',args:['-I','/vercel/sandbox/megan-runner.py',plan.runtime],cwd:'/vercel/sandbox',env:{},sudo:false,detached:true,timeoutMs:SANDBOX_LIMITS.commandMs,signal:requestSignal});
  for await(const line of command.logs({signal:requestSignal})){
   const chunk=new TextEncoder().encode(line.data);const remaining=SANDBOX_LIMITS.outputBytes-bytes;
   if(chunk.length>remaining){let end=remaining;while(end>0&&(chunk[end]&0xc0)===0x80)end--;const text=decoder.decode(chunk.subarray(0,end));if(line.stream==='stdout')stdout+=text;else stderr+=text;truncated=true;abort.abort();break;}
   if(line.stream==='stdout')stdout+=line.data;else stderr+=line.data;bytes+=chunk.length;
  }
  if(truncated)return {stdout,stderr,exitCode:null,truncated};const completed=await command.wait({signal:requestSignal});return {stdout,stderr,exitCode:completed.exitCode,truncated:completed.exitCode===125};
 }catch(e){if(truncated)return{stdout,stderr,exitCode:null,truncated:true};if((e as {status?:number;statusCode?:number})?.status===402||(e as {statusCode?:number})?.statusCode===402||(e as {response?:{status?:number}})?.response?.status===402)throw new ChatError(429,'Vercel free sandbox quota exhausted. No paid fallback attempted.');throw e;}
 finally{if(box){try{await box.stop({signal:AbortSignal.timeout(5000)});}catch{/* Independent provider TTL is the hard stop. */}}}
}
