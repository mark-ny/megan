import { createNeonAuth } from '@neon/auth/next/server';

export function accountsConfigured() {
  return Boolean(process.env.NEON_AUTH_BASE_URL && (process.env.NEON_AUTH_COOKIE_SECRET?.length || 0) >= 32 && process.env.MEGAN_ACCOUNT_DATABASE_URL && process.env.MEGAN_KEY_ENCRYPTION_KEY);
}
let instance: ReturnType<typeof createNeonAuth>|undefined;
export function getAccountAuth() {
  if(!accountsConfigured()) return null;
  return instance ??= createNeonAuth({baseUrl:process.env.NEON_AUTH_BASE_URL!,cookies:{secret:process.env.NEON_AUTH_COOKIE_SECRET!,sessionDataTtl:30,sameSite:'lax'},logLevel:'silent'});
}
export type Account = {id:string; email:string};
/** Never use an identity passed in the request body, nor treat an account as the legacy owner. */
export async function currentAccount():Promise<Account|null> {
  const auth=getAccountAuth(); if(!auth)return null;
  try {
    const {data}=await auth.getSession();
    const user=data?.user;
    return user?.id && user.email && user.emailVerified ? {id:user.id,email:user.email} : null;
  } catch { return null; }
}
