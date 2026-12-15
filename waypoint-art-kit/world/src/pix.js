// Original pixel art, drawn from code. Every colour comes from a named ramp (= a palette slot).
let seed=7;function R(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}
function H(x,y,s=0){let n=(x*374761393+y*668265263+s*2246822519)>>>0;n=((n^(n>>>13))*1274126177)>>>0;return((n^(n>>>16))>>>0)/4294967296;}
function N(x,y,s=0){const xi=Math.floor(x),yi=Math.floor(y),fx=x-xi,fy=y-yi,u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);
 const a=H(xi,yi,s),b=H(xi+1,yi,s),c=H(xi,yi+1,s),d=H(xi+1,yi+1,s);return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;}
const P={
 cobble:['#2d3140','#434858','#5b6070','#757a86','#949697'],
 dirt:['#3a2a22','#574033','#735642','#8f6f52','#ab8b66'],
 grass:['#17301f','#234a28','#356632','#518440','#7ba24e'],
 sand:['#7a6446','#9c8259','#bda070','#d6bd8b','#ead7a8'],
 flag:['#343a46','#4a5260','#636d79','#7f8991','#9fa6a8'],
 plank:['#35211b','#543226','#764a31','#99653e','#bd8a55'],
 water:['#0a1e33','#0e3249','#14495e','#1f6b78','#4fa3a2'],
 foam:['#4fa3a2','#7cc4bd','#a9ded3','#d3f1e6','#f1fdf6'],
 cave:['#14111a','#241e2c','#372e40','#4e4256','#6d5f70'],
 stone:['#2b2d38','#454956','#656a75','#898d92','#b3b3ad'],
 plaster:['#6e5a4e','#97806a','#bba285','#d8c29e','#eddcba'],
 timber:['#24140f','#3b2118','#573224','#754730','#935f3d'],
 roofA:['#3d1117','#66201f','#943426','#bd5332','#e07e48'],
 roofB:['#0d2430','#123f4a','#1a6065','#2f8a82','#5eb8a2'],
 roofC:['#3a2a10','#654a17','#927022','#bd9a38','#e2c465'],
 roofD:['#221a33','#382b51','#554172','#775e95','#a087b8'],
 leaf:['#0d2119','#16382a','#215535','#3a783d','#6fa047'],
 bark:['#1e1310','#362119','#523324','#704a31','#926743'],
 glass:['#8a4a12','#d07f1e','#f4b23c','#ffdc7a','#fff5c4'],
 iron:['#0f1118','#1f242e','#353d49','#525d69','#7d8a93'],
 canvasA:['#4d1b26','#842b33','#b84440','#de6e55','#f4a37a'],
 canvasB:['#6c6153','#9d917d','#c9bda2','#e9ddc0','#fbf3da'],
 gold:['#6b4610','#a3701a','#d9a32c','#f3cf55','#fff0a0'],
 fish:['#24424f','#3d6d78','#6b9ea1','#a5cbc5','#dceee6'],
};
let g;
function px(x,y,c){g.fillStyle=c;g.fillRect(x|0,y|0,1,1);}
function R_(x,y,w,h,c){g.fillStyle=c;g.fillRect(x|0,y|0,w|0,h|0);}
const B4=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
function dith(x,y,v,r){const t=v*(r.length-1),i=Math.floor(t),f=t-i;return r[Math.max(0,Math.min(r.length-1,i+(f>(B4[(x&3)+(y&3)*4]+.5)/16?1:0)))];}
function cl(i){return Math.max(0,Math.min(4,i|0));}
// ---------- terrain (all periodic in 16 px: seamless) ----------
// Ground materials. Every one is periodic in 64 px on both axes, so a 64x64 tile is seamless.
function n64(x,y,sc,sd){const p=64/sc,fx0=x/sc,fy0=y/sc,xi=Math.floor(fx0),yi=Math.floor(fy0),fx=fx0-xi,fy=fy0-yi,u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy),
 h=(i,j)=>H(((i%p)+p)%p,((j%p)+p)%p,sd),A_=h(xi,yi),B_=h(xi+1,yi),C_=h(xi,yi+1),D_=h(xi+1,yi+1);return A_+(B_-A_)*u+(C_-A_)*v+(A_-B_-C_+D_)*u*v;}
const h64=(x,y,sd)=>H(x&63,y&63,sd),TAU=Math.PI/32;
function stones(x,y,C,CY,pal,moss){const M=64/C,MY=Math.round(64/CY),X=((x%64)+64)%64,Y=((y%64)+64)%64,ci=Math.floor(X/C),cj=Math.floor(Y/CY);
  let d1=1e9,d2=1e9,id=0,ox=0,oy=0;
  for(let b=-1;b<=1;b++)for(let a=-1;a<=1;a++){const i=ci+a,j=cj+b,wi=(i+M)%M,wj=(j+MY)%MY;
   const sx=(i+.2+((wj&1)?.5:0)+H(wi,wj,11)*.6)*C,sy=(j+.25+H(wi,wj,12)*.5)*CY,dx=X-sx,dy=(Y-sy)*1.25,d=dx*dx+dy*dy;
   if(d<d1){d2=d1;d1=d;id=wi+wj*8;ox=dx;oy=dy;}else if(d<d2)d2=d;}
  const e=Math.sqrt(d2)-Math.sqrt(d1),k=C/8;
  if(e<.95)return (n64(x,y,8,2)>.62&&h64(x,y,4)>.5)?moss[1+(h64(x,y,5)>.6)]:pal[h64(x,y,3)>.85?1:0];
  let s=1+Math.floor(H(id,3,13)*2.5);const l=-(ox+oy*1.3)/k;if(l>2.2)s++;if(l>4.6)s++;if(l<-2.6)s--;if(e<1.7&&l<0)s--;
  if(C>8&&Math.abs(n64(x,y,8,77)-.5)<.03)s--;
  if(n64(x,y,16,5)>.64)s++;if(n64(x,y,32,8)>.68)s--;return pal[cl(s)];}
