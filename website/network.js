/* EEL research network. Loads existing rendered website cards; no copied roster or descriptions. */
(() => {
"use strict";
if (window.EELNetwork) return;
const categories = [
  "Applied Engineering",
  "Electronic Prototyping",
  "Biomedical Sensors",
  "Robotics & Vehicles",
  "Real-World 3D Modeling",
  "Augmented & Virtual Reality",
  "AI & Data Systems",
  "Environmental Research"
];

const categoryByTitle = {
  "Finger-Position Optimization for Swimming": 0,
  "30-Channel Wavemaker Control Interface": 0,
  "Heatmapping Car Buffing": 0,

  "Augmented Aurality": 1,
  "Under-Display Gaze Tracking": 1,
  "Floating Holographic Display": 1,

  "Hand-Position Tracking Glove": 2,
  "Dorsiflexion and Corticomuscular Coherence Measurement System": 2,
  "Ocular Response Impairment Screening": 2,

  "PAWS: SPOT Assistive Navigation Robot": 3,
  "Biologically Driven Autonomous Vehicle Research": 3,
  "Acoustic Communication for an Underwater Manta Ray Robot Swarm": 3,
  "RAMPA: Robotic Augmented Reality for Machine Programming by Demonstration": 3,
  "RC Vehicle Dynamics": 3,

  "Scalable 3D Environment Optimization": 4,
  "Interactive 3D Heritage Explorer": 4,
  "Recreating Fred Brooks’s Office in Virtual Reality": 4,

  "Boundary-Aware Redirected Walking in Virtual Reality": 5,
  "Mixed-Reality Motorcycle Assembly Training": 5,
  "Virtual Chemistry Lab": 5,
  "Generative AI for Immersive 360° Environments": 5,

  "Multi-Camera Court Line Calling System": 6,
  "AI Research Discovery Platform": 6,
  "Nepal Interview Transcription and Translation": 6,

  "Remote PIV System for Measuring Iceberg Melt": 7,
  "Uncovering Hidden Mines in Liberia": 7,
  "Opportunities to Combat Marine Debris Using U.S. Technology": 7,
  "Low-Cost CTD Sensors for Oceanography": 7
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
    "NEURO": [
    "Neuroscience",
    "#359B78"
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
 [/\bneuroscience\b/i,'NEURO'],
 [/\bengineering physics\b|physics\s*[–-]\s*engineering physics option/i,'EP'],
 [/\bbiochemistry\b/i,'BIOC'], [/\bstatistics(?: and analytics)?\b/i,'STAT'],
 [/\b(?:business administration|business)\b/i,'BUS'], [/\beconomics\b/i,'ECON'],
 [/\bchemistry\b/i,'CHEM'], [/\b(?:mathematics|math)\b/i,'MATH'],
 [/\bphysics\b/i,'PHY'], [/\bapplied sciences\b/i,'AS']
];
const norm=s=>String(s||'').normalize('NFKC').replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[‐‑–—]/g,'-').replace(/\s+/g,' ').trim().toLowerCase();
const byTitle=new Map(Object.entries(categoryByTitle).map(([k,v])=>[norm(k),v]));
  const courseColor = '#D4A853';

const courseByTitle = new Map(Object.entries({
    'Remote PIV System for Measuring Iceberg Melt': {
        'COMP 290': ['Fall 2026']
    },
    'Dorsiflexion and Corticomuscular Coherence Measurement System': {
        'COMP 290': ['Fall 2026']
    },
    'Finger-Position Optimization for Swimming': {
        'COMP 290': ['Fall 2026']
    },
    'Biologically Driven Autonomous Vehicle Research': {
        'COMP 290': ['Fall 2026'],
        'COMP 495': ['Fall 2025']
    },
    'PAWS: SPOT Assistive Navigation Robot': {
        'COMP 293': ['Spring 2026']
    },
    'Boundary-Aware Redirected Walking in Virtual Reality': {
        'COMP 495': ['Spring 2026', 'Fall 2026'],
        'RELI 283': ['Fall 2026']
    },
    'Scalable 3D Environment Optimization': {
        'COMP 495': ['Fall 2024', 'Spring 2026', 'Fall 2026'],
        'RELI 283': ['Fall 2026']
    },
    'Interactive 3D Heritage Explorer': {
        'COMP 495': ['Fall 2025']
    },
    'Mixed-Reality Motorcycle Assembly Training': {
        'COMP 495': ['Spring 2026']
    },
    'Uncovering Hidden Mines in Liberia': {
        'COMP 495': ['Spring 2027 (planned)']
    },
    'Opportunities to Combat Marine Debris Using U.S. Technology': {
        'COMP 495': ['Spring 2027 (planned)']
    }
}).map(([title, courses]) => [norm(title), courses]));
const $=(sel,root=document)=>root.querySelector(sel), $$=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
const text=(el)=>el?.textContent.trim()||'';
function el(tag,cls,content){const e=document.createElement(tag);if(cls)e.className=cls;if(content!==undefined)e.textContent=content;return e;}
function button(label,fn,cls){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;}
const NS='http://www.w3.org/2000/svg';
function svg(tag,attrs={},parent){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(parent)parent.append(e);return e;}
const C={x:750,y:431}, TAU=Math.PI*2;
let viewW=1500,viewH=862,logoRadius=160,desktopCenter,centerGlass,centerText,headingStats,headingTotal,resizeFrame;
let root,graph,mobile,legend,dialog,cardBody,cardType,cardBack,cardClose,medallion,logoUrl,logoFocus;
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
         p.push({id:'p'+p.length,title,status,cat:cat<0?0:cat,source:article,photo:$('img',article)?.getAttribute('src')||'',courses:courseByTitle.get(norm(title))||{}});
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
function ringBounds(){
    const bottom=Math.max(
        110,(legend?.offsetHeight||0)+44
    );

    const rx=(Math.min(
        C.x,viewW-C.x
    )-28)*.82;

    const ry=Math.min(
        C.y-36,
        viewH-C.y-bottom,
        rx
    );

    return {rx,ry};
}

function layout(){
    positions=new Map([['logo',C]]);
    edges=[];

    const {rx:outerX,ry:outerY}=ringBounds();
    const extra=Math.max(0,outerY-logoRadius-145.9);
    const catY=logoRadius+55+extra/3;
    const projectY=catY+65.3+extra/3;
    const wide=Math.max(0,outerX-outerY);
    const catX=catY+Math.min(65,wide*.18);
    const projectX=projectY+wide*.57;

    // Arc-length coordinates, measured clockwise from the top.
    function ellipse(rx,ry){
        const steps=2048;
        const distances=[0];

        const point=t=>({
            x:C.x+rx*Math.sin(t*TAU),
            y:C.y-ry*Math.cos(t*TAU)
        });

        let prev=point(0);

        for(let i=1;i<=steps;i++){
            const p=point(i/steps);

            distances.push(distances[i-1]+
                Math.hypot(p.x-prev.x,p.y-prev.y));

            prev=p;
        }

        const length=distances[steps];

        function arc(t){
            const turn=Math.floor(t);
            const index=(t-turn)*steps;
            const i=Math.min(steps-1,Math.floor(index));

            return turn*length+distances[i]+
                (distances[i+1]-distances[i])*(index-i);
        }

        function at(s){
            const turn=Math.floor(s/length);
            const d=s-turn*length;

            let lo=0,hi=steps;

            while(hi-lo>1){
                const mid=(lo+hi)>>1;

                if(distances[mid]<d)lo=mid;
                else hi=mid;
            }

            const t=turn+(lo+(d-distances[lo])/
                (distances[hi]-distances[lo]))/steps;

            return {...point(t),t};
        }

        return {length,arc,at};
    }

    const inner=ellipse(catX,catY);
    const middle=ellipse(projectX,projectY);
    const outer=ellipse(outerX,outerY);

    // Keep the eight category nodes symmetric and compact.
    categories.forEach((_,i)=>{
        const id='c'+i;

        positions.set(
            id,
            inner.at(i*inner.length/categories.length)
        );

        edges.push(['logo',id,'cat']);
    });

    // Spread crowded nodes locally without rotating the ring.
    function place(items,ring,minGap){
        if(!items.length)return;

        const mean=ring.length/items.length;
        const gap=Math.min(
            mean*.90,
            Math.max(minGap,mean*.48)
        );

        const slots=items.map(item=>item.target);

        for(let pass=0;pass<240;pass++){
            let worst=0;

            for(let i=0;i<slots.length;i++){
                const j=(i+1)%slots.length;

                const d=slots[j]+
                    (j===0?ring.length:0)-slots[i];

                const deficit=gap-d;

                if(deficit>.001){
                    slots[i]-=deficit/2;
                    slots[j]+=deficit/2;
                    worst=Math.max(worst,deficit);
                }
            }

            if(worst<.01)break;
        }

        items.forEach((item,i)=>{
            positions.set(item.id,ring.at(slots[i]));
        });
    }

    // Keep each project group centered on its own category.
    const orderedProjects=categories.flatMap(
        (_,i)=>pIn(i)
    );

    const projectItems=[];

    categories.forEach((_,i)=>{
        const list=pIn(i);

        const center=middle.arc(
            positions.get('c'+i).t
        );

        const prev=middle.arc(
            positions.get('c'+((i+7)%8)).t-
            (i===0?1:0)
        );

        const next=middle.arc(
            positions.get('c'+((i+1)%8)).t+
            (i===7?1:0)
        );

        const half=Math.min(
            center-prev,next-center
        )*.46;

        list.forEach((p,j)=>{
            const offset=list.length===1?0:
                ((j+.5)/list.length-.5)*2*half;

            projectItems.push({
                id:p.id,
                target:center+offset
            });

            edges.push(['c'+i,p.id,'proj']);
        });
    });

    place(projectItems,middle,27);

    // Keep students near their primary project.
    const studentItems=[];

    const pitch=Math.min(
        outer.length/Math.max(1,students.length)*.65,
        36
    );

    for(const p of orderedProjects){
        const list=students.filter(
            s=>s.projects[0]===p.id
        );

        const center=outer.arc(
            positions.get(p.id).t
        );

        list.forEach((s,j)=>{
            studentItems.push({
                id:s.id,
                target:center+
                    (j-(list.length-1)/2)*pitch
            });
        });
    }

    place(studentItems,outer,22);

    // Retain every primary and secondary project connection.
    for(const s of students){
        for(const p of s.projects){
            edges.push([p,s.id,'student']);
        }
    }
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
 for(const [from,to,kind] of edges){
     const a=positions.get(from);
     const b=positions.get(to);

     let d=`M${a.x} ${a.y} L${b.x} ${b.y}`;

     const secondary=kind==='student' &&
         nodes.get(to)?.projects?.[0]!==from;

     if(secondary){
         const dx=b.x-a.x;
         const dy=b.y-a.y;
         const length=Math.hypot(dx,dy);

         if(length>0){
             const bend=Math.min(24,length*.15);

             const mx=(a.x+b.x)/2-dy/length*bend;
             const my=(a.y+b.y)/2+dx/length*bend;

             d=`M${a.x} ${a.y} Q${mx} ${my} ${b.x} ${b.y}`;
         }
     }

     svg('path',{
         d,
         class:`eel-net-edge eel-net-edge-${kind}`,
         'data-a':from,
         'data-b':to
     },layer);
 }
 for(const [id,n] of nodes){const p=positions.get(id),g=svg('g',{},graph);const cat=id[0]==='c',proj=id[0]==='p';activate(g,id,cat?`${n.title} · ${pIn(n.cat).length} projects`:proj?`${n.title} · ${n.status}`:`${n.title} · ${n.major}`,()=>select(id));
   if(cat){svg('circle',{cx:p.x,cy:p.y,r:47,class:'eel-net-category-disc'},g);let lines=wrap(n.title,12.5,83,600);lines.forEach((line,i)=>textSvg(g,p.x,p.y-5+(i-(lines.length-1)/2)*14,line,'eel-net-category-label',12.5));textSvg(g,p.x,p.y+25,`${pIn(n.cat).length} ${pIn(n.cat).length===1?'project':'projects'}`,'eel-net-muted-text',10.5);}
      else if(proj){
       svg('circle',{
           cx:p.x,cy:p.y,r:19,fill:'transparent'
       },g);

       const current=n.status==='Current project';

       const disc=svg('circle',{
           cx:p.x,cy:p.y,r:10.3,
           class:current?'eel-net-current':'eel-net-developing'
       },g);

       if(Object.keys(n.courses).length){
           disc.style.stroke=courseColor;
           if(current) disc.style.fill=courseColor;
       }
   }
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
 if(selection){
     const hasDetails=
         selection[0]==='p'||selection[0]==='s';

     for(const item of centerLines()){
         centerText.append(
             el('span',
                 `eel-net-center-${item.kind}`,
                 item.value)
         );
     }

     const name=$('.eel-net-center-name',centerText);

     if(hasDetails){
         const more=button(
             'More Information →',
             ()=>openCard(selection),
             'eel-net-more'
         );

         more.addEventListener('click',e=>{
             e.stopPropagation();
         });

         centerText.append(more);
     }

     if(name){
         let size=Math.min(26,logoRadius*.15);

         name.style.lineHeight='1.15';
         name.style.fontSize=`${size}px`;

         const availableHeight=logoRadius*1.45;

         while(
             centerText.scrollHeight>availableHeight &&
             size>11
         ){
             size-=.5;
             name.style.fontSize=`${size}px`;
         }
     }
 }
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

    viewW=root.clientWidth;
    viewH=root.clientHeight;

    if(!viewW||!viewH)return;
  
    C.x=viewW/2;
    C.y=viewH/2;

    const bounds=ringBounds();
    const baseR=(medallion.offsetWidth||
        Math.min(320,Math.max(180,viewW*.22)))/2;

    // Reduce the logo only when vertical space requires it.
    const reserve=2*47+2*10.3+7.3+24;

    const scale=Math.min(1,Math.max(
        .1,(bounds.ry-reserve)/baseR
    ));

    medallion.style.setProperty(
        '--eel-network-logo-scale',scale
    );

    logoRadius=baseR*scale;

    desktopCenter.style.setProperty(
        '--eel-center-size',`${logoRadius*2}px`
    );

    desktopCenter.style.left=`${C.x}px`;
    desktopCenter.style.top=`${C.y}px`;

    graph.setAttribute(
        'viewBox',`0 0 ${viewW} ${viewH}`
    );

    draw();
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
function renderLegend(){
    legend.replaceChildren();

    if (projects.some(p => Object.keys(p.courses).length)) {
        const key = el('span', 'eel-net-filter',
            'Curriculum-integrated project');
        key.style.pointerEvents = 'none';

        const swatch = el('span', 'eel-net-swatch');
        swatch.style.backgroundColor = courseColor;
        key.prepend(swatch);
        legend.append(key);
    }

    for (const [k,[label,color]] of Object.entries(majorPalette)) {
        if (k==='HS' && !students.some(s=>s.hs)) continue;

        const b=button(label,()=>{
            if(majorFilter===k) reset();
            else {
                majorFilter=k;
                selection='';
                mobileBranch='';
                updateCenter();
                applyHighlight();
                renderMobile();
            }
        },'eel-net-filter');

        b.dataset.major=k;
        b.setAttribute('aria-pressed','false');

        const swatch=el('span','eel-net-swatch');
        swatch.style.backgroundColor=color;
        b.prepend(swatch);
        legend.append(b);
    }
}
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
     const labURLs = new Set([
       'https://oceans.unc.edu',
       'https://www.visualcomputing.ai',
       'https://www.med.unc.edu/healthsciences/cplunc'
   ]);

   const labLinks = links.filter(link =>
       labURLs.has(link.href.replace(/\/$/, '')) ||
       link.dataset.linkType === 'collaboration'
   );

      const publications = links.filter(link =>
       !labLinks.includes(link) &&
       link.hostname !== 'github.com'
   );

   const relatedLinks = links.filter(link =>
       !labLinks.includes(link) &&
       !publications.includes(link)
   );

   if (collab || labLinks.length) {
       const section = cardSection('Collaboration');
       if (collab) {
           for (const strong of $$('strong', collab)) strong.remove();
           section.append(el('p', null, text(collab)));
       }
       for (const link of labLinks) section.append(link);
   }

   if (publications.length) {
       const section = cardSection('Publications');
       for (const link of publications) section.append(link);
   }

   if (relatedLinks.length) {
       const section = cardSection('Related Links');
       for (const link of relatedLinks) section.append(link);
   }
     if (Object.keys(n.courses).length) {
       const section = cardSection('Curriculum Integration');
       for (const [course, semesters] of Object.entries(n.courses)) {
           section.append(el('p', null, course + ' — ' + semesters.join(', ')));
       }
   }
   const section=cardSection('Project Team');const members=team(id);if(members.length){for(const student of members)section.append(relatedButton(student.id));}else section.append(el('p',null,'No student team listed.'));
 }else{cardBody.append(el('h2',null,n.title));for(const p of pIn(n.cat))cardBody.append(relatedButton(p.id));}
 cardBody.scrollTop=0;
}
function openCard(id){if(!nodes.has(id))return;if(!dialog.open){history=[id];renderCard(id);dialog.showModal();}else{history.push(id);renderCard(id);}cardClose.focus();}
function closeNetwork(){if(!opened)return;if(dialog.open)dialog.close();root.hidden=true;opened=false;for(const item of inerted)item.inert=false;inerted=[];document.body.classList.remove('eel-network-open');if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});}
function openNetwork(){if(opened)return;if(!readData()){console.warn('[EEL network] Project/member pages are not yet available.');return;}previousFocus=document.activeElement;opened=true;selection='';majorFilter='';mobileBranch='';root.hidden=false;document.body.classList.add('eel-network-open');inerted=Array.from(document.body.children).filter(x=>x!==root&&!x.inert&&!['SCRIPT','STYLE','LINK'].includes(x.tagName));for(const item of inerted)item.inert=true;renderLegend();resizeGraph();renderMobile();updateCenter();applyHighlight();root.focus({preventScroll:true});}
function mount(){if(root)return true;medallion=$('#centralMedallion');if(!medallion)return false;logoUrl=$('.eel-logo-img',medallion)?.src||new URL('EELRedraw.svg',document.baseURI).href;
 root=el('section','eel-network');root.id='eelNetwork';root.hidden=true;root.tabIndex=-1;root.setAttribute('aria-label','EEL research network');
 const headings=el('div','eel-net-headings');const left=el('div','eel-net-heading-left');left.append(el('p','eel-net-kicker','Experimental Engineering Lab'),el('h1','eel-net-heading-title','Explore the research network'));const right=el('div','eel-net-heading-right');headingTotal=el('p','eel-net-heading-total');headingStats=el('p','eel-net-heading-stats');right.append(headingTotal,headingStats);headings.append(left,right);
 const wrapper=el('div','eel-net-graph');graph=svg('svg',{viewBox:'0 0 1500 862','aria-label':'Research categories, projects and students'},wrapper);graph.addEventListener('click',()=>reset());
 desktopCenter=el('div','eel-net-center-medallion');
 desktopCenter.setAttribute('role','button');
 desktopCenter.tabIndex=0;

 desktopCenter.addEventListener('click',centerClick);

 desktopCenter.addEventListener('keydown',e=>{
     if(e.target!==desktopCenter)return;

     if(e.key==='Enter'||e.key===' '){
         e.preventDefault();
         centerClick();
     }
 });

 centerText=el('div','eel-net-center-text');
 desktopCenter.append(centerText);
 wrapper.append(desktopCenter);

 const centerStyle=el('style');
 centerStyle.textContent=`
     .eel-net-center-text {
         display:flex;
         flex-direction:column;
         align-items:center;
         justify-content:center;
         gap:8px;
         width:76%;
         max-height:78%;
         box-sizing:border-box;
         pointer-events:auto;
     }

     .eel-net-center-text[hidden] {
         display:none !important;
     }

     .eel-net-center-text .eel-net-more {
         display:inline-block;
         position:static;
         background:none;
         border:none;
         box-shadow:none;
         padding:4px 0;
         margin:4px 0 0;
         color:#7BAFD4;
         font-family:inherit;
         font-size:14px;
         font-weight:600;
         line-height:1.2;
         white-space:nowrap;
         text-decoration:none;
         cursor:pointer;
         pointer-events:auto;
         flex-shrink:0;
     }

     .eel-net-center-text .eel-net-more:hover,
     .eel-net-center-text .eel-net-more:focus-visible {
         color:#7BAFD4;
         text-decoration:underline;
     }
 `;
 document.head.append(centerStyle);
 window.addEventListener('resize',()=>{if(opened){cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(resizeGraph);}});
  mobile=el('div','eel-net-mobile');legend=el('div','eel-net-legend');legend.setAttribute('aria-label','Filter by academic major');root.append(headings,wrapper,mobile,legend);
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
window.EELNetwork={open(){if(mount())openNetwork();},close:closeNetwork,refresh(){if(opened&&readData()){selection='';majorFilter='';mobileBranch='';renderLegend();resizeGraph();renderMobile();updateCenter();applyHighlight();}}};
function init(){if(!mount()){const observer=new MutationObserver(()=>{if(mount())observer.disconnect();});observer.observe(document.body,{childList:true,subtree:true});}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

