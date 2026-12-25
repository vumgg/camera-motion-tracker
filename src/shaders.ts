// Palette values are display-referred. Output them directly, without the
// renderer's default tone mapper. All surface detail lives in world space.
const finish = /* glsl */ `
  float grain(vec2 p) {
    return fract(52.982 * fract(dot(p,vec2(0.06711056,0.00583715)))) - 0.5;
  }
  vec4 grade(vec3 col, vec2 screen, float amount) {
    float dither = grain(gl_FragCoord.xy) + grain(gl_FragCoord.yx + 7.21);
    col *= 1.0 - 0.027*dot(screen,screen);
    return vec4(col + dither*amount/255.0,1.0);
  }
`;

export const skyVertex = /* glsl */ `
  varying vec3 vDirection;
  varying vec2 vClip;
  void main() {
    vClip = position.xy;
    vec4 eye = inverse(projectionMatrix) * vec4(position.xy,1.,1.);
    vDirection = transpose(mat3(viewMatrix)) * eye.xyz;
    gl_Position = vec4(position.xy,1.,1.);
  }
`;

export const skyFragment = /* glsl */ `
  varying vec3 vDirection;
  varying vec2 vClip;
  ${finish}
  void main() {
    vec3 dir = normalize(vDirection);
    float t = smoothstep(-0.045, 0.17, dir.y);
    vec3 horizon = vec3(0.848, 0.78, 0.745);
    vec3 low = mix(horizon,vec3(0.725,0.835,0.974),smoothstep(-0.04,0.022,dir.y));
    vec3 sky = mix(low,vec3(0.405,0.746,1.024),pow(t,1.2));
    sky += vec3(0.024,0.015,0.008)*dir.x;
    gl_FragColor = grade(sky,vClip,1.6);
  }
`;

export const sandVertex = /* glsl */ `
  uniform float uRelief;
  varying vec2 vField;
  varying vec3 vWorld;
  varying vec4 vClip;
  void main(){
    vField = uv;
    vWorld = position * vec3(1.,uRelief,1.);
    vClip = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
    gl_Position = vClip;
  }
`;

export const sandFragment = /* glsl */ `
  uniform sampler2D uField;
  uniform vec2 uSun;
  uniform float uSunSlope, uRelief, uHaze, uRipples;
  varying vec2 vField;
  varying vec3 vWorld;
  varying vec4 vClip;
  ${finish}

  float hash(vec2 p) {
    vec3 h = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    h += dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f *= f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  void main(){
    vec4 field = texture2D(uField,vField)*255.;
    vec2 grad = (field.rg-128.)*uRelief/92.;
    float obstruction = (field.b-15.)*uRelief/216.;
    float curvature = (field.a-128.)/174.;
    vec3 eye = cameraPosition-vWorld;
    float dist = length(eye);
    vec2 xz = vWorld.xz * vec2(1.,-1.);
    vec2 wind = vec2(dot(xz,uSun),dot(xz,vec2(-uSun.y,uSun.x)));
    float terraces = noise(wind * vec2(.115,.034));
    float fine = noise(wind * vec2(.42,.15));
    float phase = wind.x*1.53 - wind.y*.82 + 2.5*terraces + fine*.71;
    float wave = sin(6.28318*phase) + .27*sin(12.56636*phase+0.8);
    float ripple = wave*(1.-smoothstep(.12,.52,fwidth(phase))) * (0.08+0.92*terraces);
    float streaks = noise(vec2(wind.x*.18,(wind.y-wind.x*.25)*1.6 + 1.7*terraces));
    float stains = (noise(wind*.042)-.5)*.043 + (terraces-.5)*.029 + (fine-.5)*.016
      + (streaks-.5)*.017*(1.-smoothstep(130.,320.,dist));
    grad += uSun*ripple*.014*uRipples;

    float direct = (uSunSlope - dot(grad,uSun))*inversesqrt((1.+uSunSlope*uSunSlope)*(1.+dot(grad,grad)));
    float edge = clamp(.018 + fwidth(obstruction)*.48,.018,.22);
    float sun = smoothstep(-edge,edge,uSunSlope-obstruction);
    float slope = dot(grad,uSun);
    vec3 diffuse = mix(vec3(.425,.29,.22),vec3(.849,.705,.505),
                        pow(clamp(direct/.424,0.,1.),.61));
    diffuse += vec3(.107,.116,.093)*(1.-exp(-3.7*max(0.,direct-.424)));
    vec3 indirect = mix(vec3(.157,.141,.126),vec3(.368,.26,.189),
                        smoothstep(-.41,.46,direct+curvature*.17));
    vec3 col = mix(indirect,diffuse,sun);
    col *= 1. + stains + clamp(curvature,-.53,.63)*.148;
    col += vec3(.045,.041,.031)*max(0.,curvature-.19)*sun;
    // Dust lifts the dark cuts first. The far field takes on the sky's cool cast.
    float path = max(0.,dist-115.) * uHaze;
    float mist = 1. - exp(-.00067*path);
    vec3 air = mix(vec3(.64,.588,.657),vec3(.814,.783,.816),smoothstep(220.,1250.,path));
    col = mix(col,air,mist);
    gl_FragColor = grade(col, vClip.xy/vClip.w, 2.65);
  }
`;
