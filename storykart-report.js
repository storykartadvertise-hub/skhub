// Coordinates follow the approved A4 design, measured down from the top edge.
// The master is a blank page containing only the logo and embedded typefaces.
async function StoryKartReport(data,{total,proposal,billing,bookmarks}) {
  const {PDFDocument,PDFName,PDFString,PDFHexString,pushGraphicsState,popGraphicsState,
    beginText,endText,setFontAndSize,setCharacterSpacing,setTextMatrix,showText,setFillingColor,rgb}=PDFLib;
  const key=PDFName.of;
  const pdf=await PDFDocument.load(ReportMaster.pdf,{updateMetadata:false});
  const master=pdf.getPage(0), {width:W,height:H}=master.getSize();
  const resources=master.node.Resources(), fonts=resources.lookup(key('Font'));
  pdf.removePage(0);
  pdf.setAuthor('StoryKart Advertise');
  pdf.setTitle(data.client+' | '+data.month);
  const L=49,R=W-L,width=R-L;
  const ink='#181818',grey='#53565B',red='#B32024',mist='#DADADC';
  const color=s=>rgb(...s.slice(1).match(/../g).map(v=>parseInt(v,16)/255));
  const fmt=n=>n.toLocaleString('en-IN');
  const cash=(n,compact=false)=>(n<0?'−':'')+'₹'+Math.abs(n).toLocaleString('en-IN',{
    minimumFractionDigits:compact&&Number.isInteger(n)?0:2,maximumFractionDigits:2});
  const fixed=n=>n.toFixed(2);
  const [year,month]=data.period.split('-').map(Number);
  const days=new Date(year,month,0).getDate();
  const monthName=data.month.split(' ')[0], next=data.next.split(' ')[0];
  const pages=[], outline=[], extras=[],pending=[];
  let page;
  const types={};
  for(const [style,[name,letters,bytes]] of Object.entries(ReportMaster.fonts)) {
    const face=fonts.lookup(key(name)), widths=face.lookup(key('Widths'));
    const start=face.lookup(key('FirstChar')).asNumber();
    types[style]={name:key(name),glyphs:new Map([...letters].map((ch,i)=>{
      const code=bytes[i];
      return [ch,{code,width:widths.lookup(code-start).asNumber()/1000}];
    }))};
  }

  // Use the embedded widths for alignment and wrapping. Shape scripts outside
  // the Latin/INR subset with the browser at 4x, only for affected lines.
  let canvas,ctx;
  function setupCanvas() {
    if(!canvas) {canvas=document.createElement('canvas');ctx=canvas.getContext('2d');}
  }
  const css=(style,size)=>(style==='r'?'400 ':'700 ')+size+'px Arial, sans-serif';
  function measure(s,size,style='r',tracking=0) {
    const glyphs=types[style].glyphs;
    let w=0;
    for(const ch of s) {
      const g=glyphs.get(ch);
      if(!g) {setupCanvas();ctx.font=css(style,size);return ctx.measureText(s).width;}
      w+=g.width*size+tracking;
    }
    return w-tracking;
  }
  function text(x,y,s,size=10.5,style='r',fill=ink,max=width,right=false,tracking=0) {
    if(!s) return;
    const w=measure(s,size,style,tracking), scale=Math.min(1,max/(w||1));
    if(right) x-=w*scale;
    const face=types[style],chars=[...s].map(ch=>face.glyphs.get(ch));
    if(chars.some(ch=>!ch)) {
      canvas.width=Math.ceil(w*scale*4)+4;canvas.height=Math.ceil(size*8);
      ctx.scale(4,4);ctx.font=css(style,size);ctx.fillStyle=fill;
      ctx.fillText(s,0,size*1.4,w*scale);
      const target=page, h=canvas.height/4, wi=canvas.width/4;
      pending.push(pdf.embedPng(canvas.toDataURL()).then(img=>
        target.drawImage(img,{x,y:H-y+size*1.4-h,width:wi,height:h})));
      return;
    }
    const run=PDFHexString.of(chars.map(g=>g.code.toString(16).padStart(2,'0')).join(''));
    page.pushOperators(pushGraphicsState(),beginText(),setFillingColor(color(fill)),
      setFontAndSize(face.name,size*scale),setCharacterSpacing(tracking*scale),
      setTextMatrix(1,0,0,1,x,H-y),showText(run),endText(),popGraphicsState());
  }
  const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
  function wrap(s,max,size) {
    const lines=[];
    for(const para of s.split(/\r?\n/)) {
      let line='';
      for(const word of para.trim().split(/\s+/)) {
        if(line && measure(line+' '+word,size)>max) {lines.push(line);line='';}
        if(measure(word,size)>max) {
          for(const {segment} of graphemes.segment(word)) {
            if(measure(line+segment,size)>max) {lines.push(line);line='';}
            line+=segment;
          }
        } else line+=(line?' ':'')+word;
      }
      lines.push(line);
    }
    return lines;
  }
  function body(x,y,s,max,capacity,label,size=10.5) {
    if(!s) return;
    const lines=wrap(s,max,size);
    if(lines.length>capacity) {
      extras.push([label,s]);
      lines.splice(capacity-1,Infinity,'See additional notes.');
    }
    lines.forEach((line,i)=>text(x,y+i*16,line,size,'r',grey,max));
  }
  function short(s,max,size,style,label) {
    if(measure(s,size,style)<=max) return s;
    extras.push([label,s]);
    let result='';
    for(const {segment} of graphemes.segment(s)) {
      if(measure(result+segment+'…',size,style)>max) break;
      result+=segment;
    }
    return result+'…';
  }
  function rule(y,fill=mist,thickness=.58) {
    page.drawLine({start:{x:L,y:H-y},end:{x:R,y:H-y},color:color(fill),thickness});
  }
  const heading=(y,s,size=30)=>text(L-1,y,s,size,'d',ink,width,false,size===30?-1:-.45);
  function link(x,top,w,h,action) {
    const annot=pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[x,H-top-h,x+w,H-top],Border:[0,0,0],...action});
    page.node.addAnnot(pdf.context.register(annot));
  }
  const go=(target,top)=>link(L,top,width,20,{Dest:[target.ref,'Fit']});
  function start(title) {
    page=pdf.addPage([W,H]);
    page.node.set(key('Resources'),resources.clone());
    page.node.set(key('Contents'),master.node.get(key('Contents')));
    outline.push({title,dest:pdf.context.obj([page.ref,'Fit'])});
    pages.push(page);
  }
  const rows=data.rows,t=total(rows);
  const cost=r=>r.results?cash(r.spend/r.results):'—';
  const metric=n=>n==null?'—':fmt(n);
  const percent=(part,whole)=>whole?fixed(100*part/whole)+'%':'—';
  const first=rows[0],second=rows[1];
  const names=rows.map((r,i)=>short(r.name,128,10.5,'b','Ad set '+(i+1)));
  const mismatch=data.impressions!=null && rows.every(r=>r.impressions!=null)
    ? rows.reduce((n,r)=>n+r.impressions,0)-data.impressions : 0;
  start('Performance overview');
  heading(117,short(data.client,width,28,'d','Client'));
  text(L-4,237,fmt(t.results),108,'d',red,195,false,-5.4);
  text(260,192,'Messaging conversations',20,'d',ink,R-260,false,-.5);
  body(261,215,'Meta ads averaged '+fixed(t.results/days)+' conversations and '+cash(t.spend/days)+' in spend per day.',R-261,2,'Daily averages');
  for(const [x,n,caption,max] of [[L,metric(data.reach),'Accounts reached',143],[204,cost(t),'Cost per conversation',167],[389,cash(t.spend),'Meta ad spend',R-389]]) {
    text(x,307,n,23,'d',ink,max,false,-.65);
    text(x,327,caption,10.5,'r',grey,max);
  }
  rule(361);
  let headline='Meta ad performance';
  if(rows.length===2 && first.results && second.results) {
    const costs=rows.map(r=>r.spend/r.results);
    const best=costs[0]<=costs[1]?0:1;
    const high=costs[1-best],saving=high?fixed(100*(1-costs[best]/high)):'0.00';
    if(+saving>0) headline=names[best]+' cost '+saving+'% less per conversation';
  }
  heading(408,headline,18);
  const summary=rows.length===1 ? first.name+' generated '+fmt(t.results)+' messaging conversations.' :
    'The chart compares '+names[0]+' with '+(rows.length===2?names[1]:'all other ad sets combined')+'.';
  body(L,435,data.findings||summary,width,2,'Key findings');
  text(214,484,names[0],10.5,'b',red,140,true);
  text(R,484,rows.length===1?'':rows.length===2?names[1]:'Other ad sets',10.5,'b',ink,120,true);
  for(const [y,label,field] of [[510,'Spend share','spend'],[540,'Conversation share','results']]) {
    text(L,y,label,10.5,'r',grey);
    const whole=t[field],part=first[field],bar=R-230-62;
    text(214,y,percent(part,whole),10.5,'b',red,58,true);
    const rect=(x,w,fill)=>{if(w>0) page.drawRectangle({x,y:H-y+.7,width:w,height:6.6,color:color(fill)});};
    if(!whole) {rect(230,bar,mist);continue;}
    const split=bar*part/whole;
    rect(230,split-(split<bar?1:0),red);
    if(rows.length>1) {
      rect(231+split,bar-split-1,ink);
      text(R,y,percent(whole-part,whole),10.5,'b',ink,58,true);
    }
  }
  const columns=[L,190,311,367,453,R];
  function table(y,values,header=false) {
    values.forEach((s,i)=>text(columns[i],y,s,header?10:10.5,header||i?'r':'b',header?grey:ink,
      [76,80,117,52,82,90][i],i>0));
  }
  const headers=['Ad set','Conversations','Cost per conversation','Reach','Impressions','Spend'];
  function adRow(i,y) {
    const r=rows[i];
    const parts=wrap(names[i],69,10.5);
    if(parts.length===2) text(L,y+11,parts[1],9.5,'b',ink,75);
    table(y,[parts.length===2?parts[0]:names[i],fmt(r.results),cost(r),metric(r.reach),metric(r.impressions),cash(r.spend)]);
  }
  heading(586,rows.length>2?'Ad set comparison – continued on page 4':'Ad set comparison',15);
  table(628,headers,true);rule(643);
  adRow(0,670);if(second) adRow(1,702);
  const imp=data.impressions!=null?'Meta reports '+fmt(data.impressions)+' impressions. ':'';
  body(L,738,imp+(mismatch?'The ad sets total '+fmt(data.impressions+mismatch)+'. Check the difference of '+fmt(Math.abs(mismatch))+' against the Ads Manager export.':'Messaging conversations do not establish qualified leads or sales.'),width,2,'Impressions',10);

  start('Meta Ads Manager and action plan');
  const plan=page;
  heading(111,'Meta Ads Manager',20);
  text(R,110,monthName+(data.image?' snapshot':' summary'),10,'r',grey,170,true);
  if(data.image) {
    const img=data.image.type==='image/png'?await pdf.embedPng(data.image.bytes):await pdf.embedJpg(data.image.bytes);
    const fit=img.scaleToFit(width,136),x=L+(width-fit.width)/2,y=H-139-fit.height;
    page.drawImage(img,{x,y,...fit});
    page.drawRectangle({x,y,...fit,borderWidth:.5,borderColor:color(mist)});
    const dest=pdf.context.obj([page.ref,'FitR',x-2,y-2,x+fit.width+2,y+fit.height+2]);
    link(x,139,fit.width,fit.height,{Dest:dest});
    outline.push({title:monthName+' snapshot',dest});
  } else {
    for(const [i,[label,n]] of [['Impressions',metric(data.impressions)],['Accounts reached',metric(data.reach)],['Frequency',data.reach && data.impressions!=null?fixed(data.impressions/data.reach):'—']].entries()) {
      text(L+i*174,187,label,10.5,'r',grey);
      text(L+i*174,222,n,23,'d',ink,145);
    }
  }
  const details=rows.slice(0,2).map((r,i)=>r.impressions && r.reach?
    names[i]+': '+fixed(r.impressions/r.reach)+' impressions per account, '+cash(r.spend*1000/r.impressions)+' per 1,000 impressions.':'');
  if(data.reach && data.impressions!=null) details.push('Overall frequency was '+fixed(data.impressions/data.reach)+'.');
  body(L,294,details.filter(Boolean).join(' ')||'See page 1 for the monthly results.',width,3,'Meta Ads Manager');
  rule(359);
  heading(415,data.next+' action plan');
  if(data.budget>0) {
    const {tax,advance}=proposal(data.budget,data.tax);
    text(L,457,'Please pay the proposed '+next+' Meta ad budget and '+data.tax+'% tax in advance.',11,'r',ink);
    for(const [x,label,n,max] of [[L,'Base budget before tax',data.budget,186],[247,'Tax at '+data.tax+'%',tax,132],[392,next+' advance',advance,R-392]]) {
      const focus=x===392;
      text(x,501,label,10.5,focus?'b':'r',grey,max);
      text(x,535,cash(n,true),focus?27:23,'d',focus?red:ink,max,false,-.72);
    }
    text(L,562,'The advance is separate from the '+monthName+' balance on page 3.',10,'r',grey);
  } else text(L,457,'No advance proposed. See page 3 for current billing.',11,'r',grey);
  const points=data.plan.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(!points.length) text(L,621,'No action items supplied.',10.5,'r',grey);
  points.slice(0,3).forEach((s,i)=>{
    const split=s.match(/^([^:]{1,25}):\s+(.+)$/);
    const y=621+i*57;
    text(L,y,'0'+(i+1),10.5,'m',red);
    if(split) text(L+26,y,short(split[1],98,10.5,'b','Action '+(i+1)),10.5,'b',ink,98);
    const x=L+(split?132:26);
    body(x,y,split?split[2]:s,R-x,2,'Action '+(i+1));
  });
  if(points.length>3) extras.push(['Additional actions',points.slice(3).join('\n')]);

  start('Content delivery and billing');
  const statement=page;
  heading(117,'Content delivery & billing');
  for(const [y,label,s] of [[163,'Monthly package',data.package],[200,'Reported activity',data.work],[248,'Channel data',data.channels]]) {
    text(L,y,label,10.5,'b');
    body(188,y,s||'—',R-188,2,label);
  }
  rule(296);
  heading(341,monthName+' advertising',18);
  text(R,340,'INR',9,'m',grey,40,true);
  function bill(y,label,n,note='',bold=false) {
    text(L,y,label,10.5,bold?'b':'r',ink,190);
    text(249,y,note,10,'r',grey,178);
    text(R,y,cash(n),10.5,bold?'b':'r',ink,115,true);
  }
  if(data.billing) {
    const {base,rate,previous,fee}=data.billing;
    const b=billing(t.spend,data.billing);
    const date=data.paid?new Date(data.paid+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'}):'';
    bill(379,date?'Advance paid on '+date:'Advertising advance',b.advance,cash(base,true)+' base + '+cash(b.baseTax,true)+' tax ('+rate+'%)');
    bill(411,'Actual Meta ad spend',t.spend,'Before tax');
    bill(443,b.extra<0?'Unused budget':'Additional spend',Math.abs(b.extra),base?percent(Math.abs(b.extra),base)+(b.extra<0?' under budget':' over budget'):'');
    bill(475,b.tax<0?'Tax credit':'Tax on additional spend',Math.abs(b.tax),rate+'%');
    body(L,505,data.billNote,width,2,'Billing note',10);
    heading(554,monthName+' balance',18);
    bill(589,'Advertising balance',b.ads,'Additional spend and tax');
    bill(616,'Previous balance',previous);
    bill(643,'Subtotal',b.subtotal,'Including previous balance',true);
    bill(670,'Monthly agency fee',fee);
    rule(688,ink,.7);
    heading(723,b.due<0?'Net credit':'Net amount payable',18);
    text(R,724,cash(Math.abs(b.due)),27,'d',red,255,true,-.76);
  } else {
    bill(379,'Actual Meta ad spend',t.spend,'Before tax');
    body(L,425,data.billNote,width,5,'Billing note');
    heading(554,monthName+' billing',18);
    body(L,589,'Refer to the attached Zoho invoice for the amount due. Ad spend alone is not the outstanding balance.',width,3,'Billing');
  }
  text(L,752,data.budget>0?'Excludes the '+next+' advance shown on page 2.':'See the action plan on page 2.',10,'r',grey);
  go(plan,740);page=plan;go(statement,548);
  for(let i=2;i<rows.length;i++) {
    const k=(i-2)%18;
    if(!k) {start('Ad set comparison');heading(117,'Ad set comparison');table(165,headers,true);rule(179);}
    adRow(i,207+31*k);
  }
  let y=800;
  function more() {start('Additional notes');heading(117,'Additional notes');y=164;}
  for(const [label,value] of extras) {
    if(y>695) more();
    text(L,y,label,12,'b');y+=24;
    for(const line of wrap(value,width,10.5)) {
      if(y>755) more();
      text(L,y,line,10.5,'r',grey);y+=16;
    }
    y+=24;
  }
  pages.forEach((p,i)=>{
    page=p;
    text(L+70,40,i?data.client.toUpperCase():'MONTHLY SOCIAL MEDIA REPORT',9,'b',grey,280,false,1.05);
    text(R,40,'1–'+days+' '+data.month,10,'r',grey,140,true);
    rule(790);
    text(L,811,'StoryKart Advertise',9,'b');
    text(L+104,811,'@story.kart',9,'r',grey);
    link(L+101,800,62,15,{A:{S:'URI',URI:PDFString.of('https://www.instagram.com/story.kart/')}});
    const pad=n=>String(n).padStart(2,'0');
    text(R,811,pad(i+1)+'   /   '+pad(pages.length),9,'m',red,85,true);
  });
  await Promise.all(pending);
  bookmarks(pdf,outline);
  return pdf;
}