const T={
 cobble:(x,y)=>stones(x,y,8,6.4,P.cobble,P.grass),
 rock:(x,y)=>stones(x,y,16,12.8,P.stone,P.leaf),
 dirt(x,y){let v=.25+n64(x,y,4,21)*.45+h64(x,y,22)*.2;if(h64(x,y,23)>.95)return P.dirt[4];if(h64(x,y-1,23)>.95)return P.dirt[0];return dith(x,y,v,P.dirt);},
 grass(x,y){let v=n64(x,y,16,31)*.75;const h=h64(x,y,32);if(h>.88)v+=.35;else if(h64(x,y-1,32)>.88)v+=.22;else if(h<.1)v-=.2;
   if(h64(x,y,33)>.993)return P.gold[3];return dith(x,y,v,P.grass);},
 sand(x,y){let v=.45+Math.sin((y+Math.sin(x*TAU*2)*2)*TAU*4)*.16+h64(x,y,41)*.25;return dith(x,y,v,P.sand);},
 flag(x,y){const lx=x&15,ly=y&15,big=(ly<8)?(x&15):((x+8)&15),r=ly&7;if(r==7||big==15)return P.flag[0];
   let s=2+(H(((x+(ly<8?0:8))>>4)&3,(y>>3)&7,51)>.5?1:0);if(r==0||big==0)s++;if(r==6||big==14)s--;if(h64(x,y,52)>.9)s--;return P.flag[cl(s)];},
 plank(x,y){const b=(x&63)>>2,lx=x&3,o=(y+b*7)&31;if(lx==3||o==0)return P.plank[0];if(o==2&&lx==1)return P.iron[3];
   let s=2+Math.floor(H(b,((y+b*7)&63)>>5,61)*2);if(lx==0)s++;if(H(x&63,(y&63)>>1,62)>.78)s--;return P.plank[cl(s)];},
 water(x,y,t=0){const w=Math.sin((x+Math.sin(y*TAU*2+t)*5)*TAU*2+y*TAU*4)*Math.sin(y*TAU*3+x*TAU);let v=.28+n64(x,y,16,71)*.35+w*.16;
   if(w>.82&&h64((x&63)>>2,y,72)>.5)return P.foam[1];return dith(x,y,v,P.water);},
 cave(x,y){let v=n64(x,y,8,81)*.8+h64(x,y,82)*.15;if(Math.abs(n64(x,y,16,83)-.5)<.025)v=0;if(h64(x,y,84)>.993)return P.foam[2];return dith(x,y,v,P.cave);},
};
function fillT(f,x0,y0,w,h,pred){for(let y=y0;y<y0+h;y++)for(let x=x0;x<x0+w;x++)if(!pred||pred(x,y))px(x,y,f(x,y));}
// ---------- structures ----------
function shadow(x,y,w,h,a=.35){g.fillStyle=`rgba(8,8,26,${a})`;g.fillRect(x,y,w,h);}
function oval(cx,cy,rx,ry,a=.4){g.fillStyle=`rgba(8,8,26,${a})`;for(let y=-ry;y<=ry;y++){const w=Math.round(rx*Math.sqrt(1-y*y/(ry*ry+.5)));g.fillRect(cx-w,cy+y,w*2+1,1);}}
function win(x,y,w,h,lit=true){R_(x-1,y-1,w+2,h+2,P.timber[0]);
 for(let j=0;j<h;j++)for(let i=0;i<w;i++)px(x+i,y+j,lit?dith(i,j,1-j/h*.6,P.glass):P.water[1+(i+j<4)]);
 R_(x+(w>>1),y,1,h,P.timber[1]);R_(x,y+(h>>1),w,1,P.timber[1]);R_(x-2,y+h+1,w+4,1,P.stone[4]);R_(x-1,y+h+2,w+2,1,P.stone[1]);}
function door(x,y,w,h,arch=true){for(let j=0;j<h;j++)for(let i=0;i<w;i++){const dx=i-(w-1)/2;if(arch&&j<w/2&&dx*dx+(j-w/2)*(j-w/2)>w*w/4+1)continue;
  px(x+i,y+j,i%3==2?P.timber[1]:P.timber[i<w/2?3:2]);}
 px(x+w-3,y+(h>>1)+1,P.gold[3]);R_(x-2,y+h,w+4,2,P.stone[3]);R_(x-2,y+h+2,w+4,1,P.stone[1]);}
function roof(x,y,w,h,r,kind='tile'){ // hipped front slope
 for(let j=0;j<h;j++){const ins=Math.round((h-1-j)*.55);
  for(let i=ins;i<w-ins;i++){let s;
   if(kind=='thatch'){s=2+(H(x+i,(j+(H(x+i,1,9)*5|0))>>2,91)>.55)-(H(x+i,j,92)>.72);if(j%7==6)s--;}
   else if(kind=='slate'){const ro=j>>2,lx=(i+ro*3)%7,ly=j&3;s=2+(H((i+ro*3)/7|0,ro,93)>.6);if(ly==3||lx==6)s=0;else if(ly==0)s++;}
   else{const ro=Math.floor(j/5),lx=(i+ro*3)%6,ly=j%5;s=2+(H((i+ro*3)/6|0,ro,94)>.7);if(ly==4)s=(lx==0||lx==5)?0:1;else if(lx==5)s=1;else if(ly==0||lx==1)s++;}
   const u=(i-ins)/(w-2*ins);if(u>.78)s--;if(u<.12)s++;if(j<2)s++;
   if(N((x+i)/14,(y+j)/9,95)>.72&&H(x+i,y+j,96)>.45){px(x+i,y+j,P.leaf[3+(H(i,j)>.6)]);continue;}
   px(x+i,y+j,r[cl(s)]);}
  px(x+ins,y+j,r[0]);px(x+w-ins-1,y+j,r[0]);}
 const i0=Math.round((h-1)*.55);R_(x+i0-1,y-2,w-2*i0+2,2,r[1]);R_(x+i0,y-2,w-2*i0,1,r[4]);
 R_(x-1,y+h,w+2,2,r[0]);}
function chimney(x,y,h){for(let j=0;j<h;j++)for(let i=0;i<8;i++){let s=(j%3==2||(i+(j/3|0)*3)%5==4)?1:3;if(i>5)s--;px(x+i,y+j,P.stone[cl(s)]);}
 R_(x-1,y-2,10,3,P.stone[4]);R_(x+1,y-2,6,2,P.iron[0]);
 for(let k=0;k<9;k++){const cx=x+4+Math.sin(k*.9)*4+k*3.2,cy=y-6-k*5,rad=2.5+k*.75;
  for(let a=-rad;a<=rad;a++)for(let b=-rad;b<=rad;b++)if(a*a+b*b<rad*rad&&H(cx+a|0,cy+b|0,97)<.78-k*.075)px(cx+a,cy+b,`rgba(190,200,215,${.34-k*.03})`);}}
