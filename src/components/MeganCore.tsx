'use client';
import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type * as Three from 'three';

/**
 * One sculptural subject, built from real extruded geometry. The canvas is
 * decorative and isolated from the chat; it never intercepts text input.
 */
export default function MeganCore({ dark }: { dark: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const pausedRef = useRef(false);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  useEffect(() => { pausedRef.current = paused; }, [paused]);

  useEffect(() => {
    const mount = host.current;
    if (!mount || reduced) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let disposed = false;
    let clean: (() => void) | undefined;
    setReady(false);
    setFailed(false);

    async function setup() {
      // Dynamic import keeps WebGL code out of the ordinary chat's first load.
      const THREE = await import('three');
      const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
      if (disposed || !mount) return;

      let renderer: Three.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
      } catch {
        setFailed(true);
        return;
      }
      const scene = new THREE.Scene();
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = dark ? 1.06 : .95;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
      mount.appendChild(renderer.domElement);

      const room = new RoomEnvironment();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const environment = pmrem.fromScene(room, 0.045);
      scene.environment = environment.texture;
      room.dispose();
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(37, 1, 0.1, 40);
      camera.position.set(0, 0.18, 7.85);
      camera.lookAt(0, 0, 0);
      const assembly = new THREE.Group();
      scene.add(assembly);

      // Four curved arms: Megan's existing sparkle symbol becomes a machined
      // dimensional object, rather than a stock sphere or revolving cube.
      const shape = new THREE.Shape();
      shape.moveTo(-0.075, 1.38);
      shape.quadraticCurveTo(0, 1.61, 0.075, 1.38);
      shape.bezierCurveTo(0.25, 0.59, 0.59, 0.25, 1.38, 0.075);
      shape.quadraticCurveTo(1.61, 0, 1.38, -0.075);
      shape.bezierCurveTo(0.59, -0.25, 0.25, -0.59, 0.075, -1.38);
      shape.quadraticCurveTo(0, -1.61, -0.075, -1.38);
      shape.bezierCurveTo(-0.25, -0.59, -0.59, -0.25, -1.38, -0.075);
      shape.quadraticCurveTo(-1.61, 0, -1.38, 0.075);
      shape.bezierCurveTo(-0.59, 0.25, -0.25, 0.59, -0.075, 1.38);
      shape.closePath();

      // Revolve radial cross-sections through a sculpted depth profile. This
      // gives the four arms continuous curvature, realistic reflection and a
      // rounded silhouette instead of a flat extrusion.
      const outline = shape.getSpacedPoints(144).slice(0, -1);
      const sections = 30;
      const positions: number[] = [], indices: number[] = [];
      for (let j = 0; j <= sections; j++) {
        const phi = j / sections * Math.PI;
        const scale = Math.pow(Math.sin(phi), .86);
        const z = Math.cos(phi) * .42;
        for (const point of outline) positions.push(point.x * scale, point.y * scale, z);
      }
      for (let j = 0; j < sections; j++) {
        for (let i = 0; i < outline.length; i++) {
          const a = j * outline.length + i;
          const b = j * outline.length + (i + 1) % outline.length;
          const c = a + outline.length;
          const d = b + outline.length;
          indices.push(a, b, c, b, d, c);
        }
      }
      const starGeometry = new THREE.BufferGeometry();
      starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      starGeometry.setIndex(indices);
      starGeometry.computeVertexNormals();
      const front = new THREE.MeshPhysicalMaterial({
        color: dark ? 0x68cdb2 : 0x4cae96,
        metalness: .78, roughness: .19, clearcoat: .82, clearcoatRoughness: .15,
        envMapIntensity: 1.25,
      });
      const star = new THREE.Mesh(starGeometry, front);
      star.position.z = .24;
      assembly.add(star);

      // A machined orbital support and fine silver track give the mark scale.
      // The off-axis arcs avoid the flattened "spinning logo" effect.
      const orbital = new THREE.Group();
      orbital.rotation.set(.76, -.42, -.47);
      const arcMaterial = new THREE.MeshStandardMaterial({
        color: dark ? 0x83a69f : 0x567f77, metalness: .79, roughness: .27, envMapIntensity: 1.1,
      });
      const track = new THREE.Mesh(new THREE.TorusGeometry(1.94, .047, 10, 140, Math.PI * 1.79), arcMaterial);
      track.rotation.z = .46;
      orbital.add(track);
      const trim = new THREE.Mesh(new THREE.TorusGeometry(2.05, .015, 8, 104, Math.PI * .94),
        new THREE.MeshStandardMaterial({ color: 0xc8f7e6, metalness: .65, roughness: .3, envMapIntensity: .7 }));
      trim.rotation.z = 1.2;
      orbital.add(trim);
      const bead = new THREE.Mesh(new THREE.SphereGeometry(.086, 18, 12),
        new THREE.MeshStandardMaterial({ color: 0xd4ffe4, emissive: 0x5ccda4, emissiveIntensity: .4, roughness: .22, metalness: .22 }));
      orbital.add(bead);
      assembly.add(orbital);

      const rearRail = new THREE.Mesh(new THREE.TorusGeometry(1.67, .026, 8, 100, Math.PI * 1.55),
        new THREE.MeshStandardMaterial({ color: dark ? 0x6c827d : 0x78918c, metalness: .8, roughness: .39 }));
      rearRail.rotation.set(-.7, .45, .65);
      rearRail.position.z = -.38;
      assembly.add(rearRail);

      scene.add(new THREE.HemisphereLight(0xc8fff0, 0x182623, 1.1));
      const key = new THREE.DirectionalLight(0xeafff5, 2.1); key.position.set(-3, 5, 5); scene.add(key);
      const rim = new THREE.DirectionalLight(0x6ccaff, 1.65); rim.position.set(4, 1, -4); scene.add(rim);
      const fill = new THREE.DirectionalLight(0x92c7a7, 1.15); fill.position.set(-2, -3, 2); scene.add(fill);

      let visible = true, raf = 0, last = 0, elapsed = 0, lastDraw = 0;
      let px = 0, py = 0, lastPaused = false;

      function renderAt(t: number) {
        const turn = t * .32;
        assembly.rotation.y = -.26 + Math.sin(turn) * .40 + px * .19;
        assembly.rotation.x = .12 + Math.cos(turn * .83) * .20 + py * .13;
        star.rotation.z = Math.sin(turn * .74) * .12 - .08;
        star.position.y = Math.sin(t * .72) * .07;
        orbital.rotation.z = -.48 + Math.sin(turn * .9) * .17;
        rearRail.rotation.z = .65 + Math.sin(turn * .62) * .19;
        const a = .46 + (Math.sin(t * .29) * .5 + .5) * (Math.PI * 1.79);
        bead.position.set(Math.cos(a) * 1.94, Math.sin(a) * 1.94, 0);
        renderer.render(scene, camera);
      }

      function resize() {
        if (!mount || disposed) return;
        const { width, height } = mount.getBoundingClientRect();
        if (width < 2 || height < 2) return;
        camera.aspect = width / height;
        camera.position.z = camera.aspect < .95 ? 8.8 : 7.85;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
        renderAt(elapsed);
      }
      const observer = new ResizeObserver(resize);
      observer.observe(mount);
      const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; last = 0; }, { threshold: .04 });
      intersection.observe(mount);
      const onVisibility = () => { last = 0; };
      document.addEventListener('visibilitychange', onVisibility);
      const onLoss = (e: Event) => { e.preventDefault(); if (!disposed) { setReady(false); setFailed(true); } visible = false; };
      renderer.domElement.addEventListener('webglcontextlost', onLoss);
      resize();
      setReady(true);
      const interval = 1000 / 30;
      function tick(now: number) {
        if (disposed) return;
        raf = requestAnimationFrame(tick);
        if (document.hidden || !visible) { last = 0; return; }
        const stopped = pausedRef.current;
        if (stopped) { last = 0; lastPaused = true; return; }
        if (!last || lastPaused) { last = now; lastPaused = false; }
        const delta = Math.min((now - last) / 1000, .05);
        last = now;
        elapsed += delta;
        if (now - lastDraw < interval) return;
        lastDraw = now;
        px += (pointer.current.x - px) * .095;
        py += (pointer.current.y - py) * .095;
        renderAt(elapsed);
      }
      raf = requestAnimationFrame(tick);
      clean = () => {
        cancelAnimationFrame(raf);
        observer.disconnect();
        intersection.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        renderer.domElement.removeEventListener('webglcontextlost', onLoss);
        scene.traverse(object => {
          if (object instanceof THREE.Mesh) {
            object.geometry.dispose();
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.forEach(m => m.dispose());
          }
        });
        environment.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    }
    setup().catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; clean?.(); };
  }, [dark, reduced]);

  return (
    <div className="core-stage" onPointerMove={e => {
      if (e.pointerType === 'touch' || paused || reduced) return;
      const box = e.currentTarget.getBoundingClientRect();
      pointer.current = { x: Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width - .5) * 2)), y: Math.max(-1, Math.min(1, ((e.clientY - box.top) / box.height - .5) * -2)) };
    }} onPointerLeave={() => { pointer.current = { x: 0, y: 0 }; }}>
      <div className="core-aura" aria-hidden="true"/>
      <div className="core-grid" aria-hidden="true"/>
      <img className={`core-poster ${ready && !failed ? 'core-poster-hidden' : ''}`} src="/megan-core.svg" alt="" aria-hidden="true" width="540" height="540"/>
      <div ref={host} className={`core-canvas ${ready && !failed ? 'core-canvas-ready' : ''}`} data-renderer={ready && !failed ? 'webgl' : 'poster'} aria-hidden="true"/>
      <div className="core-caption"><span className="core-caption-dot"/><span>Megan Core</span></div>
      {!reduced && !failed && ready && <button type="button" className="core-motion-control" aria-label={paused ? 'Play 3D animation' : 'Pause 3D animation'} aria-pressed={paused} onClick={() => setPaused(p => !p)}>{paused ? <Play size={15}/> : <Pause size={15}/>}</button>}
    </div>
  );
}
