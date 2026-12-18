if(!crypto.randomUUID)crypto.randomUUID=()=>'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
const $=id=>document.getElementById(id), m=$('m');
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}}, save=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const day=(n=0)=>new Date(Date.now()+n*864e5).toLocaleDateString('en-CA');
const device=load('device')||crypto.randomUUID(); save('device',device);
let sb, farm=load('farm'), data=load('data',{}), queue=load('queue',[]), user=load('user'), busy=false;
const BOSS=['admin','owner','manager'], can=(...r)=>farm&&[...BOSS,...r].includes(farm.role);
const rows=t=>{const all=[...(data[t]||[])];for(const q of queue.filter(q=>q.table===t&&q.farm===farm.id)){const i=all.findIndex(r=>r.id===q.row.id);i<0?all.push(q.row):all[i]={...all[i],...q.row}}return ['egg_logs','store_receipts','feed_issues'].includes(t)?all.filter(r=>r.log_date===day()):all};
const sum=(a,f)=>a.reduce((s,r)=>s+Number(f(r)),0);
function show(html,actions={}){m.innerHTML=html;for(const[id,fn] of Object.entries(actions))if($(id))$(id).onclick=fn}
const btn=(id,t,c='')=>`<button id="${id}" class="${c}">${t}</button>`;

async function sync(){
  if(busy||!navigator.onLine)return; busy=true;
  for(const q of [...queue]){
    const t=sb.from('poultry_'+q.table);
    const {error,data:d}=q.op==='update'?await t.update(q.row).eq('id',q.row.id).select():await t.insert(q.row);
    if(error&&error.code!=='23505'){q.error=error.message;if(!error.code)break;continue}
    if(q.op==='update'&&!d?.length){q.error='Not allowed or already done';continue}
    if(q.farm===farm?.id){const l=data[q.table]||=[],i=l.findIndex(r=>r.id===q.row.id);i<0?l.push(q.row):l[i]={...l[i],...q.row};save('data',data)}
    queue.splice(queue.indexOf(q),1);
  }
  save('queue',queue); busy=false;
}
async function refresh(){
  await sync();
  if(!navigator.onLine||!farm)return;
  const get=async(t,f)=>{let q=sb.from('poultry_'+t).select('*').eq('farm_id',farm.id);if(f)q=f(q);const r=await q;if(!r.error)data[t]=r.data};
  await Promise.all([get('house_status'),get('egg_logs',q=>q.eq('log_date',day())),get('store_receipts',q=>q.eq('log_date',day())),
    get('feed_issues',q=>q.eq('log_date',day())),get('mortality',q=>q.gte('log_date',day(-6))),get('vaccinations',q=>q.order('due_date'))]);
  save('data',data);
}
function add(table,row,op='insert'){
  if(op==='insert')row={id:crypto.randomUUID(),farm_id:farm.id,device_id:device,device_time:new Date().toISOString(),...row};
  queue.push({table,op,row,farm:farm.id}); save('queue',queue); return row;
}

function login(msg=''){
  $('nav').innerHTML='';
  show(`<label>Email<input id="e" type="email"></label><label>Password<input id="p" type="password"></label>${btn('go','Sign in')}<div>${esc(msg)}</div>`,{go:async()=>{
    const {data:d,error}=await sb.auth.signInWithPassword({email:$('e').value.trim(),password:$('p').value});
    if(error)return login(error.message); user=d.user.id; save('user',user); pickFarm();
  }});
}
async function pickFarm(){
  const {data:f,error}=await sb.from('farms').select('id,name').order('name');
  if(error)return show(esc(error.message)+btn('r','Try again'),{r:pickFarm});
  const a={out:logout};
  f.forEach((x,i)=>a['f'+i]=async()=>{const r=await sb.rpc('get_farm_role',{p_farm_id:x.id});farm={...x,role:r.data||'none'};save('farm',farm);data={};home(true)});
  show('<b>Choose the layer farm</b>'+f.map((x,i)=>btn('f'+i,esc(x.name),'alt')).join('')+(f.length?'':'No farm yet. Add it in Farm Diary first.')+btn('out','Sign out','alt'),a);
}
async function logout(){
  if(queue.length)return alert('Send the unsent records before signing out.');
  await sb.auth.signOut();localStorage.clear();location.reload();
}

