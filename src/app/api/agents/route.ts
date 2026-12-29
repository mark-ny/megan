import { NextResponse } from 'next/server';
import { LIMITS, ROLES } from '@/lib/agents/engine';

export function GET() {
  return NextResponse.json({
    version:1, roles:ROLES, limits:LIMITS, modes:['local','model'],
    modelMode:'openrouter/free with explicit user key', storage:'browser-session',
    externalExecution:false, automaticScheduling:false, durableRunner:'not-configured'
  });
}
