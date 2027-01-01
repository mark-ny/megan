import {selectCreativeKnowledge,type CreativeMode} from '../creative-knowledge/guidance';
export const ROLES = ['research', 'coding', 'marketing', 'creative', 'review'] as const;
export type Role = typeof ROLES[number];
export type TaskStatus = 'pending' | 'running' | 'awaiting-approval' | 'succeeded' | 'failed' | 'blocked' | 'cancelled' | 'rejected';
export type JobStatus = 'ready' | 'running' | 'awaiting-approval' | 'completed' | 'failed' | 'cancelled';
export type RunMode = 'local' | 'model';
export const LIMITS = { maxSteps: 8, maxConcurrency: 2, maxGoal: 1200, maxContext: 4000, maxResult: 5000, maxDurationMs: 120000 } as const;
export interface Evidence {
  kind: 'user-input' | 'dependency-output' | 'local-draft' | 'model-draft' | 'approval';
  label: string;
}
export interface Artifact {
  title: string;
  text: string;
  evidence: Evidence[];
  kind: 'planning-artifact' | 'model-draft' | 'approval-record';
}
export interface AgentTask {
  id: string;
  role: Role;
  title: string;
  dependsOn: string[];
  requiresApproval: boolean;
  approval: 'none' | 'approved' | 'rejected';
  status: TaskStatus;
  artifact?: Artifact;
  error?: string;
}
export interface Job {
  version: 1;
  id: string;
  goal: string;
  context: string;
  mode: RunMode;
  tasks: AgentTask[];
  status: JobStatus;
  budget: { steps: number; concurrency: number; durationMs: number };
  usedSteps: number;
  startedAt: number | null;
  schedule: { enabled: false; kind: 'manual-only'; durableRunner: 'not-configured' };
}
export interface PlanRequest {
  goal: string; context?: string; mode?: RunMode; includeApproval?: boolean; roles?: Role[];
}
export type Executor = (task: AgentTask, job: Job, signal: AbortSignal) => Promise<Artifact>;

const patterns: Record<Exclude<Role, 'review'>, RegExp> = {
  research: /\b(research|find|compare|study|audit|investigate|prospect|market|evidence|learn|sources?)\b/i,
  coding: /\b(code|build|website|software|app|application|repo|api|bug|deploy|engineer|develop|design system)\b/i,
  marketing: /\b(marketing|campaign|brand|audience|outreach|sales|customer|lead|client|promot|business)\b/i,
  creative: /\b(creative|video|reel|animation|motion|image|visual|design|script|caption|story|illustrat)\b/i,
};
const titles: Record<Role, string> = {
  research: 'Map questions and evidence', coding: 'Design the implementation',
  marketing: 'Plan audience and offer', creative: 'Develop a creative brief', review: 'Review and synthesize',
};
const trim = (x: unknown, length: number) => typeof x === 'string' ? x.trim().slice(0, length) : '';
const terminal = (s: TaskStatus) => ['succeeded','failed','blocked','cancelled','rejected'].includes(s);