function navBar(){
  const n=[['Home',()=>home(true),true],['Farm care',care,can('attendant')],['Money',money,can('seller','cashier','storekeeper')]].filter(x=>x[2]);
  $('nav').innerHTML=n.map((x,i)=>btn('n'+i,x[0],'alt')).join('');
  n.forEach((x,i)=>$('n'+i).onclick=x[1]);
}
async function home(fetch){
  navBar();
  if(fetch){show('Loading…');await refresh()}
  $('sub').textContent=`${farm.name} · ${farm.role} · ${day()}`;
  const h=rows('house_status'), eggs=rows('egg_logs'), rec=rows('store_receipts'), mort=rows('mortality');
  const trays=sum(eggs,r=>r.full_trays), laying=h.filter(x=>x.age_days>=133).map(x=>x.id);
  const hens=sum(h.filter(x=>laying.includes(x.id)),x=>x.live_birds);
  const pct=hens?Math.round(100*sum(eggs.filter(e=>laying.includes(e.house_id)),r=>r.full_trays*30+(r.loose_eggs||0))/hens)+'%':'–';
  let alerts='';
  for(const x of h){
    const c=sum(eggs.filter(r=>r.house_id===x.id),r=>r.full_trays), s=rec.filter(r=>r.house_id===x.id);
    if(can()&&s.length&&sum(s,r=>r.trays_received)!==c)alerts+=`<div class="card red">${esc(x.name)}: collected ${c}, store received ${sum(s,r=>r.trays_received)}</div>`;
    const g=sum(rows('feed_issues').filter(r=>r.house_id===x.id),r=>r.bags)*50000/x.live_birds, w=Math.floor(x.age_days/7);
    const [lo,hi]=w<=8?[15,50]:w<=18?[55,85]:[115,125];
    if(g>hi)alerts+=`<div class="card red">${esc(x.name)}: feed over-issue, ${Math.round(g)} g/bird</div>`;
    else if(g&&g<lo)alerts+=`<div class="card amber">${esc(x.name)}: feed below target so far, ${Math.round(g)} g/bird</div>`;
  }
  for(const v of rows('vaccinations')){
    if(!v.done_on||!v.withdrawal_days)continue;
    const until=new Date(Date.parse(v.done_on)+v.withdrawal_days*864e5).toISOString().slice(0,10), x=h.find(y=>y.id===v.house_id);
    if(x&&until>=day())alerts=`<div class="card red">Do not sell eggs from ${esc(x.name)} until after ${until} (${esc(v.vaccine)})</div>`+alerts;
  }
  const failed=queue.find(q=>q.error);
  const acts=[['eggs','Collect eggs',can('attendant')],['store','Receive at store',can('storekeeper')],['feed','Issue feed',can('storekeeper')],['death','Deaths / culls',can('attendant')],['sell','Sell eggs',can('seller','cashier','storekeeper')],['ecount','Count eggs',can('storekeeper')],['buy','Feed delivery',can('storekeeper')],['fcount','Count feed',can('storekeeper')],['money','Money',can('seller','cashier','storekeeper')],['stock','Stock check',can()],['exp','Export reports',can()],['log','Edits & late entries',['admin','owner'].includes(farm.role)],['care','Farm care',can('attendant')],['fix',"Correct today's entries",can()],['staff','Staff',['admin','owner'].includes(farm.role)],['pin','Set phone PIN',true],['house','Add house',can()]].filter(a=>a[2]);
  const stat=(v,l)=>`<div><b>${v}</b>${l}</div>`;
  show((can('attendant')?`<div class="card hero">${stat(trays,'Trays today')}${stat(pct,'Lay rate')}${stat(sum(h,x=>x.live_birds),'Live birds')}${stat(sum(mort,r=>r.deaths),'Deaths, 7 days')}</div>`:'')+
    `<div class="grid">${acts.map(a=>btn(a[0],a[1])).join('')}</div>${alerts}`+
    h.map(x=>`<div class="card"><b>${esc(x.name)}</b> · week ${Math.floor(x.age_days/7)} · ${x.live_birds} birds${x.age_days>=133&&can('attendant')&&x.live_birds?' · '+Math.round(100*sum(eggs.filter(r=>r.house_id===x.id),r=>r.full_trays*30+(r.loose_eggs||0))/x.live_birds)+'% lay':''}</div>`).join('')+
    (queue.length?`<div class="card amber">${queue.length} waiting to send${failed?': '+esc(failed.error):''}</div>`:'')+
    `${failed?btn('drop','Remove rejected record','alt'):''}<div class="grid">${btn('ref','Sync now','alt')}${btn('sw','Change farm','alt')}</div>${btn('out','Sign out','alt')}<small>Powered by Agrisols Systems</small>`,
    {eggs:()=>form('eggs'),store:()=>form('store'),feed:()=>form('feed'),death:()=>form('death'),sell:()=>form('sell'),house:()=>form('house'),care,money,exp:exportScreen,fix,staff,pin:setPin,stock,log:audit,ecount:()=>form('ecount'),buy:()=>form('buy'),fcount:()=>form('fcount'),drop:()=>{if(confirm('Delete this unsent record? '+failed.error)){queue.splice(queue.indexOf(failed),1);save('queue',queue);home()}},ref:()=>home(true),sw:pickFarm,out:logout});
}

// field: [name, label, type or options, optional?, default]
const FORMS={
  eggs:['egg_logs','Collect eggs',[['house_id','House','house'],['full_trays','Full trays of 30','number'],['loose_eggs','Loose eggs','number',1,0],['cracked_eggs','Cracked eggs','number',1,0]]],
  store:['store_receipts','Receive at store',[['house_id','From house','house'],['trays_received','Trays you counted','number']]],
  feed:['feed_issues','Issue feed',[['house_id','House','house'],['bags','50 kg bags','number']]],
  death:['mortality','Deaths / culls',[['house_id','House','house'],['deaths','Deaths','number'],['cause','Cause',['disease','chill_heat','prolapse','predator','cull','other']],['culls','Culls','number',1,0]]],
  sell:['sales','Sell eggs',[['buyer_name','Buyer','text'],['trays','Trays','number'],['unit_price_kes','Price per tray (KES)','number'],['payment_method','Paid by',['cash','mpesa','credit']],['payment_reference','M-Pesa code','text',1]]],
  house:['houses','Add house',[['name','House name','text'],['breed','Breed','text'],['placement_date','Date birds arrived','date',0,day()],['placement_age_days','Age on arrival (days)','number',0,1],['birds_paid','Birds paid for','number'],['bonus_birds','Bonus birds','number',1,0]]]};
Object.assign(FORMS,{
  ecount:['egg_counts','Count egg store',[['trays','Trays in store now','number']]],
  buy:['feed_ledger','Feed delivery',[['feed_type','Feed',['chick_mash','growers_mash','layers_mash']],['bags','50 kg bags received','number'],['cost_kes','Total cost (KES)','number',1]]],
  fcount:['feed_ledger','Count feed store',[['feed_type','Feed',['chick_mash','growers_mash','layers_mash']],['bags','Bags in store now','number']]]});
