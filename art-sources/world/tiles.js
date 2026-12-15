// Tiles mode: the same rooms as textured, auto-tiled cells; walls where there is no exit.
const GRID=["ggg.....ggg",".fff.fff.ff",".fff.fff.ff","dcccccccccc","dccccccccoo","gccccccccoo","scccccccccc","sswwwpwwwww","s.wwwpwwwww"];
const BLD={f:(c,r)=>c<4?'A':c<8?'B':'C',o:()=>'E'};
const DOORS=new Set(['2,2,S','6,2,S','9,2,S','9,5,S']);
const WOOD=(x,y)=>T.plank(x,y);
const MAT={g:T.grass,d:T.dirt,c:T.cobble,f:T.flag,o:WOOD,s:T.sand,w:(x,y)=>T.water(x,y),p:(x,y)=>T.plank(y,x)};
function cellAt(c,r){return(GRID[r]&&GRID[r][c])||'.';}
function exitBetween(c,r,dir){const [dc,dr]={N:[0,-1],S:[0,1],W:[-1,0],E:[1,0]}[dir],a=cellAt(c,r),b=cellAt(c+dc,r+dr);
 if(a=='.'||b=='.')return false;
 const door=(dir=='S'&&DOORS.has(c+','+r+',S'))||(dir=='N'&&DOORS.has(c+','+(r-1)+',S'));if(door)return'door';
 const ia=BLD[a]?BLD[a](c,r):null,ib=BLD[b]?BLD[b](c+dc,r+dr):null;if(ia||ib)return ia===ib;
 const wa=a=='w',wb=b=='w';if(wa!=wb)return a=='p'||b=='p'||a=='s'||b=='s';
 return true;}