function wall(x,y,w,h,style){for(let j=0;j<h;j++)for(let i=0;i<w;i++){let c;
  if(style=='stone'){const ro=j>>2,lx=(i+ro*5)%10,ly=j&3;let s=2+(H((i+ro*5)/10|0,ro,98)>.6);if(ly==3||lx==9)s=0;else if(ly==0)s++;if(i>w-6)s--;c=P.stone[cl(s)];}
  else if(style=='board'){let s=2+(H(i/4|0,3,99)>.5);if(i%4==3)s=0;if(H(i,j>>1,100)>.8)s--;if(i>w-6)s--;c=P.plank[cl(s)];}
  else{let v=.62+N((x+i)/6,(y+j)/6,101)*.3-(i>w-7?.25:0);c=dith(i,j,v,P.plaster);}
  if(j<4)c=P.timber[j<2?0:1];px(x+i,y+j,c);}
 if(style=='frame'){const t=P.timber[2],d=P.timber[0];
  [0,(w/3|0),(2*w/3|0),w-3].forEach(p=>{R_(x+p,y,3,h,t);R_(x+p+2,y,1,h,d);});R_(x,y+h-8,w,2,t);R_(x,y+h-6,w,1,d);}
 R_(x,y+h-5,w,5,P.stone[1]);for(let i=0;i<w;i+=7)R_(x+i,y+h-5,6,3,P.stone[2]);
 R_(x,y,1,h,P.timber[0]);R_(x+w-1,y,1,h,P.timber[0]);}
function house(k,x,y){ // x,y = top-left of roof
 const S={tavern:{w:92,rh:40,wh:38,r:P.roofA,k:'tile',wall:'frame'},
  chandler:{w:84,rh:44,wh:36,r:P.roofB,k:'slate',wall:'stone'},
  bakery:{w:78,rh:38,wh:34,r:P.roofC,k:'thatch',wall:'plaster'},
  boathouse:{w:70,rh:36,wh:31,r:P.roofD,k:'slate',wall:'board'}}[k];
 shadow(x+S.w-2,y+S.rh+6,16,S.wh-4,.3);shadow(x,y+S.rh+S.wh,S.w+10,6,.32);
 wall(x+5,y+S.rh,S.w-10,S.wh,S.wall);roof(x,y,S.w,S.rh,S.r,S.k);chimney(x+S.w-28,y-4,20);
 // dormer
 const dx=x+(S.w>>1)-10,dy=y+S.rh-23;
 for(let j=0;j<10;j++)for(let i=-j-2;i<=j+1;i++)px(dx+10+i,dy+j,j==0||i<-j?S.r[4]:i>j-1?S.r[0]:S.r[i<0?3:2]);
 R_(dx+2,dy+10,17,13,P.plaster[2]);R_(dx+15,dy+10,4,13,P.plaster[1]);win(dx+7,dy+12,7,8,k!='boathouse');
 const by=y+S.rh+10;
 if(k=='tavern'){door(x+39,by+4,14,S.wh-16);win(x+15,by+3,14,12);win(x+63,by+3,14,12);
  R_(x+59,by-6,16,2,P.iron[1]);R_(x+61,by-4,13,11,P.timber[0]);R_(x+62,by-3,11,9,P.roofB[2]);R_(x+65,by-1,5,6,P.gold[3]);R_(x+70,by,2,3,P.gold[2]);R_(x+65,by-2,5,2,P.foam[4]);}
 if(k=='chandler'){door(x+56,by+2,13,S.wh-14,false);win(x+14,by+2,28,13);
  for(let i=0;i<34;i++){const s=(i/5|0)&1,r=s?P.canvasB:P.roofB;R_(x+11+i,by-7,1,6,r[3]);R_(x+11+i,by-1,1,(i%5==2)?3:2,r[2]);}}
 if(k=='bakery'){door(x+14,by+2,13,S.wh-14);win(x+39,by+2,24,12);
  for(let i=0;i<4;i++){R_(x+41+i*5,by+10,4,3,P.gold[1]);R_(x+41+i*5,by+10,3,1,P.gold[3]);}}
 if(k=='boathouse'){door(x+22,by-1,26,S.wh-10,false);R_(x+34,by-1,2,S.wh-10,P.timber[0]);
  for(let a=0;a<6.28;a+=.08){px(x+58+Math.cos(a)*6,by+6+Math.sin(a)*6,((a*1.27|0)&1)?P.canvasA[2]:P.canvasB[3]);px(x+58+Math.cos(a)*5,by+6+Math.sin(a)*5,((a*1.27|0)&1)?P.canvasA[3]:P.canvasB[4]);px(x+58+Math.cos(a)*4,by+6+Math.sin(a)*4,((a*1.27|0)&1)?P.canvasA[1]:P.canvasB[2]);}}
}
function bunting(x0,y0,x1,y1,sag){const n=Math.abs(x1-x0);for(let i=0;i<=n;i++){const t=i/n,x=x0+(x1-x0)*t,y=Math.round(y0+(y1-y0)*t+Math.sin(t*3.1416)*sag);px(x,y,P.iron[0]);
  if(i%9==4){const L=FLK?FLK(i+x0):1;R_(x-1,y+1,3,1,P.iron[1]);R_(x-2,y+2,5,4,P.glass[L>.93?3:2]);R_(x-1,y+3,3,2,P.glass[4]);R_(x-1,y+6,3,1,P.glass[1]);}}}
function cat(x,y,t){oval(x+5,y+9,7,2,.4);const c=P.iron;R_(x+1,y+3,8,6,c[2]);R_(x,y-2,7,6,c[2]);px(x,y-3,c[2]);px(x+6,y-3,c[2]);px(x+2,y,'#d7ff5a');px(x+4,y,'#d7ff5a');
  const w=Math.round(Math.sin(t*2.2)*2);R_(x+9,y+7,4,2,c[2]);R_(x+12,y+2+w/2,2,6,c[2]);R_(x+2,y+5,3,4,c[3]);}
