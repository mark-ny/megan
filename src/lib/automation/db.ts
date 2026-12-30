import {neon} from '@neondatabase/serverless';
import {ChatError} from '../intelligence/protocol';
export function db(){const url=process.env.MEGAN_ACCOUNT_DATABASE_URL;if(!url)throw new ChatError(503,'Private storage unavailable.');return neon(url);}
export function secret(){const value=process.env.MEGAN_KEY_ENCRYPTION_KEY;if(!value)throw new ChatError(503,'Private storage unavailable.');return value;}
export function validId(value:unknown):value is string{return typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);}
export function validAccount(value:unknown):value is string{return typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);}
