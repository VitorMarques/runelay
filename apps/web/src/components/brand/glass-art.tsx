import { GLASS_FRAGMENT } from "./glass-shader";
import { LogoMark } from "./logo-mark";

const LOOP_SECONDS = 6;

const SHAPE = { flutes: 14, angle: 9, refraction: 0.2, blur: 1, gloss: 0.32, grain: 0.02 };

const PALETTES = {
  dark: {
    base: "#0c0c0d",
    mid: "#17181a",
    amberL: "#fd923e",
    amberR: "#e8501a",
    counter: "#cfd3dc",
    foot: "#f5f5f6",
    footMix: 0.08,
    lines: 0.06,
  },
  light: {
    base: "#f1f2f3",
    mid: "#ffffff",
    amberL: "#ffb45e",
    amberR: "#ee5a1c",
    counter: "#7f8aa6",
    foot: "#ffffff",
    footMix: 1,
    lines: 0.28,
  },
};

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);

const compile = (gl: WebGLRenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
};

const link = (gl: WebGLRenderingContext, vertex: WebGLShader, fragment: WebGLShader) => {
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.useProgram.call(gl, program);
  return program;
};

const startGlass = (canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext("webgl", { antialias: false });
  if (!gl) return;
  const vertex = compile(gl, gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}");
  const fragment = compile(gl, gl.FRAGMENT_SHADER, GLASS_FRAGMENT);
  if (!vertex || !fragment) return;
  const program = link(gl, vertex, fragment);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const uniform = (name: string) => gl.getUniformLocation(program, name);

  gl.uniform1f(uniform("uFlutes"), SHAPE.flutes);
  gl.uniform1f(uniform("uAngle"), SHAPE.angle);
  gl.uniform1f(uniform("uRefr"), SHAPE.refraction);
  gl.uniform1f(uniform("uBlur"), SHAPE.blur);
  gl.uniform1f(uniform("uGloss"), SHAPE.gloss);
  gl.uniform1f(uniform("uGrain"), SHAPE.grain);
  gl.uniform1f(uniform("uGlow"), 1);

  const resize = () => {
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * scale);
    canvas.height = Math.round(canvas.clientHeight * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let startedAt = performance.now();
  let frame = 0;
  const draw = () => {
    const dark = document.documentElement.classList.contains("dark");
    const palette = dark ? PALETTES.dark : PALETTES.light;
    gl.uniform2f(uniform("uRes"), canvas.width, canvas.height);
    gl.uniform1f(uniform("uTime"), motion.matches ? 0 : ((performance.now() - startedAt) / 1000 / LOOP_SECONDS) % 1);
    gl.uniform1f(uniform("uLight"), dark ? 0 : 1);
    gl.uniform3fv(uniform("cBase"), rgb(palette.base));
    gl.uniform3fv(uniform("cMid"), rgb(palette.mid));
    gl.uniform3fv(uniform("cAL"), rgb(palette.amberL));
    gl.uniform3fv(uniform("cAR"), rgb(palette.amberR));
    gl.uniform3fv(uniform("cCounter"), rgb(palette.counter));
    gl.uniform3fv(uniform("cFoot"), rgb(palette.foot));
    gl.uniform1f(uniform("uFootMix"), palette.footMix);
    gl.uniform1f(uniform("uLines"), palette.lines);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!motion.matches) frame = requestAnimationFrame(draw);
  };
  const redrawStill = () => {
    if (motion.matches) draw();
  };
  const restart = () => {
    cancelAnimationFrame(frame);
    startedAt = performance.now();
    draw();
  };
  resize();
  draw();

  const resizeObserver = new ResizeObserver(() => {
    resize();
    redrawStill();
  });
  resizeObserver.observe(canvas);
  const themeObserver = new MutationObserver(redrawStill);
  themeObserver.observe(document.documentElement, { attributeFilter: ["class"] });
  motion.addEventListener("change", restart);

  return () => {
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    themeObserver.disconnect();
    motion.removeEventListener("change", restart);
  };
};

export function GlassArt() {
  return (
    <>
      <canvas ref={startGlass} className="absolute inset-0 size-full" />
      <div className="absolute inset-x-0 bottom-[6%] flex items-center justify-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-[10px] bg-app-icon shadow-xs">
          <LogoMark className="size-5" />
        </span>
        <span className="font-semibold text-foreground text-xl tracking-tight">runelay</span>
      </div>
    </>
  );
}
