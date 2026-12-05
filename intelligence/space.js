const DOUBLE_WINDOW=310;
export function createRoomClicks({single,double,now=()=>performance.now(),schedule=setTimeout,clear=clearTimeout}){
 let pending;
 function cancel(){if(pending)clear(pending.timer);pending=null;}
 function press(id,x,y){
  if(pending?.id===id&&now()-pending.at<=DOUBLE_WINDOW&&Math.hypot(x-pending.x,y-pending.y)<=24){
   cancel();double(id);return;
  }
  cancel();
  const press={id,x,y,at:now()};
  press.timer=schedule(()=>{if(pending===press){pending=null;single(id);}},DOUBLE_WINDOW);
  pending=press;
 }
 return {press,cancel};
}

function element(tag,text){
 const node=document.createElement(tag);
 if(text!==undefined)node.textContent=text;
 return node;
}
function button(text,run){
 const b=element('button',text);b.type='button';b.addEventListener('click',run);return b;
}
let workspace;
export function showDepartmentWorkspace({room,floorId},{manageSeats,editBuilding,selectFloor}){
 if(!workspace){workspace=element('dialog');workspace.id='department-workspace';workspace.setAttribute('aria-labelledby','department-title');document.body.append(workspace);}
 const title=element('h2',room.name);title.id='department-title';
 const header=element('header');header.append(title,button('返回 3D 总部',()=>workspace.close()));
 const dept=room.dept==null?'公共空间':window.officeDepartments?.()[room.dept]||room.name;
 const roster=element('section');roster.append(element('h3','部门成员'));
 for(const member of (window.officeMembers?.()||[]).filter(m=>m.dept===room.dept)){
  const row=element('div');row.className='workspace-member';
  const identity=element('div');identity.append(element('strong',member.name),element('p',member.role+' · '+(window.intelligenceUI?.overlay(member)?.task||window.liveOf?.(member)?.task||'实时状态未知')));
  row.append(identity,button('成员资料',()=>window.openOfficeMember(member.id)));roster.append(row);
 }
 if(roster.childElementCount===1)roster.append(element('p','此空间没有已分配成员。'));
 const actions=element('div');actions.className='workspace-tools';
 actions.append(button('情报任务与新闻',()=>window.intelligenceUI?.open()),button('新增成员',()=>window.openOfficeMember(null)),button('管理工位',manageSeats));
 const settings=element('details');settings.append(element('summary','场景与布局工具'));
 const tools=element('div');tools.className='workspace-tools';
 tools.append(button('新增楼层',()=>{workspace.close();editBuilding('new');}),button('编辑本层布局',()=>{workspace.close();selectFloor(floorId);editBuilding(floorId);}));
 for(const [label,selector] of [['新增办公室','#add-office'],['布局数据检查','.zoom [data-check="layout"]'],['工位通路检查','.zoom [data-check="route"]'],['演示行动','#tour'],['旧版场景','#command-old'],['V2 指挥室','#command-v2'],['商务样板','#command-business'],['精装场景','#command-luxe'],['切换画质','.zoom button[title^="高"]'],['切换视角','#angle'],['人物近景','#portrait'],['日间 / 夜间','#theme']]){
  tools.append(button(label,()=>{workspace.close();document.querySelector(selector)?.click();}));
 }
 settings.append(tools);
 workspace.replaceChildren(header,element('p',dept+' · 部门工作区'),roster,actions,settings);
 if(!workspace.open)workspace.showModal();
}
