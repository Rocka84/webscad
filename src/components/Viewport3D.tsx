import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { Eye, Grid, Maximize2, RotateCcw, Box, Layers } from 'lucide-react';

interface Viewport3DProps {
  stlBuffer: ArrayBuffer | null;
  isRendering?: boolean;
  modelKey?: string;
}

interface SavedCameraState {
  modelKey: string;
  position: [number, number, number];
  target: [number, number, number];
}

let lastCameraState: SavedCameraState | null = null;

function readBoolStorage(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === 'true') return true;
    if (val === 'false') return false;
  } catch {}
  return fallback;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({ stlBuffer, isRendering, modelKey = '' }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const edgesRef = useRef<THREE.LineSegments | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const axesRef = useRef<THREE.AxesHelper | null>(null);
  const modelKeyRef = useRef(modelKey);
  modelKeyRef.current = modelKey;
  const hasFittedModelKeyRef = useRef<string | null>(null);

  const [wireframe, setWireframe] = useState(() => readBoolStorage('webscad_viewport_wireframe', false));
  const [showGrid, setShowGrid] = useState(() => readBoolStorage('webscad_viewport_show_grid', true));
  const [showEdges, setShowEdges] = useState(() => readBoolStorage('webscad_viewport_show_edges', false));

  const wireframeRef = useRef(wireframe);
  const showGridRef = useRef(showGrid);
  const showEdgesRef = useRef(showEdges);
  wireframeRef.current = wireframe;
  showGridRef.current = showGrid;
  showEdgesRef.current = showEdges;

  const persistCameraState = useCallback(() => {
    if (hasFittedModelKeyRef.current === null || !cameraRef.current || !controlsRef.current) return;
    const pos = cameraRef.current.position;
    const tgt = controlsRef.current.target;
    lastCameraState = {
      modelKey: hasFittedModelKeyRef.current,
      position: [pos.x, pos.y, pos.z],
      target: [tgt.x, tgt.y, tgt.z]
    };
  }, []);

  // Persist viewport display toggles across tab switches & reloads
  useEffect(() => {
    try {
      localStorage.setItem('webscad_viewport_wireframe', String(wireframe));
      localStorage.setItem('webscad_viewport_show_grid', String(showGrid));
      localStorage.setItem('webscad_viewport_show_edges', String(showEdges));
    } catch {}
  }, [wireframe, showGrid, showEdges]);

  // Fit camera helper
  const fitCameraToMesh = useCallback((geometry: THREE.BufferGeometry) => {
    if (!cameraRef.current || !controlsRef.current) return;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (!box) return;

    const size = new THREE.Vector3();
    box.getSize(size);
    const center = new THREE.Vector3();
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 15);
    const fov = cameraRef.current.fov * (Math.PI / 180);
    const cameraZ = Math.abs(maxDim / 2 / Math.tan(fov / 2)) * 1.6;

    controlsRef.current.target.copy(center);
    cameraRef.current.position.set(
      center.x + cameraZ * 0.7,
      center.y - cameraZ * 0.8,
      center.z + cameraZ * 0.6
    );
    cameraRef.current.updateProjectionMatrix();
    controlsRef.current.update();
  }, []);

  // Helper to attach/remove edge highlights cleanly without rebuilding STL mesh
  const syncEdgesOnMesh = useCallback(
    (mesh: THREE.Mesh, showEdgesVal: boolean, wireframeVal: boolean) => {
      if (edgesRef.current) {
        edgesRef.current.parent?.remove(edgesRef.current);
        edgesRef.current.geometry.dispose();
        (edgesRef.current.material as THREE.Material).dispose();
        edgesRef.current = null;
      }

      if (showEdgesVal && !wireframeVal) {
        const edgeGeometry = new THREE.EdgesGeometry(mesh.geometry, 28);
        const edgeMaterial = new THREE.LineBasicMaterial({
          color: 0xb45309, // Amber 700
          linewidth: 1
        });
        const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
        mesh.add(edges);
        edgesRef.current = edges;
      }
    },
    []
  );

  // Initialize Scene
  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const width = container.clientWidth || 300;
    const height = container.clientHeight || 300;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0f19);
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 2000);
    camera.position.set(60, -70, 50);
    camera.up.set(0, 0, 1); // Z is UP in OpenSCAD!
    cameraRef.current = camera;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;
    controls.maxDistance = 1500;
    controls.minDistance = 2;
    controlsRef.current = controls;

    // Restore saved camera state across remounts (e.g. tab switches) for the same model
    const initialModelKey = modelKeyRef.current || '';
    if (lastCameraState && lastCameraState.modelKey === initialModelKey) {
      hasFittedModelKeyRef.current = initialModelKey;
      camera.position.set(...lastCameraState.position);
      controls.target.set(...lastCameraState.target);
      camera.updateProjectionMatrix();
      controls.update();
    } else {
      hasFittedModelKeyRef.current = null;
    }

    const handleControlsChange = () => {
      persistCameraState();
    };
    controls.addEventListener('change', handleControlsChange);

    // Lighting (OpenSCAD style amber / studio lighting)
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xfff5ea, 1.4);
    dirLight1.position.set(80, 60, 100);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0x88aaff, 0.6);
    dirLight2.position.set(-80, -60, -50);
    scene.add(dirLight2);

    // Grid (in XY plane, matching OpenSCAD coordinate system)
    const grid = new THREE.GridHelper(200, 40, 0xf59e0b, 0x1e293b);
    grid.rotation.x = Math.PI / 2; // Rotate grid to XY plane (Z is up)
    grid.position.z = -0.01;
    grid.visible = showGridRef.current;
    scene.add(grid);
    gridRef.current = grid;

    // Axes helper (X=Red, Y=Green, Z=Blue)
    const axes = new THREE.AxesHelper(30);
    (axes.material as THREE.Material).depthTest = false;
    axes.renderOrder = 1;
    axes.visible = showGridRef.current;
    scene.add(axes);
    axesRef.current = axes;

    // Animation loop
    let animId: number;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      if (!container || !renderer || !camera) return;
      const newW = container.clientWidth;
      const newH = container.clientHeight;
      if (newW === 0 || newH === 0) return;
      camera.aspect = newW / newH;
      camera.updateProjectionMatrix();
      renderer.setSize(newW, newH);
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', handleControlsChange);
      if (edgesRef.current) {
        edgesRef.current.parent?.remove(edgesRef.current);
        edgesRef.current.geometry.dispose();
        (edgesRef.current.material as THREE.Material).dispose();
        edgesRef.current = null;
      }
      if (meshRef.current) {
        scene.remove(meshRef.current);
        meshRef.current.geometry.dispose();
        (meshRef.current.material as THREE.Material).dispose();
        meshRef.current = null;
      }
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      gridRef.current = null;
      axesRef.current = null;
      controls.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [persistCameraState]);

  // Sync grid & axes visibility with persisted showGrid toggle
  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid;
    if (axesRef.current) axesRef.current.visible = showGrid;
  }, [showGrid]);

  // Update Geometry when stlBuffer changes
  useEffect(() => {
    if (!sceneRef.current || !stlBuffer) return;
    const scene = sceneRef.current;

    // Remove old edges and mesh cleanly
    if (edgesRef.current) {
      edgesRef.current.parent?.remove(edgesRef.current);
      edgesRef.current.geometry.dispose();
      (edgesRef.current.material as THREE.Material).dispose();
      edgesRef.current = null;
    }
    if (meshRef.current) {
      scene.remove(meshRef.current);
      meshRef.current.geometry.dispose();
      (meshRef.current.material as THREE.Material).dispose();
      meshRef.current = null;
    }

    try {
      const loader = new STLLoader();
      const geometry = loader.parse(stlBuffer);
      geometry.computeVertexNormals();

      // OpenSCAD signature Amber/Gold material
      const material = new THREE.MeshStandardMaterial({
        color: 0xf59e0b, // Amber 500
        roughness: 0.35,
        metalness: 0.15,
        wireframe: wireframeRef.current,
        side: THREE.DoubleSide
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      meshRef.current = mesh;

      syncEdgesOnMesh(mesh, showEdgesRef.current, wireframeRef.current);

      // Auto-fit camera only once per loaded model; keep user view on re-renders
      const resolvedKey = modelKey || '';
      if (hasFittedModelKeyRef.current !== resolvedKey) {
        fitCameraToMesh(geometry);
        hasFittedModelKeyRef.current = resolvedKey;
        persistCameraState();
      }
    } catch (err) {
      console.error('Error loading STL mesh into Three.js:', err);
    }
  }, [stlBuffer, modelKey, fitCameraToMesh, syncEdgesOnMesh, persistCameraState]);

  // Apply wireframe & edge display toggles in-place without resetting camera
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    (mesh.material as THREE.MeshStandardMaterial).wireframe = wireframe;
    syncEdgesOnMesh(mesh, showEdges, wireframe);
  }, [wireframe, showEdges, syncEdgesOnMesh]);

  // Preset Views
  const setPresetView = (view: 'iso' | 'top' | 'front' | 'right') => {
    if (!cameraRef.current || !controlsRef.current || !meshRef.current) return;
    const target = controlsRef.current.target;
    const dist = cameraRef.current.position.distanceTo(target) || 80;

    switch (view) {
      case 'iso':
        cameraRef.current.position.set(
          target.x + dist * 0.58,
          target.y - dist * 0.58,
          target.z + dist * 0.58
        );
        break;
      case 'top':
        cameraRef.current.position.set(target.x, target.y + 0.001, target.z + dist);
        break;
      case 'front':
        cameraRef.current.position.set(target.x, target.y - dist, target.z);
        break;
      case 'right':
        cameraRef.current.position.set(target.x + dist, target.y, target.z);
        break;
    }
    cameraRef.current.up.set(0, 0, 1);
    cameraRef.current.updateProjectionMatrix();
    controlsRef.current.update();
    persistCameraState();
  };

  const handleResetCamera = () => {
    if (meshRef.current) {
      fitCameraToMesh(meshRef.current.geometry);
      persistCameraState();
    }
  };

  // Toggle Grid
  const toggleGrid = () => {
    setShowGrid((prev) => !prev);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* 3D WebGL Canvas */}
      <div ref={containerRef} className="w-full h-full touch-none" />

      {/* Rendering Spinner Overlay */}
      {isRendering && (
        <div className="absolute top-3 left-3 flex items-center gap-2 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-full border border-amber-500/30 text-amber-400 text-xs shadow-lg animate-pulse z-10">
          <div className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
          <span>WASM Rendering...</span>
        </div>
      )}

      {/* Floating Controls Overlay (Thumb-friendly on right & bottom) */}
      <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-10">
        <button
          onClick={handleResetCamera}
          title="Zentrieren"
          className="w-9 h-9 rounded-xl bg-slate-900/80 backdrop-blur-md border border-slate-700/60 flex items-center justify-center text-slate-200 active:scale-95 transition-transform shadow-md"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <button
          onClick={toggleGrid}
          title="Raster umschalten"
          className={`w-9 h-9 rounded-xl backdrop-blur-md border flex items-center justify-center transition-all active:scale-95 shadow-md ${
            showGrid
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
              : 'bg-slate-900/80 border-slate-700/60 text-slate-400'
          }`}
        >
          <Grid className="w-4 h-4" />
        </button>

        <button
          onClick={() => setWireframe((prev) => !prev)}
          title="Drahtgitter umschalten"
          className={`w-9 h-9 rounded-xl backdrop-blur-md border flex items-center justify-center transition-all active:scale-95 shadow-md ${
            wireframe
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
              : 'bg-slate-900/80 border-slate-700/60 text-slate-400'
          }`}
        >
          <Box className="w-4 h-4" />
        </button>

        <button
          onClick={() => setShowEdges((prev) => !prev)}
          title="Kanten anzeigen"
          className={`w-9 h-9 rounded-xl backdrop-blur-md border flex items-center justify-center transition-all active:scale-95 shadow-md ${
            showEdges
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
              : 'bg-slate-900/80 border-slate-700/60 text-slate-400'
          }`}
        >
          <Layers className="w-4 h-4" />
        </button>
      </div>

      {/* View Presets Bar (Bottom Left) */}
      <div className="absolute bottom-3 left-3 flex items-center gap-1 bg-slate-900/80 backdrop-blur-md p-1 rounded-xl border border-slate-800 shadow-lg z-10 text-[11px] font-mono">
        <button
          onClick={() => setPresetView('iso')}
          className="px-2 py-1 rounded-lg hover:bg-slate-800 text-slate-300 active:bg-amber-500/20 active:text-amber-300 transition-colors"
        >
          ISO
        </button>
        <button
          onClick={() => setPresetView('top')}
          className="px-2 py-1 rounded-lg hover:bg-slate-800 text-slate-300 active:bg-amber-500/20 active:text-amber-300 transition-colors"
        >
          OBEN
        </button>
        <button
          onClick={() => setPresetView('front')}
          className="px-2 py-1 rounded-lg hover:bg-slate-800 text-slate-300 active:bg-amber-500/20 active:text-amber-300 transition-colors"
        >
          VORN
        </button>
        <button
          onClick={() => setPresetView('right')}
          className="px-2 py-1 rounded-lg hover:bg-slate-800 text-slate-300 active:bg-amber-500/20 active:text-amber-300 transition-colors"
        >
          SEITE
        </button>
      </div>
    </div>
  );
};