function sceneTiles(ctx,t,TH){g=ctx;const W=356,Hh=272,S=32,OX=2,OY=-8,prio={w:0,s:1,d:2,g:3,c:4};
 const hx=h=>[1,3,5].map(i=>parseInt(h.substr(i,2),16)),bg=hx(TH.background),ac=hx(TH.accent);
 g.fillStyle=TH.background;g.fillRect(0,0,W,Hh);
 for(let y=0;y<Hh;y++)for(let x=0;x<W;x++){const c=Math.floor((x-OX)/S),r=Math.floor((y-OY)/S);let m=cellAt(c,r);
  if(m=='.'){if(((x+y)%7==0)&&H(x,y,66)>.55)px(x,y,TH.panel);continue;}
  if(m in prio){ // auto-tile: outdoor materials meet along a noisy, seamless edge
   const jx=x+(N(x/7,y/7,61)-.5)*13,jy=y+(N(x/7,y/7,62)-.5)*13,m2=cellAt(Math.floor((jx-OX)/S),Math.floor((jy-OY)/S));
   if(m2 in prio&&((m=='w')==(m2=='w')||m=='s'||m2=='s'))m=m2;}
  px(x,y,m=='w'?T.water(x+t*5,y,t*1.3):MAT[m](x,y));
  if(m=='w'){const e=cellAt(Math.floor((x-OX)/S),Math.floor((y-7-OY)/S));if(e!='w'&&e!='.'&&H(x,y,9)>.45)px(x,y,P.foam[1]);}}
 // contact shadow inside walls
 const walls=[],doors=[];
 for(let r=0;r<GRID.length;r++)for(let c=0;c<11;c++){if(cellAt(c,r)=='.')continue;const x=OX+c*S,y=OY+r*S;
  for(const d of 'NSWE'){const e=exitBetween(c,r,d);const seg={N:[x,y,S,0],S:[x,y+S,S,0],W:[x,y,0,S],E:[x+S,y,0,S]}[d];
   if(e===false){walls.push(seg);for(let k=0;k<7;k++){const a=.42*(1-k/7)*((d=='S'||d=='E')?.55:1);g.fillStyle=`rgba(5,6,16,${a})`;
     if(d=='N')g.fillRect(x,y+k,S,1);if(d=='S')g.fillRect(x,y+S-1-k,S,1);if(d=='W')g.fillRect(x+k,y,1,S);if(d=='E')g.fillRect(x+S-1-k,y,1,S);}}
   else if(e=='door'&&d=='S')doors.push(seg);}}
 for(const [x,y,w,h] of walls){g.fillStyle='rgba(5,6,16,.55)';g.fillRect(x-1,y,w+4,h+4);}
 for(const [x,y,w,h] of walls){if(w){for(let i=-1;i<w+2;i++){const k=((x+i)%8+8)%8==7;px(x+i,y-2,P.stone[k?2:4]);px(x+i,y-1,P.stone[k?1:3]);px(x+i,y,P.stone[k?1:2]);px(x+i,y+1,P.stone[0]);}}
  else{for(let j=-1;j<h+2;j++){const k=((y+j)%8+8)%8==7;px(x-1,y+j,P.stone[k?2:4]);px(x,y+j,P.stone[k?1:3]);px(x+1,y+j,P.stone[k?0:1]);}}}
 for(const [x,y,w] of doors){R_(x,y-2,7,4,P.stone[3]);R_(x+25,y-2,7,4,P.stone[3]);R_(x+7,y-1,18,3,TH.warn);R_(x+7,y-2,18,1,'rgba(255,245,200,.85)');
  g.globalCompositeOperation='lighter';const gr=g.createRadialGradient(x+16,y,0,x+16,y,26);gr.addColorStop(0,'rgba(255,180,70,.38)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(x-12,y-26,56,52);g.globalCompositeOperation='source-over';}
 // theme tint over natural materials
 const img=g.getImageData(0,0,W,Hh),D=img.data,hue=[0,1,2].map(i=>bg[i]*4+ac[i]*.6+40),hm=(hue[0]+hue[1]+hue[2])/3,amb=hue.map(v=>.97*(.62+.38*v/hm));
 for(let i=0;i<D.length;i+=4)for(let k=0;k<3;k++)D[i+k]=Math.min(255,D[i+k]*amb[k]);
 g.putImageData(img,0,0);
 // markers, in theme colours
 const cx=OX+5*S+16,cy=OY+5*S+16,p=.5+.5*Math.sin(t*3);
 let gr=g.createRadialGradient(cx,cy,2,cx,cy,34);gr.addColorStop(0,TH.accent+'66');gr.addColorStop(1,TH.accent+'00');g.fillStyle=gr;g.fillRect(cx-34,cy-34,68,68);
 g.strokeStyle=TH.accent;g.lineWidth=2;g.strokeRect(cx-15,cy-15,30,30);
 g.fillStyle=TH.accentText;[[-15,-15,1,1],[15,-15,-1,1],[-15,15,1,-1],[15,15,-1,-1]].forEach(q=>{g.fillRect(cx+q[0]-(q[2]<0?7:0),cy+q[1]-(q[3]<0?2:0),7,2);g.fillRect(cx+q[0]-(q[2]<0?2:0),cy+q[1]-(q[3]<0?7:0),2,7);});
 function dot(x,y,c){g.fillStyle='rgba(0,0,0,.45)';g.beginPath();g.arc(x+1,y+2,6,0,7);g.fill();g.fillStyle='#0b0a14';g.beginPath();g.arc(x,y,6,0,7);g.fill();g.fillStyle=c;g.beginPath();g.arc(x,y,4.6,0,7);g.fill();g.fillStyle='rgba(255,255,255,.55)';g.fillRect(x-2,y-3,2,2);}
 dot(cx,cy,TH.accent);dot(cx-32,cy,TH.ok);dot(cx+32,cy-32,TH.ok);dot(OX+2*S+16,OY+5*S+16,TH.warn);dot(OX+7*S+16,OY+3*S+16,TH.warn);dot(OX+7*S+16,OY+7*S+16,TH.danger);
 return[[cx,cy-9,'You',null,'you'],[cx-32,cy-9,'Brugan',null,'party'],[cx+32,cy-41,'Ilsabet',null,'party'],[OX+7*S+16,OY+7*S+7,'Tidewrack Crab',null,'mob']];}