Object.assign(FORMS,{
  expense:['expenses','Add expense',[['category','Type',['vaccines_meds','litter','heating_power','labour','repairs_misc']],['amount_kes','Amount (KES)','number'],['house_id','House','farmhouse',1],['notes','Note','text',1]]],
  birds:['bird_sales','Sell birds (record culls separately)',[['birds','Number of birds','number'],['amount_kes','Total received (KES)','number'],['buyer_name','Buyer','text',1]]],
  pay:['credit_payments','Credit payment',[['buyer_name','Buyer (same name as on the sale)','text'],['amount_kes','Amount paid (KES)','number'],['payment_method','Paid by',['mpesa','cash']],['payment_reference','M-Pesa code','text',1]]]});
Object.assign(FORMS,{
  weigh:['weights','Weekly weighing',[['house_id','House','house'],['sample_size','Birds weighed','number'],['average_weight_g','Average weight (g)','number'],['uniformity_pct','Uniformity %','number',1],['target_weight_g','Target weight (g)','number',1]]],
  treat:['vaccinations','Add treatment or vaccine',[['house_id','House','house'],['vaccine','Medicine or vaccine','text'],['due_date','Date due','date',0,day()],['withdrawal_days','Egg withdrawal days (from label or vet)','number',1],['route','How it is given','text',1]]]});
const VACCINES=[[1,"Marek's"],[7,'Newcastle + IB'],[14,'Gumboro'],[21,'Gumboro booster'],[42,'Newcastle booster'],[56,'Fowl typhoid'],[112,'Newcastle + IB before lay']];

function form(k){
  const [table,title,fields]=FORMS[k];
  const input=([n,l,t,opt,d])=>`<label ${opt?'class="opt" hidden':''}>${l}${t==='house'||t==='farmhouse'||Array.isArray(t)?`<select id="${n}">${(t==='house'||t==='farmhouse'?[...(t==='farmhouse'?[['','Whole farm']]:[]),...rows('house_status').map(h=>[h.id,h.name])]:t.map(o=>[o,o.replace('_',' ')])).map(o=>`<option value="${o[0]}">${esc(o[1])}</option>`).join('')}</select>`:`<input id="${n}" type="${t}" min="0" step="any" value="${d??''}">`}</label>`;
  const main=fields.find(f=>f[2]==='number')[0], chips=k==='feed'?[0.5,1,5,10]:['eggs','store','sell'].includes(k)?[1,5,10,20]:[];
  const a={back:()=>home(),more:()=>m.querySelectorAll('.opt').forEach(e=>e.hidden=false)};
  chips.forEach((c,i)=>a['c'+i]=()=>$(main).value=Number($(main).value)+c);
  a.ok=async()=>{
    const row={};
    for(const [n,l,t,opt] of fields){const v=$(n).value.trim();if(v===''&&!opt)return alert('Enter: '+l);if(v!=='')row[n]=t==='number'?Number(v):v}
    if(Object.values(row).some(v=>v<0))return alert('Numbers cannot be negative');
    if(Object.entries(row).some(([n,v])=>typeof v==='number'&&!['average_weight_g','uniformity_pct','target_weight_g','bags','unit_price_kes','amount_kes','cost_kes'].includes(n)&&!Number.isInteger(v)))return alert('Use whole numbers');
    if(row.loose_eggs>29)return alert('30 loose eggs make a tray. Add it to full trays.');
    if((k==='sell'&&!row.trays)||(k==='feed'&&!row.bags))return alert('Enter more than zero');
    if(k==='sell'&&row.payment_method==='credit'&&!row.buyer_name)return alert('A credit sale needs the buyer name');
    if(k==='house'){
      $('ok').disabled=true;
      const r=await sb.from('poultry_houses').insert({...row,farm_id:farm.id,device_id:device}).select().single();
      if(r.error){$('ok').disabled=false;return alert(r.error.message)}
      const at=n=>new Date(Date.parse(row.placement_date)+(n-row.placement_age_days)*864e5).toISOString().slice(0,10);
      const v=await sb.from('poultry_vaccinations').insert(VACCINES.map(([n,vaccine])=>({farm_id:farm.id,house_id:r.data.id,vaccine,due_date:at(n),...(n<row.placement_age_days?{done_on:row.placement_date,route:'hatchery'}:{})})));
      if(v.error)alert('House saved, vaccine list failed: '+v.error.message);
      return home(true);
    }
    if(k==='sell')Object.assign(row,{sale_date:day(),receipt_no:device.slice(0,4)+'-'+Date.now().toString(36)});
    else if(k==='buy'||k==='fcount')Object.assign(row,{entry_date:day(),entry_type:k==='buy'?'purchase':'count'});
    else if(k==='ecount')row.count_date=day();
    else if(k==='expense')row.expense_date=day();
    else if(k==='birds')row.sale_date=day();
    else if(k==='pay')row.paid_date=day();
    else if(k!=='treat')row.log_date=day();
    if(k==='feed'){const w=Math.floor(rows('house_status').find(h=>h.id===row.house_id).age_days/7);row.feed_type=w<=8?'chick_mash':w<=18?'growers_mash':'layers_mash'}
    let image;
    if(k==='death'){
      const h=rows('house_status').find(x=>x.id===row.house_id), today=sum(rows('mortality').filter(r=>r.house_id===h.id&&r.log_date===day()),r=>r.deaths)+row.deaths, file=$('pic').files[0];
      if(today>h.live_birds*0.001&&!file)return alert('Deaths today are above 0.1% of this house. Add a photo.');
      if(file)try{image=await shrinkImage(file)}catch{return alert('Could not read the photo. Try again.')}
    }
    const saved=add(table,row); if(image)add('photos',{mortality_id:saved.id,image}); sync();
    if(k!=='sell')return home();
    show(`<div class="card"><b>${esc(farm.name)}</b><br>Receipt ${row.receipt_no}<br>${esc(row.buyer_name)}<br>${row.trays} trays × ${row.unit_price_kes}<br><b>KES ${(row.trays*row.unit_price_kes).toLocaleString()}</b> (${row.payment_method})<br><small>Powered by Agrisols Systems</small></div>${btn('print','Print receipt')}${btn('back','Done','alt')}`,{back:()=>home(),print:()=>printReceipt(row)});
  };
  show(`<b>${title}</b>${fields.map(input).join('')}<div class="grid">${chips.map((c,i)=>btn('c'+i,'+'+c,'alt')).join('')}</div>${k==='death'?'<label>Photo (needed when deaths are high)<input id="pic" type="file" accept="image/*" capture="environment"></label>':''}${fields.some(f=>f[3])?btn('more','+ Add breakdown','alt'):''}${btn('ok','Save')}${btn('back','Cancel','alt')}`,a);
}
function vaccines(){
  const houses=Object.fromEntries(rows('house_status').map(h=>[h.id,h.name])), a={back:()=>home()};
  const list=rows('vaccinations').sort((x,y)=>!!x.done_on-!!y.done_on||x.due_date.localeCompare(y.due_date));
  show('<b>Vaccines</b><div class="card amber">Starting schedule only. Confirm it with your vet and chick supplier.</div>'+list.map((v,i)=>{
    a['v'+i]=()=>{const lot=prompt('Lot number');if(lot===null)return;add('vaccinations',{id:v.id,done_on:day(),lot_number:lot},'update');sync();vaccines()};
    const s=v.done_on?['card','Done '+v.done_on]:v.due_date<day()?['card red','Overdue, was due '+v.due_date]:v.due_date<=day(7)?['card amber','Due soon, '+v.due_date]:['card','Due '+v.due_date];
    return `<div class="${s[0]}"><b>${esc(v.vaccine)}</b> · ${esc(houses[v.house_id])}<br>${s[1]}<br>${v.done_on?'':btn('v'+i,'Mark done')}</div>`}).join('')+btn('back','Back','alt'),a);
}

