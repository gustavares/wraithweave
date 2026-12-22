/**
 * The finish: the scene drawn with room above white (half floats), then
 * ambient shadow from depth, glow, mist and grading. It is a `PostPass`, so
 * the engine's own GameRenderer draws through it with no change to the engine.
 */
import * as THREE from 'three';
import type { PostPass } from 'gravemind/client';
import type { Style } from './styles.js';

const VERT = `varying vec2 vUv; void main(){ vUv = position.xy*0.5+0.5; gl_Position = vec4(position.xy,0.0,1.0); }`;
const NOISE = `
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return vn(p)*.5+vn(p*2.03+7.)*.25+vn(p*4.1+3.)*.125+vn(p*8.3+1.)*.0625; }`;

const BRIGHT = `uniform sampler2D t; uniform vec2 px; uniform float th; varying vec2 vUv;
void main(){ vec3 c=vec3(0.); for(int i=0;i<4;i++){ vec2 o=vec2(i%2==0?-1.:1., i<2?-1.:1.)*px; vec3 s=min(texture2D(t,vUv+o).rgb,vec3(14.)); float l=max(s.r,max(s.g,s.b)); s*=max(l-th,0.)/max(l,1e-3); c+=s/(1.+0.12*l); } gl_FragColor=vec4(c*.25,1.); }`;
const DOWN = `uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
void main(){ vec3 c=texture2D(t,vUv).rgb*.25; for(int i=0;i<4;i++){ vec2 o=vec2(i%2==0?-1.:1., i<2?-1.:1.); c+=texture2D(t,vUv+o*px).rgb*.125; } c+=(texture2D(t,vUv+vec2(px.x*2.,0.)).rgb+texture2D(t,vUv-vec2(px.x*2.,0.)).rgb+texture2D(t,vUv+vec2(0.,px.y*2.)).rgb+texture2D(t,vUv-vec2(0.,px.y*2.)).rgb)*.0625; gl_FragColor=vec4(c,1.); }`;
const UP = `uniform sampler2D t; uniform vec2 px; uniform float k; varying vec2 vUv;
void main(){ vec3 c=texture2D(t,vUv).rgb*4.; c+=(texture2D(t,vUv+vec2(px.x,0.)).rgb+texture2D(t,vUv-vec2(px.x,0.)).rgb+texture2D(t,vUv+vec2(0.,px.y)).rgb+texture2D(t,vUv-vec2(0.,px.y)).rgb)*2.; for(int i=0;i<4;i++){ c+=texture2D(t,vUv+vec2(i%2==0?-1.:1., i<2?-1.:1.)*px).rgb; } gl_FragColor=vec4(c/16.*k,1.); }`;
const AO = `uniform sampler2D tD; uniform mat4 pi, cw; uniform vec2 res; uniform float reach, zoom; varying vec2 vUv; ${NOISE}
vec3 wp(vec2 uv){ vec4 p=pi*vec4(vec3(uv,texture2D(tD,uv).x)*2.-1.,1.); return (cw*vec4(p.xyz/p.w,1.)).xyz; }
void main(){ vec3 p=wp(vUv); vec2 e=1./res; vec3 a=wp(vUv+vec2(e.x,0.))-p, a2=p-wp(vUv-vec2(e.x,0.)), b=wp(vUv+vec2(0.,e.y))-p, b2=p-wp(vUv-vec2(0.,e.y));
 vec3 n=normalize(cross(dot(a,a)<dot(a2,a2)?a:a2, dot(b,b)<dot(b2,b2)?b:b2)); float o=0.; float r0=h12(gl_FragCoord.xy)*6.283;
 for(int i=0;i<14;i++){ float f=(float(i)+.5)/14.; float an=r0+f*21.; vec2 d=vec2(cos(an),sin(an))*sqrt(f)*reach*zoom; d.x*=res.y/res.x; vec3 v=wp(vUv+d)-p; float l=length(v); o+=max(dot(v,n)-.025*1.,0.)/(l*l+.03)*smoothstep(reach*2.4,reach*.6,l)*l; }
 gl_FragColor=vec4(clamp(1.-o/14.*1.9,0.,1.),0.,0.,1.); }`;