function puddle(cx,cy,rx,ry,t){for(let y=-ry;y<=ry;y++)for(let x=-rx;x<=rx;x++){const d=x*x/(rx*rx)+y*y/(ry*ry)+(N((cx+x)/5,(cy+y)/4,55)-.5)*.7;if(d<1){let v=.35+Math.sin(x*.5+y+t*2)*.12-y/ry*.18;px(cx+x,cy+y,d>.82?P.cobble[0]:dith(x,y,v,P.water));}}}
function tree(cx,by,s=1,kind=0){oval(cx+5,by,15*s|0,5*s|0,.38);
 R_(cx-2,by-16*s,5,16*s,P.bark[2]);R_(cx+1,by-16*s,2,16*s,P.bark[1]);R_(cx-4,by-2,9,2,P.bark[1]);
 if(kind==1){for(let t=0;t<4;t++){const top=by-62*s+t*11*s,hh=23*s,ww=(10+t*4.5)*s;
   for(let j=0;j<hh;j++){const w=Math.round(ww*j/hh);for(let i=-w;i<=w;i++){let v=.55-i/(ww*2.4)-j/hh*.35+(H(cx+i,top+j,5)-.5)*.5;if(j>hh-3&&H(i,t,6)>.5)continue;px(cx+i,top+j,dith(i,j,v,P.leaf));}}}return;}
 const blobs=[[0,-30,17],[-12,-21,12],[12,-22,12],[-6,-40,12],[8,-38,11],[0,-18,12]];
 for(let y=-58*s;y<0;y++)for(let x=-28*s;x<28*s;x++){let best=-1,v=0;
  for(const b of blobs){const dx=x/s-b[0],dy=y/s-b[1],r=b[2]+(N((cx+x)/4,(by+y)/4,7)-.5)*7,d=dx*dx+dy*dy;
   if(d<r*r){const z=Math.sqrt(r*r-d)/r;if(z>best){best=z;v=.14+z*.38-dx/r*.2-dy/r*.32;}}}
  if(best>=0){v+=(H(cx+x>>1,by+y>>1,8)-.5)*.5;px(cx+x,by+y,dith(x,y,v,P.leaf));}}
}
function crate(x,y,s=14){oval(x+s/2+3,y+s+1,s*.75|0,3,.4);
 R_(x,y-4,s,4,P.plank[4]);R_(x,y,s,s,P.plank[0]);R_(x+1,y+1,s-2,s-2,P.plank[2]);
 for(let i=1;i<s-1;i++){R_(x+i,y+i,2,1,P.plank[3]);R_(x+i,y+s-1-i,2,1,P.plank[3]);}
 R_(x,y,s,2,P.plank[3]);R_(x,y+s-2,s,2,P.plank[1]);R_(x,y,2,s,P.plank[3]);R_(x+s-2,y,2,s,P.plank[1]);R_(x+1,y-4,s-2,1,P.sand[3]);}
function barrel(x,y){oval(x+9,y+17,10,3,.4);
 for(let j=0;j<17;j++){const b=Math.round(Math.sin(j/16*3.14)*2);for(let i=-b;i<12+b;i++){let s=3-Math.floor((i+b)/(12+2*b)*3.6);if(i%3==2)s--;
   px(x+i,y+j,(j==3||j==13)?P.iron[cl(s+1)]:P.plank[cl(s+1)]);}}
 oval(x+6,y,6,3,.9);for(let k=-2;k<=2;k++){const w=Math.round(5*Math.sqrt(1-k*k/6));R_(x+6-w,y+k,w*2,1,P.plank[k<0?2:3]);}}
function lamp(x,y){oval(x+4,y,8,3,.4);
 R_(x-2,y-3,6,3,P.iron[2]);R_(x-1,y-40,3,38,P.iron[2]);R_(x-1,y-40,1,38,P.iron[4]);
 R_(x-6,y-54,13,2,P.iron[1]);R_(x-4,y-57,9,3,P.iron[3]);R_(x-1,y-60,3,3,P.iron[3]);
 R_(x-5,y-52,11,12,P.iron[0]);for(let j=0;j<10;j++)for(let i=0;i<9;i++)px(x-4+i,y-51+j,i==4?P.iron[1]:dith(i,j,1-Math.hypot(i-4,j-5)/8,P.glass));}
function stall(x,y){shadow(x+4,y+44,66,8,.35);
 R_(x+2,y+10,3,38,P.timber[2]);R_(x+59,y+10,3,38,P.timber[1]);
 R_(x+5,y+14,54,16,P.timber[0]);
 R_(x,y+30,64,18,P.plank[1]);for(let i=0;i<64;i+=8){R_(x+i,y+32,7,15,P.plank[2+(i/8&1)]);}R_(x-2,y+27,68,4,P.plank[4]);
 const goods=[P.fish,P.canvasA,P.gold,P.leaf,P.fish];
 for(let k=0;k<5;k++){const gx=x+3+k*12;R_(gx,y+22,11,6,P.plank[0]);for(let n=0;n<7;n++){const a=gx+1+(H(n,k,3)*7|0),b=y+19+(H(n,k,4)*5|0);R_(a,b,3,3,goods[k][3]);px(a,b,goods[k][4]);px(a+2,b+2,goods[k][1]);}}
 for(let j=0;j<20;j++){const ins=Math.round((19-j)*.4);for(let i=ins-6;i<70-ins;i++){const s=((i+60)/9|0)&1,r=s?P.canvasB:P.canvasA;let sh=3;if(j>16)sh=2;if(i>52)sh--;if(j<2)sh=4;px(x+i,y-8+j,r[sh]);}}
 for(let i=-6;i<70;i++){const s=((i+60)/9|0)&1,r=s?P.canvasB:P.canvasA,d=3+Math.round(Math.abs(Math.sin((i+6)/9*3.14))*4);R_(x+i,y+12,1,d,r[2]);px(x+i,y+12+d,r[0]);}}
