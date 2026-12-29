/** Private, single-owner workspace mode. Without a password, no shared data or keys are exposed. */
export function workspaceIsPrivate() {
  return Boolean(process.env.MEGAN_WORKSPACE_PASSWORD?.trim());
}

export async function workspaceAuthorized(req: Request): Promise<boolean> {
  const password = process.env.MEGAN_WORKSPACE_PASSWORD?.trim();
  if (!password || password.length < 24) return false;
  const authorization = req.headers.get('authorization') || '';
  if (!authorization.startsWith('Basic ')) return false;
  try {
    const decoded = atob(authorization.slice(6));
    const encoder = new TextEncoder();
    // Both digests are independent; preserve the same full constant-length comparison.
    const [actualDigest,expectedDigest] = await Promise.all([
      crypto.subtle.digest('SHA-256', encoder.encode(decoded)),
      crypto.subtle.digest('SHA-256', encoder.encode('megan:' + password)),
    ]);
    const actual = new Uint8Array(actualDigest), expected = new Uint8Array(expectedDigest);
    let difference = 0;
    for (let i = 0; i < expected.length; i++) difference |= actual[i] ^ expected[i];
    return difference === 0;
  } catch {
    return false;
  }
}
