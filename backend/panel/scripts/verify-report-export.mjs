// Offline only: consumes protected operator exports, never performs a network request.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export function exportedTask(value){
 if(value?.task)return value.task;
 const row=Array.isArray(value)?value[0]?.results?.[0]:value?.results?.[0];
 if(row?.task_json)return JSON.parse(row.task_json);
 throw Error('unsupported_export');
}
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
export function compareReports(source,panel,id){
 const a=exportedTask(source),b=exportedTask(panel);
 if(a.id!==id||b.id!==id||a.status!=='completed'||b.status!=='completed')throw Error('wrong_task_or_status');
 const report=a.result?.report,shown=b.report;
 if(typeof report?.markdown!=='string'||!Array.isArray(report.sources)||typeof shown?.markdown!=='string'||!Array.isArray(shown.sources))throw Error('missing_report');
 if(report.markdown!==shown.markdown||JSON.stringify(report.sources)!==JSON.stringify(shown.sources))throw Error('report_or_sources_differ');
 return {task_id:id,complete_report:true,source_count:report.sources.length,report_utf8_bytes:Buffer.byteLength(report.markdown),report_sha256:hash(report.markdown),sources_sha256:hash(JSON.stringify(report.sources))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const [source,panel,id]=process.argv.slice(2);if(!source||!panel||!id)throw Error('arguments');console.log(JSON.stringify(compareReports(JSON.parse(await readFile(source,'utf8')),JSON.parse(await readFile(panel,'utf8')),id),null,2));}
 catch{console.error('只读报告核对未通过：请检查任务ID、导出格式、报告完整性及来源；未输出正文。');process.exitCode=1;}
}