function well(cx,y){oval(cx+6,y+22,28,9,.38);
 for(let j=-12;j<=12;j++){const w=Math.round(25*Math.sqrt(1-j*j/150));for(let i=-w;i<=w;i++)px(cx+i,y+j+10,dith(i,j,.7-i/70,P.stone));}
 R_(cx-25,y+10,51,12,P.stone[2]);for(let i=-25;i<25;i+=8){R_(cx+i,y+11,7,5,P.stone[3]);R_(cx+i+3,y+17,7,5,P.stone[i>8?1:2]);}
 for(let j=-12;j<=12;j++){const w=Math.round(25*Math.sqrt(1-j*j/150));R_(cx-w,y+j+22,w*2,1,j>0?P.stone[1]:P.stone[2]);}
 for(let j=-12;j<=12;j++){const w=Math.round(25*Math.sqrt(1-j*j/150));R_(cx-w,y+j+8,w*2,1,P.stone[4]);}
 for(let j=-9;j<=9;j++){const w=Math.round(20*Math.sqrt(1-j*j/90));for(let i=-w;i<=w;i++)px(cx+i,y+j+8,T.water(cx+i,y+j*2));}
 R_(cx-3,y-20,7,30,P.stone[3]);R_(cx+1,y-20,3,30,P.stone[1]);
 for(let k=0;k<18;k++){px(cx-5-k*.55,y-16+k*k*.07,P.foam[3]);px(cx+5+k*.55,y-16+k*k*.07,P.foam[2]);}
 R_(cx-9,y-24,19,5,P.stone[4]);R_(cx-9,y-19,19,2,P.stone[1]);
 ["......11.....","....114431...","...14444431.1","..1e44443321.","..144433322211","..133333222.11","...1333221...1",".....1221....."].forEach((r,j)=>[...r].forEach((ch,i)=>{if(ch=='.')return;px(cx-7+i,y-32+j,ch=='e'?'#241400':P.gold[+ch]);}));}
function boat(x,y){g.fillStyle='rgba(3,10,22,.45)';g.fillRect(x+4,y+56,36,5);
 for(let j=0;j<60;j++){const t=j/59,w=Math.round(19*Math.sin(Math.min(1,t*1.15)*2.55)+2);for(let i=-w;i<=w;i++){let c;
  const e=Math.abs(i)>w-3;c=e?P.roofB[i<0?4:2]:(j%9<2?P.plank[1]:P.plank[i<0?3:2]);px(x+20+i,y+j,c);}}
 R_(x+6,y+22,29,4,P.plank[4]);R_(x+5,y+38,31,4,P.plank[4]);R_(x+12,y+27,9,9,P.sand[2]);R_(x+13,y+28,6,4,P.sand[4]);}
