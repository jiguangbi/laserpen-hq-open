export function initialBuilding(){return {id:'laserpen-hq',twoFloorMigration:true,planningVersion:1,interiorVersion:4,schemaVersion:2,floors:[
{id:'floor-1',width:21,depth:16,name:'1F 综合办公层',use:'日常运营',rooms:[
{id:'room-intel',name:'情报部',dept:1,style:'research',x:-7.1,z:-4.1,w:5.4,d:5.2,shape:'enclosed',theme:'archive',equipment:['news-wall','analysis-table','archive']},
{id:'room-trade',name:'行情室',dept:2,style:'trading',x:-.3,z:-4,w:7.5,d:5.6,shape:'enclosed',theme:'graphite',equipment:['candles','risk-console']},
{id:'room-dev',name:'研发部',dept:3,style:'engineering',x:6.7,z:-3.8,w:5.7,d:6,shape:'open',theme:'workshop',equipment:['dual-code','whiteboard','test-bench']},
{id:'room-content',name:'内容 / 社区部',dept:4,style:'content',x:-6.3,z:4.3,w:7.2,d:5.4,shape:'open',theme:'studio',equipment:['editor','camera','microphone']},
{id:'room-infra',name:'基础设施 · 机房',dept:5,style:'infrastructure',x:.55,z:4.7,w:5.3,d:4.7,shape:'enclosed',theme:'industrial',equipment:['racks','cooling','telemetry']},
{id:'room-common',name:'接待 · 茶水间',dept:null,style:'cafe',x:6.1,z:3.8,w:4.6,d:4.3,shape:'open',theme:'hospitality',equipment:['coffee']}]},
{id:'floor-2',width:18,depth:13,name:'2F 总经办',use:'管理办公',rooms:[
{id:'room-ceo',name:'CEO办公室',dept:0,style:'executive',layout:'executive-suite',x:-5.1,z:-3.3,w:6.4,d:4.8,shape:'executive-suite',capacity:1,memberIndex:0,theme:'walnut'},
{id:'room-assistant',name:'Grok Bot · 管理助理',dept:0,style:'assistant',layout:'assistant-alcove',x:0,z:-3.3,w:3.2,d:4.8,shape:'open',capacity:1,memberIndex:1,theme:'stone'},
{id:'room-command',name:'总部指挥中心',dept:null,style:'command',layout:'radial-command',x:5,z:0,w:6,d:10.8,shape:'open',theme:'control'},
{id:'room-lounge',name:'管理会议与会客区',dept:null,style:'executive-lounge',layout:'meeting-lounge',x:-3.5,z:3.4,w:9.6,d:4.2,shape:'open',theme:'lounge'}]}],assignments:{}}}