async function all(t,f){const r=await f(sb.from('poultry_'+t).select('*').eq('farm_id',farm.id));if(r.error)throw r.error;return r.data}
const back=html=>show(html+btn('back','Back','alt'),{back:()=>home()});
async function stock(){
  show('Checking…');
  try{
    await sync();
    // compare the last two counts with what moved between them
    const check=async(name,counts,field,ins,outs)=>{
      const [now,prev]=counts;
      if(!prev)return `<div class="card"><b>${name}</b><br>Needs two counts.</div>`;
      const move=async([t,col,f])=>sum(await all(t,q=>(f?f(q):q).gt('device_time',prev.device_time).lte('device_time',now.device_time)),r=>r[col]);
      const i=await move(ins), o=await move(outs), exp=Number(prev[field])+i-o, gap=exp-now[field];
      return `<div class="card ${gap?'red':''}"><b>${name}</b><br>Last count ${prev[field]} + in ${i} − out ${o} = ${exp}<br>Counted ${now[field]} · <b>${gap>0?'Missing '+gap:gap<0?'Extra '+-gap:'Balanced'}</b><br><small>${prev.count_date||prev.entry_date} to ${now.count_date||now.entry_date}</small></div>`;
    };
    let out=await check('Eggs (trays)',await all('egg_counts',q=>q.order('device_time',{ascending:false}).limit(2)),'trays',['store_receipts','trays_received'],['sales','trays',q=>q.eq('status','valid')]);
    for(const ft of ['chick_mash','growers_mash','layers_mash']){
      const of=q=>q.eq('feed_type',ft);
      out+=await check(ft.replace('_',' ')+' (bags)',await all('feed_ledger',q=>of(q).in('entry_type',['opening','count']).order('device_time',{ascending:false}).limit(2)),'bags',['feed_ledger','bags',q=>of(q).eq('entry_type','purchase')],['feed_issues','bags',of]);
    }
    back('<b>Stock check</b>'+(queue.length?'<div class="card amber">Unsent records are not included.</div>':'')+out);
  }catch(e){back('Could not check. Connect to the internet. '+esc(e.message))}
}
async function audit(){
  show('Loading…');
  try{
    const edits=await all('audit_log',q=>q.order('changed_at',{ascending:false}).limit(30));
    let html='<b>Edits</b>'+(edits.map(a=>`<div class="card">${esc(a.table_name.replace('poultry_',''))} · ${new Date(a.changed_at).toLocaleString()} · user ${esc((a.changed_by||'').slice(0,6))}<br>${Object.keys(a.new_row).filter(k=>JSON.stringify(a.new_row[k])!==JSON.stringify(a.old_row[k])).map(k=>esc(`${k}: ${a.old_row[k]} → ${a.new_row[k]}`)).join('<br>')}</div>`).join('')||'<div class="card">None</div>')+'<b>Late entries, last 30 days</b>';
    let late='';
    for(const t of ['egg_logs','store_receipts','feed_issues','mortality'])
      for(const r of await all(t,q=>q.gte('log_date',day(-30))))
        if(Date.parse(r.logged_at)-Date.parse(r.log_date)>2*864e5||Date.parse(r.logged_at)-Date.parse(r.device_time)>864e5)
          late+=`<div class="card amber">${t.replace('_',' ')} dated ${r.log_date}, received ${new Date(r.logged_at).toLocaleString()}</div>`;
    back(html+(late||'<div class="card">None</div>'));
  }catch(e){back('Could not load. '+esc(e.message))}
}

