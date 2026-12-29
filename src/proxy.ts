import { NextRequest, NextResponse } from 'next/server';
import { workspaceAuthorized, workspaceIsPrivate } from '@/lib/workspace-auth';

export async function proxy(req: NextRequest) {
  if (workspaceIsPrivate() && !(await workspaceAuthorized(req))) {
    return new NextResponse('Private Megan workspace. Sign in to continue.', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="Megan", charset="UTF-8"', 'Cache-Control': 'no-store' },
    });
  }
  return NextResponse.next();
}
// This directory contains only the already-public landing fonts, artwork
// and silent videos. Never store account files or private exports here.
// Bypass the Function for these immutable/public static asset requests;
// every page and API continues to pass through the private-owner gate.
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|megan-template/|megan-core\\.svg$).*)'] };
