import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { Phase } from "../types";

/** Cor da luz no horizonte (RGB, 0 a 1) e intensidade, por estado. */
const LIGHT: Record<Phase, [number, number, number, number]> = {
	idle: [0.24, 0.42, 1.0, 0.75],
	starting: [0.2, 0.6, 1.0, 0.95],
	running: [0.16, 0.68, 1.0, 1.05],
	waiting: [1.0, 0.47, 0.16, 1.1],
	completed: [0.22, 0.88, 0.62, 1.1],
	error: [1.0, 0.2, 0.17, 0.85],
	lost: [1.0, 0.2, 0.17, 0.6],
};

const VERTEX = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const FRAGMENT = `
precision highp float;
uniform vec2 uRes;
uniform float uHorizon;
uniform float uRadius;
uniform float uTime;
uniform float uScale;
uniform vec4 uLight;

float hash2(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * 0.1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}
float hash3(vec3 p) {
	p = fract(p * 0.1031);
	p += dot(p, p.zyx + 31.32);
	return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
	vec3 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x),
			mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
			mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
	float v = 0.0, a = 0.5;
	for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
	return v;
}
// Pontos de luz: um por célula, com posição e brilho aleatórios
float lights(vec2 uv, float density) {
	vec2 cell = floor(uv), f = fract(uv);
	float r = hash2(cell);
	vec2 pos = 0.25 + 0.5 * vec2(hash2(cell + 7.1), hash2(cell + 19.7));
	float d = length(f - pos);
	return step(1.0 - density, r) * smoothstep(0.24, 0.0, d) * (0.4 + 0.6 * hash2(cell + 3.3));
}

void main() {
	vec2 p = vec2(gl_FragCoord.x - uRes.x * 0.5, gl_FragCoord.y - (uRes.y - uHorizon));
	vec2 d = (p + vec2(0.0, uRadius)) / uRadius;
	float r = length(d);
	vec3 glow = uLight.rgb * uLight.a;
	float sun = exp(-pow((d.x - 0.16) / 0.3, 2.0));
	vec3 col;

	if (r > 1.0) {
		float h = r - 1.0;
		col = mix(vec3(0.012, 0.022, 0.055), vec3(0.006, 0.010, 0.026), smoothstep(0.0, 0.5, h));
		vec2 s = gl_FragCoord.xy / (uScale * 9.0);
		// Menos estrelas atrás do texto: à esquerda, ou em todo o ecrã no telemóvel
		float clear = uRes.x > uRes.y ? smoothstep(0.42, 0.62, gl_FragCoord.x / uRes.x) : 0.0;
		col += vec3(0.75, 0.83, 1.0) * lights(s, 0.014) * smoothstep(0.03, 0.22, h) * clear * 0.7;
		col += glow * exp(-h * 9.0) * (0.10 + 0.22 * sun);
		col += glow * exp(-h * 42.0) * (0.22 + 0.55 * sun);
		col += mix(glow, vec3(1.0), 0.6) * exp(-h * 260.0) * (0.25 + 0.9 * sun);
	} else {
		float z = sqrt(max(0.0, 1.0 - r * r));
		float s = length(vec2(d.y, z));
		float a = atan(z, d.y) - uTime * 0.0035;
		vec3 q = vec3(d.x, cos(a) * s, sin(a) * s);
		float land = smoothstep(0.47, 0.53, fbm(q * 3.4 + 4.0));
		float relief = fbm(q * 16.0);
		col = mix(vec3(0.008, 0.017, 0.042), vec3(0.022, 0.030, 0.048) * (0.6 + relief), land);
		float city = smoothstep(0.50, 0.72, fbm(q * 9.0 + 21.0)) * land;
		vec2 uv = vec2(d.x, a);
		// Camadas rodadas entre si, para não se notar a grelha
		vec2 turned = mat2(0.8, 0.6, -0.6, 0.8) * uv;
		vec2 tilted = mat2(0.92, -0.39, 0.39, 0.92) * uv;
		float pts = lights(turned * 150.0, 0.06 + 0.28 * city)
			+ 0.8 * lights(tilted * 260.0 + 5.0, 0.42 * city)
			+ 0.6 * lights(turned * 390.0 + 9.0, 0.5 * city);
		float road = smoothstep(0.035, 0.0, abs(noise(q * 22.0) - 0.5)) * 0.18;
		col += vec3(1.0, 0.66, 0.32) * (pts * (0.12 * land + 0.95 * city) + (road + 0.10) * city);
		float cloud = smoothstep(0.52, 0.8, fbm(q * 6.5 + vec3(uTime * 0.004, 0.0, 9.0)));
		col = mix(col, vec3(0.05, 0.065, 0.10) + glow * 0.05, cloud * 0.55);
		float rim = 1.0 - z;
		col += glow * pow(rim, 3.5) * (0.22 + 0.5 * sun);
		col += mix(glow, vec3(1.0), 0.6) * exp((r - 1.0) * 420.0) * (0.25 + 0.9 * sun);
	}
	col = col / (1.0 + col * 0.35);
	// Ruído mínimo para evitar faixas visíveis nos gradientes
	col += (hash2(gl_FragCoord.xy) - 0.5) / 255.0;
	gl_FragColor = vec4(pow(max(col, 0.0), vec3(0.82)), 1.0);
}
`;