export function selectRoles(goal: string): Role[] {
  const selected = (Object.keys(patterns) as Exclude<Role,'review'>[]).filter(role => patterns[role].test(goal));
  if (!selected.length) return ['research'];
  return selected;
}
export function makePlan(req: PlanRequest, id = crypto.randomUUID()): Job {
  const goal = trim(req.goal, LIMITS.maxGoal), context = trim(req.context, LIMITS.maxContext);
  if (!goal) throw new Error('Enter a task goal.');
  const explicit = req.roles?.filter((r): r is Exclude<Role,'review'> => ROLES.includes(r) && r !== 'review');
  const roles = [...new Set(explicit?.length ? explicit : selectRoles(goal))].slice(0, 4);
  const task = (id: string, role: Role, title: string, dependsOn: string[] = [], requiresApproval = false): AgentTask =>
    ({ id, role, title, dependsOn, requiresApproval, approval: 'none', status: 'pending' });
  const tasks: AgentTask[] = roles.map(role => task(role, role, titles[role], role !== 'research' && roles.includes('research') ? ['research'] : []));
  tasks.push(task('review','review',titles.review,roles));
  // This is a review of a prospective action, not the action itself. No
  // runtime in this module has the ability to send, publish, deploy or spend.
  const hasExternalIntent = /\b(send|publish|deploy|submit|purchase|buy|contact|schedule|post)\b/i.test(goal);
  if (req.includeApproval || hasExternalIntent) tasks.push(task('approval','review','Review proposed external action',['review'],true));
  const job: Job = { version: 1, id, goal, context, mode: req.mode === 'model' ? 'model' : 'local', tasks,
    status:'ready', budget:{ steps:LIMITS.maxSteps, concurrency:LIMITS.maxConcurrency, durationMs:LIMITS.maxDurationMs },
    usedSteps:0, startedAt:null, schedule:{ enabled:false, kind:'manual-only', durableRunner:'not-configured' } };
  assertPlan(job);
  return job;
}
export function assertPlan(job: Job): void {
  if (!job.tasks.length || job.tasks.length > LIMITS.maxSteps ||
      !Number.isInteger(job.budget.steps) || job.budget.steps < 1 || job.budget.steps > LIMITS.maxSteps ||
      !Number.isInteger(job.budget.concurrency) || job.budget.concurrency < 1 || job.budget.concurrency > LIMITS.maxConcurrency ||
      !Number.isInteger(job.budget.durationMs) || job.budget.durationMs < 1 || job.budget.durationMs > LIMITS.maxDurationMs)
    throw new Error('Invalid job budget.');
  const ids = new Set(job.tasks.map(t => t.id));
  if (ids.size !== job.tasks.length) throw new Error('Duplicate task ID.');
  for (const t of job.tasks) if (!ROLES.includes(t.role) || t.dependsOn.some(id => !ids.has(id) || id === t.id))
    throw new Error('Invalid task dependency.');
  const visiting = new Set<string>(), visited = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error('Cyclic task dependency.');
    if (visited.has(id)) return;
    visiting.add(id);
    job.tasks.find(t => t.id === id)!.dependsOn.forEach(visit);
    visiting.delete(id); visited.add(id);
  };
  job.tasks.forEach(t => visit(t.id));
}
const copy = (job: Job): Job => ({...job, tasks:job.tasks.map(t=>({...t, dependsOn:[...t.dependsOn]}))});
const find = (job: Job, id: string) => job.tasks.find(t => t.id === id);
function settle(job: Job): Job {
  if (job.status === 'cancelled') return job;
  // Propagate failure / rejection through the DAG until no more blocked nodes.
  for (let n=0;n<job.tasks.length;n++) for (const task of job.tasks) {
    if (!['pending','awaiting-approval'].includes(task.status)) continue;
    if (task.dependsOn.some(id => ['failed','blocked','rejected','cancelled'].includes(find(job,id)!.status))) {
      task.status='blocked'; task.error='A required dependency did not succeed.';
    }
  }
  if (job.tasks.every(t=>terminal(t.status))) job.status = job.tasks.every(t=>t.status==='succeeded') ? 'completed' : 'failed';
  else if (job.tasks.some(t=>t.status==='running')) job.status='running';
  else if (job.tasks.some(t=>t.status==='awaiting-approval')) job.status='awaiting-approval';
  else job.status='running';
  return job;
}
export function start(job: Job, now = Date.now()): Job {
  assertPlan(job);
  if (job.status !== 'ready') return job;
  return {...copy(job), status:'running', startedAt:now};
}
/** Dispatch at most maxConcurrency and reserve budget before execution. */
export function dispatch(job: Job, now = Date.now()): {job:Job; tasks:AgentTask[]} {
  if (!['running','awaiting-approval'].includes(job.status)) return {job,tasks:[]};
  const next=copy(job);
  if (next.startedAt !== null && now-next.startedAt >= next.budget.durationMs) {
    next.tasks.forEach(t=>{if (!terminal(t.status)){t.status='failed';t.error='Run time budget exhausted.'}});
    return {job:settle(next),tasks:[]};
  }
  settle(next);
  const slots=next.budget.concurrency-next.tasks.filter(t=>t.status==='running').length;
  const ready:AgentTask[]=[];
  for (const t of next.tasks) {
    if (t.status !== 'pending' || !t.dependsOn.every(id=>find(next,id)?.status==='succeeded')) continue;
    if (t.requiresApproval && t.approval!=='approved') {t.status='awaiting-approval';continue;}
    if (ready.length>=slots) continue;
    if (next.usedSteps>=next.budget.steps) {t.status='failed';t.error='Run step budget exhausted.';continue;}
    t.status='running'; next.usedSteps++; ready.push({...t});
  }
  return {job:settle(next),tasks:ready};
}
export function resolve(job: Job, id: string, artifact: Artifact | Error): Job {
  if (job.status==='cancelled') return job;
  const next=copy(job), task=find(next,id);
  // Late/stale results cannot change a terminal task.
  if (!task || task.status!=='running') return job;
  if (artifact instanceof Error) {task.status='failed';task.error=trim(artifact.message,500)||'Task failed.';}
  else if (task.requiresApproval && artifact.kind!=='approval-record') {task.status='failed';task.error='Approval nodes may record authorization only.';}
  else {
    task.status='succeeded';
    task.artifact={title:trim(artifact.title,120),text:trim(artifact.text,LIMITS.maxResult),kind:artifact.kind,
      evidence:artifact.evidence.slice(0,12).map(e=>({kind:e.kind,label:trim(e.label,160)}))};
  }
  return settle(next);
}
export function decideApproval(job:Job, taskId:string, approve:boolean):Job {
  if (job.status==='cancelled') return job;
  const next=copy(job), t=find(next,taskId);
  if (!t || !t.requiresApproval || t.status!=='awaiting-approval') return job;
  t.approval=approve?'approved':'rejected'; t.status=approve?'pending':'rejected';
  if (!approve) t.error='User declined the proposed external action. Nothing was sent or executed.';
  return settle(next);
}
export function cancel(job: Job): Job {
  if (['completed','failed','cancelled'].includes(job.status)) return job;
  const next=copy(job); next.status='cancelled';
  next.tasks.forEach(t=>{if(!terminal(t.status))t.status='cancelled'});
  return next;
}