const FINAL = `uniform sampler2D tC, tD, tB, tB2, tA; uniform mat4 pi, cw; uniform vec2 res, aoRes; uniform float time, uBloom, uAo, uExp, uCon, uVig, uGrain, uMistF, uMistD, uMistG, uToon, uFlash, uDim; uniform vec3 uMist, uShade, uTone, uVoid, uFocus; varying vec2 vUv; ${NOISE}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ float d=texture2D(tD,vUv).x; vec3 c=texture2D(tC,vUv).rgb;
 vec3 a=(pi*vec4(vUv*2.-1.,-1.,1.)).xyz, b=(pi*vec4(vUv*2.-1.,1.,1.)).xyz; a=(cw*vec4(a,1.)).xyz; b=(cw*vec4(b,1.)).xyz; vec3 w=mix(a,b,d);
 float ao=0., s=0.; vec2 ap=1./aoRes; for(int i=-1;i<=2;i++) for(int j=-1;j<=2;j++){ vec2 u=vUv+(vec2(float(i),float(j))-.5)*ap; float dd=texture2D(tD,u).x; float k=exp(-abs(dd-d)*900.); ao+=texture2D(tA,u).r*k; s+=k; } ao=s>0.?ao/s:1.;
 float solid=step(d,.9999); float lum=dot(c,vec3(.2126,.7152,.0722));
 // Light and glowing things are not dirtied by ambient shadow.
 c*=mix(1.,pow(ao,uAo*1.35),solid*(1.-smoothstep(.7,1.6,lum)));
 vec3 wide=texture2D(tB2,vUv).rgb;
 // Mist lies on the floor, drifts, thickens below it, and takes the colour of the light near it.
 float drift=fb(w.xz*.32+vec2(time*.05,-time*.035))*1.5; float drift2=fb(w.xz*.9-vec2(time*.09,time*.03));
 float low=exp(-max(w.y,0.)*1.7)*step(-.4,w.y); float far=smoothstep(5.,15.,distance(w.xz,uFocus.xz));
 float m=uMistF*low*(.25+drift*drift2*1.7)*(.5+far*.8)+far*uMistF*.2;
 float deep=1.-exp(-max(-w.y-.05,0.)*uMistD*1.6); m=1.-(1.-clamp(m,0.,.9))*(1.-deep); m=mix(1.,m,solid);
 vec3 mc=mix(uMist,uVoid,max(deep,1.-solid)); mc*=mix(1.,.55+.9*fb(w.xz*.16+time*.012),max(deep,1.-solid)); mc+=wide*uMistG*(.35+drift*.5);
 c=mix(c,mc,m);
 c+=texture2D(tB,vUv).rgb*uBloom;
 c+=uFlash*vec3(1.); c*=uExp*uDim;
 vec2 q=vUv-.5; q.x*=res.x/res.y; c*=mix(1.-uVig,1.,1.-smoothstep(.32,1.02,length(q)));
 vec3 t=mix(aces(c*.82),1.-exp(-c*1.25),uToon);
 float l=dot(t,vec3(.2126,.7152,.0722)); t=mix(t,t*uTone+(1.-l)*(1.-l)*uShade,.9);
 t=mix(vec3(.18),t,uCon); t=max(t,0.);
 t=mix(t*12.92,1.055*pow(t,vec3(1./2.4))-.055,step(.0031308,t));
 t+=(h12(gl_FragCoord.xy+fract(time*7.3)*91.)-.5)*(uGrain*(1.-.6*l)+1./255.);
 gl_FragColor=vec4(t,1.); }`;

const LEVELS = 6;

export class Finish implements PostPass {
  readonly target: THREE.WebGLRenderTarget;
  private readonly mips: THREE.WebGLRenderTarget[] = [];
  private readonly ups: THREE.WebGLRenderTarget[] = [];
  private readonly ao: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera();
  private readonly tri: THREE.Mesh;
  private readonly bright: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly aoMat: THREE.ShaderMaterial;
  readonly final: THREE.ShaderMaterial;
  /** Scene resolution against the screen's (lowered while frames run late). */
  scale = 1;
  zoomHeight = 15;
  private w = 1;
  private h = 1;
  private style: Style | null = null;

