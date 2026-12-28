/** Shared by every shader that places something on the landscape. */
const LAND = `#version 300 es
precision highp float; precision highp sampler2D;
uniform mat4 view; uniform sampler2D levels;
uniform float top, rows, span, now, lock, still, sweep; uniform vec2 screen;
const float COLS = 160., LONG = 6.4, DEEP = 2.7, TALL = 1.05, HOP = 256./11025.;
float raw(int r, int c){
  if (r < 0 || float(r) >= rows) return 0.;
  float d = texelFetch(levels, ivec2(clamp(c,0,159), r), 0).r;
  return pow(clamp((d - top + 58.) / 58., 0., 1.), 1.9);
}
float hill(int r, int c){
  float side = smoothstep(-2., 12., float(c)) * smoothstep(159., 154., float(c));
  return side * (raw(r,c)*.5 + raw(r-1,c)*.25 + raw(r+1,c)*.25);
}
float along(float f){ return (f * HOP / span - .5) * LONG; }
float into(float c){ return (.5 - c / (COLS-1.)) * DEEP; }
/** Time since the recording landed on what was heard. */
float landed(){ return lock - .95; }
float wave(){ float t = max(landed(), 0.); return t * 4.2 + t * t * 2.; }
/** A light that passes through the sound at the speed it was played. */
float passing(float x){ float d = sweep - x; return sweep < -90. ? 0. : d < 0. ? exp(d*14.) : exp(-d*2.6); }
float hash(float n){ return fract(sin(n * 91.345) * 47453.5453); }
`
const MARK = `
float col(float bin){ return (sqrt(bin) - 2.) / (sqrt(512.) - 2.) * (COLS-1.); }
vec3 summit(vec2 p){
  int r = int(p.x), c = int(col(p.y)+.5); float h = 0.;
  for (int i=-1;i<2;i++) for (int j=-1;j<2;j++) h = max(h, hill(r+i,c+j));
  return vec3(along(p.x), h * TALL + .035, into(col(p.y)));
}
`

export const land = [LAND + `
uniform float flip; out vec3 at; out vec3 normal; out vec2 cell; out float h;
void main(){
  int c = gl_VertexID % 160, r = gl_VertexID / 160;
  h = hill(r,c);
  float dx = LONG * HOP / span, dz = DEEP / (COLS-1.);
  normal = normalize(vec3((hill(r-1,c)-hill(r+1,c))*TALL/(2.*dx), 1., (hill(r,c+1)-hill(r,c-1))*TALL/(2.*dz)));
  cell = vec2(float(r), float(c));
  at = vec3(along(cell.x), h*TALL, into(cell.y));
  gl_Position = view * vec4(at.x, at.y*flip, at.z, 1.);
}`, LAND + `
uniform float flip, live; uniform vec3 eye; uniform sampler2D heat;
in vec3 at; in vec3 normal; in vec2 cell; in float h; out vec4 color;
float line(float v, float px){ float w = fwidth(v); return (1.-smoothstep(px*.5, px*.5+1., abs(fract(v-.5)-.5)/w)) * smoothstep(.55,.2,w); }
void main(){
  vec3 n = normalize(normal), to = normalize(eye - at);
  float rim = pow(1. - abs(dot(n,to)), 3.);
  float key = max(dot(n, normalize(vec3(-.5,.65,-.6))), 0.);
  float gleam = pow(max(dot(reflect(-to,n), normalize(vec3(.35,.5,-.8))),0.), 22.);
  // Cold until something is recognised, then lit from the points that agree.
  vec3 cold = mix(vec3(.004,.007,.013), vec3(.05,.12,.2), smoothstep(0.,.55,h)) ;
  cold = mix(cold, vec3(.42,.62,.8), smoothstep(.5,1.,h)*.8);
  vec3 hot = mix(vec3(.05,.007,.002), vec3(.95,.17,.03), smoothstep(.02,.5,h));
  hot = mix(hot, vec3(1.7,.85,.32), smoothstep(.55,1.,h));
  float r = length(at.xz), w = wave(), on = landed() > 0. ? smoothstep(w, w-.5, r) : 0.;
  float close = texture(heat, vec2((cell.y+.5)/COLS, (cell.x+.5)/520.)).r;
  float lit = on * clamp(.16 + close*1.1, 0., 1.);
  vec3 body = mix(cold*(1.-.6*on), hot, lit);
  float every = span > 7. ? 6. : span > 3.5 ? 3. : 2.;
  float lines = line(cell.x/every, 1.1) + .35*line(cell.y/8., 1.);
  vec3 wire = mix(vec3(.2,.42,.62), vec3(1.5,.42,.1), lit);
  vec3 c = body * (.25 + .85*key) + body*rim*.9 + wire*lines*(.05+1.0*h) + mix(vec3(.3,.5,.7),vec3(1.,.5,.25),lit)*gleam*.22*(.2+h);
  // The newest sound glows as it arrives, and the match sends a ring outwards.
  c += vec3(.35,.75,1.1) * live * exp(-(rows-cell.x)*HOP*7.) * (.06+1.3*h);
  c += vec3(2.6,.8,.2) * on * exp(-abs(r-w)*7.) * exp(-landed()*1.1) * (.15+h);
  c += mix(vec3(.3,.75,1.15), vec3(1.6,.5,.12), lit) * passing(at.x) * (lines*.5+.22) * (.05+1.1*h);
  if (flip < 0.) c *= .16 * exp(-at.y*3.);
  color = vec4(c, 1.);
}`]

