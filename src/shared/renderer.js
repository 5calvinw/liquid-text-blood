// The one renderer both engines share. It reads the interleaved particle state straight
// from the engine, sums soft blobs into a texture, and shades that field as thick liquid.
const BLOB_VS = `#version 300 es
layout(location=0) in vec2 at;
uniform vec2 stage; uniform float size;
void main() {
  gl_Position = vec4(at / stage * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  gl_PointSize = size;
}`;
const BLOB_FS = `#version 300 es
precision highp float;
out vec4 color;
void main() {
  vec2 d = gl_PointCoord * 2. - 1.;
  float k = max(0., 1. - dot(d, d));
  color = vec4(k * k * .235);
}`;
const SHADE_VS = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const SHADE_FS = `#version 300 es
precision highp float;
uniform sampler2D field; uniform vec2 px; uniform float unit; uniform vec3 body, deep, back; uniform float gloss;
out vec4 color;
float f(vec2 o) { return texture(field, gl_FragCoord.xy * px + o * px * unit).r; }
void main() {
  float v = f(vec2(0.));
  vec2 g = vec2(f(vec2(3., 0.)) - f(vec2(-3., 0.)), f(vec2(0., 3.)) - f(vec2(0., -3.)));
  // Wide taps round off the lattice so the surface reads as one liquid.
  vec2 wide = vec2(f(vec2(9., 0.)) - f(vec2(-9., 0.)), f(vec2(0., 9.)) - f(vec2(0., -9.)));
  float edge = max(fwidth(v), .02);
  float inside = smoothstep(.42 - edge, .42 + edge, v);
  vec3 n = normalize(vec3(-(g * .6 + wide * .7), .55));
  float rim = pow(1. - n.z, 1.6);
  vec3 light = normalize(vec3(-.45, .75, .55));
  float spec = pow(max(0., dot(reflect(-light, n), vec3(0., 0., 1.))), 26.);
  float soft = max(0., dot(n, light));
  vec3 c = mix(body, deep, clamp(rim * 1.2 + (.62 - soft) * .55, 0., 1.)) + gloss * spec;
  // A soft contact shadow, sampled up and to the left of each pixel.
  float shade = smoothstep(.1, .8, f(vec2(-7., 11.))) * .13;
  color = vec4(mix(back * (1. - shade), c, inside), 1.);
}`;

const LOOKS = {
  js: { body: [0.13, 0.12, 0.09], deep: [0.02, 0.02, 0.01], back: [0.969, 0.875, 0.118], gloss: 0.75 },
  blood: { body: [0.78, 0.03, 0.09], deep: [0.3, 0.0, 0.05], back: [0.953, 0.925, 0.898], gloss: 0.7 },
};

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return new Proxy({}, { get: (seen, k) => (k === 'use' ? () => gl.useProgram(p) : (seen[k] ??= gl.getUniformLocation(p, k))) });
}

/** Returns null when the browser has no WebGL2. */
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) return null;
  const half = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  const blob = program(gl, BLOB_VS, BLOB_FS), shade = program(gl, SHADE_VS, SHADE_FS);
  const buffer = gl.createBuffer(), points = gl.createVertexArray(), empty = gl.createVertexArray();
  gl.bindVertexArray(points);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 32, 0);
  const texture = gl.createTexture(), target = gl.createFramebuffer();
  let width = 0, height = 0, capacity = 0;

  function resize() {
    const scale = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * scale));
    const h = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (w === width && h === height) return;
    canvas.width = width = w;
    canvas.height = height = h;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  }

  return {
    draw({ state, n }, stageWidth, stageHeight, look) {
      resize();
      gl.viewport(0, 0, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      blob.use();
      gl.bindVertexArray(points);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (capacity !== state.byteLength) gl.bufferData(gl.ARRAY_BUFFER, capacity = state.byteLength, gl.STREAM_DRAW);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, state);
      gl.uniform2f(blob.stage, stageWidth, stageHeight);
      gl.uniform1f(blob.size, 4.8 * height / stageHeight);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, n);
      gl.disable(gl.BLEND);

      const { body, deep, back, gloss } = LOOKS[look];
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      shade.use();
      gl.bindVertexArray(empty);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform2f(shade.px, 1 / width, 1 / height);
      gl.uniform1f(shade.unit, height / 600);
      gl.uniform3fv(shade.body, body);
      gl.uniform3fv(shade.deep, deep);
      gl.uniform3fv(shade.back, back);
      gl.uniform1f(shade.gloss, gloss);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
