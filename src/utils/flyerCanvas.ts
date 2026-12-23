import type { dailySocialProduction } from './socialProduction';
export type FlyerStyle='passport'|'midnight'|'paper'|'spotlight';
export interface FlyerOptions { agentPhoto?:string; showPhoto?:boolean; photoPosition?:number; date:string; accent:string; style:FlyerStyle; format:'portrait'|'square'|'story'; brand:string; agent:string; headline:string; footer:string; logo:string; showDetails:boolean; sample:boolean; page:number; }
export type FlyerProduction=ReturnType<typeof dailySocialProduction>;
const money=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n);
export async function drawFlyer(canvas:HTMLCanvasElement, options:FlyerOptions, production:FlyerProduction) {
  const width=1080, height=options.format==='square'?1080:options.format==='story'?1920:1350;
  canvas.width=width;canvas.height=height;
  const context=canvas.getContext('2d');if(!context)throw new Error('Flyer preview is unavailable.');
  const ctx: CanvasRenderingContext2D = context;
  const light=options.style==='paper';const ink=light?'#101823':'#f8fbff';const muted=light?'#526171':'#aebbcf';
  ctx.fillStyle=light?'#f5f2eb':'#090d15';ctx.fillRect(0,0,width,height);
  if(options.style==='spotlight') {const g=ctx.createRadialGradient(930,80,20,650,300,1000);g.addColorStop(0,options.accent+'88');g.addColorStop(1,'#090d15');ctx.fillStyle=g;ctx.fillRect(0,0,width,height);}
  if(options.style==='passport') {
    const base=ctx.createLinearGradient(0,0,width,height);
    base.addColorStop(0,'#071426');base.addColorStop(.48,'#0c2540');base.addColorStop(1,'#082a32');
    ctx.fillStyle=base;ctx.fillRect(0,0,width,height);
    const glow=(x:number,y:number,r:number,color:string)=>{const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'#00000000');ctx.fillStyle=g;ctx.fillRect(0,0,width,height);};
    glow(1020,70,760,options.accent+'55');glow(60,height*.65,720,'#0a84ff38');glow(950,height,650,'#10b98130');
    ctx.fillStyle='#ffffff08';ctx.strokeStyle='#ffffff1c';ctx.lineWidth=1;
    ctx.beginPath();ctx.roundRect(42,378,996,225,28);ctx.fill();ctx.stroke();
  }
  ctx.fillStyle=options.accent;ctx.fillRect(64,66,7,80);
  function text(value:string,x:number,y:number,size:number,color=ink,weight=500,max=930) {ctx.fillStyle=color;ctx.font=`${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;ctx.fillText(value,x,y,max);}
  let logo:HTMLImageElement|undefined;
  if(options.logo) {logo=await new Promise<HTMLImageElement>((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('Logo could not be loaded. Choose another image.'));image.src=options.logo;});}
  if(logo) {const scale=Math.min(80/logo.width,80/logo.height);ctx.drawImage(logo,90,67,logo.width*scale,logo.height*scale);}
  const showPortrait=options.showPhoto !== false;
  const brandWidth=showPortrait?610:770;
  text(options.brand||'iAgent',logo?190:95,104,32,ink,700,brandWidth);
  text(options.agent,logo?190:95,143,22,muted,500,brandWidth);
  if(showPortrait) {
    const x=838,y=58,w=170,h=184;
    ctx.save();ctx.shadowColor='#00000055';ctx.shadowBlur=32;ctx.shadowOffsetY=12;
    const rim=ctx.createLinearGradient(x,y,x+w,y+h);rim.addColorStop(0,'#ffffffbb');rim.addColorStop(.48,options.accent);rim.addColorStop(1,'#ffffff22');
    ctx.fillStyle=rim;ctx.beginPath();ctx.roundRect(x-3,y-3,w+6,h+6,29);ctx.fill();ctx.restore();
    ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,26);ctx.clip();
    const backdrop=ctx.createLinearGradient(x,y,x+w,y+h);backdrop.addColorStop(0,options.accent);backdrop.addColorStop(1,'#10233c');ctx.fillStyle=backdrop;ctx.fillRect(x,y,w,h);
    if(options.agentPhoto) {
      const photo=await new Promise<HTMLImageElement>((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('Profile photo could not load. Update your profile photo or turn off the portrait.'));image.src=options.agentPhoto!;});
      const scale=Math.max(w/photo.width,h/photo.height);const dw=photo.width*scale,dh=photo.height*scale;
      const position=Math.max(0,Math.min(100,options.photoPosition??35))/100;
      ctx.drawImage(photo,x+(w-dw)/2,y+(h-dh)*position,dw,dh);
    } else {
      const initials=(options.agent||'Agent').trim().split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase();
      text(initials,x+30,y+110,58,'#ffffff',700,110);
    }
    ctx.restore();
  }
  const displayDate=new Date(options.date+'T12:00:00').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'});
  text(displayDate.toUpperCase(),70,221,22,muted,600,showPortrait?720:930);
  text(options.headline||'A day of protecting families.',70,294,48,ink,750);
  text(options.sample?'SAMPLE PRODUCTION · DEMO DATA':'DAILY ISSUED & PAID',70,350,24,options.accent,700);
  text(money(production.annual),65,475,112,ink,800,945);
  text('ANNUALIZED PREMIUM',72,520,23,muted,600);
  text(`${production.rows.length} ${production.rows.length===1?'POLICY':'POLICIES'}  /  ${money(production.monthly)} MONTHLY PREMIUM`,72,575,24,ink,600);
  const detailsY=635;
  ctx.fillStyle=light?'#d8d9d6':'#263041';ctx.fillRect(70,detailsY-15,940,1);
  if(options.showDetails) {
    const rows=production.rows.slice(options.page*4,options.page*4+4);
    const spacing=options.format==='square'?56:105;
    if(!rows.length) text('No confirmed policies for this date',70,detailsY+55,27,muted);
    rows.forEach((row,i)=>{const y=detailsY+45+i*spacing;text(row.carrier,70,y,26,ink,700,660);text(money(row.annual)+' AP',790,y,24,options.accent,700,220);text(row.product,70,y+29,21,muted,400,930);});
    if(production.rows.length>4) text(`DETAILS ${options.page+1} OF ${Math.ceil(production.rows.length/4)} · TOTAL ABOVE INCLUDES ALL POLICIES`,70,detailsY+45+rows.length*spacing+10,17,muted,500);
  } else {text('Every policy starts with a conversation.',70,detailsY+60,32,ink,600);text('Grateful for the opportunity to help.',70,detailsY+105,27,muted);}
  const footerY=height-110;
  ctx.fillStyle=options.accent;ctx.fillRect(70,footerY-35,50,4);
  text(options.footer||'Let’s talk about protecting what matters.',70,footerY+10,27,ink,600);
  text('Annualized premium = monthly premium × 12 · Not agent earnings',70,height-38,18,muted,400);
  return canvas;
}
