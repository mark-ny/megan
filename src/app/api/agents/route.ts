import { NextResponse } from 'next/server';
import { LIMITS, ROLES } from '@/lib/agents/engine';
export function GET() {
  return NextResponse.json({
    version:2, roles:ROLES, limits:LIMITS, modes:['local','model'],
    modelMode:'openrouter/free with explicit user key',storage:'guest browser-session; signed-in encrypted account runs',
    externalExecution:false, automaticScheduling:'optional authenticated one-time local plans only',
    durableRunner:'bounded server batches, manual or configured scheduler'
  });
}