async function every(t,f=q=>q){const out=[];for(let i=0;;i+=1000){const r=await f(sb.from('poultry_'+t).select('*').eq('farm_id',farm.id)).order('id').range(i,i+999);if(r.error)throw r.error;out.push(...r.data);if(r.data.length<1000)return out}}
const kes=n=>'KES '+Math.round(n).toLocaleString();
const line=(a,b)=>`<div style="display:flex;justify-content:space-between"><span>${a}</span><b>${b}</b></div>`;
function money(){
  const list=[['expense','Add expense',can()],['birds','Sell birds',can()],['pay','Credit payment',true],['pl','Profit & cost per tray',can()],['credit','Who owes us',can('cashier')],['voids','Recent sales: reprint or void',can()]].filter(x=>x[2]);
  const a={back:()=>home(),pay:()=>form('pay'),expense:()=>form('expense'),birds:()=>form('birds'),pl:()=>profit(0),credit,voids};
  show('<b>Money</b>'+list.map(x=>btn(x[0],x[1])).join('')+btn('back','Back','alt'),a);
}
async function report(fn){show('Working…');try{await sync();await fn()}catch(e){back('Could not load. Connect to the internet. '+esc(e.message))}}
const profit=ago=>report(async()=>{
  const d=new Date(); d.setDate(1); d.setMonth(d.getMonth()-ago);
  const from=d.toLocaleDateString('en-CA'); d.setMonth(d.getMonth()+1); const to=d.toLocaleDateString('en-CA');
  const month=col=>q=>q.gte(col,from).lt(col,to);
  const [sales,birds,exp,issues,eggs,buys]=await Promise.all([every('sales',month('sale_date')),every('bird_sales',month('sale_date')),every('expenses',month('expense_date')),every('feed_issues',month('log_date')),every('egg_logs',month('log_date')),every('feed_ledger',q=>q.eq('entry_type','purchase'))]);
  let feed=0, unpriced=false;
  for(const ft of new Set(issues.map(i=>i.feed_type))){
    const p=buys.filter(b=>b.feed_type===ft&&b.cost_kes!=null&&b.bags>0);
    if(!p.length)unpriced=true; else feed+=sum(issues.filter(i=>i.feed_type===ft),i=>i.bags)*sum(p,b=>b.cost_kes)/sum(p,b=>b.bags);
  }
  const egg=sum(sales.filter(x=>x.status==='valid'),x=>x.total_kes), bird=sum(birds,x=>x.amount_kes), other=sum(exp,x=>x.amount_kes), trays=sum(eggs,x=>x.full_trays);
  show(`<b>${from.slice(0,7)}</b>${unpriced?'<div class="card red">Some feed has no delivery cost, so profit is overstated.</div>':''}
    <div class="card">${line('Egg sales',kes(egg))}${line('Bird sales',kes(bird))}${line('Feed used',kes(feed))}${line('Other expenses',kes(other))}<hr>${line('Net profit',kes(egg+bird-feed-other))}${line('Trays collected',trays)}${line('Cost per tray',trays?kes((feed+other)/trays):'–')}</div>
    <small>Egg sales include credit not yet paid. Chick or pullet purchase cost is not included.</small><div class="grid">${btn('prev','Month before','alt')}${btn('back','Back','alt')}</div>`,{prev:()=>profit(ago+1),back:money});
});
const credit=()=>report(async()=>{
  const [sales,pays]=await Promise.all([every('sales',q=>q.eq('payment_method','credit').eq('status','valid')),every('credit_payments')]);
  const owed={}, add=(n,v)=>{const k=(n||'Unnamed').trim().toLowerCase();owed[k]=(owed[k]||0)+v};
  sales.forEach(x=>add(x.buyer_name,Number(x.total_kes))); pays.forEach(x=>add(x.buyer_name,-x.amount_kes));
  const list=Object.entries(owed).filter(x=>Math.round(x[1])).sort((a,b)=>b[1]-a[1]);
  back('<b>Who owes us</b><div class="card">'+line('Total',kes(sum(list,x=>x[1])))+'</div>'+list.map(([n,v])=>`<div class="card">${line(esc(n),kes(v))}</div>`).join(''));
});
const voids=()=>report(async()=>{
  const r=await sb.from('poultry_sales').select('*').eq('farm_id',farm.id).eq('status','valid').order('logged_at',{ascending:false}).limit(20);
  if(r.error)throw r.error;
  const a={back:money};
  r.data.forEach((x,i)=>a['x'+i]=async()=>{if(!confirm('Void receipt '+x.receipt_no+'? This cannot be undone.'))return;const u=await sb.from('poultry_sales').update({status:'void'}).eq('id',x.id);if(u.error)alert(u.error.message);voids()});
  r.data.forEach((x,i)=>a['p'+i]=()=>printReceipt(x,true));
  show('<b>Last 20 sales</b>'+r.data.map((x,i)=>`<div class="card">${esc(x.receipt_no)} · ${x.sale_date}<br>${esc(x.buyer_name)} · ${x.trays} trays · ${kes(x.total_kes)}<br>${btn('p'+i,'Reprint','alt')} ${btn('x'+i,'Void','alt')}</div>`).join('')+btn('back','Back','alt'),a);
});

