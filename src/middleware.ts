import { NextRequest, NextResponse } from 'next/server';
import { workspaceAuthorized, workspaceIsPrivate } from '@/lib/workspace-auth';

export async function middleware(req: NextRequest) {
  if (workspaceIsPrivate() && !(await workspaceAuthorized(req))) {
    return new NextResponse('Private Megan workspace. Sign in to continue.', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="Megan", charset="UTF-8"', 'Cache-Control': 'no-store' },
    });
  }
  return NextResponse.next();
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
