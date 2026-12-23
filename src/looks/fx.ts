/**
 * Everything that glows, smokes or lies on the ground: field circles, ground
 * marks, particles, crystals and the lights they throw. All instanced, written
 * afresh each frame: eight draws however much is going on.
 *
 * How it stays readable in a fight: the floor under a field keeps its own
 * picture (a faint fill, never a solid disc); the EMOTION is the colour and the
 * moving pattern inside; the TEAM is the colour and the shape of the edge
 * (yours smooth, theirs thorned, nobody's dashed), standing a little off the
 * ground so it shows behind bodies. White-hot is kept for the instant of a hit.
 */
import * as THREE from 'three';
import { stripReach, trace, type DrawnShape, type FieldShapes } from '../mage/client/shapes.js';
import type { Style } from './styles.js';

/** Emotions, index as EMO: main, hot and deep colours (sRGB). */
const MAIN = [0xb4d8ff, 0xff3b1c, 0x8f55ff, 0x3a74ff, 0xffbe3a, 0x8be01f, 0x2fd6d0];
const HOT = [0xf2f9ff, 0xffd38a, 0xe2ccff, 0xc4dcff, 0xfff4cf, 0xf4ffb0, 0xdcfffa];
const DEEP = [0x27323f, 0x2c0a05, 0x0d0518, 0x07122e, 0x33220a, 0x0c2208, 0x062a2a];
const lin = (h: number) => new THREE.Color(h);
export const EMO_MAIN = MAIN.map(lin);
export const EMO_HOT = HOT.map(lin);
export const EMO_DEEP = DEEP.map(lin);
/** Teams: players, enemies, nobody, hunters. */
export const TEAM_C = [0x69bdff, 0xff4d3d, 0xd9d0bd, 0xf0e2b8].map(lin);

export const SP = { dot: 0, smoke: 1, spark: 2, shard: 3, ring: 4, leaf: 5, flame: 6, glint: 7, drop: 8, bar: 9, beam: 10 } as const;
export const DC = { shadow: 0, unit: 1, shock: 2, scorch: 3, slash: 4, reticle: 5, pool: 6, range: 7 } as const;

const NOISE = `
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return vn(p)*.53+vn(p*2.03+7.)*.27+vn(p*4.1+3.)*.13+vn(p*8.3+1.)*.07; }
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }`;

