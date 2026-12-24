// GPU 텍스처 베이커 — 시작할 때 셰이더로 실사 재질(색 · 노멀 · 거칠기)을 그래픽카드에서 바로 구워냄
// 이미지 파일 0개, 메인 스레드 멈춤 없음 (텍스처 한 장에 수 ms)
import * as THREE from 'three';

const NOISE = `
uniform float uPer;
float hsh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
// 주기적(이음새 없는) 값 노이즈
float vn(vec2 x, float per){
  vec2 i=floor(x), f=fract(x); f=f*f*f*(f*(f*6.-15.)+10.);
  vec2 P=vec2(per);
  float a=hsh(mod(i,P)), b=hsh(mod(i+vec2(1,0),P)), c=hsh(mod(i+vec2(0,1),P)), d=hsh(mod(i+vec2(1,1),P));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float fbm(vec2 x, float per, int oct){
  float v=0., a=.5;
  for(int i=0;i<8;i++){ if(i>=oct) break; v+=a*vn(x,per); x*=2.; per*=2.; a*=.5; }
  return v;
}
// 주기적 보로노이 (망치 자국 · 세포 무늬)
vec2 vor(vec2 x, float per){
  vec2 i=floor(x), f=fract(x); float d1=8., d2=8.;
  for(int y=-1;y<=1;y++) for(int xx=-1;xx<=1;xx++){
    vec2 g=vec2(float(xx),float(y)), c=mod(i+g,vec2(per));
    vec2 o=vec2(hsh(c),hsh(c+17.3));
    float d=length(g+o-f);
    if(d<d1){ d2=d1; d1=d; } else if(d<d2) d2=d;
  }
  return vec2(d1,d2);
}
// 대리석 결: 비틀린 능선 노이즈 (굵은 주맥 몇 줄 + 가는 실금)
float ridge(vec2 p, float per, int oct){ return 1.-abs(fbm(p,per,oct)*2.-1.); }
float marbleVein(vec2 uv, float per, float seed){
  vec2 w=vec2(fbm(uv*per*.5+seed,per*.5,5),fbm(uv*per*.5+seed+7.3,per*.5,5));
  vec2 q=uv*per+w*1.8;
  float main=pow(ridge(q*.5,per*.5,6),18.);
  float thin=pow(ridge(q*1.7+3.1,per*1.7,5),40.)*.55;
  return clamp(main+thin,0.,1.);
}
`;