const guidance: Record<Exclude<Role,'review'>, string[]> = {
 research:['List claims that need independent evidence. Record the source, date, and what it proves.','Prioritize official or primary sources; separate supplied facts from unknowns.','Check alternative explanations, recency, and missing details before deciding.'],
 coding:['Identify user-facing acceptance criteria, existing components, and constraints before changes.','Design the smallest compatible implementation with explicit interfaces, error states, and security boundaries.','Test happy path, edge cases, rollback and regressions before any deployment.'],
 marketing:['Identify the target buyer, concrete problem, offer and relevant proof.','Draft a benefit-led message with one clear action; verify claims and consent before outreach.','Choose measurable lead indicators and a review point.'],
 creative:['Choose one clear audience takeaway, a hook, and a visible payoff.','Outline the beginning, development and ending; choose a visual hierarchy and purposeful motion.','Review legibility, accessibility, brand accuracy and asset usage rights.'],
};
export function dependencyContext(job:Job, task:AgentTask):string {
  return task.dependsOn.map(id=>{const t=find(job,id);return t?.artifact ? t.title+':\n'+t.artifact.text : ''}).filter(Boolean).join('\n\n').slice(0,8000);
}
export function localArtifact(task: AgentTask, job: Job): Artifact {
  const evidence: Evidence[] = [{kind:'user-input',label:'Task goal supplied by you'}];
  if(job.context) evidence.push({kind:'user-input',label:'Context supplied by you; not independently verified'});
  task.dependsOn.forEach(id=>evidence.push({kind:'dependency-output',label:find(job,id)?.title||id}));
  if (task.requiresApproval) {
    if(task.approval!=='approved') throw new Error('Explicit approval required.');
    return {title:'Approval recorded',kind:'approval-record',text:'You approved preparing the proposed action. The action itself has not been sent, posted, deployed, purchased, or scheduled. No execution connector is enabled.\n\nGoal: '+job.goal,evidence:[...evidence,{kind:'approval', label:'Explicit approval recorded in this session'}]};
  }
  const learnedMode:CreativeMode|undefined=task.role==='marketing'?'marketing-agent':task.role==='creative'?'creative-agent':task.role==='review'?'review-agent':undefined;
  const card=learnedMode?selectCreativeKnowledge(job.goal,learnedMode,1)[0]:undefined;
  const learned=card?'Creative team guidance: '+card.title+' — '+card.principles.slice(0,2).join(' ').slice(0,750):'';
  if(task.role === 'review') {
    const outputs=task.dependsOn.map(id=>find(job,id)?.artifact).filter(Boolean) as Artifact[];
    return {title:'Integrated work plan',kind:'planning-artifact', text:[
      'Goal: '+job.goal,
      'Prepared '+outputs.length+' specialist planning artifact'+(outputs.length===1?'':'s')+'.',
      ...(learned?[learned]:[]),
      ...outputs.map(a=>a.title+'\n'+a.text.slice(0,1100)),
      'Review gate: confirm scope, check unverified facts, test actual deliverables, and approve any external action. No independent research, provider call, or implementation was performed by the local planner.'
    ].join('\n\n'),evidence:[...evidence,{kind:'local-draft',label:'Deterministic local synthesis; not an AI-generated conclusion'}]};
  }
  const points=guidance[task.role];
  return { title:task.title, kind:'planning-artifact', text:[
    'Goal: '+job.goal,
    job.context ? 'Supplied context: '+job.context.slice(0,1600) : 'No supporting context was supplied; gather relevant source material before executing.',
    'Suggested steps:',...points.map((p,i)=>String(i+1)+'. '+p),
    ...(learned?[learned]:[]),
    'Next deliverable: produce and verify the work against these criteria. This is a planning artifact, not completed external work.'
  ].join('\n'),evidence:[...evidence,{kind:'local-draft',label:'Role-specific built-in planning template'}] };
}
/** Restored jobs never auto-run; interrupted running steps require a new plan. */
export function restoreSession(raw: string | null): Job | null {
  if (!raw || raw.length>150000) return null;
  try {
    const v=JSON.parse(raw) as Job;
    if (v.version!==1 || !Array.isArray(v.tasks) || typeof v.goal!=='string' || typeof v.context!=='string' ||
        typeof v.id!=='string' || !['local','model'].includes(v.mode) || !['ready','running','awaiting-approval','completed','failed','cancelled'].includes(v.status) ||
        v.goal.length>LIMITS.maxGoal || v.context.length>LIMITS.maxContext || !Number.isInteger(v.usedSteps) || v.usedSteps<0 || v.usedSteps>LIMITS.maxSteps ||
        v.schedule?.enabled!==false) return null;
    assertPlan(v);
    for(const t of v.tasks) {
      if(!['pending','running','awaiting-approval','succeeded','failed','blocked','cancelled','rejected'].includes(t.status) ||
         !['none','approved','rejected'].includes(t.approval) || typeof t.title!=='string' || typeof t.requiresApproval!=='boolean') return null;
      if(t.artifact && (typeof t.artifact.title!=='string'||typeof t.artifact.text!=='string'||t.artifact.text.length>LIMITS.maxResult||!Array.isArray(t.artifact.evidence))) return null;
    }
    if(v.status==='running'||v.status==='awaiting-approval') return cancel(v);
    return v;
  } catch {return null;}
}