function post(x,y){R_(x-3,y-14,7,18,P.bark[2]);R_(x+1,y-14,3,18,P.bark[1]);R_(x-3,y-15,7,3,P.bark[4]);R_(x-3,y-8,7,3,P.sand[3]);R_(x-4,y+4,9,1,P.foam[2]);R_(x-6,y+6,13,1,P.foam[0]);}
function bush(cx,cy){oval(cx+3,cy+4,11,3,.35);for(let y=-10;y<5;y++)for(let x=-13;x<14;x++){const d=x*x/169+(y+1)*(y+1)/70+(N((cx+x)/3,(cy+y)/3,9)-.5)*.5;if(d<1){const c=H(cx+x,cy+y,10)>.965?P.canvasA[3]:dith(x,y,.55-x/40-y/18+(H(x,y,11)-.5)*.4,P.leaf);px(cx+x,cy+y,c);}}}
function stairs(x,y,w,n){for(let k=0;k<n;k++){R_(x,y+k*5,w,3,P.stone[4-(k>n/2)]);R_(x,y+k*5+3,w,2,P.stone[1]);}R_(x-3,y-2,3,n*5+4,P.stone[2]);R_(x+w,y-2,3,n*5+4,P.stone[1]);}
function net(x,y){for(let i=0;i<34;i++)for(let j=0;j<20;j++)if(((i+j)%5==0||(i-j+40)%5==0)&&j<14+Math.sin(i/4)*4)px(x+i,y+j,P.sand[1]);[[3,5],[17,10],[29,4]].forEach(p=>{R_(x+p[0],y+p[1],4,4,P.canvasA[2]);px(x+p[0],y+p[1],P.canvasA[4]);});}
// ---------- characters: one drawing each, letters are palette slots ----------
const TOK={
you:{s:{h:P.bark,c:P.roofB,p:P.iron,k:P.sand,b:P.plank},rows:[
"......cccccc....","....cc444443c...","...c44444443cc..","..c4333333333c..","..c3hhhhhhhh3c..","..c3hkkkkkkh2c..","..c3kkkkkkkk2c..","..c3kekkkkek2c..","..c3kkkkkkkk2c..","...c2kkmmkk2c...","..bbc2kkkk2cc...",".b.bcc3333ccc...","b..b3c4443c33c..","b..k33bbbb33k2c.","b..k3cbggbc3k2c.","b...cc3333ccc22c",".b..c3pppp3cc22c","..b.cpp22ppc222.","....c33..33c22..",".....33..33.22..",".....pp..pp.....","....bbb..bbb....","....bbb..bbb...."]},
smith:{s:{h:P.roofA,c:P.plank,p:P.iron,k:P.sand,b:P.stone},rows:[
"................","................",".....bbbbbb.....","....b444433b....","...b44433332b...","...bbbbbbbbbb...","...hkkkkkkkkh...","...hkekkkkekh...","...hhkk22kkhh...","...h443333333...","..ch44333333hc..",".bbh43333332hbb.","b44bh433332hb33b","b43bch3332hcb32b",".kkbcch32hccbkk.",".kkbccchhcccbkk.","...bccggggccb...","....cccccccc....","....ppp22ppp....","....pp....pp....","....pp....pp....","...bbb....bbb...","..bbbb....bbbb.."]},
mage:{s:{h:P.canvasB,c:P.roofD,p:P.roofD,k:P.sand,b:P.bark},rows:[
".........cc.....","........c43.....",".......c443.....","......c4433.....",".....c44333..fff",".....c4g433..fgf","....c444333..fff","cccc44433333ccbc",".c444333333322b.","...hhkkkkkkhh.b.","...hkekkkkekh.b.","...hkkkkkkkkh.b.","...hhkkmmkkhh.b.","....h2kkkk2h..b.","...c44cggc33c.b.","..c444c44c333ckk","..c43cc43cc32ckk","..kk.c4433c2..b.",".....c4433c2..b.","....c44333c22.b.","....c43333322.b.","...c443333322cb.","...cggggggggg2b."]},
keeper:{s:{h:P.dirt,c:P.roofC,p:P.canvasB,k:P.sand,b:P.bark},rows:[
"......hhhh......",".....h433h......",".....h332h......","....hhhhhhhh....","...h44333332h...","...h3kkkkkk3h...","...hkkkkkkkkh...","...hkekkkkekh...","....kmkkkkmk....","....kkkmmkkk....",".....2kkkk2.....","...cccpppp333...","..c44pppppp333..","..c43pppppp332..","..kk3pggggp3kk..","..kk.pppppp.kk..","....cppppppc....","....cppppppc....","...c4pppppp32...","...c43pppp332...","...c4433333322..","....bb....bb....","...bbb....bbb..."]},
guard:{s:{h:P.iron,c:P.canvasA,p:P.iron,k:P.sand,b:P.iron},rows:[
"..b....gg.......",".b4b..gggg......",".b4b.bbbbbb.....","..b.b444433b....","..p.b443332b....","..p.bbbbbbbbb...","..p.bkkkkkkkb...","..p.bkekkkekb...","..p.bkkkkkkkb...","..p..kkmmmkk....","..p.ccbbbbbcc...","..kc44b443bbbbbb","..kc43b433b44443","..p.3cb332b4gg43","..p..ccggccbgggg","..p..c4433cb4gg3","..p..c4333cb4433","..p..pp..pp.b32.","..p..pp..pp..b..","..p..bb..bb.....","..p..bb..bb.....","..p.bbb..bbb....","..p.bbb..bbb...."]},
crab:{s:{h:P.fish,c:P.roofA,p:P.leaf,k:P.roofA,b:P.roofA},rows:[
".bbb..................bbb.....","b444b................b444b....","b4443b..............b4443b....","b43.b3b....f....f...b3b.43....","b43..32b...e....e..b23..43....",".b332222b..k....k.b222233b....","..b2222b...k....k..b2222b.....","...b33b..bbkbbbbkbb..b33b.....","....b33bb44444444443bb33b.....",".....b3b4444pp4444333b3b......","......b444pppp44433333b.......",".....b44444pp4444333332b......",".....b4444444444433pp32b......",".....b43f4f4f4f4f3pppp2b......",".....b3300000000003pp22b......","....bb33f0f0f0f0f3333222bb....","...b3bb33333333333322222bb3b..","..b3b.b222222222222222b..b3b..",".b3b...bb222222222222bb...b3b.",".b2.b3b..bbbbbbbbbbbb..b3b.2b.","...b3b.b3b.........b3b..b3b...","...b2..b2...........2b...2b..."]},
};
function token(k,x,y,flip=false,st={}){const t=TOK[k],W=Math.max(...t.rows.map(r=>r.length)),Hh=t.rows.length;
 const at=(i,j)=>{const r=t.rows[j];if(!r)return'.';return r[flip?W-1-i:i]||'.';};
 const step=st.step??-1,legs=Hh-(k=='crab'?5:4),bob=(step==1||step==3)?-1:0;
 oval(x+(W>>1)+2,y+Hh,W*.48|0,3,.42);
 for(let j=-1;j<=Hh;j++)for(let i=-1;i<=W;i++){const ch=at(i,j);let c=null;
  if(ch=='.'){if([[1,0],[-1,0],[0,1],[0,-1]].some(d=>at(i+d[0],j+d[1])!='.'))c='#0b0a14';}
  else if(t.s[ch]){const r=t.s[ch];c=r[ch=='b'?1:ch=='k'?3:ch=='p'?2:ch=='c'?1:2];}
  else if('01234'.includes(ch)){let q=i-1,L='c';while(q>=0){const z=at(q,j);if(t.s[z]){L=z;break;}q--;}
   if(q<0){for(let jj=j-1;jj>=0;jj--){const z=at(i,jj);if(t.s[z]){L=z;break;}}}
   c=t.s[L][+ch];}
  else if(ch=='e')c=k=='crab'?'#d7ff5a':'#171321';
  else if(ch=='m')c='#8a3a3a';
  else if(ch=='g')c=P.gold[3];
  else if(ch=='f')c=k=='crab'?'#f4efd8':P.foam[3];
  if(!c)continue;
  let oy=0;
  if(j>=legs){if(step==0&&i<W/2)oy=-2;if(step==2&&i>=W/2)oy=-2;}
  else oy=bob+(st.breath&&j<Hh*.55?1:0);
  px(x+i,y+j+oy,c);}
 return[W,Hh];}
