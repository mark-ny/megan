/** Pure format checks shared by the workspace and vault. Authentication is
 * performed by the selected upstream provider, not by these shape checks.
 * Google AI Studio issues both legacy standard and authorization API keys.
 * https://ai.google.dev/gemini-api/docs/api-key
 */
export type KeyProvider='openrouter'|'google'|'tavily';
export const MAX_PROVIDER_KEY_LENGTH=512;
export function isProvider(value:unknown):value is KeyProvider{return value==='openrouter'||value==='google'||value==='tavily'}
export function validProviderKey(provider:KeyProvider,value:unknown):value is string {
  if(typeof value!=='string'||value.length>MAX_PROVIDER_KEY_LENGTH||value.trim()!==value)return false;
  if(provider==='tavily')return /^tvly-[A-Za-z0-9_-]{15,250}$/.test(value);
  if(provider==='openrouter')return /^sk-or-v1-[A-Za-z0-9_-]{24,200}$/.test(value);
  // Authorization tokens are opaque; avoid assuming the old fixed AIza
  // length. Permit URL-safe and conventional base64 glyphs, excluding
  // whitespace, control characters, quotes and header delimiters.
  return /^AIza[A-Za-z0-9_-]{20,100}$/.test(value) ||
    /^AQ\.[A-Za-z0-9._~+/-]{16,509}={0,2}$/.test(value);
}
export function providerKeyFormatError(provider:KeyProvider){
  if(provider==='tavily')return 'Invalid Tavily key format. Paste the complete tvly- key.';
  return provider==='google'
    ? 'Google AI Studio key format not recognized. Paste the complete API key (AQ. or AIza), without labels or quotes.'
    : 'Invalid OpenRouter key format. Paste the complete sk-or-v1- key.';
}
