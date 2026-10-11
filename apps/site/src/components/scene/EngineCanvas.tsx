"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef, type MutableRefObject } from "react";
import * as THREE from "three";

const BUILDINGS: Array<{ position: [number, number, number]; size: [number, number, number]; color: string }> = [
  { position: [-1.7, 0.85, -0.6], size: [0.48, 1.7, 0.48], color: "#0B2924" },
  { position: [-1.05, 0.55, 0.15], size: [0.62, 1.1, 0.5], color: "#123D32" },
  { position: [-0.35, 1.25, -0.85], size: [0.36, 2.5, 0.36], color: "#1A4A3D" },
  { position: [0.35, 0.42, 0.35], size: [0.9, 0.84, 0.62], color: "#E7E1D4" },
  { position: [1.15, 0.72, -0.25], size: [0.42, 1.44, 0.7], color: "#0B2924" },
  { position: [1.7, 0.38, 0.45], size: [0.55, 0.76, 0.4], color: "#C7AA76" },
];

function City({ progress }: { progress: MutableRefObject<number> }) {
  const lead = useRef<THREE.Mesh>(null);
  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-2.1, 0.18, 1.1),
        new THREE.Vector3(-1.1, 0.22, 0.45),
        new THREE.Vector3(-0.15, 0.28, 0.05),
        new THREE.Vector3(0.55, 0.34, -0.15),
        new THREE.Vector3(1.25, 0.42, 0.2),
        new THREE.Vector3(1.85, 0.55, 0.55),
      ]),
    [],
  );
  const tube = useMemo(() => new THREE.TubeGeometry(curve, 40, 0.018, 6, false), [curve]);

  useFrame(({ camera, pointer }) => {
    const t = THREE.MathUtils.clamp(progress.current, 0, 1);
    const point = curve.getPointAt(t);
    if (lead.current) lead.current.position.set(point.x, point.y + 0.08, point.z);
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, 3.15 + pointer.x * 0.22, 0.05);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, 2.35 + pointer.y * 0.1, 0.05);
    camera.lookAt(0.1, 0.45, 0);
  });

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <circleGeometry args={[4.2, 48]} />
        <meshStandardMaterial color="#E7E1D6" roughness={0.95} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.2, 0.01, 0.9]}>
        <planeGeometry args={[3.4, 0.28]} />
        <meshStandardMaterial color="#D9D2C4" roughness={1} />
      </mesh>
      {BUILDINGS.map((building) => (
        <mesh key={building.color + building.position.join(",")} position={building.position} castShadow>
          <boxGeometry args={building.size} />
          <meshStandardMaterial color={building.color} roughness={0.78} metalness={0.04} />
        </mesh>
      ))}
      <mesh position={[0.15, 0.22, 0.05]}>
        <cylinderGeometry args={[0.34, 0.38, 0.16, 6]} />
        <meshStandardMaterial color="#123D32" roughness={0.6} metalness={0.08} />
      </mesh>
      <mesh position={[0.15, 0.32, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.42, 0.012, 8, 40]} />
        <meshStandardMaterial color="#C7AA76" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh geometry={tube}>
        <meshStandardMaterial color="#C7AA76" roughness={0.45} metalness={0.15} />
      </mesh>
      <mesh ref={lead}>
        <sphereGeometry args={[0.07, 20, 20]} />
        <meshStandardMaterial color="#F7F5EF" emissive="#C7AA76" emissiveIntensity={0.35} roughness={0.35} />
      </mesh>
    </group>
  );
}

export default function EngineCanvas({ progress }: { progress: MutableRefObject<number> }) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      camera={{ position: [3.2, 2.4, 4.4], fov: 32 }}
      onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
    >
      <fog attach="fog" args={["#F7F5EF", 7.5, 14]} />
      <ambientLight intensity={0.72} />
      <directionalLight position={[4, 6, 3]} intensity={1.35} color="#FFF6E8" />
      <directionalLight position={[-3, 2, -2]} intensity={0.35} color="#C7AA76" />
      <City progress={progress} />
    </Canvas>
  );
}