export const floor = [LAND + `
out vec2 at;
void main(){ at = (vec2(gl_VertexID & 1, gl_VertexID >> 1)*2.-1.) * vec2(11.,9.); gl_Position = view * vec4(at.x, -.002, at.y, 1.); }`, LAND + `
in vec2 at; out vec4 color;
float line(float v){ return 1.-smoothstep(0.,1.4,abs(fract(v-.5)-.5)/fwidth(v)); }
void main(){
  float s = (at.x/LONG+.5)*span, far = exp(-dot(at*vec2(.24,.4),at*vec2(.24,.4))*1.);
  float inside = step(abs(at.x), LONG*.5+.01);
  float g = line(s)*.55*inside + (line(at.x*2.5)+line(at.y*2.5))*.16;
  float w = wave(), on = landed() > 0. ? 1. : 0.;
  vec3 c = vec3(.09,.17,.26)*g*far;
  c += vec3(1.8,.45,.1) * on * exp(-abs(length(at)-w)*5.) * exp(-landed()*1.3) * (.12+g);
  c += vec3(.045,.009,.002) * smoothstep(0.,1.5,landed()) * far;
  c += mix(vec3(.1,.3,.5), vec3(.7,.2,.05), on) * passing(at.x) * inside * (g*.8+.05) * smoothstep(3.,1.2,abs(at.y));
  color = vec4(c, 1.);
}`]

export const dots = [LAND + MARK + `
layout(location=0) in vec4 mark; // frame, pitch, kind, when it was first seen
flat out float kind; out vec2 at; out float fade; out float glow;
void main(){
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2.-1.;
  vec3 p = summit(mark.xy); kind = mark.z;
  float age = still > .5 ? 9. : now - mark.w, in_ = smoothstep(0.,.35,age);
  float w = landed() > 0. ? smoothstep(wave()-.0, wave()-.3, length(p.xz)) : 0.;
  fade = in_; glow = 0.;
  float size = .05 * mix(1., .62, smoothstep(2.5, 9., span)), hit = passing(p.x);
  if (kind > 1.5) { // the recording comes down from above
    float t = clamp(lock/.95, 0., 1.);
    p.y += (1.-t*t*t) * 1.9; fade = smoothstep(0.,.3,t) * mix(1., .4, smoothstep(0.,1.2,landed())); size = .07;
  } else {
    p.y += (1.-in_)*.5;
    if (lock >= 0.) { glow = kind*w; fade *= kind > .5 ? 1. : mix(1.,.28,w); }
    size *= 1. + glow*(.5 + 1.6*exp(-max(landed()-length(p.xz)/6.,0.)*3.)) + 1.5*(1.-in_) + .7*hit;
    fade *= .62 + 1.1*hit;
  }
  vec4 o = view * vec4(p,1.);
  float px = max(size * 2.2 / o.w * screen.y, kind > 1.5 ? 6. : 3.6);
  at = q*2.2; gl_Position = o + vec4(q*px*1.1/screen*2.*o.w*.5*2., -.004*o.w, 0.);
}`, LAND + `
flat in float kind; in vec2 at; in float fade, glow; out vec4 color;
void main(){
  float d = length(at), w = fwidth(d);
  vec3 c;
  if (kind > 1.5) c = vec3(.55,.8,1.) * (1.-smoothstep(w*.6,w*1.6,abs(d-1.25))) * .8;
  else c = mix(vec3(.75,.9,1.), vec3(2.6,1.05,.4), glow) * ((1.-smoothstep(.5,.5+w*1.5,d))*1.1 + exp(-d*d*1.6)*(.1+glow*.4));
  color = vec4(c*fade, 1.);
}`]