const SPRITE_V = `
attribute vec4 a0,a1,a2; attribute vec2 a3; varying vec2 vP; varying vec4 vC; varying float vT,vA,vS;
void main(){ vec3 R=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),U=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]),F=vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
 vec2 q=position.xy; vec3 w; vT=a2.w; vA=a3.y; vP=q; vC=a1; vS=a3.x;
 if(vT>8.5&&vT<9.5) w=a0.xyz+R*q.x*a0.w+U*q.y*a0.w*.14;
 else if(dot(a2.xyz,a2.xyz)>1e-8){ vec3 s=normalize(cross(a2.xyz,F)); w=a0.xyz+a2.xyz*(q.y*.5+.5)+s*q.x*a0.w; }
 else { float c=cos(a3.x),n=sin(a3.x); vec2 k=vec2(q.x*c-q.y*n,q.x*n+q.y*c); w=a0.xyz+(R*k.x+U*k.y)*a0.w; }
 gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
const SPRITE_F = `
uniform float time,toon; varying vec2 vP; varying vec4 vC; varying float vT,vA,vS; ${NOISE}
float edge(float v,float at,float soft){ return mix(smoothstep(at-soft,at+soft,v),smoothstep(at-.03,at+.03,v),toon); }
void main(){ int t=int(vT+.5); vec2 p=vP; float r=length(p),c=0.,k=1.; vec3 col=vC.rgb;
 if(t==0){ c=toon>.5?smoothstep(.5,.46,r):pow(max(1.-r,0.),2.4); }
 else if(t==1){ float n=fb(p*1.7+vA*31.+vec2(0.,-time*.25)); float d=1.-r+(n-.5)*1.1; c=edge(d,.42,.34)*smoothstep(1.,.82,r); col*=.72+.55*n+.35*(p.y*.5); }
 else if(t==2){ float w=1.-abs(p.x); c=pow(max(w,0.),toon>.5?.6:2.)*smoothstep(-1.,.7,p.y)*smoothstep(1.,.82,p.y); if(toon>.5) c=step(.3,c); }
 else if(t==3){ float d=max(abs(p.x)*1.7+p.y*.6,-p.y)-.5; c=smoothstep(.03,-.03,d); col*=.65+.5*step(p.x,0.); }
 else if(t==4){ float w=mix(.3,.05,vA); c=smoothstep(w,0.,abs(r-.86+w*.3))*smoothstep(1.,.96,r); if(toon>.5) c=step(.4,c); }
 else if(t==5){ float d=abs(p.x)-.34*(1.-p.y*p.y)*(1.-.45*p.y); c=smoothstep(.04,-.04,d)*step(abs(p.y),1.); col*=.7+.5*step(0.,p.x); }
 else if(t==6){ vec2 q=p; q.x+=(vn(vec2(vA*17.,q.y*1.5-time*3.4))-.5)*.75*(q.y+1.)*.5; float w=.62*(1.-smoothstep(-.7,1.,q.y))*smoothstep(-1.,-.55,q.y); float d=w-abs(q.x); c=edge(d,.12,.12); float h=edge(d,.36,.14); col=mix(col,col*1.6+dot(col,vec3(.4))*.7,h); }
 else if(t==7){ vec2 q=abs(p); c=max(0.,1.-r)*.5+max(0.,1.-q.x*14.-q.y)+max(0.,1.-q.y*14.-q.x); if(toon>.5) c=step(.0,.09-q.x*q.y*3.-max(q.x,q.y)*.085); c=min(c,1.6); }
 else if(t==8){ c=smoothstep(.5,0.,abs(p.x))*smoothstep(-1.,.2,p.y)*smoothstep(1.,.9,p.y); }
 else if(t==9){ float on=step(p.x*.5+.5,vA); vec2 q=abs(p); float in_=step(q.x,.965)*step(q.y,.62); col=mix(vec3(.012,.012,.016),mix(vec3(.05,.045,.05),vC.rgb*(.75+.4*p.y),on),in_); gl_FragColor=vec4(col*vC.a,vC.a); return; }
 else { float j=(vn(vec2(p.y*7.+vA*9.,floor(time*24.)))-.5)*1.1*(1.-p.y*p.y); float d=abs(p.x*2.-j); c=pow(max(1.-d*.55,0.),7.)*1.2+pow(max(1.-d*.8,0.),2.)*.28; if(toon>.5) c=step(d,.42); }
 if(c<.003) discard; gl_FragColor=vec4(col*c*k,vC.a*min(c,1.)); }`;

const DECAL_V = `
attribute vec4 a0,a1,a2; varying vec2 vP,vW; varying vec4 vC,vD;
void main(){ float c=cos(a2.y),s=sin(a2.y); vec2 q=position.xz*1.2; vP=q; vec2 k=vec2(q.x*c+q.y*s,-q.x*s+q.y*c)*a0.w; vC=a1; vD=a2; vec3 w=vec3(a0.x+k.x,a0.y,a0.z+k.y); vW=w.xz; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
/** The team's edge, shared by fields and the rings under units: 0 smooth, 1 thorns, 2 dashes, 3 diamonds. */
const EDGE = `
float teamEdge(float r,float a,float w,float team,float n,float aa){ int t=int(team+.5); float u=a/6.2831853*n;
 if(t==1){ float f=abs(fract(u)-.5)*2.; float out_=1.+w*3.6*max(0.,1.-f*1.55); return smoothstep(aa,-aa,abs(r-1.)-w*.5)+smoothstep(aa,-aa,max(r-out_,1.-r))*.95; }
 if(t==2){ return smoothstep(aa,-aa,abs(r-1.)-w*.62)*smoothstep(.28,.34,abs(fract(u)-.5)*2.); }
 if(t==3){ float f=abs(fract(u*.5)-.5)*2.; return max(smoothstep(aa,-aa,abs(r-1.)-w*.3),smoothstep(aa,-aa,abs(r-1.)-w*2.*max(0.,1.-f*5.))); }
 return smoothstep(aa,-aa,abs(r-1.)-w*.5); }`;
const DECAL_F = `
uniform float time,toon; varying vec2 vP,vW; varying vec4 vC,vD; ${NOISE} ${EDGE}
void main(){ int t=int(vD.x+.5); vec2 p=vP; float r=length(p),aa=max(fwidth(r),.004),a=atan(p.x,p.y); vec4 o=vec4(0.); float u=vD.z;
 if(t==0){ float d=max(1.-r,0.); o=vec4(0.,0.,0.,vC.a*(toon>.5?smoothstep(.16,.2,d):d*d*(3.-2.*d))); }
 else if(t==1){ float e=teamEdge(r*1.08,a+time*.25,.09,u,u>.5&&u<1.5?10.:8.,aa); o=vec4(vC.rgb*e,vC.a*e); }
 else if(t==2){ float R=mix(.12,1.,1.-pow(1.-u,2.6)),w=mix(.42,.03,u); float n=fb(vec2(a*2.,r*3.)+vD.w*9.); float e=smoothstep(w,0.,R-r)*smoothstep(-.012-aa,0.,R-r); e*=.55+.9*n; if(toon>.5) e=step(.42,e); o=vec4(vC.rgb*e*(1.-u)*(1.-u),vC.a*e*(1.-u)); }
 else if(t==3){ float n=fb(p*2.6+vD.w*17.); float e=smoothstep(.18,.62,1.-r+(n-.5)*.75); float cr=smoothstep(.05,.0,abs(fb(p*4.+vD.w*5.)-.47))*e*smoothstep(1.,.2,r); o=vec4(vC.rgb*cr*u,vC.a*e*(.6+.4*n)); }
 else if(t==4){ float half_=vD.w; float s=a/half_; float head=mix(-1.1,1.25,pow(u,.55)); float along=smoothstep(head-1.5,head,s)*smoothstep(head+.06,head,s)*step(abs(s),1.05); float mid=.8,wd=.23*along*(1.-.4*u); float e=smoothstep(wd,0.,abs(r-mid-.08*along)); float hot=smoothstep(wd*.35,0.,abs(r-mid-.13*along)); e*=along; if(toon>.5) e=step(.35,e); o=vec4((vC.rgb*e+vC.rgb*hot*along*1.6)*(1.-u*u),vC.a*e*(1.-u)); }
 else if(t==5){ float e=smoothstep(aa,-aa,abs(r-.8)-.045)*smoothstep(.2,.26,abs(fract(a/1.5707963+.5+time*.12)-.5)); e+=smoothstep(aa,-aa,r-.1); o=vec4(vC.rgb*e,vC.a*e); }
 else if(t==6){ float d=max(1.-r,0.); o=vec4(vC.rgb*d*d*(.75+.5*fb(vW*1.4)),0.); }
 else { float e=smoothstep(aa*1.5,0.,abs(r-1.))*smoothstep(.2,.3,abs(fract(a*7.6394)-.5)); o=vec4(vC.rgb*e,vC.a*e); }
 if(o.a+o.r+o.g+o.b<.002) discard; gl_FragColor=o; }`;

const FIELD_V = `
attribute vec4 a0,a1,a2,a3,a4; varying vec2 vP; varying vec4 vC,vD; varying float vR; varying vec4 vS; varying vec2 vU; varying float vReach;
void main(){ vec2 q=position.xz*1.22; vC=a1; vD=a2; vR=a0.w; vS=a3; vReach=a4.w; if(a2.w>.5) q=(a4.xy+position.xz*a4.z-a0.xz)/a0.w; vP=q; vU=(a0.xz+q*a0.w-a3.xy)*a3.z; gl_Position=projectionMatrix*viewMatrix*vec4(a0.x+q.x*a0.w,a0.y,a0.z+q.y*a0.w,1.); }`;
// a1: emotion, team, life 0..1, fade · a2: seed (with a shape: metres round it), kind (0 field, 1 zone, 2 preview), age, 1 + the layer of its shape (0 a circle)
// a3: the shape grid's corner, 1 over its side, how far it has got · a4: the square that holds it, a strip's length (0 a splash, -1 one still growing)
const FIELD_F = `
uniform float time,toon,power; uniform vec3 M[7],H[7],D[7],T[4]; uniform highp sampler2DArray shapes,rims; varying vec2 vP; varying vec4 vC,vD; varying float vR; varying vec4 vS; varying vec2 vU; varying float vReach; ${NOISE} ${EDGE}
float vedge(vec2 p){ vec2 n=floor(p),f=fract(p),mr=vec2(0.); float md=8.; vec2 mg=vec2(0.); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j),r=g+h22(n+g)-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mg=g; } } md=8.; for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ vec2 g=mg+vec2(i,j),r=g+h22(n+g)-f; if(dot(mr-r,mr-r)>1e-5) md=min(md,dot(.5*(mr+r),normalize(r-mr))); } return md; }
void main(){ int e=int(vC.x+.5); float kind=vD.y,seed=vD.x*13.7,age=vD.z,t=time; vec2 p=vP; bool shp=vD.w>.5,strip=shp&&vReach>0.; float along=0.,side=0.,off=0.,ra,ea=0.;
 if(shp){ float l=vD.w-1.,h=1./64.; vec3 s=texture(shapes,vec3(vU,l)).rgb; vec3 q=texture(rims,vec3(vU,l)).rgb; ea=atan(q.y,q.x); ra=max(s.r/max(vS.w,.01),0.); along=s.g; side=s.b;
  if(strip) off=vS.w<vReach-.01?max(s.r,s.g-vS.w):q.z; else { vec2 g=vec2(texture(shapes,vec3(vU+vec2(h,0.),l)).r-texture(shapes,vec3(vU-vec2(h,0.),l)).r,texture(shapes,vec3(vU+vec2(0.,h),l)).r-texture(shapes,vec3(vU-vec2(0.,h),l)).r)*vS.z*32.; off=vReach<-.5?(s.r-vS.w)/clamp(length(g),.35,4.):q.z; }
 } else { float grow=1.-pow(1.-clamp(age/.35,0.,1.),3.); p/=max(grow,.02); ra=length(p); }
 // r is 0 in the middle and 1 at the edge whatever the outline, in true widths near that edge; ea runs round the outline.
 float hw=strip?(sqrt(vReach*vReach+9.87*vR*vR)-vReach)/3.1416:1.; if(strip) ra=max(1.+off/hw,0.); float r=shp?max(mix(ra,1.+off/vR,smoothstep(.55,.9,ra)),0.):ra,a=atan(p.x,p.y),aa=max(fwidth(r),.004); if(r>1.24) discard;
 float in_=smoothstep(aa,-aa,r-1.); vec2 w=p*vR; float pat=0.,dark=.28,hot=0.;
 if(e==1&&strip){ float n=fb(w*1.6+seed),mouth=smoothstep(-.6,1.4,min(along,vReach-along)); float gap=side-(.03*mouth+.24*n*mouth*hw+.05*sin(t*2.6-along*1.6)); float d=vedge(w*1.5+seed+n*.6); float beat=.6+.4*sin(t*3.4-along*2.2+n*4.); float near=smoothstep(hw,.1,side);
  hot=smoothstep(.07,-.05,gap)+smoothstep(.03,0.,d)*beat*near*.75; pat=smoothstep(.5,-.05,gap)*.75+smoothstep(.09,0.,d)*beat*(.3+.7*near)+smoothstep(.36,0.,d)*.14; dark=.8; }
 else if(e==1){ vec2 q=w*.95+seed; q+=(vec2(vn(q*1.7),vn(q*1.7+9.))-.5)*.7; float d=vedge(q); float beat=.55+.45*sin(t*3.2-r*4.+fb(q)*5.); pat=smoothstep(.075,.0,d)*beat+smoothstep(.34,0.,d)*.2; hot=smoothstep(.028,0.,d)*beat; dark=.72; }
 else if(e==2&&strip){ vec2 q=w*1.1+vec2(fb(w*.7+t*.12),fb(w*.7-t*.1+7.))*1.6; float n=fb(q+seed-t*.18),m=fb(q*2.1-seed+t*.12); pat=smoothstep(.46,.72,n)*.55+smoothstep(.58,.7,m)*.4; hot=smoothstep(.7,.82,m)*.16; dark=.8; }
 else if(e==2){ vec2 q=rot(1.5/(r+.28)+t*.55)*w; float n=fb(q*1.15+seed),m=fb(q*2.4-seed); pat=smoothstep(.5,.72,n)*.5+smoothstep(.61,.7,m)*.4; hot=smoothstep(.72,.82,m)*.14; dark=.82-.2*r; }
 else if(e==3){ for(int l=0;l<3;l++){ float fl=float(l); vec2 q=w*(.95+.25*fl)+seed+fl*4.3,i=floor(q); float h=h12(i+fl*7.),ph=fract(t*(.55+.2*h)+h*7.); vec2 c=fract(q)-.5-(h22(i+fl)-.5)*.35; float d=length(c); pat+=smoothstep(.05,.0,abs(d-ph*.46))*(1.-ph)*.8; hot+=smoothstep(.03,.0,abs(d-ph*.46))*(1.-ph)*(1.-ph)*.5; } pat+=.12*fb(w*.8+vec2(t*.1,0.)+seed); dark=.7; if(shp){ float n=fb(w*1.1+seed),s=sin(off*9.+t*1.5+n*5.); pat+=smoothstep(.55,1.,s)*.34*smoothstep(-1.5,-.1,off); hot+=smoothstep(.93,1.,s)*.25*smoothstep(-.9,-.1,off); } }
 else if(e==4){ float s=sin(a*7.+t*.35)*.5+.5,s2=sin(a*12.-t*.22+1.)*.5+.5; pat=(pow(s,5.)*.5+pow(s2,8.)*.35)*smoothstep(1.02,.12,r)+pow(max(1.-r,0.),2.)*.55; hot=pow(max(1.-r*1.7,0.),2.)*.6; dark=.3; }
 else if(e==5&&strip){ float g=min(1.,min(along+.4,vReach-along+.4)/1.2),n=fb(w*1.3+seed)-.5,o=t*.35; float v1=abs(side-hw*g*(.34+.3*sin(along*1.9-o)+.35*n)),v2=abs(side-hw*g*(.34-.3*sin(along*1.9-o)-.3*n)),v3=abs(side-hw*(.3+.5*fract(along*.8-o*.4)))+.12*step(.5,fract(along*.8-o*.4)); pat=smoothstep(.1,.03,v1)*.75+smoothstep(.08,.02,v2)*.6+smoothstep(.05,.01,v3)*.4; hot=smoothstep(.035,0.,v1)*.6; dark=.64; }
 else if(e==5){ float l=log(r+.06),s=abs(fract(a/6.2831853*4.+l*1.15-t*.13)-.5),b=abs(fract(a/6.2831853*4.-l*2.6+t*.13)-.5); float wd=.16*(1.-r*.55); pat=smoothstep(wd,wd*.35,s)*.7+smoothstep(.05,.0,b)*smoothstep(.34,.16,s)*.7; hot=smoothstep(.03,0.,s)*.6; pat*=smoothstep(.04,.3,r); dark=.64; }
 else if(e==6){ float s=sin(r*11.-t*1.25+.5*sin(a*3.+t*.3)); pat=pow(max(s,0.),3.)*.42+.1; hot=pow(max(s,0.),18.)*.3; dark=.42; }
 else { float n=fb(w*.9+vec2(t*.22,-t*.13)+seed); pat=smoothstep(.42,.75,n)*.5; dark=.2; }
 if(kind>.5&&kind<1.5){ float rr=abs(r-.8); float tick=step(.62,fract((a+t*.4)/6.2831853*18.)); float g=smoothstep(.012+aa,.0,rr)+smoothstep(.045,.03,rr)*tick*.8+smoothstep(.012+aa,0.,abs(r-.32))*.7; vec2 q=rot(-t*.3)*p; float tri=max(abs(q.x)*.866+q.y*.5,-q.y); g+=smoothstep(.01+aa,0.,abs(tri-.4))*.7; q=rot(3.14159)*q; tri=max(abs(q.x)*.866+q.y*.5,-q.y); g+=smoothstep(.01+aa,0.,abs(tri-.4))*.7; pat+=g*.55; hot+=g*.22; dark+=.1; }
 vec3 m=M[e]; float band=smoothstep(.66,1.,r)*(strip?0.:.3); float life=vC.z; float fade=vC.w;
 vec3 c; float al;
 if(toon>.5){ float q=step(.34,pat); c=mix(D[e]*1.4+m*.16,m*.8,q); c=mix(c,H[e]*1.05,step(.42,hot)); al=mix(.58,.92,q); c+=m*band*.8; c*=in_*al; al*=in_; }
 else { c=(m*(.05+pat*1.15+band)+H[e]*hot*1.4)*power*in_; al=clamp(dark,0.,.86)*in_*(.85+.15*r); if(strip) c*=mix(.12,1.,smoothstep(.98,.86,r)); }
 float wd=clamp(.075/vR,.016,.05)*(toon>.5?1.5:1.),n=floor((shp?vD.x/6.2831853:vR)*(vC.y>.5&&vC.y<1.5?13.:9.));
 float ed=teamEdge(r,(shp?ea:a)+3.14159,wd,vC.y,n,aa); float arc=step((shp?ea:a)/6.2831853+.5,life); ed*=mix(.3,1.,arc); if(kind>1.5){ ed*=.6; c*=.5; al*=.4; }
 vec3 tc=T[int(vC.y+.5)]; if(toon>.5){ float ink=smoothstep(wd*1.3+aa,wd*1.3-aa,abs(r-1.)); c=mix(c,vec3(.01,.004,.02),ink*.9); al=max(al,ink*.9); }
 c=mix(c,tc*(toon>.5?1.:.92),min(ed,1.)); al=mix(al,.9,min(ed,1.)); gl_FragColor=vec4(c,al)*fade*smoothstep(0.,.12,age); }`;
const RIM_V = `
attribute vec4 a0,a1,a2; varying vec3 vL; varying vec4 vC; varying float vR,vG;
void main(){ float g=1.-pow(1.-clamp(a2.z/.35,0.,1.),3.); vL=position; vC=a1; vR=a0.w; vG=g; vec3 w=vec3(a0.x+position.x*a0.w*g,.02+position.y*.62,a0.z+position.z*a0.w*g); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
const RIM_F = `
uniform float time,toon,power; uniform vec3 M[7],T[4]; varying vec3 vL; varying vec4 vC; varying float vR,vG; ${NOISE}
void main(){ float a=atan(vL.x,vL.z); float h=vL.y; int e=int(vC.x+.5); vec2 q=vec2(a*vR*1.6,h*1.2-time*(e==3||e==2?-.5:.6)); float n=vn(q*2.)*.6+vn(q*4.3)*.4; float g=(1.-h)*(1.-h); float k=g*(.35+.9*n); if(toon>.5) k=step(.42,k)*.45; vec3 c=mix(T[int(vC.y+.5)],M[e],.8)*k*.34*power; gl_FragColor=vec4(c*vC.w*vG,0.); }`;

/** The same low wall of light round a shape: one upright piece for every bit of its outline. */
const HEM_V = `
attribute vec4 a0,a1; varying vec3 vL; varying vec4 vC;
void main(){ vec2 q=mix(a0.xy,a0.zw,position.x+.5); vL=vec3(q,position.y+.5).xzy; vC=a1; gl_Position=projectionMatrix*viewMatrix*vec4(q.x,.02+vL.y*.62,q.y,1.); }`;
const HEM_F = `
uniform float time,toon,power; uniform vec3 M[7],T[4]; varying vec3 vL; varying vec4 vC; ${NOISE}
void main(){ float h=vL.y; int e=int(vC.x+.5); vec2 q=vec2((vL.x-vL.z)*1.6,h*1.2-time*(e==3?-.5:.6)); float n=vn(q*2.)*.6+vn(q*4.3)*.4; float k=(1.-h)*(1.-h)*(.35+.9*n); if(toon>.5) k=step(.42,k)*.45; vec3 c=mix(T[int(vC.y+.5)],M[e],.8)*k*.34*power; gl_FragColor=vec4(c*vC.w,0.); }`;

const CRYSTAL_V = `
attribute vec4 iCol; varying vec3 vN,vW; varying vec4 vC; varying float vY;
void main(){ vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vN=normalize(mat3(instanceMatrix)*normal); vW=w.xyz; vC=iCol; vY=position.y; gl_Position=projectionMatrix*viewMatrix*w; }`;
const CRYSTAL_F = `
uniform float time,toon,power; varying vec3 vN,vW; varying vec4 vC; varying float vY; ${NOISE}
void main(){ vec3 n=normalize(vN); vec3 v=normalize(cameraPosition-vW); v=normalize(vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2])); float f=pow(1.-abs(dot(n,v)),2.2); float l=max(dot(n,normalize(vec3(-.5,.8,-.35))),0.); float vein=smoothstep(.08,0.,abs(fb(vW.xz*1.4+vW.y*1.9+3.)-.47));
 vec3 c; if(toon>.5){ c=vC.rgb*(l>.55?1.05:l>.2?.7:.4)+vC.rgb*step(.55,f)*.6; } else { c=vC.rgb*(.05+.22*l+f*1.1+vein*.9*(1.-vY*.6)+pow(1.-clamp(vY,0.,1.),3.)*1.1)*power; c+=vec3(l*l*.05); }
 c+=vC.a*vec3(1.6); gl_FragColor=vec4(c,1.); }`;

const mulberry = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Instanced quads with a few vec4s each. */
class Batch {
  readonly mesh: THREE.Mesh;
  readonly data: Float32Array[];
  private readonly attrs: THREE.InstancedBufferAttribute[];
  n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly max: number, sizes: readonly number[], order: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.attributes[k]!);
    this.data = sizes.map((s) => new Float32Array(max * s));
    this.attrs = this.data.map((d, i) => new THREE.InstancedBufferAttribute(d, sizes[i]!).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute);
    this.attrs.forEach((a, i) => g.setAttribute(`a${i}`, a));
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }
  flush(): void {
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
    this.n = 0;
  }
}

export interface Bit {
  k: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Pull down (positive falls), air drag, pull toward (tx, tz). */
  g: number; drag: number;
  s0: number; s1: number;
  c: THREE.Color; p: number; a: number;
  t: number; life: number;
  rot: number; vr: number;
  /** Drawn stretched along its motion by this many seconds of it. */
  st: number;
  aux: number;
  back: boolean;
  /** Goes round (tx, tz) at this many radians a second, drawn in by `pull`. */
  tx: number; tz: number; spin: number; pull: number;
}
interface Flash { x: number; y: number; z: number; c: THREE.Color; p: number; r: number; t: number; life: number }
interface Mark { k: number; x: number; y: number; z: number; r: number; c: THREE.Color; p: number; a: number; yaw: number; w: number; t: number; life: number }
interface Beam { a: [number, number, number]; b: [number, number, number]; c: THREE.Color; t: number; life: number; w: number }

export class Fx {
  readonly root = new THREE.Group();
  private readonly back: Batch;
  private readonly front: Batch;
  private readonly decals: Batch;
  private readonly fields: Batch;
  private readonly rims: Batch;
  private readonly hems: Batch;
  readonly crystals: THREE.InstancedMesh;
  private readonly crystalCol: THREE.InstancedBufferAttribute;
  private crystalN = 0;
  private readonly bits: Bit[] = [];
  private readonly flashes: Flash[] = [];
  private readonly marks: Mark[] = [];
  private readonly beams: Beam[] = [];
  private readonly lights: THREE.PointLight[] = [];
  private readonly wants: { x: number; y: number; z: number; c: THREE.Color; p: number; r: number; w: number }[] = [];
  private wantN = 0;
  private readonly u = { time: { value: 0 }, toon: { value: 0 }, power: { value: 1 }, M: { value: EMO_MAIN }, H: { value: EMO_HOT }, D: { value: EMO_DEEP }, T: { value: TEAM_C }, shapes: { value: null as THREE.Texture | null }, rims: { value: null as THREE.Texture | null } };
  readonly rnd = mulberry(9);
  /** Where the camera looks: lights far from it are dropped first. */
  fx = 0;
  fz = 0;

  constructor(readonly style: Style, lights = 10, areas: FieldShapes | null = null) {
    this.u.shapes.value = areas?.texture ?? null;
    this.u.rims.value = areas?.rim ?? null;
    this.u.toon.value = style.toon ? 1 : 0;
    this.u.power.value = style.spell;
    if (style.toon) {
      // Flat fills carry the colour alone, so those that look alike to
      // red-green colour blindness step in lightness: Rage dark, Envy between, Hope pale; Fear above Grief.
      const m: Record<number, number> = { 1: 0xe22f14, 2: 0xb084ff, 4: 0xffd470, 5: 0x86c81e }, d: Record<number, number> = { 1: 0x260402, 2: 0x47256e, 4: 0x94702a, 5: 0x33500c };
      this.u.M.value = EMO_MAIN.map((c, i) => (m[i] ? lin(m[i]) : c));
      this.u.D.value = EMO_DEEP.map((c, i) => (d[i] ? lin(d[i]) : c));
    }
    const pre = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, toneMapped: false } as const;
    const mat = (vertexShader: string, fragmentShader: string, extra: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.u, ...pre, ...extra });
    const quad = new THREE.PlaneGeometry(2, 2), ground = new THREE.PlaneGeometry(2, 2);
    ground.rotateX(-Math.PI / 2);
    const sprite = mat(SPRITE_V, SPRITE_F, { side: THREE.DoubleSide });
    this.back = new Batch(quad, sprite, 900, [4, 4, 4, 2], 8);
    this.front = new Batch(quad, sprite, 2600, [4, 4, 4, 2], 10);
    this.fields = new Batch(ground, mat(FIELD_V, FIELD_F), 48, [4, 4, 4, 4, 4], 1);
    this.decals = new Batch(ground, mat(DECAL_V, DECAL_F, { side: THREE.DoubleSide }), 220, [4, 4, 4], 3);
    const tube = new THREE.CylinderGeometry(1, 1, 1, 72, 1, true);
    tube.translate(0, 0.5, 0);
    this.rims = new Batch(tube, mat(RIM_V, RIM_F, { side: THREE.DoubleSide }), 48, [4, 4, 4], 6);
    this.hems = new Batch(new THREE.PlaneGeometry(1, 1), mat(HEM_V, HEM_F, { side: THREE.DoubleSide }), 3000, [4, 4], 6);
    const g = new THREE.CylinderGeometry(0.34, 0.5, 0.62, 6, 1);
    g.translate(0, 0.31, 0);
    const tip = new THREE.ConeGeometry(0.34, 0.38, 6, 1);
    tip.translate(0, 0.81, 0);
    const cg = joinFlat([g, tip]);
    this.crystalCol = new THREE.InstancedBufferAttribute(new Float32Array(260 * 4), 4);
    cg.setAttribute('iCol', this.crystalCol);
    this.crystals = new THREE.InstancedMesh(cg, new THREE.ShaderMaterial({ vertexShader: CRYSTAL_V, fragmentShader: CRYSTAL_F, uniforms: this.u, toneMapped: false }), 260);
    this.crystals.frustumCulled = false;
    this.crystals.castShadow = true;
    this.root.add(this.back.mesh, this.front.mesh, this.fields.mesh, this.decals.mesh, this.rims.mesh, this.hems.mesh, this.crystals);
    for (let i = 0; i < lights; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 6, 1.6);
      this.lights.push(l);
      this.root.add(l);
    }
  }

  begin(elapsed: number): void {
    this.u.time.value = elapsed;
    this.crystalN = 0;
    this.wantN = 0;
  }

  sprite(k: number, x: number, y: number, z: number, size: number, c: THREE.Color, p: number, a = 0, rot = 0, aux = 0, ax = 0, ay = 0, az = 0, back = false): void {
    const b = back ? this.back : this.front;
    // Drawn looks have no soft haloes.
    if (b.n >= b.max || (this.style.toon && k === SP.dot && size > 0.3 && p < 1.6)) return;
    const i = b.n++;
    b.data[0]!.set([x, y, z, size], i * 4);
    b.data[1]!.set([c.r * p, c.g * p, c.b * p, a], i * 4);
    b.data[2]!.set([ax, ay, az, k], i * 4);
    b.data[3]!.set([rot, aux], i * 2);
  }
  decal(k: number, x: number, y: number, z: number, r: number, c: THREE.Color, p: number, a: number, yaw = 0, u = 0, w = 0): void {
    const b = this.decals;
    if (b.n >= b.max) return;
    const i = b.n++;
    b.data[0]!.set([x, y, z, r], i * 4);
    b.data[1]!.set([c.r * p, c.g * p, c.b * p, a], i * 4);
    b.data[2]!.set([k, yaw, u, w], i * 4);
  }
  /** kind 0 a field, 1 a zone, 2 where one would land. With a shape `d`, that far of it (`cut`) in place of the circle. */
  field(x: number, z: number, r: number, emo: number, team: number, life: number, fade: number, seed: number, kind: number, age: number, d?: DrawnShape, cut = 0): void {
    const b = this.fields;
    if (b.n >= b.max) return;
    const i = b.n++;
    const y = 0.022 + (i % 8) * 0.0015;
    b.data[0]!.set([x, y, z, r], i * 4);
    b.data[1]!.set([emo, team, life, fade], i * 4);
    b.data[2]!.set([seed, kind, age, d ? d.layer + 1 : 0], i * 4);
    if (d) {
      const s = d.shape;
      b.data[2]![i * 4] = d.round;
      b.data[3]!.set([s.x0, s.z0, 1 / (s.n * s.cell), cut], i * 4);
      b.data[4]!.set([d.bx, d.bz, d.half, s.kind === 'strip' ? stripReach(s) : cut < s.levels[100]! ? -1 : 0], i * 4);
    }
    if (kind > 1.5) return;
    if (d) {
      const t = trace(d, cut), h = this.hems;
      for (let k = 0; k < t.lineN && h.n < h.max; k += 4) {
        const j = h.n++;
        h.data[0]!.set(t.lines.subarray(k, k + 4), j * 4);
        h.data[1]!.set([emo, team, life, fade], j * 4);
      }
      return;
    }
    const q = this.rims, j = q.n++;
    q.data[0]!.set([x, y, z, r], j * 4);
    q.data[1]!.set([emo, team, life, fade], j * 4);
    q.data[2]!.set([seed, kind, age, 0], j * 4);
  }
  crystal(m: THREE.Matrix4, c: THREE.Color, p: number, hot = 0): void {
    if (this.crystalN >= 260) return;
    this.crystals.setMatrixAt(this.crystalN, m);
    this.crystalCol.setXYZW(this.crystalN++, c.r * p, c.g * p, c.b * p, hot);
  }
  light(x: number, y: number, z: number, c: THREE.Color, p: number, r: number, weight = 1): void {
    const w = (this.wants[this.wantN++] ??= { x: 0, y: 0, z: 0, c: new THREE.Color(), p: 0, r: 0, w: 0 });
    w.x = x; w.y = y; w.z = z; w.p = p; w.r = r;
    w.c.copy(c);
    const d = Math.hypot(x - this.fx, z - this.fz);
    w.w = p <= 0 ? 0 : (p * weight) / (1 + Math.max(0, d - 7) ** 2 * 0.12);
  }

  /* ---- things that live a moment ---- */
  bit(b: Partial<Bit> & Pick<Bit, 'k' | 'x' | 'y' | 'z' | 'c'>): void {
    if (this.bits.length > 2300) return;
    this.bits.push({ vx: 0, vy: 0, vz: 0, g: 0, drag: 0, s0: 0.1, s1: 0, p: 1, a: 0, t: 0, life: 0.6, rot: 0, vr: 0, st: 0, aux: this.rnd(), back: false, tx: 0, tz: 0, spin: 0, pull: 0, ...b });
  }
  flash(x: number, y: number, z: number, c: THREE.Color, p: number, r: number, life = 0.25): void {
    this.flashes.push({ x, y, z, c, p, r, t: 0, life });
  }
  mark(k: number, x: number, z: number, r: number, c: THREE.Color, p: number, a: number, life: number, yaw = 0, y = 0.05, w = this.rnd()): void {
    this.marks.push({ k, x, y, z, r, c, p, a, yaw, w, t: 0, life });
  }
  beam(a: [number, number, number], b: [number, number, number], c: THREE.Color, life = 0.32, w = 0.34): void {
    this.beams.push({ a, b, c, t: 0, life, w });
  }
  clear(): void {
    this.bits.length = this.flashes.length = this.marks.length = this.beams.length = 0;
  }

  update(dt: number): void {
    const B = this.bits;
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i]!;
      b.t += dt;
      if (b.t >= b.life) { B[i] = B[B.length - 1]!; B.pop(); continue; }
      const d = Math.exp(-b.drag * dt);
      b.vx *= d; b.vz *= d; b.vy = b.vy * d - b.g * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.spin || b.pull) {
        const rx = b.x - b.tx, rz = b.z - b.tz, c = Math.cos(b.spin * dt), s = Math.sin(b.spin * dt), k = Math.exp(-b.pull * dt);
        b.x = b.tx + (rx * c - rz * s) * k; b.z = b.tz + (rx * s + rz * c) * k;
      }
      if (b.y < 0.03 && b.g > 0) { b.y = 0.03; b.vy *= -0.35; b.vx *= 0.6; b.vz *= 0.6; }
      b.rot += b.vr * dt;
      const u = b.t / b.life, e = Math.min(1, u * 9) * (1 - u * u);
      const size = b.s0 + (b.s1 - b.s0) * (1 - (1 - u) * (1 - u));
      if (b.st) this.sprite(b.k, b.x, b.y, b.z, size, b.c, b.p * e, b.a * e, 0, b.aux, -b.vx * b.st, -b.vy * b.st, -b.vz * b.st, b.back);
      else this.sprite(b.k, b.x, b.y, b.z, size, b.c, b.k === SP.smoke ? b.p * e : b.p * e, b.a * e, b.rot, b.k === SP.ring ? u : b.aux, 0, 0, 0, b.back);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      f.t += dt;
      if (f.t >= f.life) { this.flashes.splice(i, 1); continue; }
      const u = 1 - f.t / f.life;
      this.light(f.x, f.y, f.z, f.c, f.p * u * u, f.r, 3);
    }
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i]!;
      m.t += dt;
      const u = m.t / m.life;
      if (u >= 1) { this.marks.splice(i, 1); continue; }
      // A scorch cools for its first fifth, then only fades.
      if (m.k === DC.scorch) this.decal(m.k, m.x, m.y - 0.02, m.z, m.r, m.c, m.p, m.a * Math.min(1, (1 - u) * 2.5), m.yaw, Math.max(0, 1 - u * 5), m.w);
      else this.decal(m.k, m.x, m.y, m.z, m.r, m.c, m.p, m.a, m.yaw, u, m.w);
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i]!;
      b.t += dt;
      const u = b.t / b.life;
      if (u >= 1) { this.beams.splice(i, 1); continue; }
      for (let k = 0; k < 2; k++) this.sprite(SP.beam, b.a[0], b.a[1], b.a[2], b.w * (1 + k * 0.7), b.c, (k ? 1.6 : 5) * (1 - u), 0, 0, k * 0.37 + 0.1, b.b[0] - b.a[0], b.b[1] - b.a[1], b.b[2] - b.a[2]);
      this.light((b.a[0] + b.b[0]) / 2, 1, (b.a[2] + b.b[2]) / 2, b.c, 9 * (1 - u), 5, 2);
    }
  }

  end(): void {
    this.back.flush(); this.front.flush(); this.decals.flush(); this.fields.flush(); this.rims.flush(); this.hems.flush();
    this.crystals.count = this.crystalN;
    this.crystals.visible = this.crystalN > 0;
    this.crystals.instanceMatrix.needsUpdate = true;
    this.crystalCol.needsUpdate = true;
    const w = this.wants.slice(0, this.wantN).sort((a, b) => b.w - a.w);
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i]!, q = w[i];
      if (!q || q.w <= 0) { l.intensity = 0; continue; }
      l.position.set(q.x, q.y, q.z);
      l.color.copy(q.c);
      l.intensity = q.p * this.style.spell;
      l.distance = q.r;
    }
  }
}

function joinFlat(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const g of list) { const q = g.toNonIndexed(); pos.push(...(q.attributes.position!.array as Float32Array)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