function ring(cx,cy,rx,ry,c){for(let a=0;a<6.28;a+=.02){px(Math.round(cx+Math.cos(a)*rx),Math.round(cy+Math.sin(a)*ry),c);}}
// ---------- scene: static layer is baked once, everything that moves is drawn per frame ----------
let FLK=null,BAKE=null;
// Theme slots. In the client these come from the active client theme.
const THEMES={
 waypoint:{background:'#081120',panel:'#0b1a2f',border:'#2dd4bf',text:'#eaf6fb',textDim:'#7f9bb3',accent:'#5eead4',accentText:'#aef5ea',danger:'#f87171',warn:'#fbbf24',ok:'#34d399'},
 dungeon:{background:'#0d0907',panel:'#1c120c',border:'#c2692b',text:'#f3e6d2',textDim:'#a08a70',accent:'#ff9a3d',accentText:'#ffd5a3',danger:'#e5484d',warn:'#e2b33c',ok:'#8fbf4d'},
 scifi:{background:'#07040f',panel:'#140b26',border:'#c04bff',text:'#f4eaff',textDim:'#9c84bd',accent:'#e879f9',accentText:'#f5c2ff',danger:'#ff4d6d',warn:'#ffd166',ok:'#3df5a7'},
};
function sceneA(ctx,t=0,TH=THEMES.waypoint){g=ctx;const W=356,Hh=272,shore=218,PX=160;seed=7;
 FLK=k=>.9+.06*Math.sin(t*7.3+k)+.04*Math.sin(t*17.1+k*2.7);
 if(!BAKE){const c=document.createElement('canvas');c.width=W;c.height=Hh;const keep=g;g=c.getContext('2d',{willReadFrequently:true});
  fillT(T.grass,0,0,W,60);
  fillT(T.cobble,0,84,W,shore-84);
  fillT(T.dirt,0,88,36,64,(x,y)=>x<28+N(y/9,3,3)*9&&y<146+N(x/7,2,4)*8);
  fillT(T.grass,0,148,36,42,(x,y)=>x<28+N(y/9,3,3)*9&&y>146+N(x/7,2,4)*8);
  [[10,70,1,1],[28,48,.75,1],[140,56,.8,0],[152,80,.7,1],[132,86,.6,1],[268,54,.8,1],[276,82,.6,0],[348,44,.8,1],[256,24,.8,0],[118,20,.75,0]].forEach(q=>tree(...q));
  bush(10,96);bush(146,90);bush(268,92);
  const ch=chimney;chimney=(x,y,h)=>{for(let j=0;j<h;j++)for(let i=0;i<8;i++){let s=(j%3==2||(i+(j/3|0)*3)%5==4)?1:3;if(i>5)s--;px(x+i,y+j,P.stone[cl(s)]);}R_(x-1,y-2,10,3,P.stone[4]);R_(x+1,y-2,6,2,P.iron[0]);};
  house('tavern',34,10);house('chandler',164,8);house('bakery',282,16);house('boathouse',289,117);chimney=ch;
  g=keep;BAKE=c;}
 g.clearRect(0,0,W,Hh);g.drawImage(BAKE,0,0);
 // water, beach, quay (moving)
 fillT((x,y)=>T.water(x+t*5,y,t*1.3),0,shore,W,Hh-shore);
 const tide=Math.sin(t*1.4)*.06;
 fillT(T.sand,0,shore-4,76,56,(x,y)=>(x/(62+N(y/9,1,6)*26))**2+((y-shore)/(34+N(x/11,2,7)*18))**2<1);
 for(let y=shore;y<Hh;y++)for(let x=0;x<100;x++){const d=(x/(62+N(y/9,1,6)*26))**2+((y-shore)/(34+N(x/11,2,7)*18))**2;if(d>=1-tide&&d<1.22+tide&&H(x,y,14)<1.3-d+tide*2)px(x,y,P.foam[d<1.09+tide?3:1]);}
 for(let x=76;x<W;x++)for(let j=0;j<15;j++){const lx=(x+(j/5|0)*6)%13,ly=j%5;let s=2;if(ly==4||lx==12)s=0;else if(ly==0)s=3;if(j>10)s--;
   px(x,shore-3+j,j<3?P.stone[j==0?4:3]:(j>10&&H(x,j,13)>.5?P.leaf[2]:P.stone[cl(s)]));}
 for(let x=76;x<W;x++){const h=H(x,1,15)+Math.sin(t*2+x/9)*.25;if(h>.35)px(x,shore+12+(H(x,2,15)*3|0),P.foam[1]);}
 stairs(46,shore-6,28,3);
 shadow(PX+34,shore+12,12,58,.45);
 for(let y=shore-3;y<Hh;y++)for(let x=PX;x<PX+34;x++)px(x,y,T.plank(y,x));
 R_(PX,shore-3,2,80,P.plank[4]);R_(PX+32,shore-3,2,80,P.plank[0]);
 [shore+22,shore+52].forEach(y=>{post(PX-1,y);post(PX+35,y);});
 const bob=Math.round(Math.sin(t*1.6)*1.4);boat(106,226+bob);
 crate(PX+18,shore+22,12);
 puddle(150,196,24,7,t);puddle(276,110,17,6,t);
 stall(44,118);well(206,112);
 crate(268,182,15);crate(284,188,13);crate(274,169,12);cat(286,174,t);barrel(316,190);barrel(332,193);barrel(28,188);
 crate(122,112,12);barrel(120,130);net(234,196);
 bush(8,166);bush(348,112);
 const L=[],walk=walkState(t);
 function who(k,x,y,name,hp,kind,f,st){x=Math.round(x);y=Math.round(y);const w=Math.max(...TOK[k].rows.map(r=>r.length)),h=TOK[k].rows.length;
   if(kind=='you'){const p=.5+.5*Math.sin(t*3);g.globalAlpha=.75+.25*p;ring(x+8,y+h,15,6,TH.accent);ring(x+8,y+h,14,5,TH.accent);g.globalAlpha=1;}
   if(kind=='mob'){ring(x+15,y+h,21,7,TH.danger);}
   token(k,x,y,f,st);L.push([x+w/2,y-4,name,hp,kind]);}
 const br=p=>Math.sin(t*2+p)>.55?1:0;
 token('guard',266,96,false,{breath:br(1)});L.push([274,92,'Watchman Hale',null,'npc']);
 who('keeper',72,166,'Marta the Fishwife',null,'npc',false,{breath:br(2)});
 const cs=walk.map((p,i)=>({k:['you','smith','mage'][i],...p})).sort((a,b)=>a.y-b.y);
 for(const c of cs){const meta={you:['You',.67,'you'],smith:['Brugan',.82,'party'],mage:['Ilsabet',.41,'party']}[c.k];
  who(c.k,c.x,c.y,meta[0],meta[1],meta[2],c.flip,{step:c.moving?Math.floor(t*7)&3:-1,breath:c.moving?0:br(c.x)});}
 who('crab',228+Math.round(Math.sin(t*.9)*6),232+Math.round(Math.sin(t*1.8)*2),'Tidewrack Crab',.93,'mob',false,{step:Math.floor(t*4)&3});
 lamp(116,214);lamp(252,156);lamp(PX+38,shore+56);lamp(26,142);
 bunting(34,58,164,54,12);bunting(248,54,356,58,12);
 // smoke
 for(const [sx,sy,ph] of [[102,6,0],[224,4,1.7],[336,12,3.1]])for(let k=0;k<9;k++){const q=(k+((t*.7+ph)%1)),cx=sx+Math.sin(q*.9+ph)*4+q*3.2,cy=sy-6-q*5,rad=2.5+q*.75;
  for(let a=-rad;a<=rad;a++)for(let b=-rad;b<=rad;b++)if(a*a+b*b<rad*rad&&H(a+40|0,b+40|0,97+k)<.78-q*.075)px(cx+a,cy+b,`rgba(190,200,215,${Math.max(0,.34-q*.032)})`);}
 // ---------- light + theme tint ----------
 const hx=h=>[1,3,5].map(i=>parseInt(h.substr(i,2),16));
 const bg=hx(TH.background),ac=hx(TH.accent),wn=hx(TH.warn);
 // ambient = how bright the theme's background is, hued halfway between background and accent
 const hue=[0,1,2].map(i=>bg[i]*4+ac[i]*.6+40),hm=(hue[0]+hue[1]+hue[2])/3,base=.72+(bg[0]+bg[1]+bg[2])/765*.5;
 const amb=hue.map(v=>base*(.55+.45*v/hm));
 const lc=[.55+wn[0]/255*.3,.38+wn[1]/255*.3,.12+wn[2]/255*.6];
 const img=g.getImageData(0,0,W,Hh),d=img.data;
 const lights=[[116,166,84,1.05],[252,108,82,1.05],[190,168,80,.9],[26,94,66,.9],[80,68,46,.7],[206,66,50,.7],[330,74,48,.75],[78,148,48,.75],[198,226,58,.75],[98,66,60,.35],[300,62,60,.35],[320,160,46,.6]].map((q,i)=>[q[0],q[1],q[2],q[3]*FLK(i*3)]);
 for(let y=0;y<Hh;y++)for(let x=0;x<W;x++){let l=0;
  for(const q of lights){const dx=x-q[0],dy=(y-q[1])*1.2,s=dx*dx+dy*dy;if(s<q[2]*q[2]){const u=1-Math.sqrt(s)/q[2];l+=u*u*q[3];}}
  l=Math.min(1.25,l);l=Math.floor(l*7+(B4[(x&3)+(y&3)*4])/16)/7;
  const i=(y*W+x)*4,vx=(x/W-.5),vy=(y/Hh-.5),vig=1-(vx*vx+vy*vy)*.75;
  for(let c=0;c<3;c++)d[i+c]=Math.min(255,d[i+c]*(amb[c]+l*lc[c]*1.25)*vig+l*lc[c]*22+bg[c]*.12);
  if(y>shore+14&&!(x>=PX-4&&x<PX+40)&&!(x>105&&x<147&&y>224)){for(const rx of [98,252,302,330]){const dx=Math.abs(x-rx-Math.sin(y*.55+t*2.4)*(1.5+(y-shore)*.05)),fall=1-(y-shore)/90;
    if(dx<3.5&&fall>0&&H(x>>1,y+(t*3|0),19)>.42){d[i]+=300*lc[0]*fall;d[i+1]+=230*lc[1]*fall;d[i+2]+=120*lc[2]*fall;}}}
  const mist=Math.max(0,N((x+t*4)/55,y/24,44)-.55)*(y>shore?.55:.18);
  d[i]+=(150-d[i])*mist;d[i+1]+=(185-d[i+1])*mist;d[i+2]+=(200-d[i+2])*mist;
 }
 g.putImageData(img,0,0);
 g.globalCompositeOperation='lighter';
 for(const [x,y,r] of [[117,168,34],[253,110,34],[199,228,28],[27,96,30]]){const gr=g.createRadialGradient(x,y,0,x,y,r*FLK(x));gr.addColorStop(0,`rgba(${lc.map(v=>v*230|0)},.30)`);gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);}
 g.globalCompositeOperation='source-over';
 for(let k=0;k<38;k++){const a=R(),b=R(),c=R();px(a*W+Math.sin(t*.8+k)*4,b*190+Math.cos(t*.6+k*2)*3,`rgba(${lc.map(v=>Math.min(255,v*290)|0)},${(.25+c*.55)*(.6+.4*Math.sin(t*2.5+k))})`);}
 [[96,82],[228,66],[300,190]].forEach((p,n)=>{[[0,0],[5,-3],[11,1]].forEach((o,m)=>{const x=(p[0]+o[0]+t*(9+n*3))%400-20,y=p[1]+o[1]+Math.sin(t*1.3+n)*3,f=Math.sin(t*9+m)>0?-1:1;px(x,y,'#e8f0f4');px(x-1,y+f,'#e8f0f4');px(x+1,y+f,'#e8f0f4');});});
 // rain
 g.strokeStyle='rgba(190,215,235,.34)';g.lineWidth=1;g.beginPath();
 for(let k=0;k<110;k++){const x=((H(k,1,71)*420-t*38)%420+420)%420-30,y=((H(k,2,71)*300+t*230*(.8+H(k,3,71)*.4))%300)-14,l=4+H(k,4,71)*5;g.moveTo(x,y);g.lineTo(x-l*.3,y+l);}g.stroke();
 for(let k=0;k<22;k++){const p=(t*1.3+H(k,5,72))%1,n=Math.floor(t*1.3+H(k,5,72)),x=H(k,n,73)*W,y=shore+16+H(k,n,74)*(Hh-shore-16);if(x>PX&&x<PX+34)continue;g.strokeStyle=`rgba(200,235,240,${.55*(1-p)})`;g.beginPath();g.ellipse(x,y,1+p*5,.6+p*2.2,0,0,7);g.stroke();}
 return L;}
