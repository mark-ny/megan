import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {encryptProviderKey,decryptProviderKey,validProviderKey} from '../src/lib/accounts/crypto';
import {validateChat} from '../src/lib/intelligence/protocol';
const secret=randomBytes(32).toString('base64'), fixture='sk-or-v1-'+ 'a'.repeat(64);
test('provider keys use authenticated encryption and random nonces, bound to account and provider',()=>{
 const a=encryptProviderKey(fixture,'account-a','openrouter',secret), b=encryptProviderKey(fixture,'account-a','openrouter',secret);
 assert.notEqual(a,b);assert.ok(!a.includes(fixture));assert.equal(decryptProviderKey(a,'account-a','openrouter',secret),fixture);
 assert.throws(()=>decryptProviderKey(a,'account-b','openrouter',secret));
 assert.throws(()=>decryptProviderKey(a,'account-a','google',secret));
 assert.throws(()=>decryptProviderKey(a,'account-a','openrouter',randomBytes(32).toString('base64')));
 const parts=a.split('.');parts[2]=Buffer.alloc(16,1).toString('base64');assert.throws(()=>decryptProviderKey(parts.join('.'),'account-a','openrouter',secret));
 assert.equal(validProviderKey('openrouter','foo'),false);assert.equal(validProviderKey('google','AIza'+'a'.repeat(35)),true);
});
test('chat account hint is bounded and cannot by itself authorize access',()=>{
 const req={provider:'openrouter',modelId:'openrouter/free',messages:[{role:'user',content:'Hello'}],accountId:'expected-id'};
 assert.equal(validateChat(req,new Set()).accountId,'expected-id');assert.throws(()=>validateChat({...req,accountId:'x'.repeat(101)},new Set()));
});

test('same-origin account mutations reject missing, cross-site and spoofed origins',async()=>{
 const {sameOrigin}=await import('../src/lib/accounts/origin');
 const prior=process.env.MEGAN_PUBLIC_ORIGIN;process.env.MEGAN_PUBLIC_ORIGIN='https://megan.example';
 try{assert.equal(sameOrigin(new Request('http://internal:3000/api/account',{headers:{Origin:'https://megan.example'}}),true),true);
 assert.equal(sameOrigin(new Request('http://internal/api/account',{headers:{Origin:'https://evil.example'}}),true),false);
 assert.equal(sameOrigin(new Request('http://internal/api/account'),true),false);
 assert.equal(sameOrigin(new Request('http://internal/api/account',{headers:{Origin:'https://megan.example','Sec-Fetch-Site':'cross-site'}}),true),false)}finally{if(prior===undefined)delete process.env.MEGAN_PUBLIC_ORIGIN;else process.env.MEGAN_PUBLIC_ORIGIN=prior}
});

test('Google authorization and standard keys round-trip in the existing encrypted vault',()=>{
  const keys=['AIza'+'a'.repeat(35),'AQ.'+'example_9-'.repeat(17),'AQ.'+'x'.repeat(509),'AQ.'+'sample+/_.'.repeat(20)+'=='];
  for(const key of keys){
    assert.ok(validProviderKey('google',key));
    const ciphertext=encryptProviderKey(key,'account-a','google',secret);
    assert.ok(ciphertext.length<=1024);assert.ok(!ciphertext.includes(key));
    assert.equal(decryptProviderKey(ciphertext,'account-a','google',secret),key);
    assert.throws(()=>decryptProviderKey(ciphertext,'account-b','google',secret));
    assert.equal(validProviderKey('openrouter',key),false);
    const payload={provider:'google',modelId:'gemini-fixture',allowGoogle:true,messages:[{role:'user',content:'Hello'}],apiKey:key};
    assert.equal(validateChat(payload,new Set(['gemini-fixture'])).apiKey,key);
  }
  for(const key of ['AQ.','AQ.'+'x'.repeat(510),'AQ.'+'x'.repeat(32)+'\r\nX-Injected: bad','AQ.'+'x'.repeat(32)+'\n','AQ.'+'x'.repeat(32)+' ','AQ.'+'x'.repeat(16)+'"','AQ.'+'x'.repeat(20)+':secret','not-a-key','sk-or-v1-'+'a'.repeat(64)]){
    assert.equal(validProviderKey('google',key),false);
    assert.throws(()=>encryptProviderKey(key,'account-a','google',secret));
  }
});
