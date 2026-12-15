// The liquid-glass droplet, rendered for real.
//
// What sits under the droplet is the tab bar's own content (icons and labels). It is drawn into a
// texture, and a fragment shader treats the droplet as a thick piece of glass:
//   - its shape is a capsule given by a signed distance field;
//   - the surface rises from the rim along a circular profile, so each pixel has a real normal;
//   - a view ray is refracted through that normal with Snell's law (GLSL refract), once per colour
//     channel with slightly different indices: that dispersion is the coloured fringe at the edge;
//   - the rim reflects more as it turns away (Schlick's Fresnel) and catches two highlights;
//   - lifted, the plateau magnifies like a lens.
// Safari cannot refract the page behind the bar (no SVG backdrop filters), but everything that is
// ours to draw is refracted with actual optics, not painted on.

const VERTEX = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

const FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uContent;
uniform vec2 uRes;      // canvas size, device px
uniform vec4 uDrop;     // droplet centre (x, y) and half size (w, h), device px, origin top-left
uniform float uPress;   // 0 resting in the bar … 1 lifted under the finger
uniform float uDark;    // 1 in the dark theme
uniform float uDpr;
uniform float uShow;    // 0 hides the droplet (no current tab)

float sdCapsule(vec2 p, vec2 c, vec2 h) {
  float r = min(h.x, h.y);
  vec2 q = abs(p - c) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec4 content(vec2 px) {
  vec2 uv = px / uRes;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return texture2D(uContent, uv); // canvas rows upload top-first: t = 0 is the top
}

void main() {
  vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uRes;
  vec4 base = content(px);
  float d = sdCapsule(px, uDrop.xy, uDrop.zw);
  float aa = uDpr;
  if (uShow < 0.5 || d > aa) { gl_FragColor = base; return; }

  // Outward direction of the rim at this pixel (gradient of the distance field).
  float e = 0.75 * uDpr;
  vec2 g = vec2(
    sdCapsule(px + vec2(e, 0.0), uDrop.xy, uDrop.zw) - sdCapsule(px - vec2(e, 0.0), uDrop.xy, uDrop.zw),
    sdCapsule(px + vec2(0.0, e), uDrop.xy, uDrop.zw) - sdCapsule(px - vec2(0.0, e), uDrop.xy, uDrop.zw)
  );
  g = length(g) > 0.0 ? normalize(g) : vec2(0.0);

  // Thickness profile: a quarter circle across the bezel, flat on the plateau.
  float radius = min(uDrop.z, uDrop.w);
  float bezel = radius * mix(0.42, 0.56, uPress);  // a thick rounded rim around a flat window
  float t = clamp(-d / bezel, 0.0, 1.0);     // 0 at the rim, 1 where the plateau starts
  float s = 1.0 - t;
  float slope = s / sqrt(max(1.0 - s * s, 0.0025));
  vec3 n = normalize(vec3(g * slope, 1.0));  // surface normal, z toward the viewer

  // Refraction through the glass, per channel (dispersion), plus lens magnification when lifted.
  float thickness = mix(9.0, 22.0, uPress) * uDpr;
  float magnify = 1.0 - 0.1 * uPress;
  vec2 lensPx = uDrop.xy + (px - uDrop.xy) * magnify;
  vec3 I = vec3(0.0, 0.0, -1.0);
  // Dispersion: blue bends more than red; the spread is what splits the rim into a rainbow.
  vec3 rr = refract(I, n, 1.0 / mix(1.17, 1.38, uPress));
  vec3 rg = refract(I, n, 1.0 / mix(1.21, 1.47, uPress));
  vec3 rb = refract(I, n, 1.0 / mix(1.26, 1.60, uPress));
  vec2 oR = rr.xy / max(-rr.z, 0.2) * thickness;
  vec2 og = rg.xy / max(-rg.z, 0.2) * thickness;
  vec2 ob = rb.xy / max(-rb.z, 0.2) * thickness;
  vec4 cr = content(lensPx + oR);
  vec4 cg = content(lensPx + og);
  vec4 cb = content(lensPx + ob);
  vec3 refracted = vec3(cr.r, cg.g, cb.b);
  float refractedA = max(max(cr.a, cg.a), cb.a);

  // The glass body: a light tint resting in the bar, almost clear when lifted.
  // In the light theme the resting droplet is a touch darker than the bar (white on white would vanish).
  float tintA = mix(mix(0.16, 0.13, uDark), mix(0.05, 0.03, uDark), uPress);
  vec3 tint = mix(vec3(0.42, 0.40, 0.36), vec3(1.0), uDark);

  // Fresnel: grazing angles at the rim reflect more.
  float cosT = clamp(n.z, 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);

  // Highlights: a key light from above, a softer bounce from below (the bright arcs on iOS glass).
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 L1 = normalize(vec3(-0.25, -0.9, 0.55));
  vec3 L2 = normalize(vec3(0.2, 0.9, 0.6));
  float spec1 = pow(max(dot(reflect(-L1, n), V), 0.0), 28.0);
  float spec2 = pow(max(dot(reflect(-L2, n), V), 0.0), 36.0);
  float rimLine = smoothstep(2.5 * uDpr, 0.0, abs(d + 1.2 * uDpr)); // thin bright outline
  // Highlights live on the curved rim only: thin arcs, not a glare across the plateau.
  float rimZone = pow(s, 1.6);
  float highlight = (spec1 * 1.3 + spec2 * 0.8) * rimZone * (0.4 + 0.6 * uPress) + rimLine * mix(0.3, 0.6, uPress);

  // Edge shading: light leaving the thick rim is partly lost, the band darkens a little.
  float edgeShade = mix(1.0, mix(0.82, 0.62, uDark), pow(s, 2.5) * uPress);

  // Compose in premultiplied alpha over a transparent canvas (the bar's frosted body is behind).
  vec3 col = refracted * edgeShade;
  float a = refractedA;
  col = col + tint * tintA * (1.0 - a);
  a = a + tintA * (1.0 - a);
  vec3 reflection = vec3(1.0) * fresnel * mix(0.55, 0.35, uDark);
  col += reflection;
  a = clamp(a + fresnel * 0.5, 0.0, 1.0);
  col = col + vec3(1.0) * highlight;
  a = clamp(a + highlight, 0.0, 1.0);

  // Light theme: the thick rim reads as a darker line just inside the bright outline.
  float darkRim = smoothstep(3.5 * uDpr, 0.0, abs(d + 3.0 * uDpr)) * (1.0 - uDark) * mix(0.08, 0.2, uPress);
  col = col * (1.0 - darkRim);
  a = clamp(a + darkRim, 0.0, 1.0);

  // Anti-aliased rim against what is outside.
  float inside = smoothstep(aa, -aa, d);
  gl_FragColor = mix(base, vec4(min(col, vec3(a)), a), inside);
}`

export interface LensState {
  /** Droplet centre and half size in CSS px, relative to the canvas. */
  x: number
  y: number
  halfW: number
  halfH: number
  press: number
  show: boolean
}

export class LensRenderer {
  private gl: WebGLRenderingContext
  private texture: WebGLTexture
  private uniforms: Record<string, WebGLUniformLocation | null> = {}
  private dpr = 1
  private width = 0
  private height = 0
  private dark = false

  static create(canvas: HTMLCanvasElement): LensRenderer | null {
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false })
    if (!gl) return null
    try {
      return new LensRenderer(gl)
    } catch {
      return null
    }
  }

  private constructor(gl: WebGLRenderingContext) {
    this.gl = gl
    const program = gl.createProgram()!
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader')
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link')
    gl.useProgram(program)

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'aPos')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

    for (const name of ['uContent', 'uRes', 'uDrop', 'uPress', 'uDark', 'uDpr', 'uShow']) {
      this.uniforms[name] = gl.getUniformLocation(program, name)
    }

    this.texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.uniform1i(this.uniforms.uContent, 0)
  }

  resize(width: number, height: number, dpr: number) {
    this.width = width
    this.height = height
    this.dpr = dpr
    const canvas = this.gl.canvas as HTMLCanvasElement
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    this.gl.viewport(0, 0, canvas.width, canvas.height)
  }

  /** The tab row, drawn at device resolution (same size as the canvas). */
  setContent(source: HTMLCanvasElement, dark: boolean) {
    const gl = this.gl
    this.dark = dark
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  }

  render(state: LensState) {
    const gl = this.gl
    const dpr = this.dpr
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(this.uniforms.uRes, this.width * dpr, this.height * dpr)
    gl.uniform4f(this.uniforms.uDrop, state.x * dpr, state.y * dpr, state.halfW * dpr, state.halfH * dpr)
    gl.uniform1f(this.uniforms.uPress, state.press)
    gl.uniform1f(this.uniforms.uDark, this.dark ? 1 : 0)
    gl.uniform1f(this.uniforms.uDpr, dpr)
    gl.uniform1f(this.uniforms.uShow, state.show ? 1 : 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
}