// party walks a short loop in the square, followers trail the leader
function walkState(t){const home=[[166,160],[134,148],[198,148]],D=12,path=[[166,160],[234,166],[238,184],[160,186],[126,172],[166,160]];
 const seg=[],len=path.slice(1).map((p,i)=>Math.hypot(p[0]-path[i][0],p[1]-path[i][1])),tot=len.reduce((a,b)=>a+b);
 const at=s=>{let q=Math.max(0,Math.min(tot,s)),i=0;while(i<len.length-1&&q>len[i]){q-=len[i];i++;}const f=q/len[i];return{x:path[i][0]+(path[i+1][0]-path[i][0])*f,y:path[i][1]+(path[i+1][1]-path[i][1])*f,flip:path[i+1][0]<path[i][0]};};
 if(t<=0)return home.map(p=>({x:p[0],y:p[1],moving:false,flip:false}));
 const sp=30,s=(t-1)*sp;
 return home.map((h,i)=>{const lag=i*24,u=s-lag;if(u<=0)return{x:h[0],y:h[1],moving:false,flip:false};
  const p=at(u),b=Math.min(1,u/30),done=u>=tot;return{x:p.x*b+h[0]*(1-b),y:p.y*b+h[1]*(1-b),moving:!done,flip:p.flip};});}
