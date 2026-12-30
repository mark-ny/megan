/** Bounded line diff: prefix/suffix matching and LCS for small edited regions. */
export type DiffLine={kind:'same'|'added'|'removed';text:string};
export function artifactDiff(before:string,after:string,maxLines=250):{lines:DiffLine[];truncated:boolean}{
 const a=before.split('\n'),b=after.split('\n');let p=0,s=0;while(p<a.length&&p<b.length&&a[p]===b[p])p++;while(s<a.length-p&&s<b.length-p&&a[a.length-1-s]===b[b.length-1-s])s++;
 const out:DiffLine[]=[];const push=(kind:DiffLine['kind'],text:string)=>{if(out.length<maxLines)out.push({kind,text:text.slice(0,2000)});};
 const x=a.slice(p,a.length-s),y=b.slice(p,b.length-s);for(let i=Math.max(0,p-3);i<p;i++)push('same',a[i]);
 // Bounded matrix avoids quadratic work on giant generated documents.
 if(x.length*y.length<=40_000){const matrix=Array.from({length:x.length+1},()=>new Uint16Array(y.length+1));for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)matrix[i][j]=x[i]===y[j]?matrix[i+1][j+1]+1:Math.max(matrix[i+1][j],matrix[i][j+1]);let i=0,j=0;while(i<x.length||j<y.length){if(i<x.length&&j<y.length&&x[i]===y[j]){push('same',x[i++]);j++;}else if(j<y.length&&(i===x.length||matrix[i][j+1]>=matrix[i+1][j]))push('added',y[j++]);else push('removed',x[i++]);}}
 else{for(const line of x)push('removed',line);for(const line of y)push('added',line);}
 for(let i=0;i<Math.min(3,s);i++)push('same',a[a.length-s+i]);return {lines:out,truncated:x.length+y.length+Math.min(3,p)+Math.min(3,s)>maxLines};
}
