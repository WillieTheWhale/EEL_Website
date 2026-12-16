/* EEL research network. Loads existing rendered website cards; no copied roster or descriptions. */
(() => {
"use strict";
if (window.EELNetwork) return;
const categories = [
  "Applied Engineering",
  "Electronic Prototyping",
  "Biomedical Sensors",
  "Robotics",
  "Real-World 3D Modeling",
  "Augmented & Virtual Reality",
  "Autonomous Vehicles",
  "Environmental Sensing"
];
const categoryByTitle = {
  "Boundary-Aware Redirected Walking in Virtual Reality": 5,
  "Scalable 3D Environment Optimization": 4,
  "Interactive 3D Heritage Explorer": 4,
  "PAWS: SPOT Assistive Navigation Robot": 3,
  "Recreating Fred Brooks’s Office in Virtual Reality": 4,
  "Finger-Position Optimization for Swimming": 2,
  "Hand-Position Tracking Glove": 2,
  "Biologically Driven Autonomous Vehicle Research": 6,
  "Acoustic Communication for an Underwater Manta Ray Robot Swarm": 3,
  "Mixed-Reality Motorcycle Assembly Training": 5,
  "Augmented Aurality": 1,
  "30-Channel Wavemaker Control Interface": 0,
  "RAMPA: Robotic Augmented Reality for Machine Programming by Demonstration": 3,
  "Uncovering Hidden Mines in Liberia": 7,
  "AI Research Discovery Platform": 4,
  "Dorsiflexion and Corticomuscular Coherence Measurement System": 2,
  "Virtual Chemistry Lab": 5,
  "Floating Holographic Display": 1,
  "Generative AI for Immersive 360° Environments": 5,
  "Remote PIV System for Measuring Iceberg Melt": 7,
  "Low-Cost CTD Sensors for Oceanography": 7,
  "FloodLens": 4,
  "RC Vehicle Dynamics": 0,
  "Ocular Response Impairment Screening": 2,
  "Under-Display Gaze Tracking": 1,
  "Multi-Camera Court Line Calling System": 1,
  "Heatmapping Car Buffing": 0
};
const majorPalette = {
  "AS": [
    "Applied Sciences",
    "#a9b0bc"
  ],
  "MAT": [
    "APS – Materials Engineering Track",
    "#a2e06b"
  ],
  "BME": [
    "Biomedical Engineering",
    "#f4ad59"
  ],
  "BUS": [
    "Business Administration",
    "#f1d46b"
  ],
  "CHEM": [
    "Chemistry",
    "#8bdbcc"
  ],
  "BIOC": [
    "Chemistry – Biochemistry Track",
    "#f09dd3"
  ],
  "CE": [
    "Computer Engineering",
    "#be91fa"
  ],
  "CS": [
    "Computer Science",
    "#73bff4"
  ],
  "DS": [
    "Data Science",
    "#4bd6b0"
  ],
  "ECON": [
    "Economics",
    "#e88783"
  ],
  "MATH": [
    "Mathematics",
    "#bba5fa"
  ],
  "AM": [
    "Mathematics – Applied Option",
    "#a0a8ff"
  ],
  "MAD": [
    "Media Arts, Design and Technology",
    "#ec9cf4"
  ],
  "PHY": [
    "Physics",
    "#f6d99e"
  ],
  "EP": [
    "Physics – Engineering Physics Option",
    "#cf9b75"
  ],
  "STAT": [
    "Statistics and Analytics",
    "#87d6f4"
  ],
  "HS": [
    "High school research intern",
    "#B94F64"
  ]
};
// Optional data-network-category on a project article overrides the mapping above.
// For new projects without a category, use Applied Engineering until classified.
const aliases = [
 [/\bapplied sciences\b.*\bmaterials engineering\b/i,'MAT'], [/\bmaterials engineering\b/i,'MAT'],
 [/\bbiomedical engineering\b/i,'BME'], [/\bcomputer engineering\b/i,'CE'],
 [/\bcomputer science\b/i,'CS'], [/\bdata science\b/i,'DS'],
 [/\bmedia arts,? design and technology\b|\bmadtech\b/i,'MAD'],
 [/\bapplied mathematics\b|mathematics\s*[–-]\s*applied option/i,'AM'],
 [/\bengineering physics\b|physics\s*[–-]\s*engineering physics option/i,'EP'],
 [/\bbiochemistry\b/i,'BIOC'], [/\bstatistics(?: and analytics)?\b/i,'STAT'],
 [/\b(?:business administration|business)\b/i,'BUS'], [/\beconomics\b/i,'ECON'],
 [/\bchemistry\b/i,'CHEM'], [/\b(?:mathematics|math)\b/i,'MATH'],
 [/\bphysics\b/i,'PHY'], [/\bapplied sciences\b/i,'AS']
];
const norm=s=>String(s||'').normalize('NFKC').replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[‐‑–—]/g,'-').replace(/\s+/g,' ').trim().toLowerCase();
const byTitle=new Map(Object.entries(categoryByTitle).map(([k,v])=>[norm(k),v]));
const $=(sel,root=document)=>root.querySelector(sel), $$=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
const text=(el)=>el?.textContent.trim()||'';
function el(tag,cls,content){const e=document.createElement(tag);if(cls)e.className=cls;if(content!==undefined)e.textContent=content;return e;}
function button(label,fn,cls){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;}
const NS='http://www.w3.org/2000/svg';
function svg(tag,attrs={},parent){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(parent)parent.append(e);return e;}
const C={x:750,y:431}, TAU=Math.PI*2;
let viewW=1500,viewH=862,logoRadius=160,desktopCenter,centerGlass,centerText,headingStats,headingTotal,resizeFrame;
let root,graph,mobile,detail,legend,dialog,cardBody,cardType,cardBack,cardClose,medallion,logoUrl,logoFocus;
let projects=[],students=[],nodes=new Map(),edges=[],positions=new Map(),selection='',majorFilter='',mobileBranch='',history=[],previousFocus=null,opened=false,inerted=[];
function extractMajors(details,hs){if(hs)return ['HS'];let rest=details.split('·')[0],out=[];for(const [re,id] of aliases){if(re.test(rest)){out.push(id);rest=rest.replace(re,' ');}}if(rest.replace(/\band\b|\bwith\b|[\s,&/–-]/gi,'')) { /* display the site's full major text in the center and card */ }return [...new Set(out)];}
function readData(){
 const page=$('[data-page="projects"]'), people=$('[data-page="people"]');
 if(!page||!people)return false;
 const p=[];
 for(const [selector,status] of [['#current-projects','Current project'],['#projects-in-development','In development']]){
   const section=$(selector,page);if(!section)continue;
   for(const article of $$('article',section)){
     const title=text($('h3',article));if(!title)continue;
     const override=article.dataset.networkCategory;
     const cat=override!==undefined?categories.findIndex(c=>norm(c)===norm(override)):(byTitle.get(norm(title))??-1);
     if(cat<0)console.warn('[EEL network] Assign a research area to:',title);
     p.push({id:'p'+p.length,title,status,cat:cat<0?0:cat,source:article,photo:$('img',article)?.getAttribute('src')||''});
   }
 }
 if(!p.length)return false;
 const lookup=new Map(p.map(x=>[norm(x.title),x.id]));const s=[];
 const sections=$$('.people-section',people).filter(x=>/^(current undergraduate research engineers|high school research interns)$/i.test(text($('.people-section-title',x))));
 for(const section of sections){const hs=/high school/i.test(text($('.people-section-title',section)));
   for(const card of $$('.person-card',section)){
     const name=text($('.person-name',card));if(!name)continue;
     const assigned=[...new Set($$('.member-project-entry .person-bio',card).map(x=>lookup.get(norm(text(x)))).filter(Boolean))];
     if(!assigned.length)continue;
     const details=text($('.person-details',card));const grad=text($('.person-graduation',card));const parts=details.split('·').map(x=>x.trim());
     s.push({id:'s'+s.length,title:name,source:card,projects:assigned,majors:extractMajors(details,hs),major:hs?'High school research intern':parts[0],year:hs?grad:[parts.slice(1).join(' · '),grad.match(/\b\d{4}\b/)?.[0]].filter(Boolean).join(' · '),hs});
   }
 }
 projects=p;students=s;nodes=new Map([...categories.map((title,i)=>['c'+i,{id:'c'+i,title,cat:i}]),...p.map(x=>[x.id,x]),...s.map(x=>[x.id,x])]);
 return true;
}
const pIn=i=>projects.filter(p=>p.cat===i), team=id=>students.filter(s=>s.projects.includes(id));
function layout(){
 positions=new Map([['logo',C]]);edges=[];
 const xMax=Math.max(logoRadius+150,(Math.min(C.x,viewW-C.x)-28)*.82), yMax=Math.max(logoRadius+100,Math.min(C.y-30,viewH-C.y-112));
 const catX=Math.min(xMax-110,Math.max(logoRadius+65,xMax*.39)),catY=Math.min(yMax-85,Math.max(logoRadius+52,yMax*.52));
 const projectX=catX+(xMax-catX)*.45,projectY=catY+(yMax-catY)*.49;
 const put=(id,a,rx,ry)=>positions.set(id,{x:C.x+rx*Math.cos(a),y:C.y+ry*Math.sin(a)});
 const angles=new Map();
 // Eight fixed research areas; project count controls each sector's width.
 const weights=categories.map((_,i)=>Math.max(2,pIn(i).length+1));const sum=weights.reduce((a,b)=>a+b,0);let a=-Math.PI/2-TAU*weights[0]/sum/2;
 categories.forEach((_,i)=>{const span=TAU*weights[i]/sum,mid=a+span/2;put('c'+i,mid,catX,catY);edges.push(['logo','c'+i,'cat']);
   const list=pIn(i);list.forEach((p,j)=>{const pa=mid+((j+.5)/list.length-.5)*span*.84;angles.set(p.id,pa);put(p.id,pa,projectX,projectY);edges.push(['c'+i,p.id,'proj']);});a+=span;});
 // One node per person, anchored to the first current project; other assignments are cross-links.
 for(const p of projects){const list=students.filter(s=>s.projects[0]===p.id);const pa=angles.get(p.id);list.forEach((s,j)=>{const offset=(j-(list.length-1)/2)*.050;put(s.id,pa+offset,xMax,yMax);});}
 for(const s of students)for(const p of s.projects)edges.push([p,s.id,'student']);
 // Separate crowded outer nodes without changing the hierarchy or introducing duplicated people.
 for(let pass=0;pass<45;pass++)for(let i=0;i<students.length;i++)for(let j=i+1;j<students.length;j++){
   const A=positions.get(students[i].id),B=positions.get(students[j].id);let dx=B.x-A.x,dy=B.y-A.y,d=Math.hypot(dx,dy);if(d<.01){dx=1;dy=0;d=1;}if(d<21){const shift=(21-d)*.53;A.x-=dx/d*shift;A.y-=dy/d*shift;B.x+=dx/d*shift;B.y+=dy/d*shift;}}
 for(const s of students){const p=positions.get(s.id);p.x=Math.max(18,Math.min(viewW-18,p.x));p.y=Math.max(18,Math.min(viewH-100,p.y));}
}
const measure=document.createElement('canvas').getContext('2d');
function wrap(str,size,width,weight=500){if(measure)measure.font=`${weight} ${size}px Inter, Arial, sans-serif`;const lines=[];let line='';for(const word of str.split(/\s+/)){const next=line?line+' '+word:word;if(line&&(measure?measure.measureText(next).width:next.length*size*.55)>width){lines.push(line);line=word;}else line=next;}if(line)lines.push(line);return lines;}
function textSvg(parent,x,y,str,cls,size){const t=svg('text',{x,y,'text-anchor':'middle',class:cls,'font-size':size},parent);t.textContent=str;return t;}
function activate(g,id,label,fn){g.dataset.id=id;g.setAttribute('class','eel-net-node '+(id==='logo'?'eel-net-logo':id[0]==='c'?'eel-net-category':id[0]==='p'?'eel-net-project':'eel-net-student'));g.setAttribute('tabindex','0');g.setAttribute('role','button');g.setAttribute('aria-label',label);g.addEventListener('click',e=>{e.stopPropagation();fn();});g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();fn();}});svg('title',{},g).textContent=label;}
function draw(){
  graph.replaceChildren();
 layout();

 const defs=svg('defs',{},graph);
   const glassGradient=svg('linearGradient',{
     id:'eel-net-category-glass',
     x1:'0%',y1:'0%',
     x2:'0%',y2:'100%'
 },defs);

 svg('stop',{
     offset:'0%',
     class:'eel-net-glass-top'
 },glassGradient);

 svg('stop',{
     offset:'40%',
     class:'eel-net-glass-middle'
 },glassGradient);

 svg('stop',{
     offset:'100%',
     class:'eel-net-glass-bottom'
 },glassGradient);
 const mask=svg('mask',{
     id:'eel-net-center-mask',
     maskUnits:'userSpaceOnUse',
     x:0,y:0,width:viewW,height:viewH
 },defs);

 svg('rect',{
     x:0,y:0,width:viewW,height:viewH,
     fill:'white'
 },mask);

 svg('circle',{
     cx:C.x,cy:C.y,r:logoRadius,
     fill:'black'
 },mask);
 // Mask connection lines inside all node circles.
 for(const [id,n] of nodes){
     const p=positions.get(id);
     const radius=id[0]==='c'?47:
                  id[0]==='p'?10.3:7.3;

     svg('circle',{
         cx:p.x,
         cy:p.y,
         r:radius,
         fill:'black'
     },mask);
 }
 const layer=svg('g',{
     mask:'url(#eel-net-center-mask)'
 },graph);
 for(const [from,to,kind] of edges){const a=positions.get(from),b=positions.get(to);const path=svg('path',{d:`M${a.x} ${a.y} L${b.x} ${b.y}`,class:`eel-net-edge eel-net-edge-${kind}`,'data-a':from,'data-b':to},layer);}
 for(const [id,n] of nodes){const p=positions.get(id),g=svg('g',{},graph);const cat=id[0]==='c',proj=id[0]==='p';activate(g,id,cat?`${n.title} · ${pIn(n.cat).length} projects`:proj?`${n.title} · ${n.status}`:`${n.title} · ${n.major}`,()=>select(id));
   if(cat){svg('circle',{cx:p.x,cy:p.y,r:47,class:'eel-net-category-disc'},g);let lines=wrap(n.title,12.5,83,600);lines.forEach((line,i)=>textSvg(g,p.x,p.y-5+(i-(lines.length-1)/2)*14,line,'eel-net-category-label',12.5));textSvg(g,p.x,p.y+25,`${pIn(n.cat).length} ${pIn(n.cat).length===1?'project':'projects'}`,'eel-net-muted-text',10.5);}
   else if(proj){svg('circle',{cx:p.x,cy:p.y,r:19,fill:'transparent'},g);svg('circle',{cx:p.x,cy:p.y,r:10.3,class:n.status==='Current project'?'eel-net-current':'eel-net-developing'},g);}
   else {const colors=n.majors.map(m=>majorPalette[m][1]);if(!colors.length)colors.push('#a9b0bc');svg('circle',{cx:p.x,cy:p.y,r:15,fill:'transparent'},g);if(colors.length===1)svg('circle',{cx:p.x,cy:p.y,r:7.3,fill:colors[0],class:'eel-net-student-disc'},g);else{colors.forEach((color,i)=>{const a=TAU*i/colors.length-Math.PI/2,b=TAU*(i+1)/colors.length-Math.PI/2;const r=7.3;svg('path',{d:`M${p.x},${p.y} L${p.x+r*Math.cos(a)},${p.y+r*Math.sin(a)} A${r},${r} 0 ${b-a>Math.PI?1:0},1 ${p.x+r*Math.cos(b)},${p.y+r*Math.sin(b)} Z`,fill:color},g);});svg('circle',{cx:p.x,cy:p.y,r:7.3,fill:'none',class:'eel-net-student-disc'},g);}}
 }
 updateCenter();applyHighlight();
}
function centerClick(){if(selection||majorFilter){reset();}else closeNetwork();}
function centerLines(){const n=nodes.get(selection);if(!n)return [];return [{value:n.title,kind:'name'},...(selection[0]==='s'?[{value:n.major,kind:'major'},{value:n.year,kind:'year'}].filter(x=>x.value):[])];}
function updateCenter(){
 if(!desktopCenter)return;
  centerText.hidden=!selection;
 centerText.replaceChildren();
 desktopCenter.setAttribute('aria-label',selection?'Clear selection':'Return to homepage');
 if(selection){for(const item of centerLines())centerText.append(el('span',`eel-net-center-${item.kind}`,item.value));
 const name=$('.eel-net-center-name',centerText);if(name)name.style.fontSize=`${Math.max(13,Math.min(26,logoRadius*.15, 52-Math.sqrt(name.textContent.length)*3.4))}px`;}
 detail.replaceChildren();if(selection)detail.append(button('More information',()=>openCard(selection),'eel-net-more'));
 const count=k=>text($(`[data-eel-count="${k}"]`));
 const people=$('[data-page="people"]');
 const hs=people?$$('.people-section',people).find(x=>/high school research interns/i.test(text($('.people-section-title',x)))):null;
 const undergrads=count('students'),majors=count('majors'),interns=hs?$$('.person-card',hs).length:0;
 const departments=people?$$('.collaborators-section .collaborator-card',people).length:0;

 headingTotal.innerHTML=`<span>${projects.length}</span> Research Projects`;

 headingStats.innerHTML=`
     <span>${undergrads}</span> Undergraduates · <span>${interns}</span> High School Interns
     <br>
     <span>${majors}</span> Academic Majors · <span>${departments}</span> Collaborating Departments
 `;
}
function resizeGraph(){
 if(!opened)return;
 const rect=medallion.getBoundingClientRect();viewW=root.clientWidth;viewH=root.clientHeight;
 if(!viewW||!viewH)return;
 logoRadius=(rect.width||Math.min(320,Math.max(180,viewW*.22)))/2;
 C.x=viewW/2;C.y=viewH/2;
 if(rect.width&&rect.height&&Math.abs(rect.left+rect.width/2-viewW/2)<10&&Math.abs(rect.top+rect.height/2-viewH/2)<30){C.x=rect.left+rect.width/2;C.y=rect.top+rect.height/2;}
 desktopCenter.style.setProperty('--eel-center-size',`${logoRadius*2}px`);desktopCenter.style.left=`${C.x}px`;desktopCenter.style.top=`${C.y}px`;
 graph.setAttribute('viewBox',`0 0 ${viewW} ${viewH}`);draw();
}
function activeIds(){if(!selection&&!majorFilter)return null;const ids=new Set(['logo']);let p=[],s=[];
 if(majorFilter){s=students.filter(x=>x.majors.includes(majorFilter));p=projects.filter(x=>s.some(y=>y.projects.includes(x.id)));}
 else if(selection[0]==='c'){p=pIn(+selection.slice(1));s=students.filter(x=>x.projects.some(id=>p.some(y=>y.id===id)));ids.add(selection);}
 else if(selection[0]==='p'){p=[nodes.get(selection)];s=team(selection);}
 else{s=[nodes.get(selection)];p=projects.filter(x=>s[0].projects.includes(x.id));}
 for(const x of p){ids.add(x.id);ids.add('c'+x.cat);}for(const x of s)ids.add(x.id);return ids;
}
function applyHighlight(){const ids=activeIds();for(const n of $$('.eel-net-node',graph))n.classList.toggle('eel-net-dim',!!ids&&!ids.has(n.dataset.id));for(const e of $$('.eel-net-edge',graph))e.classList.toggle('eel-net-dim',!!ids&&!(ids.has(e.dataset.a)&&ids.has(e.dataset.b)));for(const b of $$('button',legend)){b.setAttribute('aria-pressed',String(b.dataset.major===majorFilter));b.classList.toggle('eel-net-filter-dim',!!majorFilter&&b.dataset.major!==majorFilter);}}
function select(id){selection=selection===id?'':id;majorFilter='';if(!selection)mobileBranch='';else if(id[0]!=='s')mobileBranch=id;updateCenter();applyHighlight();renderMobile();}
function reset(){selection='';majorFilter='';mobileBranch='';updateCenter();applyHighlight();renderMobile();}
function renderLegend(){legend.replaceChildren();for(const [k,[label,color]] of Object.entries(majorPalette)){if(k==='HS'&&!students.some(s=>s.hs))continue;const b=button(label,()=>{if(majorFilter===k)reset();else{majorFilter=k;selection='';mobileBranch='';updateCenter();applyHighlight();renderMobile();}},'eel-net-filter');b.dataset.major=k;b.setAttribute('aria-pressed','false');const swatch=el('span','eel-net-swatch');swatch.style.backgroundColor=color;b.prepend(swatch);legend.append(b);}}
function renderMobile(){mobile.replaceChildren();const center=button('',centerClick,'eel-net-mobile-center');if(selection){for(const l of centerLines())center.append(el('span',`eel-net-center-${l.kind}`,l.value));center.setAttribute('aria-label','Clear selection');}else{const glass=makeMedallionGlass();center.append(glass);center.setAttribute('aria-label','Return to homepage');}mobile.append(center);
 const list=el('div','eel-net-mobile-list');const allowed=activeIds();const add=(id,label)=>{const b=button(label,()=>select(id),'eel-net-mobile-node');if(id===selection)b.setAttribute('aria-pressed','true');list.append(b);};
 if(!mobileBranch){for(let i=0;i<categories.length;i++){const count=pIn(i).filter(p=>!majorFilter||allowed?.has(p.id)).length;if(count||!majorFilter)add('c'+i,`${categories[i]} · ${count} projects`);}}
 else if(mobileBranch[0]==='c'){mobile.append(button('← All research areas',reset,'eel-net-mobile-back'));for(const p of pIn(+mobileBranch.slice(1)))add(p.id,p.title);}
 else{const p=nodes.get(mobileBranch);mobile.append(button('← '+categories[p.cat],()=>select('c'+p.cat),'eel-net-mobile-back'));for(const s of team(p.id))add(s.id,s.title);}
 mobile.append(list);
}
function cleanClone(source){const clone=source.cloneNode(true);for(const e of [clone,...$$('*',clone)]){e.removeAttribute('id');e.removeAttribute('inert');e.removeAttribute('aria-hidden');e.removeAttribute('data-eel-tabindex');if(e.getAttribute('tabindex')==='-1')e.removeAttribute('tabindex');if(e.tagName==='IMG')e.loading='eager';}return clone;}
function makeMedallionGlass(){const original=$('.medallion-glass-container',medallion);if(original){const clone=cleanClone(original);clone.style.removeProperty('box-shadow');return clone;}const fallback=el('div','medallion-glass-container');const img=el('img','eel-logo-img');img.src=logoUrl;img.alt='EEL';fallback.append(img);return fallback;}
function relatedButton(id){return button(nodes.get(id).title,()=>openCard(id),'eel-net-related');}
function cardSection(label){const section=el('section','eel-net-project-section');section.append(el('h3','eel-net-related-heading',label));cardBody.append(section);return section;}
function renderCard(id){const n=nodes.get(id);if(!n)return;cardBody.replaceChildren();cardBody.classList.toggle('eel-net-student-body',id[0]==='s');cardType.textContent=id[0]==='s'?'Student':id[0]==='p'?n.status:'Research area';cardBack.hidden=history.length<2;
 if(id[0]==='s'){
   const clone=cleanClone(n.source);clone.classList.add('eel-net-person-card');
   for(const entry of $$('.member-project-entry',clone)){const name=$('.person-bio',entry),p=projects.find(p=>norm(p.title)===norm(text(name)));if(p&&name){const link=relatedButton(p.id);link.className='person-bio eel-net-person-project';name.replaceChildren(link);}}
   cardBody.append(clone);
 }else if(id[0]==='p'){
   const clone=cleanClone(n.source);const media=$('.research-entry-media',clone),copy=$('.research-entry-copy',clone),collab=$('.research-collaboration',clone),links=$$('.research-link',clone);
   cardBody.append(el('h2','eel-net-project-title',n.title));if(media)cardBody.append(media);if(copy)cardBody.append(copy);
   if(collab){const section=cardSection('Collaboration');for(const strong of $$('strong',collab))strong.remove();section.append(el('p',null,text(collab)));}
     if(links.length){const section=cardSection('Publications');for(const link of links)section.append(link);}
   const section=cardSection('Project Team');const members=team(id);if(members.length){for(const student of members)section.append(relatedButton(student.id));}else section.append(el('p',null,'No student team listed.'));
 }else{cardBody.append(el('h2',null,n.title));for(const p of pIn(n.cat))cardBody.append(relatedButton(p.id));}
 cardBody.scrollTop=0;
}
function openCard(id){if(!nodes.has(id))return;if(!dialog.open){history=[id];renderCard(id);dialog.showModal();}else{history.push(id);renderCard(id);}cardClose.focus();}
function closeNetwork(){if(!opened)return;if(dialog.open)dialog.close();root.hidden=true;opened=false;for(const item of inerted)item.inert=false;inerted=[];document.body.classList.remove('eel-network-open');if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});}
function openNetwork(){if(opened)return;if(!readData()){console.warn('[EEL network] Project/member pages are not yet available.');return;}previousFocus=document.activeElement;opened=true;selection='';majorFilter='';mobileBranch='';root.hidden=false;document.body.classList.add('eel-network-open');inerted=Array.from(document.body.children).filter(x=>x!==root&&!x.inert&&!['SCRIPT','STYLE','LINK'].includes(x.tagName));for(const item of inerted)item.inert=true;resizeGraph();renderLegend();renderMobile();updateCenter();applyHighlight();root.focus({preventScroll:true});}
function mount(){if(root)return true;medallion=$('#centralMedallion');if(!medallion)return false;logoUrl=$('.eel-logo-img',medallion)?.src||new URL('EELRedraw.svg',document.baseURI).href;
 root=el('section','eel-network');root.id='eelNetwork';root.hidden=true;root.tabIndex=-1;root.setAttribute('aria-label','EEL research network');
 const headings=el('div','eel-net-headings');const left=el('div','eel-net-heading-left');left.append(el('p','eel-net-kicker','Experimental Engineering Lab'),el('h1','eel-net-heading-title','Explore the research network'));const right=el('div','eel-net-heading-right');headingTotal=el('p','eel-net-heading-total');headingStats=el('p','eel-net-heading-stats');right.append(headingTotal,headingStats);headings.append(left,right);
 const wrapper=el('div','eel-net-graph');graph=svg('svg',{viewBox:'0 0 1500 862','aria-label':'Research categories, projects and students'},wrapper);graph.addEventListener('click',()=>reset());
 desktopCenter=button('',centerClick,'eel-net-center-medallion');
 centerText=el('div','eel-net-center-text');
 desktopCenter.append(centerText);
 wrapper.append(desktopCenter);
 window.addEventListener('resize',()=>{if(opened){cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(resizeGraph);}});
 mobile=el('div','eel-net-mobile');detail=el('div','eel-net-detail');detail.setAttribute('aria-live','polite');legend=el('div','eel-net-legend');legend.setAttribute('aria-label','Filter by academic major');root.append(headings,wrapper,mobile,detail,legend);
 dialog=el('dialog','eel-net-dialog');dialog.setAttribute('aria-label','Research information');const frame=el('div','eel-net-card-frame');const top=el('div','eel-net-card-top');cardType=el('span','eel-net-card-type');cardClose=button('×',()=>dialog.close(),'eel-net-card-close');cardClose.setAttribute('aria-label','Close information');top.append(cardType,cardClose);cardBody=el('div','eel-net-card-body');const footer=el('div','eel-net-card-footer');cardBack=button('Back',()=>{if(history.length>1){history.pop();renderCard(history.at(-1));}},'eel-net-card-button');footer.append(cardBack,button('Close',()=>dialog.close(),'eel-net-card-button'));frame.append(top,cardBody,footer);dialog.append(frame);root.append(dialog);document.body.append(root);
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});dialog.addEventListener('close',()=>{history=[];$('.eel-net-more',root)?.focus({preventScroll:true});});
 root.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open){if(selection||majorFilter)reset();else closeNetwork();}});
 // No visible hint, button, link, or label is added to the traditional homepage.
  const desktopMode = window.matchMedia(
     '(min-width: 851px) and (min-height: 651px) and (hover: hover) and (pointer: fine)'
 );

 const updateDesktopMode = () => {
     medallion.tabIndex = desktopMode.matches ? 0 : -1;
     if (!desktopMode.matches && opened) closeNetwork();
 };

 const openFromLogo = e => {
     if (!desktopMode.matches) return;
     if ($('#expandedOverlay')?.classList.contains('active')) return;
     e.preventDefault();
     e.stopImmediatePropagation();
     openNetwork();
 };

 medallion.addEventListener('click', openFromLogo, true);
 medallion.addEventListener('keydown', e => {
     if (e.key === 'Enter' || e.key === ' ') openFromLogo(e);
 }, true);

 desktopMode.addEventListener('change', updateDesktopMode);
 updateDesktopMode();
 return true;
}
window.EELNetwork={open(){if(mount())openNetwork();},close:closeNetwork,refresh(){if(opened&&readData()){selection='';majorFilter='';mobileBranch='';resizeGraph();renderLegend();renderMobile();updateCenter();applyHighlight();}}};
function init(){if(!mount()){const observer=new MutationObserver(()=>{if(mount())observer.disconnect();});observer.observe(document.body,{childList:true,subtree:true});}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
