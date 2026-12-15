let THEME={background:'#081120',panel:'#0b1a2f',border:'#2dd4bf',text:'#eaf6fb',textDim:'#7f9bb3',accent:'#5eead4',accentText:'#aef5ea',danger:'#f87171',warn:'#fbbf24',ok:'#34d399'};
function A(h,a){return h+Math.round(a*255).toString(16).padStart(2,'0');}
// Shared UI chrome + labels for both candidates (screen space, 1100x900)
const VX=16,VY=58,VW=1068,VH=816;
function rr(g,x,y,w,h,r){g.beginPath();g.roundRect(x,y,w,h,r);}
function plate(g,x,y,name,hp,kind){
  g.save();g.font='600 13px -apple-system,Helvetica';
  const col={you:THEME.accent,party:THEME.ok,npc:THEME.warn,mob:THEME.danger}[kind];
  const w=Math.max(64,g.measureText(name).width+26),h=hp==null?21:28;
  x=Math.round(x-w/2);y=Math.round(y-h);
  g.shadowColor='rgba(0,0,0,.55)';g.shadowBlur=8;g.shadowOffsetY=2;
  rr(g,x,y,w,h,7);g.fillStyle=A(THEME.background,.84);g.fill();g.shadowColor='transparent';
  g.strokeStyle=col+'88';g.lineWidth=1;g.stroke();
  g.fillStyle=col;g.beginPath();g.arc(x+10,y+10.5,3,0,7);g.fill();
  g.fillStyle=THEME.text;g.textBaseline='middle';g.fillText(name,x+18,y+11);
  if(hp!=null){rr(g,x+8,y+20,w-16,4,2);g.fillStyle='rgba(255,255,255,.13)';g.fill();
    rr(g,x+8,y+20,(w-16)*hp,4,2);g.fillStyle=hp>.5?THEME.ok:hp>.25?THEME.warn:THEME.danger;g.fill();}
  g.restore();
}
let MODE='Graphical RPG';
function chrome(g,mapCanvas,style){
  g.fillStyle=THEME.background;g.fillRect(0,0,1100,900);
  const gr=g.createLinearGradient(0,0,0,58);gr.addColorStop(0,THEME.panel);gr.addColorStop(1,THEME.background);
  g.fillStyle=gr;g.fillRect(0,0,1100,58);
  g.fillStyle=THEME.border;rr(g,22,19,4,22,2);g.fill();
  g.textBaseline='middle';g.fillStyle=THEME.text;g.font='600 17px -apple-system,Helvetica';g.fillText('Saltmere Market',38,23);
  g.fillStyle=THEME.textDim;g.font='12px -apple-system,Helvetica';g.fillText('#4021  ·  Lower Harbour  ·  4 exits',38,42);
  const modes=[['Graphical RPG',126],['Tiles',62],['Plain',62],['Nodes',68]];let mx=1082-326;
  rr(g,mx-3,15,329,30,15);g.fillStyle=THEME.panel;g.fill();g.strokeStyle=A(THEME.border,.25);g.stroke();
  g.textAlign='center';g.font='600 12px -apple-system,Helvetica';
  for(const [n,w] of modes){const on=n==MODE;if(on){rr(g,mx,18,w,24,12);g.fillStyle=A(THEME.accent,.18);g.fill();g.strokeStyle=THEME.border;g.stroke();}
    g.fillStyle=on?THEME.accentText:THEME.textDim;g.fillText(n,mx+w/2,30.5);mx+=w+1;}
  g.textAlign='left';
  g.save();rr(g,VX,VY,VW,VH,14);g.clip();
  g.imageSmoothingEnabled=style!=='pixel';g.drawImage(mapCanvas,VX,VY,VW,VH);
  g.restore();
  rr(g,VX+.5,VY+.5,VW-1,VH-1,14);g.strokeStyle=A(THEME.border,.38);g.lineWidth=1;g.stroke();
  g.fillStyle=THEME.textDim;g.font='11px -apple-system,Helvetica';g.fillText('WaypointMU',22,888);
}
function hud(g,mini){
  const rpg=MODE=='Graphical RPG';
  rr(g,VX+VW/2-52,VY+VH-42,104,28,14);g.fillStyle=A(THEME.background,.78);g.fill();g.fillStyle=THEME.textDim;g.font='12px -apple-system,Helvetica';g.textAlign='center';g.textBaseline='middle';g.fillText('Saltmere',VX+VW/2,VY+VH-28);g.textAlign='left';
  if(rpg){
  // minimap
  const x=VX+VW-226,y=VY+14,w=212,h=170;
  g.save();rr(g,x,y,w,h,12);g.fillStyle=A(THEME.background,.86);g.fill();g.strokeStyle=A(THEME.border,.5);g.stroke();
  g.fillStyle=THEME.textDim;g.font='600 10px -apple-system,Helvetica';g.textBaseline='middle';g.fillText('SALTMERE',x+12,y+15);
  g.textAlign='right';g.fillText('N',x+w-12,y+15);g.textAlign='left';
  rr(g,x+8,y+27,w-16,h-35,7);g.clip();
  const ox=x+8,oy=y+27;
  g.fillStyle='#0c2b42';g.fillRect(ox,oy,200,140);
  g.fillStyle='#1d4a3c';g.fillRect(ox,oy,200,30);
  g.fillStyle='#3d5061';g.fillRect(ox+6,oy+24,188,62);
  g.fillStyle='#8a6a4a';g.fillRect(ox+84,oy+84,20,48);
  g.fillStyle='#c4745a';[[18,28,38,22],[76,26,44,22],[140,28,42,22],[154,62,32,20]].forEach(r=>g.fillRect(ox+r[0],oy+r[1],r[2],r[3]));
  g.strokeStyle=THEME.accent;g.setLineDash([3,3]);g.strokeRect(ox+40,oy+28,116,84);g.setLineDash([]);
  [[THEME.accent,94,66],[THEME.ok,84,70],[THEME.ok,104,72],[THEME.warn,54,58],[THEME.danger,132,98]].forEach(d=>{g.fillStyle=d[0];g.beginPath();g.arc(ox+d[1],oy+d[2],3,0,7);g.fill();});
  g.restore();}
  // zoom
  const zx=VX+VW-52,zy=VY+VH-150;
  ['+','−','◎'].forEach((s,i)=>{rr(g,zx,zy+i*46,38,38,11);g.fillStyle=A(THEME.background,.86);g.fill();g.strokeStyle=A(THEME.border,.45);g.stroke();
    g.fillStyle=THEME.accentText;g.font='500 20px -apple-system,Helvetica';g.textAlign='center';g.textBaseline='middle';g.fillText(s,zx+19,zy+i*46+19);});
  g.textAlign='left';
  if(!rpg)return;
  rr(g,VX+14,VY+VH-42,252,28,14);g.fillStyle=A(THEME.background,.82);g.fill();g.strokeStyle=A(THEME.border,.3);g.stroke();
  g.fillStyle=THEME.text;g.font='12px -apple-system,Helvetica';g.textBaseline='middle';g.fillText('19:42  ·  dusk  ·  light rain  ·  tide rising',VX+28,VY+VH-28);
}
