import React, { useEffect, useRef, useState, useCallback, useImperativeHandle } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { Grid, Maximize2, Box, Layers, Film, SplitSquareVertical, SplitSquareHorizontal } from 'lucide-react';
import { parseOffMesh } from '../services/offParser';
import { useI18n } from '../i18n/useI18n';
import { useTheme } from '../hooks/useTheme';

export interface Viewport3DHandle {
  capturePngBlob: () => Promise<Blob | null>;
}

interface Viewport3DProps {
  stlBuffer?: ArrayBuffer | null;
  offText?: string | null;
  highlightStl?: ArrayBuffer | null;
  backgroundStl?: ArrayBuffer | null;
  isRendering?: boolean;
  isAnimating?: boolean;
  isAnimationOpen?: boolean;
  hasAnimationHint?: boolean;
  onToggleAnimation?: () => void;
  splitOrientation?: 'stacked' | 'side-by-side';
  onToggleSplitOrientation?: () => void;
  modelKey?: string;
  renderMode?: 'preview' | 'render';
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

export const Viewport3D = React.forwardRef<Viewport3DHandle, Viewport3DProps>(
  (
    {
      stlBuffer = null,
      offText = null,
      highlightStl = null,
      backgroundStl = null,
      isRendering,
      isAnimating = false,
      isAnimationOpen = false,
      hasAnimationHint = false,
      onToggleAnimation,
      splitOrientation = 'stacked',
      onToggleSplitOrientation,
      modelKey = ''
    },
    ref
  ) => {
  const { t } = useI18n();
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const mainMeshesRef = useRef<THREE.Mesh[]>([]);
  const edgeSegmentsRef = useRef<THREE.LineSegments[]>([]);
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

  const disposeEdges = useCallback(() => {
    for (const seg of edgeSegmentsRef.current) {
      seg.parent?.remove(seg);
      seg.geometry.dispose();
      (seg.material as THREE.Material).dispose();
    }
    edgeSegmentsRef.current = [];
  }, []);

  const disposeModelGroup = useCallback(
    (scene: THREE.Scene) => {
      disposeEdges();
      if (modelGroupRef.current) {
        scene.remove(modelGroupRef.current);
        modelGroupRef.current.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
            obj.geometry?.dispose();
            const mat = obj.material;
            if (Array.isArray(mat)) {
              mat.forEach((m) => m.dispose());
            } else if (mat) {
              mat.dispose();
            }
          }
        });
        modelGroupRef.current = null;
      }
      mainMeshesRef.current = [];
    },
    [disposeEdges]
  );

  // Fit camera helper supporting multi-mesh Groups (opaque + transparent + overlays)
  const fitCameraToObject = useCallback((object: THREE.Object3D) => {
    if (!cameraRef.current || !controlsRef.current) return;
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return;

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

  // Attach/remove edge highlights across all main meshes without rebuilding geometry
  const syncEdgesOnMeshes = useCallback(
    (meshes: THREE.Mesh[], showEdgesVal: boolean, wireframeVal: boolean) => {
      disposeEdges();

      if (showEdgesVal && !wireframeVal) {
        for (const mesh of meshes) {
          const edgeGeometry = new THREE.EdgesGeometry(mesh.geometry, 28);
          const edgeMaterial = new THREE.LineBasicMaterial({
            color: themeRef.current.viewport.edgesColor,
            linewidth: 1
          });
          const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
          mesh.add(edges);
          edgeSegmentsRef.current.push(edges);
        }
      }
    },
    [disposeEdges]
  );

  // Initialize Scene
  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const width = container.clientWidth || 300;
    const height = container.clientHeight || 300;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(themeRef.current.viewport.sceneBg);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 2000);
    camera.position.set(60, -70, 50);
    camera.up.set(0, 0, 1); // Z is UP in OpenSCAD!
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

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

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.72);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xfff5ea, 1.35);
    dirLight1.position.set(80, 60, 100);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0x88aaff, 0.6);
    dirLight2.position.set(-80, -60, -50);
    scene.add(dirLight2);

    // Grid (XY plane)
    const grid = new THREE.GridHelper(
      200,
      40,
      themeRef.current.viewport.gridCenter,
      themeRef.current.viewport.gridLines
    );
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.01;
    grid.visible = showGridRef.current;
    scene.add(grid);
    gridRef.current = grid;

    // Axes helper
    const axes = new THREE.AxesHelper(30);
    (axes.material as THREE.Material).depthTest = false;
    axes.renderOrder = 1;
    axes.visible = showGridRef.current;
    scene.add(axes);
    axesRef.current = axes;

    let animId: number;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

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
      disposeModelGroup(scene);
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
  }, [persistCameraState, disposeModelGroup]);

  // Sync grid & axes visibility with persisted showGrid toggle
  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid;
    if (axesRef.current) axesRef.current.visible = showGrid;
  }, [showGrid]);

  // Live-update viewport background, grid, default STL material & edges on theme change without remounting WebGL
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    scene.background = new THREE.Color(theme.viewport.sceneBg);

    if (gridRef.current) {
      const oldGrid = gridRef.current;
      scene.remove(oldGrid);
      oldGrid.geometry.dispose();
      const oldMat = oldGrid.material;
      if (Array.isArray(oldMat)) {
        oldMat.forEach((m) => m.dispose());
      } else {
        oldMat.dispose();
      }

      const nextGrid = new THREE.GridHelper(
        200,
        40,
        theme.viewport.gridCenter,
        theme.viewport.gridLines
      );
      nextGrid.rotation.x = Math.PI / 2;
      nextGrid.position.z = -0.01;
      nextGrid.visible = showGridRef.current;
      scene.add(nextGrid);
      gridRef.current = nextGrid;
    }

    for (const mesh of mainMeshesRef.current) {
      const mat = mesh.material;
      if (mat instanceof THREE.MeshStandardMaterial && !mat.vertexColors) {
        mat.color.setHex(theme.viewport.stlDefault);
        mat.metalness = theme.viewport.stlMetalness;
        mat.roughness = theme.viewport.stlRoughness;
        mat.needsUpdate = true;
      }
    }

    for (const seg of edgeSegmentsRef.current) {
      if (seg.material instanceof THREE.LineBasicMaterial) {
        seg.material.color.setHex(theme.viewport.edgesColor);
      }
    }
  }, [theme]);

  // Update Scene Geometry (colored OFF or fallback STL, plus # highlight and % background overlays)
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const hasMainOff = Boolean(offText);
    const hasMainStl = Boolean(stlBuffer && stlBuffer.byteLength > 0);
    const hasBg = Boolean(backgroundStl && backgroundStl.byteLength > 0);
    const hasHl = Boolean(highlightStl && highlightStl.byteLength > 0);
    if (!hasMainOff && !hasMainStl && !hasBg && !hasHl) return;

    disposeModelGroup(scene);

    try {
      const group = new THREE.Group();
      const mainMeshes: THREE.Mesh[] = [];
      const stlLoader = hasMainStl || hasBg || hasHl ? new STLLoader() : null;

      // 1. Main model (prefer colored OFF when available)
      if (hasMainOff && offText) {
        const parsed = parseOffMesh(offText);

        if (parsed.opaque.positions.length > 0) {
          const geom = new THREE.BufferGeometry();
          geom.setAttribute('position', new THREE.BufferAttribute(parsed.opaque.positions, 3));
          geom.setAttribute('color', new THREE.BufferAttribute(parsed.opaque.colors, 3));
          geom.computeVertexNormals();

          const mat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.35,
            metalness: 0.12,
            wireframe: wireframeRef.current,
            side: THREE.DoubleSide
          });

          const mesh = new THREE.Mesh(geom, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
          mainMeshes.push(mesh);
        }

        for (const bucket of parsed.transparentBuckets) {
          if (bucket.positions.length === 0) continue;
          const geom = new THREE.BufferGeometry();
          geom.setAttribute('position', new THREE.BufferAttribute(bucket.positions, 3));
          geom.setAttribute('color', new THREE.BufferAttribute(bucket.colors, 3));
          geom.computeVertexNormals();

          const mat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.35,
            metalness: 0.1,
            transparent: true,
            opacity: bucket.opacity,
            depthWrite: false,
            wireframe: wireframeRef.current,
            side: THREE.DoubleSide
          });

          const mesh = new THREE.Mesh(geom, mat);
          group.add(mesh);
          mainMeshes.push(mesh);
        }
      } else if (hasMainStl && stlBuffer && stlLoader) {
        const geometry = stlLoader.parse(stlBuffer);
        geometry.computeVertexNormals();
        const material = new THREE.MeshStandardMaterial({
          color: themeRef.current.viewport.stlDefault,
          roughness: themeRef.current.viewport.stlRoughness,
          metalness: themeRef.current.viewport.stlMetalness,
          wireframe: wireframeRef.current,
          side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        mainMeshes.push(mesh);
      }

      // 2. % Background / Ghost modifier overlay (translucent gray)
      if (hasBg && backgroundStl && stlLoader) {
        const bgGeom = stlLoader.parse(backgroundStl);
        bgGeom.computeVertexNormals();
        const bgMat = new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          roughness: 0.6,
          metalness: 0.05,
          transparent: true,
          opacity: 0.26,
          depthWrite: false,
          side: THREE.DoubleSide
        });
        const bgMesh = new THREE.Mesh(bgGeom, bgMat);
        bgMesh.renderOrder = 1;
        group.add(bgMesh);
      }

      // 3. # Debug Highlight modifier overlay (translucent pink/red)
      if (hasHl && highlightStl && stlLoader) {
        const hlGeom = stlLoader.parse(highlightStl);
        hlGeom.computeVertexNormals();
        const hlMat = new THREE.MeshStandardMaterial({
          color: 0xff3366,
          emissive: 0x550018,
          roughness: 0.35,
          metalness: 0.05,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
          side: THREE.DoubleSide
        });
        const hlMesh = new THREE.Mesh(hlGeom, hlMat);
        hlMesh.renderOrder = 2;
        group.add(hlMesh);
      }

      scene.add(group);
      modelGroupRef.current = group;
      mainMeshesRef.current = mainMeshes;

      syncEdgesOnMeshes(mainMeshes, showEdgesRef.current, wireframeRef.current);

      // Auto-fit camera only once per loaded model; keep user view on F5/F6 re-renders
      const resolvedKey = modelKey || '';
      if (hasFittedModelKeyRef.current !== resolvedKey) {
        fitCameraToObject(group);
        hasFittedModelKeyRef.current = resolvedKey;
        persistCameraState();
      }
    } catch (err) {
      console.error('Error loading 3D geometry into Three.js:', err);
    }
  }, [
    offText,
    stlBuffer,
    highlightStl,
    backgroundStl,
    modelKey,
    disposeModelGroup,
    fitCameraToObject,
    syncEdgesOnMeshes,
    persistCameraState
  ]);

  // Apply wireframe & edge display toggles in-place without resetting camera
  useEffect(() => {
    const meshes = mainMeshesRef.current;
    if (meshes.length === 0) return;
    for (const mesh of meshes) {
      (mesh.material as THREE.MeshStandardMaterial).wireframe = wireframe;
    }
    syncEdgesOnMeshes(meshes, showEdges, wireframe);
  }, [wireframe, showEdges, syncEdgesOnMeshes]);

  // Preset Views
  const setPresetView = (view: 'iso' | 'top' | 'front' | 'right') => {
    if (!cameraRef.current || !controlsRef.current || !modelGroupRef.current) return;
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
    if (modelGroupRef.current) {
      fitCameraToObject(modelGroupRef.current);
      persistCameraState();
    }
  };

  const toggleGrid = () => {
    setShowGrid((prev) => !prev);
  };

  useImperativeHandle(
    ref,
    () => ({
      capturePngBlob: () =>
        new Promise<Blob | null>((resolve) => {
          const renderer = rendererRef.current;
          const scene = sceneRef.current;
          const camera = cameraRef.current;
          if (!renderer || !scene || !camera) {
            resolve(null);
            return;
          }
          controlsRef.current?.update();
          renderer.render(scene, camera);
          renderer.domElement.toBlob((blob) => resolve(blob), 'image/png');
        })
    }),
    []
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* 3D WebGL Canvas */}
      <div ref={containerRef} className="w-full h-full touch-none" />

      {/* Rendering Spinner Overlay */}
      {isRendering && !isAnimating && (
        <div className="absolute top-3 left-3 flex items-center gap-2 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-full border border-amber-500/30 text-amber-400 text-xs shadow-lg animate-pulse z-10">
          <div className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
          <span>{t('viewport.rendering')}</span>
        </div>
      )}

      {/* Floating Controls Overlay (Thumb-friendly on right & bottom) */}
      <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-10">
        <button
          onClick={handleResetCamera}
          title={t('viewport.centerTitle')}
          className="w-9 h-9 rounded-xl bg-slate-900/80 backdrop-blur-md border border-slate-700/60 flex items-center justify-center text-slate-200 active:scale-95 transition-transform shadow-md"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <button
          onClick={toggleGrid}
          title={t('viewport.gridTitle')}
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
          title={t('viewport.wireframeTitle')}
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
          title={t('viewport.edgesTitle')}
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
          {t('viewport.presetIso')}
        </button>
        <button
          onClick={() => setPresetView('top')}
          className="px-2 py-1 rounded-lg hover:bg-slate-800 text-slate-300 active:bg-amber-500/20 active:text-amber-300 transition-colors"
        >
          {t('viewport.presetTop')}
        </button>
        <button
          onClick={() => setPresetView('front')}
          className="px-2 py-1 rounded-lg hover:bg-slate-800 text-slate-300 active:bg-amber-500/20 active:text-amber-300 transition-colors"
        >
          {t('viewport.presetFront')}
        </button>
        <button
          onClick={() => setPresetView('right')}
          className="px-2 py-1 rounded-lg hover:bg-slate-800 text-slate-300 active:bg-amber-500/20 active:text-amber-300 transition-colors"
        >
          {t('viewport.presetRight')}
        </button>
      </div>

      {/* Bottom Right: Split-Orientation & Animation ($t) Toggles */}
      {(onToggleSplitOrientation || onToggleAnimation) && (
        <div className="absolute bottom-3 right-3 flex items-center gap-1.5 z-10">
          {onToggleSplitOrientation && (
            <button
              type="button"
              onClick={onToggleSplitOrientation}
              title={
                splitOrientation === 'side-by-side'
                  ? t('viewport.splitToStackedTitle')
                  : t('viewport.splitToSideBySideTitle')
              }
              aria-label={
                splitOrientation === 'side-by-side'
                  ? t('viewport.splitToStackedAria')
                  : t('viewport.splitToSideBySideAria')
              }
              className="w-8 h-8 rounded-xl backdrop-blur-md border bg-slate-900/80 hover:bg-slate-800/90 border-slate-800 text-slate-300 hover:text-amber-300 flex items-center justify-center shadow-lg transition-all active:scale-95"
            >
              {splitOrientation === 'side-by-side' ? (
                <SplitSquareVertical className="w-3.5 h-3.5" />
              ) : (
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          {onToggleAnimation && (
            <button
              type="button"
              onClick={onToggleAnimation}
              aria-pressed={Boolean(isAnimationOpen)}
              title={t('viewport.animationToggleTitle')}
              className={`h-8 px-2.5 rounded-xl backdrop-blur-md border flex items-center gap-1.5 text-[11px] font-mono shadow-lg transition-all active:scale-95 ${
                isAnimationOpen
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-slate-900/80 hover:bg-slate-800/90 border-slate-800 text-slate-300'
              }`}
            >
              <Film className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">$t</span>
              {hasAnimationHint && !isAnimationOpen && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
  }
);

Viewport3D.displayName = 'Viewport3D';
