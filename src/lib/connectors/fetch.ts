import {ConnectorError} from './protocol';
export async function boundedResponse(url:URL|string,init:RequestInit={},transport:typeof fetch=fetch){
 const response=await transport(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10_000)});
 if(!response.ok)throw new ConnectorError(response.status===401||response.status===403?403:response.status===429?429:502,response.status===401||response.status===403?'Connector access denied. Reconnect or verify permissions.':response.status===429?'Connector quota reached. Try later.':'Connector provider unavailable.');
 if(!response.body)return {response,text:''};
 const reader=response.body.getReader();let size=0,text='';const decoder=new TextDecoder();
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>500_000)throw new ConnectorError(502,'Connector response exceeded the safe size limit.');text+=decoder.decode(value,{stream:true})}text+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
 return {response,text};
}
export async function json(url:URL|string,init:RequestInit={},transport:typeof fetch=fetch){const {text}=await boundedResponse(url,init,transport);return JSON.parse(text)}