// 재질별 표면 함수: col(선형색) · h(높이) · r(거칠기)
const SURF = `
uniform int uMat; uniform vec3 uC1, uC2, uC3; uniform vec2 uAsp;
void surf(vec2 uv, out vec3 col, out float h, out float r){
  col=vec3(.5); h=0.; r=.5;
  if(uMat==0){ // ── 원목 상판: 액자처럼 결이 가장 가까운 테두리를 따라 흐르는 연귀(45°) 이음 프레임
    vec2 p=uv*uAsp;                                   // 실제 크기(유닛)
    float dx=min(p.x,uAsp.x-p.x), dy=min(p.y,uAsp.y-p.y);
    bool vert=dx<dy;
    float along=vert?p.y:p.x, across=vert?dx:dy;
    float side=vert?(p.x<uAsp.x*.5?1.:2.):(p.y<uAsp.y*.5?3.:4.);
    float s=hsh(vec2(side,3.1));
    vec2 q=vec2(along*.35+s*9.,across*2.2+s*4.);
    float warp=fbm(q,64.,5);
    float ring=fract((across*4.2+warp*1.6+s*3.)*1.3);
    float rings=smoothstep(.0,.25,ring)*smoothstep(1.,.55,ring);
    float pores=smoothstep(.62,.8,fbm(vec2(along*7.+s*5.,across*95.+warp*3.),256.,3));
    float fig=fbm(vec2(along*1.1,across*4.)+s*3.,32.,4);
    vec3 c=mix(uC1,uC2,rings*.75+fig*.35);
    c*=.88+.24*s; c=mix(c,uC2*.6,pores*.5);
    float mitre=smoothstep(.012,.0,abs(dx-dy))*step(min(dx,dy),1.6);   // 모서리 연귀 이음매
    float inlay=smoothstep(.02,.0,abs(across-.08));                     // 바깥쪽 얇은 상감 띠
    c=mix(c,uC1*1.5,inlay*.6);
    col=c*(1.-mitre*.6);
    h=-rings*.25-pores*.35-mitre*1.4+fig*.1+inlay*.2;
    r=.18+pores*.32+mitre*.3+fbm(uv*vec2(20.,26.),64.,3)*.08;
  } else if(uMat==7){ // ── 테두리 레일: 결이 가로(u)로 길게 흐르는 원목, 이음매 없음
    float warp=fbm(vec2(uv.x*2.,uv.y*3.),8.,5);
    float ring=fract((uv.y*5.+warp*2.4)*1.6);
    float rings=smoothstep(.0,.25,ring)*smoothstep(1.,.55,ring);
    float pores=smoothstep(.62,.8,fbm(vec2(uv.x*7.,uv.y*90.)+warp*3.,256.,3));
    vec3 c=mix(uC1,uC2,rings*.75+fbm(uv*vec2(1.5,5.),8.,4)*.35); c=mix(c,uC2*.6,pores*.5);
    col=c; h=-rings*.25-pores*.35; r=.18+pores*.3;
  } else if(uMat==1){ // ── 펠트: 촘촘한 섬유
    float f1=fbm(uv*64.,64.,4), f2=fbm(uv*vec2(220.,60.)+f1*2.,256.,3), f3=fbm(uv*vec2(60.,220.)-f1*2.,256.,3);
    h=f1*.5+max(f2,f3)*.7; col=vec3(1.)*(.85+.15*f1); r=.82+.15*f2;
  } else if(uMat==2){ // ── 금속: 망치 자국 + 헤어라인
    vec2 v=vor(uv*14.,14.); float dim=smoothstep(0.,.75,v.x);
    float br=vn(vec2(uv.x*6.,uv.y*900.),900.)*.6+vn(vec2(uv.x*3.,uv.y*400.),400.)*.4;
    h=dim*.6+br*.18; col=vec3(1.)*(.9+.1*dim); r=.18+br*.14+(1.-dim)*.08+fbm(uv*8.,8.,3)*.1;
  } else if(uMat==3){ // ── 대리석 바닥 타일 (2×2장, 회색 줄눈)
    vec2 t=uv*2., ti=floor(t), tf=fract(t); float s=hsh(ti+.5);
    float vein=marbleVein(uv,4.,s*13.);
    float cloud=fbm(uv*6.+s*3.,12.,6);
    vec3 c=mix(uC1,uC2,cloud*.6);
    c=mix(c,uC3,clamp(vein,0.,1.)*.8);
    c*=.92+.16*s;
    vec2 e=min(tf,1.-tf); float grout=smoothstep(.006,.0,min(e.x,e.y));
    col=mix(c,vec3(.05,.045,.04),grout);
    h=-grout*2.+vein*.03; r=.06+cloud*.05+grout*.6+vein*.06;
  } else if(uMat==4){ // ── 대리석 기둥 (홈은 형상에서, 여기선 결)
    float vein=marbleVein(uv,3.,4.2);
    vec3 c=mix(uC1,uC2,fbm(uv*vec2(6.,5.),6.,5)*.6); c=mix(c,uC3,vein*.8);
    col=c; h=vein*.05; r=.14+vein*.1;
  } else if(uMat==5){ // ── 상자 판재 (가로 판자 · 못)
    float rows=6., pi=floor(uv.y*rows), ly=fract(uv.y*rows), s=hsh(vec2(pi,9.));
    float warp=fbm(vec2(uv.x*3.+s*10.,ly*2.+s),32.,5);
    float grain=fract((ly*4.+warp*3.)*3.);
    grain=smoothstep(0.,.3,grain)*smoothstep(1.,.6,grain);
    float seam=smoothstep(.04,.0,min(ly,1.-ly));
    vec2 nl=vec2(fract(uv.x*4.),ly); float nail=smoothstep(.035,.02,length((nl-vec2(.5,.5))*vec2(1.,.6)));
    vec3 c=mix(uC1,uC2,grain*.7+warp*.3)*(.85+.3*s);
    c=mix(c,vec3(.25,.22,.2),nail); c*=1.-seam*.7;
    col=c; h=-grain*.2-seam*1.4+nail*.6; r=.4+grain*.15+seam*.3-nail*.25;
  } else if(uMat==6){ // ── 벽 판넬 (웨인스코팅)
    vec2 g=vec2(uv.x*24.,uv.y*2.), gi=floor(g), gf=fract(g); float s=hsh(gi);
    vec2 e=min(gf,1.-gf)*vec2(1.,.12*24./2.); float m=min(e.x,e.y);
    float frame=smoothstep(.05,.09,m), bev=smoothstep(.09,.16,m);
    float grain=fbm(vec2(uv.x*80.,uv.y*6.)+s,256.,4);
    vec3 c=mix(uC1,uC2,grain*.6)*(.9+.2*s);
    col=c*(.75+.25*bev); h=frame*.5+bev*.5+grain*.05; r=.32+grain*.15;
  }
}
`;