export const beams = [LAND + MARK + `
layout(location=0) in vec4 mark; out vec2 at; out float power;
void main(){
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec3 p = summit(mark.xy); float t = landed() - length(p.xz)/6.;
  float up = t < 0. ? 0. : (1.-exp(-t*9.)) * mix(.34 + .3*hash(mark.x+mark.y), 1.9, exp(-t*1.7));
  power = t < 0. ? 0. : .42 + 1.6*exp(-t*2.2); at = vec2(q.x*2.-1., q.y);
  p.y += q.y*up;
  vec4 o = view * vec4(p,1.);
  o.x += at.x * max(.016/o.w*screen.y, 1.6)/screen.x*o.w*1.6;
  gl_Position = o;
}`, LAND + `
in vec2 at; in float power; out vec4 color;
void main(){ color = vec4(vec3(1.9,.6,.16)*power*pow(max(1.-at.y,0.),1.6)*exp(-at.x*at.x*3.5), 1.); }`]

export const sparks = [LAND + MARK + `
layout(location=0) in vec4 mark; out float a;
void main(){
  float id = float(gl_VertexID) + mark.x*7.1 + mark.y*3.3, s = hash(id);
  vec3 p = summit(mark.xy); float t = landed() - length(p.xz)/6. - s*2.;
  float life = fract(max(t,0.)*(.16+.14*hash(id+2.)));
  p += vec3((hash(id+3.)-.5)*.5*life, life*(.7+1.1*hash(id+4.)), (hash(id+5.)-.5)*.5*life);
  p.x += sin(now*.9+id)*.05*life;
  a = t < 0. ? 0. : sin(3.1416*life)*(.35+.65*hash(id+6.));
  gl_Position = view * vec4(p,1.);
  gl_PointSize = clamp(.011*screen.y/gl_Position.w, 1.2, 5.);
}`, LAND + `
in float a; out vec4 color;
void main(){ float d = length(gl_PointCoord-.5)*2.; color = vec4(vec3(1.9,.7,.22)*a*smoothstep(1.,.1,d), 1.); }`]

/** Lines from each agreeing point to the next one in time. */
export const links = [LAND + MARK + `
layout(location=0) in vec4 ends; out vec2 at; out float a;
void main(){
  float u = float(gl_VertexID >> 1)/12.; at = vec2(float(gl_VertexID & 1)*2.-1., u);
  vec3 p = summit(ends.xy), q = summit(ends.zw); vec3 m = mix(p,q,u);
  float lift = .1*length(p-q); m.y += lift*4.*u*(1.-u);
  float t = landed() - .35 - length(p.xz)/6.; a = clamp(t*3.-u,0.,1.);
  vec4 o = view*vec4(m,1.), d = view*vec4(q-p + vec3(0.,lift*4.*(1.-2.*u),0.),0.);
  vec2 dir = normalize((d.xy*o.w - o.xy*d.w)*screen + 1e-5);
  gl_Position = o + vec4(vec2(-dir.y,dir.x)*at.x*1.7/screen*2.*o.w, 0., 0.);
}`, LAND + `
in vec2 at; in float a; out vec4 color;
void main(){ color = vec4(vec3(1.4,.5,.16)*a*.38*(1.-at.x*at.x), 1.); }`]

const COVER = `#version 300 es
out vec2 uv; void main(){ uv = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(uv*2.-1.,0.,1.); }`
const PICTURE = `#version 300 es
precision highp float; uniform sampler2D a, b; uniform vec2 px; uniform float first; in vec2 uv; out vec4 color;
`
export const shrink = [COVER, PICTURE + `
void main(){
  vec3 c = vec3(0.);
  for (int i=0;i<4;i++){ vec2 o = vec2(i&1,i>>1)*2.-1.; c += min(texture(a, uv+o*px*.5).rgb, 12.); c += min(texture(a, uv+o*px*1.2).rgb, 12.); }
  c /= 8.; if (first > .5) { float l = max(c.r,max(c.g,c.b)); c *= smoothstep(.25,1.1,l); }
  color = vec4(c,1.);
}`]
export const spread = [COVER, PICTURE + `
void main(){
  vec3 c = texture(a,uv).rgb*4.;
  for (int i=-1;i<2;i++) for (int j=-1;j<2;j++) if (i!=0||j!=0) c += texture(a, uv+vec2(i,j)*px).rgb*(i*j==0?2.:1.);
  color = vec4(c/16.*.9, 1.);
}`]
export const finish = [COVER, PICTURE + `
void main(){
  vec2 off = (uv-.5)*dot(uv-.5,uv-.5)*.006;
  vec3 c = vec3(texture(a,uv+off).r, texture(a,uv).g, texture(a,uv-off).b) + texture(b,uv).rgb*.34;
  c += mix(vec3(.0045,.004,.0045), vec3(.006,.009,.014), uv.y);
  c = c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
  vec2 v = uv-.5; c *= 1.-dot(v,v)*.75;
  c = pow(clamp(c,0.,1.), vec3(1./2.2));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453)-.5)/160.;
  color = vec4(c,1.);
}`]
