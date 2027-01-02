export const scopes = {
 'google-drive':'https://www.googleapis.com/auth/drive.metadata.readonly',
 'google-drive-save':'https://www.googleapis.com/auth/drive.file',
 gmail:'https://www.googleapis.com/auth/gmail.readonly',
 'google-calendar':'https://www.googleapis.com/auth/calendar.readonly',
} as const;
export type GoogleConnector=keyof typeof scopes;
export type Connector=Exclude<GoogleConnector,'google-drive-save'>|'github';
export type StoredConnector=GoogleConnector|'github';
export function isGoogle(value:unknown):value is GoogleConnector{return typeof value==='string'&&Object.hasOwn(scopes,value)}
export function isConnector(value:unknown):value is StoredConnector{return isGoogle(value)||value==='github'}
export function googleConfigured(){try{return Boolean(process.env.MEGAN_GOOGLE_CONNECTOR_CLIENT_ID&&process.env.MEGAN_GOOGLE_CONNECTOR_CLIENT_SECRET&&new URL(process.env.MEGAN_PUBLIC_ORIGIN||'').protocol==='https:')}catch{return false}}
export function validPAT(value:unknown):value is string{return typeof value==='string'&&/^github_pat_[A-Za-z0-9_]{30,250}$/.test(value)}
export class ConnectorError extends Error{constructor(public status:number,message:string,public rejectedByProvider=false,public providerStatus?:number){super(message)}}
export type Item={title:string;detail:string;source?:string};
export function clean(value:unknown,limit=500){return typeof value==='string'?value.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,limit):''}
export const privateHeaders={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
export function queryValue(value:unknown){if(typeof value!=='string'||value.length>200||/[\x00-\x1f\x7f]/.test(value))throw new ConnectorError(400,'Enter a query of up to 200 characters.');return value.trim()}
