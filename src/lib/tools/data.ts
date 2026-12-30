/** Deterministic, bounded local CSV/TSV analysis. No formulas are executed. */
export const DATA_LIMIT=1_000_000, MAX_ROWS=5000, MAX_COLUMNS=80, MAX_CELL=2000;
export type ColumnSummary={name:string;filled:number;missing:number;numeric:number;sum:number|null;min:number|null;max:number|null;mean:number|null};
export type DataSummary={columns:ColumnSummary[];rowCount:number;duplicateRows:number;preview:string[][]};
export function parseTable(raw:string,delimiter:','|'\t'=','):string[][]{
 if(typeof raw!=='string'||new TextEncoder().encode(raw).length>DATA_LIMIT||!raw.trim())throw Error('Choose a nonempty CSV/TSV file up to 1 MB.');
 const text=raw.replace(/^\uFEFF/,'');let cell='',row:string[]=[],rows:string[][]=[],quoted=false,closed=false;
 const addCell=()=>{if(cell.length>MAX_CELL||row.length>=MAX_COLUMNS)throw Error('Cell or column limit exceeded.');row.push(cell);cell='';closed=false;};
 const addRow=()=>{addCell();if(row.some(c=>c!=='')){if(rows.length>MAX_ROWS)throw Error('Maximum 5,000 data rows.');rows.push(row);}row=[];};
 for(let i=0;i<text.length;i++){
  const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;}
  else if(c===delimiter)addCell();else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;addRow();}
  else if(c==='"'&&!cell&&!closed)quoted=true;else if(closed||c==='"')throw Error('Invalid quoted CSV field.');else cell+=c;
  if(cell.length>MAX_CELL)throw Error('Maximum cell length exceeded.');
 }
 if(quoted)throw Error('Unclosed quoted field.');if(cell||row.length||closed)addRow();
 if(rows.length<2)throw Error('Include a header and at least one data row.');
 const count=rows[0].length;if(!rows.every(r=>r.length===count))throw Error('Every row must have the same number of columns.');
 return rows;
}
const numberValue=(s:string)=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s.trim())&&Number.isFinite(Number(s))?Number(s):null;
export function analyzeTable(text:string,delimiter:','|'\t'=','):DataSummary{
 const [header,...rows]=parseTable(text,delimiter);const columns=header.map((h,i):ColumnSummary=>{
  const cells=rows.map(r=>r[i].trim());const filled=cells.filter(Boolean);const numbers=filled.map(numberValue).filter((x):x is number=>x!==null);const sum=numbers.reduce((s,x)=>s+x,0);
  return {name:h.trim()||`Column ${i+1}`,filled:filled.length,missing:cells.length-filled.length,numeric:numbers.length,sum:numbers.length&&Number.isFinite(sum)?sum:null,min:numbers.length?Math.min(...numbers):null,max:numbers.length?Math.max(...numbers):null,mean:numbers.length&&Number.isFinite(sum)?sum/numbers.length:null};
 });return {columns,rowCount:rows.length,duplicateRows:rows.length-new Set(rows.map(r=>JSON.stringify(r))).size,preview:rows.slice(0,20)};
}
/** Prevent spreadsheet formula injection on export from arbitrary untrusted text. */
export function csvCell(value:unknown){const s=String(value??'');const guarded=/^[\s\uFEFF]*[=+\-@]/.test(s)&&typeof value!=='number'?"'"+s:s;return '"'+guarded.replace(/"/g,'""')+'"';}
export function summaryCsv(summary:DataSummary){return [['Column','Filled','Missing','Numeric','Sum','Min','Max','Mean'],...summary.columns.map(c=>[c.name,c.filled,c.missing,c.numeric,c.sum,c.min,c.max,c.mean])].map(r=>r.map(csvCell).join(',')).join('\r\n');}
export function summaryMarkdown(summary:DataSummary){return `# Data analysis\n\nRows: ${summary.rowCount}\n\nRepeated rows (exact): ${summary.duplicateRows}\n\nNumeric columns use finite decimal/scientific values only. Mixed columns summarize numeric cells only.\n\n`+summary.columns.map(c=>`- ${c.name.replace(/[\r\n]/g,' ')}: ${c.filled} filled; ${c.missing} missing; ${c.numeric} numeric; sum ${c.sum??'N/A'}; mean ${c.mean??'N/A'}; min ${c.min??'N/A'}; max ${c.max??'N/A'}`).join('\n');}
const escapeHtml=(v:unknown)=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
/** Standalone print-ready report, no scripts, external links, or third-party assets. */
function reportHtml(title:string,body:string){return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>'+escapeHtml(title)+'</title><style>body{font:16px/1.6 system-ui,sans-serif;color:#171717;max-width:1050px;margin:40px auto;padding:24px}h1{font-size:32px;line-height:1.2}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #ddd;text-align:left;padding:8px;overflow-wrap:anywhere}th{background:#eee}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}small{color:#555}@media print{body{margin:0;padding:0}table{font-size:10px}tr{break-inside:avoid}}</style><body><small>MEGAN / INTELLIGENCE TOOLS · Local report</small><h1>'+escapeHtml(title)+'</h1>'+body+'</body></html>';}
export function textReportHtml(title:string,text:string){return reportHtml(title,'<pre>'+escapeHtml(text)+'</pre>');}
export function dataReportHtml(summary:DataSummary){const cells=summary.columns.map(c=>[c.name,c.filled,c.missing,c.numeric,c.sum,c.min,c.max,c.mean]);return reportHtml('Spreadsheet analysis','<p>'+summary.rowCount+' data rows · '+summary.duplicateRows+' repeated rows.</p><p>Only finite decimal/scientific values contribute to numeric statistics. Mixed columns summarize numeric cells only; no formulas executed.</p><table><thead><tr>'+['Column','Filled','Missing','Numeric','Sum','Min','Max','Mean'].map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+cells.map(r=>'<tr>'+r.map(v=>'<td>'+escapeHtml(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table><p>Open this HTML report in a browser and select Print / Save as PDF if desired.</p>');}