function care(){
  const list=[['vac','Vaccines & treatments',true],['chk','Daily check',true],['weigh','Weigh birds',true],['treat','Add treatment',can()],['perf','Performance',can()],['pics','Mortality photos',can()]].filter(x=>x[2]);
  show('<b>Farm care</b>'+list.map(x=>btn(x[0],x[1])).join('')+btn('back','Back','alt'),{back:()=>home(),vac:vaccines,chk:dailyCheck,weigh:()=>form('weigh'),treat:()=>form('treat'),perf,pics});
}
const CHECKS=['Drinkers flushed','Footbath refilled','Litter in good condition','Ventilation / heat checked'];
function dailyCheck(){
  show(`<b>Daily check</b><label>House<select id="hs">${rows('house_status').map(h=>`<option value="${h.id}">${esc(h.name)}</option>`).join('')}</select></label>`+
    CHECKS.map((c,i)=>`<div class="card"><input type="checkbox" id="k${i}" checked style="width:24px;min-height:24px;vertical-align:middle"> ${c}</div>`).join('')+
    `<label>Lighting hours today<input id="lh" type="number" min="0" max="24" step="0.5"></label><label>Note (beak trimming, spraying, transfer)<input id="nt"></label>${btn('ok','Save')}${btn('back','Back','alt')}`,{back:care,ok:()=>{
    const hours=$('lh').value===''?null:Number($('lh').value);
    if(!$('hs').value)return alert('Add a house first');
    if(hours<0||hours>24)return alert('Lighting hours must be 0 to 24');
    const bad=CHECKS.filter((c,i)=>!$('k'+i).checked);
    add('daily_checks',{house_id:$('hs').value,log_date:day(),all_normal:!bad.length,lighting_hours:hours,notes:[bad.length?'Not done: '+bad.join(', '):'',$('nt').value.trim()].filter(Boolean).join('. ')});
    sync();home();
  }});
}
const perf=()=>report(async()=>{
  const week=col=>q=>q.gte(col,day(-6)).lte(col,day());
  const [houses,deaths,eggs,feed,weights,checks]=await Promise.all([every('houses',q=>q.eq('is_active',true)),every('mortality'),every('egg_logs',week('log_date')),every('feed_issues',week('log_date')),every('weights'),every('daily_checks',q=>q.eq('log_date',day()))]);
  const status=rows('house_status'), count=r=>r.deaths+r.culls, eggsOf=r=>r.full_trays*30+r.loose_eggs;
  const laying=status.filter(h=>h.age_days>=133), hens=sum(laying,h=>h.live_birds);
  const chart=[6,5,4,3,2,1,0].map(n=>{const d=day(-n), p=hens?Math.round(100*sum(eggs.filter(e=>e.log_date===d&&laying.some(h=>h.id===e.house_id)),eggsOf)/hens):0;
    return `<div style="display:flex;gap:8px;align-items:center"><small style="width:44px">${d.slice(5)}</small><div style="flex:1"><div style="width:${Math.min(p,100)}%;height:14px;border-radius:4px;background:#0F766E"></div></div><small style="width:36px">${p}%</small></div>`}).join('');
  back('<b>Performance</b><div class="card"><b>Lay rate, 7 days</b>'+chart+'</div>'+houses.map(h=>{
    const st=status.find(x=>x.id===h.id), mine=a=>a.filter(r=>r.house_id===h.id), d=mine(deaths), f=mine(feed), placed=h.birds_paid+h.bonus_birds;
    const kg=50*sum(f,r=>r.bags), trays=sum(mine(eggs),eggsOf)/30, days=new Set(f.map(r=>r.log_date)).size, w=mine(weights).sort((a,b)=>b.log_date.localeCompare(a.log_date))[0];
    return `<div class="card"><b>${esc(h.name)}</b>${line('Deaths and culls, 7 days',(100*sum(d.filter(r=>r.log_date>=day(-6)),count)/placed).toFixed(2)+'%')}${line('Since arrival',(100*sum(d,count)/placed).toFixed(2)+'%')}${line('Feed per bird per day',days&&st?.live_birds?Math.round(kg*1000/days/st.live_birds)+' g':'–')}${line('Feed per tray',trays?(kg/trays).toFixed(2)+' kg':'–')}${line('Last weight',w?w.average_weight_g+' g'+(w.target_weight_g?' / target '+w.target_weight_g:''):'–')}${line('Daily check today',mine(checks).length?(mine(checks).every(c=>c.all_normal)?'All normal':'Problem noted'):'Not done')}</div>`}).join(''));
});

async function printReceipt(x,copy){
  const P=window.Capacitor&&Capacitor.Plugins.SunmiPrinter;
  if(!P)return alert('Printing works only in the app on a Sunmi device.');
  const two=(a,b)=>a+' '.repeat(Math.max(1,32-a.length-String(b).length))+b, total=(x.trays*x.unit_price_kes).toLocaleString();
  const text=[farm.name,copy?'** REPRINT **':'','Receipt '+x.receipt_no,x.sale_date,x.buyer_name?'Buyer: '+x.buyer_name:'','-'.repeat(32),two(x.trays+' trays x '+x.unit_price_kes,total),two('TOTAL KES',total),two('Paid by',x.payment_method),x.payment_reference||'','-'.repeat(32),'Powered by Agrisols Systems'].filter(Boolean).join('\n')+'\n';
  try{await P.bindService();await new Promise(r=>setTimeout(r,700));await P.printText({text});await P.lineWrap({lines:4})}catch(e){alert('Print failed: '+e.message)}
}

