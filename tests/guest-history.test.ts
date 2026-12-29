import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeGuestHistory} from '../src/lib/accounts/guest-history';
test('guest session snapshot removes attachments and dependent clarification answers without mutating active chat',()=>{
 const history={c:{summary:{id:'c'},system:'User system',messages:[
  {role:'user' as const,content:'Original prompt',context:[{title:'reference',text:'SECRET EXCERPT'}]},
  {role:'assistant' as const,content:'Visible partial answer',interruption:'Stopped',clarification:[{questions:[{prompt:'Question from SECRET EXCERPT',kind:'essential' as const}],answers:['PRIVATE ANSWER']}]},
  {role:'user' as const,content:'Normal prompt'},
  {role:'assistant' as const,content:'Normal answer'},
 ]}};
 const before=JSON.stringify(history);
 const safe=sanitizeGuestHistory(history);const raw=JSON.stringify(safe);
 assert.equal(JSON.stringify(history),before);assert.doesNotMatch(raw,/SECRET EXCERPT|PRIVATE ANSWER/);
 assert.match(raw,/Original prompt|Visible partial answer/);
 assert.equal((safe.c.messages[0] as any).guestRecoveryUnavailable,true);
 assert.equal((safe.c.messages[1] as any).guestRecoveryUnavailable,true);
 assert.equal((safe.c.messages[3] as any).guestRecoveryUnavailable,undefined);
 assert.equal(JSON.stringify(sanitizeGuestHistory(safe)),raw);
});
test('unanswered card remains recoverable without attachments; submitted answers in guest only are stripped',()=>{
 const history={x:{messages:[
 {role:'user' as const,content:'Initial question'},
 {role:'assistant' as const,content:'Need input',clarification:[{questions:[{prompt:'Which color?',kind:'preference' as const,options:['Blue','Green']}]}]},
 {role:'user' as const,content:'Another question'},
 {role:'assistant' as const,content:'Answer visible',clarification:[{questions:[{prompt:'What budget?',kind:'essential' as const}],answers:['PRIVATE BUDGET']}]}
 ]}};
 const safe=sanitizeGuestHistory(history);
 assert.equal(safe.x.messages[1].clarification?.[0].questions[0].prompt,'Which color?');
 assert.equal(safe.x.messages[3].clarification,undefined);
 assert.equal((safe.x.messages[3] as any).guestRecoveryUnavailable,true);
 assert.doesNotMatch(JSON.stringify(safe),/PRIVATE BUDGET/);
});