  constructor(samples = 4) {
    const half = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false } as const;
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.target = new THREE.WebGLRenderTarget(1, 1, { ...half, depthBuffer: true, depthTexture, samples });
    for (let i = 0; i < LEVELS; i++) {
      this.mips.push(new THREE.WebGLRenderTarget(1, 1, half));
      this.ups.push(new THREE.WebGLRenderTarget(1, 1, half));
    }
    this.ao = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
    const v2 = () => ({ value: new THREE.Vector2() }), v3 = () => ({ value: new THREE.Color() }), m4 = () => ({ value: new THREE.Matrix4() }), f = (value = 0) => ({ value }), tx = () => ({ value: null as THREE.Texture | null });
    this.bright = mat(BRIGHT, { t: tx(), px: v2(), th: f(1) });
    this.down = mat(DOWN, { t: tx(), px: v2() });
    this.up = mat(UP, { t: tx(), px: v2(), k: f(1) }, { blending: THREE.AdditiveBlending, transparent: true });
    this.aoMat = mat(AO, { tD: { value: depthTexture }, pi: m4(), cw: m4(), res: v2(), reach: f(0.55), zoom: f(1 / 15) });
    this.final = mat(FINAL, {
      tC: { value: this.target.texture }, tD: { value: depthTexture }, tB: tx(), tB2: tx(), tA: { value: this.ao.texture }, pi: m4(), cw: m4(), res: v2(), aoRes: v2(), time: f(),
      uBloom: f(), uAo: f(), uExp: f(1), uCon: f(1), uVig: f(), uGrain: f(), uMistF: f(), uMistD: f(), uMistG: f(), uToon: f(), uFlash: f(), uDim: f(1), uMist: v3(), uShade: v3(), uTone: v3(), uVoid: v3(), uFocus: { value: new THREE.Vector3() }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.tri = new THREE.Mesh(g, this.final);
    this.tri.frustumCulled = false;
    this.scene.add(this.tri);
  }

  setStyle(s: Style): void {
    this.style = s;
    const u = this.final.uniforms;
    u.uBloom!.value = s.bloom.power; u.uAo!.value = s.ao; u.uExp!.value = s.exposure; u.uCon!.value = s.contrast; u.uVig!.value = s.vignette; u.uGrain!.value = s.grain;
    u.uMistF!.value = s.mist.floor; u.uMistD!.value = s.mist.deep; u.uMistG!.value = s.mist.glow; u.uToon!.value = s.toon ? 1 : 0;
    u.uMist!.value.set(s.mist.color); u.uShade!.value.set(s.shade); u.uTone!.value.set(s.tone); u.uVoid!.value.set(s.void);
  }

  setSize(width: number, height: number, dpr: number): void {
    this.w = Math.max(1, Math.floor(width * dpr));
    this.h = Math.max(1, Math.floor(height * dpr));
    this.apply();
  }

  setScale(k: number): void {
    if (k === this.scale) return;
    this.scale = k;
    this.apply();
  }

  private apply(): void {
    const w = Math.max(2, Math.floor(this.w * this.scale)), h = Math.max(2, Math.floor(this.h * this.scale));
    this.target.setSize(w, h);
    for (let i = 0; i < LEVELS; i++) {
      const mw = Math.max(1, w >> (i + 1)), mh = Math.max(1, h >> (i + 1));
      this.mips[i]!.setSize(mw, mh);
      this.ups[i]!.setSize(mw, mh);
    }
    this.ao.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
  }

  private pass(three: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.tri.material = m;
    three.setRenderTarget(to);
    three.render(this.scene, this.cam);
  }

  render(three: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, elapsed: number): void {
    const out = three.getRenderTarget();
    three.setRenderTarget(this.target);
    three.render(scene, camera);
    const auto = three.autoClear;
    three.autoClear = false;
    const shadows = three.shadowMap.autoUpdate;
    three.shadowMap.autoUpdate = false;
    const w = this.target.width, h = this.target.height;
    // Ambient shadow.
    const a = this.aoMat.uniforms;
    (a.pi!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (a.cw!.value as THREE.Matrix4).copy(camera.matrixWorld);
    a.res!.value.set(this.ao.width, this.ao.height);
    a.zoom!.value = 1 / this.zoomHeight;
    this.pass(three, this.aoMat, this.ao);
    // Glow: down through ever smaller pictures, then back up, adding.
    this.bright.uniforms.t!.value = this.target.texture;
    this.bright.uniforms.px!.value.set(0.75 / w, 0.75 / h);
    this.bright.uniforms.th!.value = this.style?.bloom.threshold ?? 1;
    this.pass(three, this.bright, this.mips[0]!);
    for (let i = 1; i < LEVELS; i++) {
      const s = this.mips[i - 1]!;
      this.down.uniforms.t!.value = s.texture;
      this.down.uniforms.px!.value.set(1 / s.width, 1 / s.height);
      this.pass(three, this.down, this.mips[i]!);
    }
    // Going up adds into the smaller copies in place.
    for (let i = LEVELS - 1; i > 0; i--) {
      const s = this.mips[i]!;
      this.up.uniforms.t!.value = s.texture;
      this.up.uniforms.px!.value.set(1 / s.width, 1 / s.height);
      this.up.uniforms.k!.value = 0.85;
      this.pass(three, this.up, this.mips[i - 1]!);
    }
    const u = this.final.uniforms;
    u.tB!.value = this.mips[0]!.texture;
    u.tB2!.value = this.mips[3]!.texture;
    (u.pi!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (u.cw!.value as THREE.Matrix4).copy(camera.matrixWorld);
    u.res!.value.set(this.w, this.h);
    u.aoRes!.value.set(this.ao.width, this.ao.height);
    u.time!.value = elapsed;
    this.pass(three, this.final, out);
    three.autoClear = auto;
    three.shadowMap.autoUpdate = shadows;
  }

  dispose(): void {
    this.target.dispose();
    this.ao.dispose();
    for (const m of [...this.mips, ...this.ups]) m.dispose();
    for (const m of [this.bright, this.down, this.up, this.aoMat, this.final]) m.dispose();
  }
}