function createProgram(gl: WebGLRenderingContext): WebGLProgram | null {
	const program = gl.createProgram();
	for (const [type, source] of [
		[gl.VERTEX_SHADER, VERTEX],
		[gl.FRAGMENT_SHADER, FRAGMENT],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

interface PlanetSceneProps {
	phase: Phase;
	/** Elemento (a rota) que define a altura do horizonte. */
	anchorRef: RefObject<HTMLElement | null>;
}

/**
 * Planeta visto da órbita, desenhado por código (WebGL): sem imagens nem
 * recursos externos, para cumprir a CSP. Sem WebGL fica o gradiente do CSS.
 */
export function PlanetScene({ phase, anchorRef }: PlanetSceneProps) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const targetRef = useRef(LIGHT.idle);
	const redrawRef = useRef<() => void>(() => {});

	useEffect(() => {
		targetRef.current = LIGHT[phase];
		redrawRef.current();
	}, [phase]);

	useEffect(() => {
		const canvas = canvasRef.current;
		const gl = canvas?.getContext("webgl", { antialias: false, alpha: false });
		if (!canvas || !gl) return;
		const program = createProgram(gl);
		if (!program) {
			canvas.hidden = true;
			return;
		}

		gl.useProgram(program);
		const buffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			new Float32Array([-1, -1, 3, -1, -1, 3]),
			gl.STATIC_DRAW,
		);
		const position = gl.getAttribLocation(program, "position");
		gl.enableVertexAttribArray(position);
		gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
		const uniform = (name: string) => gl.getUniformLocation(program, name);
		const uTime = uniform("uTime");
		const uLight = uniform("uLight");
		const uRes = uniform("uRes");
		const uHorizon = uniform("uHorizon");
		const uRadius = uniform("uRadius");
		const uScale = uniform("uScale");

		const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
		const light = [...targetRef.current];
		let frame = 0;
		let last = 0;
		let visible = true;

		const draw = (time: number) => {
			const still = reducedMotion.matches;
			for (let i = 0; i < 4; i++) {
				light[i] += (targetRef.current[i] - light[i]) * (still ? 1 : 0.05);
			}
			gl.uniform1f(uTime, still ? 0 : time / 1000);
			gl.uniform4f(uLight, light[0], light[1], light[2], light[3]);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		};

		// ~30 imagens por segundo chegam para um movimento tão lento
		const loop = (time: number) => {
			frame = requestAnimationFrame(loop);
			if (time - last < 32) return;
			last = time;
			draw(time);
		};

		const update = () => {
			cancelAnimationFrame(frame);
			if (reducedMotion.matches) draw(0);
			else if (visible) frame = requestAnimationFrame(loop);
		};

		const resize = () => {
			const box = canvas.getBoundingClientRect();
			// Limita os píxeis desenhados, para não pesar em ecrãs 4K
			const scale = Math.min(
				window.devicePixelRatio,
				1.5,
				Math.sqrt(2_000_000 / Math.max(1, box.width * box.height)),
			);
			canvas.width = Math.max(1, Math.round(box.width * scale));
			canvas.height = Math.max(1, Math.round(box.height * scale));
			gl.viewport(0, 0, canvas.width, canvas.height);

			const anchor = anchorRef.current?.getBoundingClientRect();
			const horizon = anchor
				? anchor.top - box.top + anchor.height * 0.62
				: box.height * 0.5;
			gl.uniform2f(uRes, canvas.width, canvas.height);
			gl.uniform1f(uHorizon, horizon * scale);
			gl.uniform1f(uRadius, Math.max(box.width * 1.08, 640) * scale);
			gl.uniform1f(uScale, scale);
			update();
		};

		redrawRef.current = update;
		const resizeObserver = new ResizeObserver(resize);
		resizeObserver.observe(canvas);
		if (anchorRef.current) resizeObserver.observe(anchorRef.current);
		// Fora do ecrã não se gasta bateria
		const visibility = new IntersectionObserver(([entry]) => {
			visible = entry.isIntersecting;
			update();
		});
		visibility.observe(canvas);
		reducedMotion.addEventListener("change", update);

		return () => {
			cancelAnimationFrame(frame);
			redrawRef.current = () => {};
			resizeObserver.disconnect();
			visibility.disconnect();
			reducedMotion.removeEventListener("change", update);
			gl.deleteProgram(program);
			gl.deleteBuffer(buffer);
		};
	}, [anchorRef]);

	return <canvas ref={canvasRef} className="scene" aria-hidden="true" />;
}