const FRAG = NOISE + SURF + `
uniform int uOut; uniform float uStr; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 c; float h, r; surf(vUv,c,h,r);
  if(uOut==0) gl_FragColor=vec4(c,1.);
  else if(uOut==1){
    vec3 c2; float hx,hy,r2;
    surf(fract(vUv+vec2(uTexel.x,0.)),c2,hx,r2); surf(fract(vUv+vec2(0.,uTexel.y)),c2,hy,r2);
    vec3 n=normalize(vec3((h-hx)*uStr,(h-hy)*uStr,1.));
    gl_FragColor=vec4(n*.5+.5,1.);
  } else gl_FragColor=vec4(r,clamp(r,0.,1.),r,1.);
}`;

let quad, qScene, qCam, mat;
function setup() {
  if (mat) return;
  mat = new THREE.ShaderMaterial({
    uniforms: { uMat: { value: 0 }, uOut: { value: 0 }, uStr: { value: 4 }, uTexel: { value: new THREE.Vector2() }, uPer: { value: 1 },
      uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uC3: { value: new THREE.Color() }, uAsp: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: FRAG, depthTest: false, depthWrite: false,
  });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  qScene = new THREE.Scene(); qScene.add(quad); qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
}
const MATS = { wood: 0, felt: 1, metal: 2, floor: 3, column: 4, planks: 5, panel: 6, rail: 7 };
// 한 재질의 텍스처 세트 굽기 → { map, normalMap, roughnessMap }
export function bake(R, kind, { size = 1024, c1 = '#000', c2 = '#000', c3 = '#000', asp = [1, 1], strength = 4, outs = ['map', 'normalMap', 'roughnessMap'], repeat = null } = {}) {
  setup();
  const u = mat.uniforms;
  u.uMat.value = MATS[kind]; u.uStr.value = strength; u.uTexel.value.set(1 / size, 1 / size);
  u.uC1.value.set(c1); u.uC2.value.set(c2); u.uC3.value.set(c3); u.uAsp.value.set(asp[0], asp[1]);
  const res = {}, prevT = R.getRenderTarget(), prevTM = R.toneMapping, prevAC = R.autoClear;
  R.toneMapping = THREE.NoToneMapping; R.autoClear = true;
  outs.forEach(name => {
    const rt = new THREE.WebGLRenderTarget(size, size, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    rt.texture.colorSpace = name === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    rt.texture.wrapS = rt.texture.wrapT = THREE.RepeatWrapping;
    rt.texture.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy());
    if (repeat) rt.texture.repeat.set(repeat[0], repeat[1]);
    u.uOut.value = name === 'map' ? 0 : name === 'normalMap' ? 1 : 2;
    R.setRenderTarget(rt); R.render(qScene, qCam);
    res[name] = rt.texture; res[name].userData.rt = rt;
  });
  R.setRenderTarget(prevT); R.toneMapping = prevTM; R.autoClear = prevAC;
  return res;
}
