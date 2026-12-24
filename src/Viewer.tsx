import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Built } from './make';

export default function Viewer({ part }: { part: Built }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 1e6);
    camera.up.set(0, 0, 1);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.append(renderer.domElement);
    const solid = new THREE.BufferGeometry();
    solid.setAttribute('position', new THREE.Float32BufferAttribute(part.vertices, 3));
    solid.setAttribute('normal', new THREE.Float32BufferAttribute(part.normals, 3));
    solid.setIndex(part.triangles);
    const edges = new THREE.BufferGeometry();
    edges.setAttribute('position', new THREE.Float32BufferAttribute(part.lines, 3));
    const face = new THREE.MeshStandardMaterial({ color: 0x9fb2ab, metalness: 0.15, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide });
    const ink = new THREE.LineBasicMaterial({ color: 0x15211d });
    scene.add(new THREE.Mesh(solid, face), new THREE.LineSegments(edges, ink), new THREE.HemisphereLight(0xffffff, 0x8a9a94, 2.2));
    const lamp = new THREE.DirectionalLight(0xffffff, 1.8);
    camera.add(lamp); lamp.position.set(-0.4, 0.8, 1); scene.add(camera);
    solid.computeBoundingSphere();
    const { center, radius } = solid.boundingSphere!;
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(center);
    const draw = () => renderer.render(scene, camera);
    const fit = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const d = (radius * 1.12) / Math.sin((Math.min(32, (360 / Math.PI) * Math.atan(Math.tan((16 * Math.PI) / 180) * camera.aspect)) * Math.PI) / 360);
      camera.near = d / 100; camera.far = d * 20;
      camera.position.copy(center).add(new THREE.Vector3(0.62, -0.9, 0.62).normalize().multiplyScalar(d));
      camera.updateProjectionMatrix(); controls.update(); draw();
    };
    controls.addEventListener('change', draw);
    const watch = new ResizeObserver(fit); watch.observe(el);
    return () => { watch.disconnect(); controls.dispose(); solid.dispose(); edges.dispose(); face.dispose(); ink.dispose(); renderer.dispose(); renderer.domElement.remove(); };
  }, [part]);
  return <div ref={box} className="viewer" role="img" aria-label="3D view of the part. Drag to turn it." />;
}
