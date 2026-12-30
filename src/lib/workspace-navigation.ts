export const WORKSPACE_VIEWS=['workspace','compare','models','knowledge','execution','agents','skills','plugins','projects','reasoning','intelligence','deep-research','connectors','image','video','privacy'] as const;
export type WorkspaceView=typeof WORKSPACE_VIEWS[number];
export function viewFromQuery(search:string):WorkspaceView{const view=new URLSearchParams(search).get('view');return WORKSPACE_VIEWS.includes(view as WorkspaceView)?view as WorkspaceView:'workspace';}
export function workspaceHref(view:WorkspaceView):string{return view==='workspace'?'/workspace':'/workspace?view='+view;}
export function workspaceDestination(href:string):{view?:WorkspaceView;dialog?:'connections'|'signin'}|null{
 if(href==='/workspace?connections=1')return {dialog:'connections'};
 if(href==='/workspace?signin=1')return {dialog:'signin'};
 const routes:Record<string,WorkspaceView>={'/workspace':'workspace','/reasoning':'reasoning','/intelligence-tools':'intelligence','/intelligence-tools?mode=deep':'deep-research','/connectors':'connectors','/image':'image','/video':'video','/privacy':'privacy'};
 return Object.hasOwn(routes,href)?{view:routes[href]}:null;
}