function exportScreen(){
  const list=[['shrink','Shrinkage & audit'],['prod','House production'],['ledger','Sales & credit'],['pnl','Profit & loss'],['vet','Vet & vaccination']];
  const a={back:()=>home()};
  list.forEach(([k])=>{a[k+'c']=()=>runExport(k,'csv');a[k+'p']=()=>runExport(k,'pdf')});
  show(`<b>Export reports</b><label>From<input id="from" type="date" value="${day().slice(0,8)}01"></label><label>To<input id="to" type="date" value="${day()}"></label><label>House<select id="hf"><option value="">All houses</option>${rows('house_status').map(h=>`<option value="${h.id}">${esc(h.name)}</option>`).join('')}</select></label>`+
    list.map(([k,t])=>`<div class="card"><b>${t}</b><div class="grid">${btn(k+'c','CSV')}${btn(k+'p','PDF','alt')}</div></div>`).join('')+btn('back','Back','alt'),a);
}
async function buildReport(k,from,to,house){
  const between=col=>q=>q.gte(col,from).lte(col,to), mine=a=>house?a.filter(r=>r.house_id===house):a;
  const houses=await every('houses'), name=id=>(houses.find(h=>h.id===id)||{}).name||'';
  const dates=[];for(let t=Date.parse(from);t<=Date.parse(to);t+=864e5)dates.push(new Date(t).toISOString().slice(0,10));
  const on=(a,col,d)=>a.filter(r=>r[col]===d), r2=n=>Math.round(n*100)/100;
  if(k==='ledger'){
    const s=await every('sales',between('sale_date'));
    return {head:['Payment','Date','Receipt','Buyer','Trays','Price','KES','Status'],body:s.sort((a,b)=>a.payment_method.localeCompare(b.payment_method)||a.sale_date.localeCompare(b.sale_date)).map(x=>[x.payment_method,x.sale_date,x.receipt_no,x.buyer_name||'',x.trays,x.unit_price_kes,x.total_kes,x.status])};
  }
  if(k==='shrink'){
    const [eggs,rec,sales,issues,buys,edits]=await Promise.all([every('egg_logs',between('log_date')),every('store_receipts',between('log_date')),every('sales',between('sale_date')),every('feed_issues',between('log_date')),every('feed_ledger',between('entry_date')),every('audit_log',q=>q.gte('changed_at',from).lte('changed_at',to+'T23:59:59+03:00'))]);
    const body=dates.map(d=>{const c=sum(on(eggs,'log_date',d),r=>r.full_trays), s=sum(on(rec,'log_date',d),r=>r.trays_received);
      return [d,c,s,c-s,sum(on(sales,'sale_date',d).filter(x=>x.status==='valid'),r=>r.trays),sum(on(issues,'log_date',d),r=>r.bags),sum(on(buys,'entry_date',d).filter(x=>x.entry_type==='purchase'),r=>r.bags),edits.filter(e=>new Date(e.changed_at).toLocaleDateString('en-CA')===d).length]});
    return {head:['Date','Trays collected','Trays in store','Difference','Trays sold','Bags issued','Bags delivered','Edits'],body};
  }
  if(k==='prod'){
    const [deaths,eggs,feed]=await Promise.all([every('mortality'),every('egg_logs',between('log_date')),every('feed_issues',between('log_date'))]);
    const body=[];
    for(const d of dates)for(const h of houses.filter(h=>(!house||h.id===house)&&h.placement_date<=d)){
      const of=a=>a.filter(r=>r.house_id===h.id), placed=h.birds_paid+h.bonus_birds, today=on(of(deaths),'log_date',d), lost=sum(today,r=>r.deaths+r.culls);
      const live=placed-sum(of(deaths).filter(r=>r.log_date<=d),r=>r.deaths+r.culls), e=on(of(eggs),'log_date',d), trays=sum(e,r=>r.full_trays), kg=50*sum(on(of(feed),'log_date',d),r=>r.bags);
      const age=h.placement_age_days+(Date.parse(d)-Date.parse(h.placement_date))/864e5;
      body.push([d,h.name,live,lost,r2(100*lost/placed),trays,age>=133&&live?r2(100*sum(e,r=>r.full_trays*30+r.loose_eggs)/live):'',kg,trays?r2(kg/trays):'']);
    }
    return {head:['Date','House','Live birds','Deaths+culls','Mortality %','Trays','Lay %','Feed kg','Kg per tray'],body};
  }
  if(k==='vet'){
    const [v,d]=await Promise.all([every('vaccinations',between('done_on')),every('mortality',between('log_date'))]);
    return {head:['Date','House','Entry','Lot / number','Route','Withdrawal days','Recorded at'],body:[...mine(v).map(x=>[x.done_on,name(x.house_id),x.vaccine,x.lot_number||'',x.route||'',x.withdrawal_days==null?'':x.withdrawal_days,x.logged_at]),...mine(d).map(x=>[x.log_date,name(x.house_id),'Deaths/culls: '+x.cause,x.deaths+x.culls,'','',x.logged_at])].sort((a,b)=>a[0].localeCompare(b[0]))};
  }
  const [sales,birds,exp,issues,eggs,buys]=await Promise.all([every('sales',between('sale_date')),every('bird_sales',between('sale_date')),every('expenses',between('expense_date')),every('feed_issues',between('log_date')),every('egg_logs',between('log_date')),every('feed_ledger',q=>q.eq('entry_type','purchase'))]);
  let feed=0,missing=false;
  for(const ft of new Set(issues.map(i=>i.feed_type))){const p=buys.filter(b=>b.feed_type===ft&&b.cost_kes!=null&&b.bags>0);if(!p.length)missing=true;else feed+=sum(issues.filter(i=>i.feed_type===ft),i=>i.bags)*sum(p,b=>b.cost_kes)/sum(p,b=>b.bags)}
  const egg=sum(sales.filter(x=>x.status==='valid'),x=>x.total_kes), bird=sum(birds,x=>x.amount_kes), other=sum(exp,x=>x.amount_kes), trays=sum(eggs,x=>x.full_trays);
  return {head:['Item','Value'],body:[['Egg sales KES',r2(egg)],['Bird sales KES',r2(bird)],['Feed used KES',r2(feed)],['Other expenses KES',r2(other)],['Net profit KES',r2(egg+bird-feed-other)],['Trays collected',trays],['Cost per tray KES',trays?r2((feed+other)/trays):''],...(missing?[['Warning','Some feed has no delivery cost']]:[])]};
}
const toCsv=r=>[r.head,...r.body].map(row=>row.map(c=>{let v=String(c==null?'':c);if(typeof c==='string'&&/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'}).join(',')).join('\r\n');
async function deliver(file,base64,type){
  const P=window.Capacitor&&Capacitor.Plugins;
  if(P&&P.Filesystem){const r=await P.Filesystem.writeFile({path:file,data:base64,directory:'CACHE'});await P.Share.share({title:file,url:r.uri});return}
  const l=document.createElement('a');l.href='data:'+type+';base64,'+base64;l.download=file;l.click();
}
async function runExport(k,format){
  const from=$('from').value,to=$('to').value,house=$('hf').value;
  if(!from||!to||from>to)return alert('Check the dates');
  try{
    await sync();
    const r=await buildReport(k,from,to,house), title=`${farm.name} - ${k} - ${from} to ${to}`, file=`${k}_${from}_${to}.${format}`;
    if(format==='csv')return await deliver(file,btoa(unescape(encodeURIComponent('\ufeff'+toCsv(r)))),'text/csv');
    const doc=new jspdf.jsPDF({orientation:r.head.length>5?'landscape':'portrait'});
    doc.setFontSize(12);doc.text('Agrisols Systems: '+title,14,12);
    doc.autoTable({head:[r.head],body:r.body,startY:18,styles:{fontSize:8},headStyles:{fillColor:[15,23,42]}});
    await deliver(file,doc.output('datauristring').split(',')[1],'application/pdf');
  }catch(e){alert('Export failed: '+e.message)}
}

function shrinkImage(file){return new Promise((ok,no)=>{const i=new Image();i.onload=()=>{const k=Math.min(1,800/Math.max(i.width,i.height)),c=document.createElement('canvas');c.width=i.width*k;c.height=i.height*k;c.getContext('2d').drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(i.src);ok(c.toDataURL('image/jpeg',0.6))};i.onerror=no;i.src=URL.createObjectURL(file)})}
const pics=()=>report(async()=>{
  const r=await sb.from('poultry_photos').select('*').eq('farm_id',farm.id).order('logged_at',{ascending:false}).limit(10);
  if(r.error)throw r.error;
  back('<b>Last 10 mortality photos</b>'+r.data.map(p=>`<div class="card">${new Date(p.logged_at).toLocaleString()}<img src="${esc(p.image)}" alt="" style="width:100%;border-radius:8px"></div>`).join(''));
});
const hash=async p=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(device+p)))).join('.');
function setPin(){
  const p=prompt('New 4-digit PIN for this phone');
  if(p===null)return;
  if(!/^\d{4}$/.test(p))return alert('Use 4 digits');
  hash(p).then(h=>{save('pin',h);alert('PIN set')});
}
function lock(next){
  $('nav').innerHTML='';
  show(`<label>Enter PIN<input id="pn" type="password" inputmode="numeric" maxlength="4"></label>${btn('ok','Unlock')}${btn('out','Forgot PIN: sign out','alt')}`,{out:logout,ok:async()=>await hash($('pn').value)===load('pin')?next():alert('Wrong PIN')});
}
const staff=()=>report(async()=>{
  const r=await sb.rpc('poultry_staff',{p_farm:farm.id});
  if(r.error)throw r.error;
  const set=async(email,role)=>{const x=await sb.rpc('poultry_set_staff',{p_farm:farm.id,p_email:email,p_role:role});if(x.error)return alert(x.error.message);staff()};
  const a={back:()=>home(),ok:()=>set($('se').value,$('sr').value)};
  r.data.forEach((m,i)=>a['d'+i]=()=>{if(confirm('Remove '+m.email+' from this farm, including in Farm Diary?'))set(m.email,'remove')});
  show('<b>Staff</b>'+r.data.map((m,i)=>`<div class="card">${esc(m.email)}<br>${esc(m.role)}<br>${btn('d'+i,'Remove','alt')}</div>`).join('')+`<label>Email of their login<input id="se" type="email"></label><label>Role<select id="sr">${['attendant','storekeeper','seller','cashier','manager'].map(x=>`<option>${x}</option>`).join('')}</select></label>${btn('ok','Add or change role')}${btn('back','Back','alt')}`,a);
});
const fix=()=>report(async()=>{
  const list=[];
  for(const [t,col,label] of [['egg_logs','full_trays','Trays collected'],['store_receipts','trays_received','Trays in store'],['feed_issues','bags','Feed bags'],['mortality','deaths','Deaths']])
    for(const r of await every(t,q=>q.eq('log_date',day())))list.push({t,col,label,r});
  const names=Object.fromEntries(rows('house_status').map(h=>[h.id,h.name])), a={back:()=>home()};
  list.forEach((x,i)=>a['f'+i]=async()=>{
    const v=prompt('Correct '+x.label,x.r[x.col]); if(v===null)return;
    const n=Number(v); if(v.trim()===''||!(n>=0)||(x.col!=='bags'&&!Number.isInteger(n)))return alert('Enter a valid number');
    const u=await sb.from('poultry_'+x.t).update({[x.col]:n}).eq('id',x.r.id); if(u.error)return alert(u.error.message);
    await refresh(); fix();
  });
  show("<b>Today's entries</b>"+(list.map((x,i)=>`<div class="card">${x.label}: <b>${x.r[x.col]}</b> · ${esc(names[x.r.house_id])}<br>${btn('f'+i,'Correct','alt')}</div>`).join('')||'<div class="card">None yet</div>')+btn('back','Back','alt'),a);
});

if(CONFIG.url.startsWith('PASTE'))show('Add your Supabase URL and anon key in config.js, then build again.');
else{
  sb=supabase.createClient(CONFIG.url,CONFIG.key);
  addEventListener('online',()=>sync());
  const start=()=>!user?login():farm?home(true):pickFarm();
  let away=0; document.addEventListener('visibilitychange',()=>{if(document.hidden)away=Date.now();else if(away&&Date.now()-away>12e4&&user&&load('pin'))lock(()=>home(true))});
  user&&load('pin')?lock(start):start();
}
