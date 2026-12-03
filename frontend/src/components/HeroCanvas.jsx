import { useEffect, useRef } from "react";
import { Mesh, Program, Renderer, Texture, Triangle } from "ogl";

const vertexShader = `
  #version 300 es
  in vec2 position;
  in vec2 uv;
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentShader = `
  #version 300 es
  precision highp float;
  uniform sampler2D uMap;
  uniform vec2 uPointer;
  uniform float uTime;
  in vec2 vUv;
  out vec4 outputColor;
  void main() {
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
    vec3 photo = texture(uMap, uv).rgb;
    float light = dot(photo, vec3(.2126, .7152, .0722));
    vec3 monochrome = mix(vec3(.035, .03, .03), vec3(.65, .62, .58), light * .86);
    float distanceToPointer = distance(uv, uPointer);
    float ripple = sin(distanceToPointer * 25.0 - uTime * 1.2) * .012;
    float reveal = 1.0 - smoothstep(.19 + ripple, .235 + ripple, distanceToPointer);
    vec3 turfTone = mix(vec3(.02, .08, .035), vec3(.51, .82, .45), light);
    float lineX = 1.0 - smoothstep(.001, .004, abs(fract(uv.x * 22.0) - .5));
    float lineY = 1.0 - smoothstep(.001, .004, abs(fract(uv.y * 14.0) - .5));
    float pitch = max(lineX, lineY) * .23;
    vec3 color = mix(monochrome, turfTone, reveal * .94);
    color = mix(color, vec3(.51, .82, .45), pitch * reveal);
    outputColor = vec4(color, .84);
  }
`;

export default function HeroCanvas() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lowPower = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
    if (!canvas || window.innerWidth < 900 || reducedMotion || lowPower) return undefined;

    let renderer;
    try {
      renderer = new Renderer({ canvas, alpha: true, antialias: false, dpr: Math.min(window.devicePixelRatio || 1, 1.5), powerPreference: "low-power" });
    } catch {
      return undefined;
    }
    if (!renderer.isWebgl2) {
      canvas.style.display = "none";
      return undefined;
    }

    const gl = renderer.gl;
    gl.clearColor(0, 0, 0, 0);
    const texture = new Texture(gl, { minFilter: gl.LINEAR, magFilter: gl.LINEAR });
    const uniforms = {
      uMap: { value: texture },
      uPointer: { value: new Float32Array([.76, .5]) },
      uTime: { value: 0 },
    };
    const program = new Program(gl, { vertex: vertexShader.trim(), fragment: fragmentShader.trim(), uniforms, transparent: true });
    const geometry = new Triangle(gl);
    if (!program.uniformLocations) {
      program.remove();
      geometry.remove();
      gl.deleteShader(program.vertexShader);
      gl.deleteShader(program.fragmentShader);
      gl.deleteTexture(texture.texture);
      return undefined;
    }
    const mesh = new Mesh(gl, { geometry, program });
    const image = new Image();
    let disposed = false;
    let frameId = 0;
    let heroVisible = true;
    let tabVisible = !document.hidden;
    let pointerX = .76;
    let pointerY = .5;
    image.onload = () => {
      if (disposed) return;
      texture.image = image;
    };
    image.src = "/workspace-background.jpg";

    const resize = () => {
      const bounds = canvas.parentElement.getBoundingClientRect();
      renderer.setSize(bounds.width, bounds.height);
      canvas.style.width = "100%";
      canvas.style.height = "100%";
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const onPointerMove = (event) => {
      const bounds = canvas.getBoundingClientRect();
      pointerX = (event.clientX - bounds.left) / bounds.width;
      pointerY = 1 - (event.clientY - bounds.top) / bounds.height;
    };
    canvas.parentElement?.addEventListener("pointermove", onPointerMove, { passive: true });

    const render = (time) => {
      frameId = 0;
      if (disposed || !heroVisible || !tabVisible) return;
      uniforms.uPointer.value[0] += (pointerX - uniforms.uPointer.value[0]) * .075;
      uniforms.uPointer.value[1] += (pointerY - uniforms.uPointer.value[1]) * .075;
      uniforms.uTime.value = time * .001;
      renderer.render({ scene: mesh });
      if (!reducedMotion) frameId = requestAnimationFrame(render);
    };
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      heroVisible = entry.isIntersecting;
      if (heroVisible && tabVisible && !frameId) frameId = requestAnimationFrame(render);
      else if (!heroVisible && frameId) { cancelAnimationFrame(frameId); frameId = 0; }
    });
    const onVisibilityChange = () => {
      tabVisible = !document.hidden;
      if (tabVisible && heroVisible && !frameId) frameId = requestAnimationFrame(render);
      else if (!tabVisible && frameId) { cancelAnimationFrame(frameId); frameId = 0; }
    };
    visibilityObserver.observe(canvas.parentElement || canvas);
    document.addEventListener("visibilitychange", onVisibilityChange);
    frameId = requestAnimationFrame(render);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      observer.disconnect();
      visibilityObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.parentElement?.removeEventListener("pointermove", onPointerMove);
      geometry.remove();
      program.remove();
      gl.deleteShader(program.vertexShader);
      gl.deleteShader(program.fragmentShader);
      gl.deleteTexture(texture.texture);
    };
  }, []);

  return <canvas ref={canvasRef} className="hero-webgl" aria-hidden="true" />;
}
