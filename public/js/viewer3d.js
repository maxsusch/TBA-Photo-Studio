import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  state,
  FACE_MORPH_GROUPS,
  BREAST_DETAIL_SLIDERS,
  showToast,
  setLastRevivedModel
} from './state.js';
import { kelvinToHex, sphericalLightPosition } from './lighting-utils.js';

// Глобальные ссылки на материалы и объекты Three.js
const mannequinMaterials = {
  hair: null,
  iris: null
};

let scene, camera, renderer, controls, gridHelper;
let hemiLight, keyLight, fillLight, rimLight, floorMat, floorMesh;
let lightGizmosGroup = null;
const lightGizmos = {};
let mannequinGroup, pelvisGroup, torsoLowerGroup, torsoUpperGroup, headGroup;
let hairMesh, leftEyeMesh, rightEyeMesh;
let leftArmGroup, rightArmGroup, leftLegGroup, rightLegGroup;
let leftFootGroup, rightFootGroup;
let laserGuidesGroup, chestRing, waistRing, hipsRing, anklesRing;
let customGlbModel = null;
let customGlbBaseScale = 1;
let customGlbRestFootMinY = 0;
let glbMorphMeshes = [];
let glbBones = {};
let glbBoneRest = {};
let glbIrisMaterials = [];
let glbMannequinShaderUniforms = [];
let lastGlbMorphMeta = { weightScore: 0, breastDelta: 0 };

// Референсные обхваты для каждого пола (нейтральная база 1.0x)
const GLB_GENDER_REFS = {
  female: { height: 174, chest: 90, waist: 68, hips: 96, shoeSize: 39 },
  male: { height: 180, chest: 100, waist: 84, hips: 98, shoeSize: 42 }
};

// Позы скелета base_body.glb (дельты в градусах вокруг осей модели: +X влево, +Y вверх, +Z вперёд)
// Исходная поза base_body.glb — A-Pose (руки ~42° от вертикали, локти слегка согнуты вперёд)
const GLB_POSES = {
  catalog: {
    modelYaw: 0,
    bones: {
      spine_02: [-2, 0, 0],
      head: [2, 0, 0],
      upperarm_l: [0, 0, -28],
      upperarm_r: [0, 0, 28],
      lowerarm_l: [36, 0, 14],
      lowerarm_r: [36, 0, -14],
      hand_l: [14, 0, -4],
      hand_r: [14, 0, 4],
      thigh_l: [0, 0, -3],
      thigh_r: [0, 0, 3],
      calf_l: [0, 0, 2],
      calf_r: [0, 0, -2],
      foot_l: [0, 0, 1],
      foot_r: [0, 0, -1]
    }
  },
  three_quarter: {
    modelYaw: 32,
    bones: {
      pelvis: [0, -5, 2],
      spine_01: [0, 3, -1],
      spine_02: [0, 5, -1],
      spine_03: [0, 4, 0],
      neck_01: [0, -7, 0],
      head: [0, -12, 0],
      upperarm_l: [4, 0, -26],
      upperarm_r: [-6, 0, 24],
      lowerarm_l: [30, 0, 16],
      lowerarm_r: [20, 0, -16],
      hand_l: [10, 0, -4],
      hand_r: [8, 0, 4],
      thigh_l: [-4, 0, -3],
      thigh_r: [2, 0, 3],
      calf_l: [6, 0, 2],
      calf_r: [2, 0, -2],
      foot_l: [-2, 0, 1],
      foot_r: [-4, 0, -1]
    }
  },
  apose: {
    modelYaw: 0,
    bones: {
      upperarm_l: [0, 0, -8],
      upperarm_r: [0, 0, 8],
      lowerarm_l: [36, 0, 24],
      lowerarm_r: [36, 0, -24],
      hand_l: [8, 0, 0],
      hand_r: [8, 0, 0],
      thigh_l: [0, 0, -2],
      thigh_r: [0, 0, 2],
      foot_l: [0, 0, 2],
      foot_r: [0, 0, -2]
    }
  },
  step: {
    modelYaw: 8,
    bones: {
      pelvis: [0, 6, -2],
      spine_01: [0, -3, 1],
      spine_02: [0, -4, 1],
      spine_03: [0, -3, 0],
      head: [0, 4, 0],
      upperarm_l: [16, 0, -26],
      upperarm_r: [-16, 0, 26],
      lowerarm_l: [28, 0, 16],
      lowerarm_r: [16, 0, -16],
      hand_l: [8, 0, -4],
      hand_r: [6, 0, 4],
      thigh_l: [-20, 0, -3],
      thigh_r: [16, 0, 3],
      calf_l: [12, 0, 2],
      calf_r: [22, 0, -2],
      foot_l: [-6, 0, 1],
      foot_r: [14, 0, -1]
    }
  }
};

const _poseEuler = new THREE.Euler();
const _poseDeltaWorld = new THREE.Quaternion();
const _poseParentInv = new THREE.Quaternion();
const _poseLocalDelta = new THREE.Quaternion();
const _footWorldPos = new THREE.Vector3();

function getCurrentGender() {
  const genderSelect = document.getElementById('ai-gender');
  return genderSelect ? genderSelect.value : (state.gender || 'female');
}

// Инициализация 3D-сцены и студийного света (Light Lock 5500K)
export function init3D() {
  const container = document.getElementById('viewport3d');
  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x11131a);
  scene.fog = new THREE.FogExp2(0x11131a, 0.08);

  camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
  camera.position.set(0, 1.0, 3.2);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.appendChild(renderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(0, 0.9, 0);
  controls.minDistance = 0.5;
  controls.maxDistance = 6.5;
  controls.maxPolarAngle = Math.PI / 2 + 0.05;

  // 3-точечный студийный свет (управляется через /lighting.html и config/lighting.json)
  hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 0.65);
  scene.add(hemiLight);

  keyLight = new THREE.DirectionalLight(0xfffcf5, 1.15);
  keyLight.position.set(2.2, 3.2, 2.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 2048;
  keyLight.shadow.mapSize.height = 2048;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.radius = 4;
  scene.add(keyLight);

  fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.55);
  fillLight.position.set(-2.5, 2.0, 2.0);
  scene.add(fillLight);

  rimLight = new THREE.DirectionalLight(0xffffff, 0.7);
  rimLight.position.set(0, 2.6, -2.5);
  scene.add(rimLight);

  // Визуальные софтбокс-гизмо (по умолчанию скрыты; включаются на странице /lighting.html)
  lightGizmosGroup = new THREE.Group();
  lightGizmosGroup.visible = false;
  const createLightGizmo = (labelColor, w, h) => {
    const group = new THREE.Group();
    const housingMat = new THREE.MeshBasicMaterial({ color: 0x1f2937 });
    const faceMat = new THREE.MeshBasicMaterial({ color: labelColor, side: THREE.DoubleSide });
    const housing = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), housingMat);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.88, h * 0.88), faceMat);
    face.position.z = 0.075;
    group.add(housing, face);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 1)
    ]);
    const lineMat = new THREE.LineBasicMaterial({ color: labelColor, transparent: true, opacity: 0.45 });
    const ray = new THREE.Line(lineGeo, lineMat);
    lightGizmosGroup.add(group, ray);
    return { group, faceMat, ray, lineMat };
  };
  lightGizmos.key = createLightGizmo(0xfff4d6, 0.75, 0.95);
  lightGizmos.fill = createLightGizmo(0xbae6fd, 0.65, 0.75);
  lightGizmos.rim = createLightGizmo(0xe9d5ff, 0.55, 0.28);
  scene.add(lightGizmosGroup);

  // Пол студийной циклорамы
  const floorGeo = new THREE.CircleGeometry(5, 64);
  floorGeo.rotateX(-Math.PI / 2);
  floorMat = new THREE.MeshStandardMaterial({
    color: 0x161923,
    roughness: 0.75,
    metalness: 0.05
  });
  floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  // Сетка координат студии
  gridHelper = new THREE.GridHelper(6, 24, 0x383e52, 0x1f222e);
  gridHelper.position.y = 0.002;
  scene.add(gridHelper);

  buildMannequin();
  buildLaserGuides();
  updateMannequinMorphs();

  window.addEventListener('resize', onWindowResize);
}

export function setGridVisible(visible) {
  if (gridHelper) gridHelper.visible = visible;
}

export function setLightGizmosVisible(visible) {
  if (lightGizmosGroup) lightGizmosGroup.visible = Boolean(visible);
}

/**
 * Применение конфигурации схемы света (Light Lock) к 3D-сцене в реальном времени
 */
export function applyLightingConfig(cfg) {
  if (!scene || !cfg) return;

  // Цветовой оттенок глобального баланса белого (Кельвин)
  const kelvinTint = new THREE.Color(kelvinToHex(cfg.kelvin || 5500));
  const mixKelvin = (hex) => new THREE.Color(hex || '#ffffff').multiply(new THREE.Color('#ffffff').lerp(kelvinTint, 0.45));

  if (cfg.backgroundColor) {
    scene.background = new THREE.Color(cfg.backgroundColor);
    scene.fog = new THREE.FogExp2(cfg.backgroundColor, 0.06);
  }
  if (renderer && Number.isFinite(cfg.exposure)) {
    renderer.toneMappingExposure = cfg.exposure;
  }
  if (floorMat) {
    if (cfg.floorColor) floorMat.color.set(cfg.floorColor);
    if (Number.isFinite(cfg.floorRoughness)) floorMat.roughness = cfg.floorRoughness;
    floorMat.needsUpdate = true;
  }
  if (hemiLight && cfg.hemi) {
    hemiLight.intensity = cfg.hemi.intensity ?? 0.65;
    hemiLight.color.set(cfg.hemi.skyColor || '#f8fafc');
    hemiLight.groundColor.set(cfg.hemi.groundColor || '#1e293b');
  }

  const targetVec = new THREE.Vector3(0, 1.0, 0);
  const updateLamp = (light, gizmo, src) => {
    if (!light || !src) return;
    const on = Boolean(src.enabled) && (src.intensity ?? 0) > 0.001;
    light.visible = on;
    light.intensity = on ? src.intensity : 0;
    const finalColor = mixKelvin(src.color);
    light.color.copy(finalColor);
    const pos = sphericalLightPosition(src.azimuth, src.elevation, src.distance, 1.0);
    light.position.set(pos.x, pos.y, pos.z);
    if (light.castShadow && src.softness !== undefined) {
      light.shadow.radius = 1 + src.softness * 7;
    }

    if (gizmo) {
      gizmo.group.visible = on;
      gizmo.ray.visible = on;
      if (on) {
        gizmo.group.position.set(pos.x, pos.y, pos.z);
        gizmo.group.lookAt(targetVec);
        gizmo.faceMat.color.copy(finalColor);
        gizmo.lineMat.color.copy(finalColor);
        const arr = gizmo.ray.geometry.attributes.position.array;
        arr[0] = pos.x; arr[1] = pos.y; arr[2] = pos.z;
        arr[3] = 0; arr[4] = 1.0; arr[5] = 0;
        gizmo.ray.geometry.attributes.position.needsUpdate = true;
      }
    }
  };

  updateLamp(keyLight, lightGizmos.key, cfg.key);
  updateLamp(fillLight, lightGizmos.fill, cfg.fill);
  updateLamp(rimLight, lightGizmos.rim, cfg.rim);
}

export async function loadStudioLighting() {
  try {
    const res = await fetch('/api/lighting');
    if (!res.ok) return null;
    const data = await res.json();
    if (data.ok && data.active) {
      applyLightingConfig(data.active);
      const badgeText = document.getElementById('headerLightLockText');
      if (badgeText) badgeText.textContent = `LIGHT LOCK ${data.active.kelvin}K`;
      return data;
    }
  } catch {}
  return null;
}

// --- ФУНКЦИИ УПРАВЛЕНИЯ ЦВЕТОМ ВОЛОС И ГЛАЗ ---

export function selectHairColor(colorHex, colorName, targetBtn = null) {
  state.hairColor = colorHex;
  state.hairName = colorName || 'Кастомный';

  if (mannequinMaterials.hair) {
    mannequinMaterials.hair.color.set(colorHex);
    mannequinMaterials.hair.needsUpdate = true;
  }

  const nameElem = document.getElementById('hairColorName');
  if (nameElem) nameElem.textContent = state.hairName;

  const readoutElem = document.getElementById('readout-hair');
  if (readoutElem) readoutElem.textContent = colorHex.toUpperCase();

  document.querySelectorAll('#hairPalette .hair-btn').forEach(btn => {
    btn.classList.remove('ring-2', 'ring-white', 'active');
    btn.classList.add('ring-1', 'ring-slate-600');
    const icon = btn.querySelector('.check-icon');
    if (icon) icon.classList.add('hidden');
  });

  const matchedBtn = targetBtn || document.querySelector(`#hairPalette .hair-btn[data-hair-color="${colorHex}"]`);
  if (matchedBtn) {
    matchedBtn.classList.remove('ring-1', 'ring-slate-600');
    matchedBtn.classList.add('ring-2', 'ring-white', 'active');
    const icon = matchedBtn.querySelector('.check-icon');
    if (icon) icon.classList.remove('hidden');
  }

  const picker = document.getElementById('customHairPicker');
  if (picker) picker.value = colorHex;
}

export function onCustomHairColorChange(colorHex) {
  selectHairColor(colorHex, 'Свой (' + colorHex.toUpperCase() + ')', null);
}

export function selectEyeColor(colorHex, colorName, targetBtn = null) {
  state.eyeColor = colorHex;
  state.eyeName = colorName || 'Кастомный';

  if (mannequinMaterials.iris) {
    mannequinMaterials.iris.color.set(colorHex);
    mannequinMaterials.iris.needsUpdate = true;
  }

  const nameElem = document.getElementById('eyeColorName');
  if (nameElem) nameElem.textContent = state.eyeName;

  const readoutElem = document.getElementById('readout-eyes');
  if (readoutElem) readoutElem.textContent = colorHex.toUpperCase();

  document.querySelectorAll('#eyePalette .eye-btn').forEach(btn => {
    btn.classList.remove('ring-2', 'ring-white', 'active');
    btn.classList.add('ring-1', 'ring-slate-600');
    const icon = btn.querySelector('.check-icon');
    if (icon) icon.classList.add('hidden');
  });

  const matchedBtn = targetBtn || document.querySelector(`#eyePalette .eye-btn[data-eye-color="${colorHex}"]`);
  if (matchedBtn) {
    matchedBtn.classList.remove('ring-1', 'ring-slate-600');
    matchedBtn.classList.add('ring-2', 'ring-white', 'active');
    const icon = matchedBtn.querySelector('.check-icon');
    if (icon) icon.classList.remove('hidden');
  }

  const picker = document.getElementById('customEyePicker');
  if (picker) picker.value = colorHex;
}

export function onCustomEyeColorChange(colorHex) {
  selectEyeColor(colorHex, 'Свой (' + colorHex.toUpperCase() + ')', null);
}

// Build Articulated Procedural Mannequin
function buildMannequin() {
  mannequinGroup = new THREE.Group();

  const mannequinMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.35,
    metalness: 0.05
  });
  const jointMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.4,
    metalness: 0.2
  });

  // 1. Pelvis / Hips
  pelvisGroup = new THREE.Group();
  const pelvisGeo = new THREE.CylinderGeometry(0.16, 0.14, 0.16, 24);
  const pelvisMesh = new THREE.Mesh(pelvisGeo, mannequinMat);
  pelvisMesh.castShadow = true;
  pelvisGroup.add(pelvisMesh);

  // 2. Torso Lower / Waist
  torsoLowerGroup = new THREE.Group();
  torsoLowerGroup.position.y = 0.14;
  const waistGeo = new THREE.CylinderGeometry(0.14, 0.15, 0.18, 24);
  const waistMesh = new THREE.Mesh(waistGeo, mannequinMat);
  waistMesh.castShadow = true;
  torsoLowerGroup.add(waistMesh);
  pelvisGroup.add(torsoLowerGroup);

  // 3. Torso Upper / Chest
  torsoUpperGroup = new THREE.Group();
  torsoUpperGroup.position.y = 0.22;
  const chestGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.26, 24);
  const chestMesh = new THREE.Mesh(chestGeo, mannequinMat);
  chestMesh.castShadow = true;
  torsoUpperGroup.add(chestMesh);
  torsoLowerGroup.add(torsoUpperGroup);

  // Neck & Head
  headGroup = new THREE.Group();
  headGroup.position.y = 0.20;

  const neckGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.10, 16);
  const neckMesh = new THREE.Mesh(neckGeo, mannequinMat);
  neckMesh.position.y = 0.05;
  neckMesh.castShadow = true;
  headGroup.add(neckMesh);

  const headGeo = new THREE.SphereGeometry(0.11, 24, 24);
  headGeo.scale(0.88, 1.15, 0.95);
  const headMesh = new THREE.Mesh(headGeo, mannequinMat);
  headMesh.position.y = 0.21;
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  const hairGeo = new THREE.SphereGeometry(0.118, 24, 24);
  hairGeo.scale(0.92, 1.1, 1.02);
  mannequinMaterials.hair = new THREE.MeshStandardMaterial({
    color: new THREE.Color(state.hairColor),
    roughness: 0.5,
    metalness: 0.1
  });
  hairMesh = new THREE.Mesh(hairGeo, mannequinMaterials.hair);
  hairMesh.position.set(0, 0.225, -0.005);
  hairMesh.castShadow = true;
  headGroup.add(hairMesh);

  const eyeGeo = new THREE.SphereGeometry(0.016, 16, 16);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1 });
  mannequinMaterials.iris = new THREE.MeshStandardMaterial({ color: new THREE.Color(state.eyeColor), roughness: 0.2 });

  leftEyeMesh = new THREE.Group();
  const lWhite = new THREE.Mesh(eyeGeo, eyeMat);
  const lIris = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 16), mannequinMaterials.iris);
  lIris.rotation.x = Math.PI / 2;
  lIris.position.z = 0.014;
  leftEyeMesh.add(lWhite, lIris);
  leftEyeMesh.position.set(-0.038, 0.21, 0.088);

  rightEyeMesh = new THREE.Group();
  const rWhite = new THREE.Mesh(eyeGeo, eyeMat);
  const rIris = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 16), mannequinMaterials.iris);
  rIris.rotation.x = Math.PI / 2;
  rIris.position.z = 0.014;
  rightEyeMesh.add(rWhite, rIris);
  rightEyeMesh.position.set(0.038, 0.21, 0.088);

  headGroup.add(leftEyeMesh, rightEyeMesh);
  torsoUpperGroup.add(headGroup);

  const createArm = (isLeft) => {
    const side = isLeft ? -1 : 1;
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.21, 0.08, 0);

    const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 16), jointMat);
    armGroup.add(shoulderJoint);

    const upperArmGeo = new THREE.CylinderGeometry(0.045, 0.038, 0.26, 16);
    const upperArm = new THREE.Mesh(upperArmGeo, mannequinMat);
    upperArm.position.set(side * 0.02, -0.13, 0);
    upperArm.castShadow = true;
    armGroup.add(upperArm);

    const forearmGroup = new THREE.Group();
    forearmGroup.position.set(side * 0.03, -0.26, 0);
    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.038, 16, 16), jointMat);
    forearmGroup.add(elbowJoint);

    const lowerArmGeo = new THREE.CylinderGeometry(0.038, 0.03, 0.25, 16);
    const lowerArm = new THREE.Mesh(lowerArmGeo, mannequinMat);
    lowerArm.position.set(0, -0.13, 0);
    lowerArm.castShadow = true;
    forearmGroup.add(lowerArm);

    const handGeo = new THREE.BoxGeometry(0.03, 0.08, 0.05);
    const hand = new THREE.Mesh(handGeo, mannequinMat);
    hand.position.set(0, -0.28, 0);
    hand.castShadow = true;
    forearmGroup.add(hand);

    armGroup.add(forearmGroup);
    return armGroup;
  };

  leftArmGroup = createArm(true);
  rightArmGroup = createArm(false);
  torsoUpperGroup.add(leftArmGroup, rightArmGroup);

  const createLeg = (isLeft) => {
    const side = isLeft ? -1 : 1;
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.09, -0.08, 0);

    const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 16), jointMat);
    legGroup.add(hipJoint);

    const thighGeo = new THREE.CylinderGeometry(0.065, 0.048, 0.40, 16);
    const thigh = new THREE.Mesh(thighGeo, mannequinMat);
    thigh.position.y = -0.20;
    thigh.castShadow = true;
    legGroup.add(thigh);

    const shinGroup = new THREE.Group();
    shinGroup.position.y = -0.40;

    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 16), jointMat);
    shinGroup.add(kneeJoint);

    const shinGeo = new THREE.CylinderGeometry(0.048, 0.035, 0.42, 16);
    const shin = new THREE.Mesh(shinGeo, mannequinMat);
    shin.position.y = -0.21;
    shin.castShadow = true;
    shinGroup.add(shin);

    const footGroup = new THREE.Group();
    footGroup.position.set(0, -0.43, 0.04);

    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.1 });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });

    const shoeUpperGeo = new THREE.BoxGeometry(0.085, 0.07, 0.22);
    const shoeUpper = new THREE.Mesh(shoeUpperGeo, shoeMat);
    shoeUpper.position.set(0, 0.02, 0.02);
    shoeUpper.castShadow = true;

    const shoeSoleGeo = new THREE.BoxGeometry(0.09, 0.03, 0.23);
    const shoeSole = new THREE.Mesh(shoeSoleGeo, soleMat);
    shoeSole.position.set(0, -0.025, 0.02);
    shoeSole.castShadow = true;

    footGroup.add(shoeUpper, shoeSole);
    shinGroup.add(footGroup);

    if (isLeft) leftFootGroup = footGroup;
    else rightFootGroup = footGroup;

    legGroup.add(shinGroup);
    return legGroup;
  };

  leftLegGroup = createLeg(true);
  rightLegGroup = createLeg(false);
  pelvisGroup.add(leftLegGroup, rightLegGroup);

  pelvisGroup.position.y = 0.94;
  mannequinGroup.add(pelvisGroup);
  scene.add(mannequinGroup);

  applyPose(state.pose);
}

// Build Fit Calibration Guide Laser Rings
function buildLaserGuides() {
  laserGuidesGroup = new THREE.Group();

  const createRing = (colorHex) => {
    const ringGeo = new THREE.TorusGeometry(0.2, 0.003, 16, 64);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85
    });
    return new THREE.Mesh(ringGeo, ringMat);
  };

  chestRing = createRing(0x06b6d4); // Cyan for Chest
  waistRing = createRing(0x6366f1); // Indigo for Waist
  hipsRing = createRing(0xf43f5e);  // Rose for Hips
  anklesRing = createRing(0x10b981); // Emerald for Ankles

  laserGuidesGroup.add(chestRing, waistRing, hipsRing, anklesRing);
  scene.add(laserGuidesGroup);
}

function applyGlbBoneScale() {
  if (!customGlbModel || !Object.keys(glbBones).length) return;

  for (const name of Object.keys(glbBones)) {
    const bone = glbBones[name];
    const rest = glbBoneRest[name];
    if (bone && rest) {
      bone.scale.copy(rest.scale);
      bone.position.copy(rest.pos);
    }
  }

  const gender = getCurrentGender();
  const ref = GLB_GENDER_REFS[gender] || GLB_GENDER_REFS.female;
  const isFemale = gender === 'female';
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  // Остаточный вклад костей (дополняет реальные морфы weight/breast_cup без двойного усиления)
  const isMinor = Boolean(lastGlbMorphMeta.isMinor);
  const weightContribution = lastGlbMorphMeta.weightScore * 0.13;
  const breastContribution = (!isMinor && isFemale) ? lastGlbMorphMeta.breastDelta * 0.07 : 0;

  const hipsRatio = isMinor ? 1.0 : clamp((state.hips / ref.hips) / Math.max(0.7, 1 + weightContribution), 0.85, 1.24);
  const waistRatio = isMinor ? 1.0 : clamp((state.waist / ref.waist) / Math.max(0.7, 1 + weightContribution), 0.82, 1.26);
  const chestRatio = isMinor ? 1.0 : clamp((state.chest / ref.chest) / Math.max(0.7, 1 + weightContribution + breastContribution), 0.85, 1.22);

  // Дополнительные пропорции скелета из слайдеров
  const shoulderOffset = ((state.shoulderWidth ?? 0) / 100) * 0.028;
  const neckScaleY = clamp(1 + ((state.neckLength ?? 0) / 100) * 0.22, 0.78, 1.22);
  const headScaleFactor = clamp(1 + ((state.headSize ?? 0) / 100) * 0.18, 0.82, 1.18);
  const legScaleFactor = clamp(1 + ((state.legLength ?? 0) / 100) * 0.11, 0.89, 1.11);

  // pelvis / spine_01 / spine_02 / spine_03 / neck_01 имеют localX≈±X (ширина), localY≈+Y (высота), localZ≈+Z (глубина)
  const hipsZ = 1 + (hipsRatio - 1) * 0.75;
  const waistZ = 1 + (waistRatio - 1) * 0.75;
  const chestZ = 1 + (chestRatio - 1) * 0.72;

  if (glbBones.pelvis) glbBones.pelvis.scale.set(hipsRatio, 1, hipsZ);
  if (glbBones.spine_01) glbBones.spine_01.scale.set(waistRatio / hipsRatio, 1, waistZ / hipsZ);
  if (glbBones.spine_03) glbBones.spine_03.scale.set(chestRatio / waistRatio, 1, chestZ / waistZ);
  if (glbBones.neck_01) glbBones.neck_01.scale.set(1 / chestRatio, neckScaleY, 1 / chestZ);
  if (glbBones.head) {
    glbBones.head.scale.set(headScaleFactor, headScaleFactor / neckScaleY, headScaleFactor);
  }

  // У clavicle_l/r localY смотрит вдоль ±X, localZ вдоль +Z, localX вдоль ∓Y — компенсируем по правильным осям
  if (glbBones.clavicle_l) {
    glbBones.clavicle_l.scale.set(1, 1 / chestRatio, 1 / chestZ);
    glbBones.clavicle_l.position.x = glbBoneRest.clavicle_l.pos.x + shoulderOffset;
  }
  if (glbBones.clavicle_r) {
    glbBones.clavicle_r.scale.set(1, 1 / chestRatio, 1 / chestZ);
    glbBones.clavicle_r.position.x = glbBoneRest.clavicle_r.pos.x - shoulderOffset;
  }

  const thighKeep = Math.pow(hipsRatio, 0.35);
  const thighKeepZ = Math.pow(hipsZ, 0.35);
  ['thigh_l', 'thigh_r'].forEach((tName) => {
    if (glbBones[tName]) glbBones[tName].scale.set(thighKeep / hipsRatio, legScaleFactor, thighKeepZ / hipsZ);
  });
  ['calf_l', 'calf_r'].forEach((cName) => {
    if (glbBones[cName]) glbBones[cName].scale.set(1 / thighKeep, 1, 1 / thighKeepZ);
  });

  const shoeScale = clamp(1 + (state.shoeSize - ref.shoeSize) * 0.025, 0.88, 1.18);
  if (glbBones.foot_l) glbBones.foot_l.scale.setScalar(shoeScale);
  if (glbBones.foot_r) glbBones.foot_r.scale.setScalar(shoeScale);
}

// Приземление GLB-модели на пол (Y = 0) по фактическим мировым позициям стоп/носков
function groundCustomGlbModel() {
  if (!customGlbModel) return;
  customGlbModel.updateMatrixWorld(true);

  const candidates = ['ball_l', 'ball_r', 'foot_l', 'foot_r']
    .map((n) => glbBones[n])
    .filter(Boolean);

  if (candidates.length === 0) return;

  let minY = Infinity;
  candidates.forEach((b) => {
    b.getWorldPosition(_footWorldPos);
    if (_footWorldPos.y < minY) minY = _footWorldPos.y;
  });

  const heightScale = state.height / 174;
  const soleOffset = customGlbRestFootMinY * heightScale;
  if (Number.isFinite(minY)) {
    customGlbModel.position.y += (soleOffset - minY);
  }
}

// Dynamic Parameter Morph Engine
export function updateMannequinMorphs() {
  const heightScale = state.height / 174;
  mannequinGroup.scale.set(1, heightScale, 1);

  if (mannequinMaterials.hair) mannequinMaterials.hair.color.set(state.hairColor);
  if (mannequinMaterials.iris) mannequinMaterials.iris.color.set(state.eyeColor);
  glbIrisMaterials.forEach((mat) => {
    mat.color.set(state.eyeColor);
    mat.needsUpdate = true;
  });

  if (customGlbModel) {
    updateGlbMorphTargets();
    customGlbModel.scale.setScalar(customGlbBaseScale * heightScale);
    applyGlbBoneScale();
    groundCustomGlbModel();
  }

  // Fallback procedural mannequin scaling
  const chestFactor = state.chest / 90;
  torsoUpperGroup.scale.x = chestFactor;
  torsoUpperGroup.scale.z = chestFactor * 0.95;

  const waistFactor = state.waist / 68;
  torsoLowerGroup.scale.x = waistFactor;
  torsoLowerGroup.scale.z = waistFactor * 0.95;

  const hipsFactor = state.hips / 96;
  pelvisGroup.scale.x = hipsFactor;
  pelvisGroup.scale.z = hipsFactor * 0.98;

  if (headGroup) {
    headGroup.scale.x = 1 / (chestFactor * hipsFactor * 0.5);
    headGroup.scale.z = 1 / (chestFactor * hipsFactor * 0.5);
  }

  const shoeLengthScale = 1 + (state.shoeSize - 39) * 0.035;
  const shoeWidthScale = 1 + (state.shoeSize - 39) * 0.02;
  if (leftFootGroup && rightFootGroup) {
    leftFootGroup.scale.set(shoeWidthScale, 1, shoeLengthScale);
    rightFootGroup.scale.set(shoeWidthScale, 1, shoeLengthScale);
  }

  glbMannequinShaderUniforms.forEach((u) => {
    u.uHeightScale.value = heightScale;
    if (u.mat) {
      u.mat.color.set(state.clayColor || '#d1d5db');
    }
  });

  updateLaserGuides();

  document.getElementById('val-height').innerText = `${state.height} см`;
  document.getElementById('val-chest').innerText = `${state.chest} см`;
  document.getElementById('val-waist').innerText = `${state.waist} см`;
  document.getElementById('val-hips').innerText = `${state.hips} см`;
  document.getElementById('val-shoe').innerText = `${state.shoeSize} EU`;
  const valMuscle = document.getElementById('val-muscle');
  if (valMuscle) valMuscle.innerText = `${state.muscle}%`;
  const valProps = document.getElementById('val-proportions');
  if (valProps) valProps.innerText = `${state.proportions > 0 ? '+' : ''}${state.proportions}`;

  document.getElementById('readout-height').innerText = `${state.height} cm`;
  document.getElementById('readout-girths').innerText = `${state.chest} / ${state.waist} / ${state.hips}`;
  document.getElementById('readout-shoe').innerText = `${state.shoeSize} EU`;
  document.getElementById('readout-hair').innerText = state.hairColor;
  document.getElementById('readout-eyes').innerText = state.eyeColor;
}

// Positioning laser calibration rings
export function updateLaserGuides() {
  if (!laserGuidesGroup) return;

  laserGuidesGroup.visible = state.showGuides;
  if (!state.showGuides) return;

  const hScale = state.height / 174;

  const chestR = (state.chest / 200) * 0.35;
  chestRing.position.set(0, 1.34 * hScale, 0);
  chestRing.scale.set(chestR, chestR, chestR);

  const waistR = (state.waist / 200) * 0.35;
  waistRing.position.set(0, 1.12 * hScale, 0);
  waistRing.scale.set(waistR, waistR, waistR);

  const hipsR = (state.hips / 200) * 0.35;
  hipsRing.position.set(0, 0.92 * hScale, 0);
  hipsRing.scale.set(hipsR, hipsR, hipsR);

  const anklesR = 0.45;
  anklesRing.position.set(0, 0.12 * hScale, 0);
  anklesRing.scale.set(anklesR, anklesR, anklesR);
}

// Pose switching engine (работает и для скелета base_body.glb, и для базового манекена)
export function applyPose(poseName) {
  state.pose = poseName;

  if (customGlbModel && Object.keys(glbBones).length > 0) {
    for (const name of Object.keys(glbBones)) {
      const bone = glbBones[name];
      const rest = glbBoneRest[name];
      if (bone && rest) bone.quaternion.copy(rest.quat);
    }

    const preset = GLB_POSES[poseName] || GLB_POSES.catalog;
    customGlbModel.rotation.y = THREE.MathUtils.degToRad(preset.modelYaw || 0);

    Object.entries(preset.bones).forEach(([boneName, [dx, dy, dz]]) => {
      const bone = glbBones[boneName];
      const rest = glbBoneRest[boneName];
      if (!bone || !rest) return;

      _poseEuler.set(
        THREE.MathUtils.degToRad(dx),
        THREE.MathUtils.degToRad(dy),
        THREE.MathUtils.degToRad(dz),
        'YXZ'
      );
      _poseDeltaWorld.setFromEuler(_poseEuler);
      _poseParentInv.copy(rest.parentWorldQuat).invert();
      _poseLocalDelta.copy(_poseParentInv).multiply(_poseDeltaWorld).multiply(rest.parentWorldQuat);
      bone.quaternion.copy(_poseLocalDelta).multiply(rest.quat);
    });

    groundCustomGlbModel();
  }

  if (!leftArmGroup || !rightArmGroup || !leftLegGroup || !rightLegGroup) return;

  mannequinGroup.rotation.y = 0;
  leftArmGroup.rotation.set(0, 0, 0);
  rightArmGroup.rotation.set(0, 0, 0);
  leftLegGroup.rotation.set(0, 0, 0);
  rightLegGroup.rotation.set(0, 0, 0);

  switch (poseName) {
    case 'catalog':
      leftArmGroup.rotation.z = THREE.MathUtils.degToRad(-12);
      rightArmGroup.rotation.z = THREE.MathUtils.degToRad(12);
      break;
    case 'three_quarter':
      mannequinGroup.rotation.y = THREE.MathUtils.degToRad(32);
      leftArmGroup.rotation.z = THREE.MathUtils.degToRad(-15);
      rightArmGroup.rotation.z = THREE.MathUtils.degToRad(18);
      rightArmGroup.rotation.x = THREE.MathUtils.degToRad(-10);
      break;
    case 'apose':
      leftArmGroup.rotation.z = THREE.MathUtils.degToRad(-35);
      rightArmGroup.rotation.z = THREE.MathUtils.degToRad(35);
      break;
    case 'step':
      leftArmGroup.rotation.x = THREE.MathUtils.degToRad(20);
      rightArmGroup.rotation.x = THREE.MathUtils.degToRad(-20);
      leftLegGroup.rotation.x = THREE.MathUtils.degToRad(-18);
      rightLegGroup.rotation.x = THREE.MathUtils.degToRad(15);
      break;
  }
}

// Camera preset transitions
export function transitionCamera(targetCam) {
  const hScale = state.height / 174;
  let targetPos = { x: 0, y: 1.1, z: 3.2 };
  let targetLook = { x: 0, y: 0.95 * hScale, z: 0 };

  switch (targetCam) {
    case 'full':
      targetPos = { x: 0, y: 1.0 * hScale, z: 3.2 };
      targetLook = { x: 0, y: 0.9 * hScale, z: 0 };
      break;
    case 'knees':
      targetPos = { x: 0, y: 0.85 * hScale, z: 2.1 };
      targetLook = { x: 0, y: 0.75 * hScale, z: 0 };
      break;
    case 'waist':
      targetPos = { x: 0, y: 1.2 * hScale, z: 1.6 };
      targetLook = { x: 0, y: 1.15 * hScale, z: 0 };
      break;
    case 'portrait':
      targetPos = { x: 0, y: 1.58 * hScale, z: 0.85 };
      targetLook = { x: 0, y: 1.56 * hScale, z: 0 };
      break;
    case 'shoes':
      targetPos = { x: 0, y: 0.25 * hScale, z: 1.1 };
      targetLook = { x: 0, y: 0.1 * hScale, z: 0 };
      break;
    case 'side':
      targetPos = { x: 3.1, y: 1.05 * hScale, z: 0.05 };
      targetLook = { x: 0, y: 0.92 * hScale, z: 0 };
      break;
    case 'top':
      targetPos = { x: 0, y: 7.4, z: 1.2 };
      targetLook = { x: 0, y: 0.9 * hScale, z: 0 };
      break;
  }

  const startPos = { ...camera.position };
  const startLook = { ...controls.target };
  const startTime = performance.now();
  const duration = 650;

  function animateCam(time) {
    const elapsed = time - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const ease = 1 - Math.pow(1 - progress, 3);

    camera.position.x = startPos.x + (targetPos.x - startPos.x) * ease;
    camera.position.y = startPos.y + (targetPos.y - startPos.y) * ease;
    camera.position.z = startPos.z + (targetPos.z - startPos.z) * ease;

    controls.target.x = startLook.x + (targetLook.x - startLook.x) * ease;
    controls.target.y = startLook.y + (targetLook.y - startLook.y) * ease;
    controls.target.z = startLook.z + (targetLook.z - startLook.z) * ease;
    controls.update();

    if (progress < 1) {
      requestAnimationFrame(animateCam);
    }
  }
  requestAnimationFrame(animateCam);
}

// Точная установка весов морфов (БЕЗ .includes(), чтобы не задевать corr_* морфы!)
function applyExactGlbMorphMap(weightsMap) {
  glbMorphMeshes.forEach((mesh) => {
    const dict = mesh.morphTargetDictionary;
    const infl = mesh.morphTargetInfluences;
    if (!dict || !infl) return;

    infl.fill(0);

    Object.entries(weightsMap).forEach(([key, val]) => {
      if (dict[key] !== undefined && val > 0.0001) {
        infl[dict[key]] = Math.max(0, Math.min(1, val));
      }
    });

    // Автоматический расчёт корректирующих морфов corr_A__B = w(A) * w(B)
    for (const key of Object.keys(dict)) {
      if (!key.startsWith('corr_')) continue;
      const parts = key.slice(5).split('__');
      if (parts.length !== 2) continue;
      const wa = weightsMap[parts[0]] || 0;
      const wb = weightsMap[parts[1]] || 0;
      const prod = wa * wb;
      if (prod > 0.0001) {
        infl[dict[key]] = Math.max(0, Math.min(1, prod));
      }
    }
  });
}

// Применение пола, возраста, веса, мускулатуры, груди, лица, взгляда и корректирующих морфов base_body.glb
export function updateGlbMorphTargets() {
  if (!glbMorphMeshes.length) return;

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const genderBlendVal = Number.isFinite(state.genderBlend)
    ? clamp(state.genderBlend / 100, 0, 1)
    : (getCurrentGender() === 'male' ? 1 : 0);
  const femaleWeight = 1 - genderBlendVal;
  const maleWeight = genderBlendVal;
  const isMostlyFemale = femaleWeight >= 0.5;
  const gender = maleWeight > 0.5 ? 'male' : 'female';
  const ref = GLB_GENDER_REFS[gender] || GLB_GENDER_REFS.female;
  const ageVal = parseInt(document.getElementById('ai-age')?.value, 10) || state.age || 26;
  const isMinor = ageVal < 18;

  // Возрастные морфы MPFB: 26..28 — нейтральная база, младше -> age_child, старше -> age_old
  const ageChild = clamp((26 - ageVal) / 22, 0, 1.0);
  const ageOld = clamp((ageVal - 28) / 42, 0, 0.85);

  const chestRel = (state.chest - ref.chest) / 22;
  const waistRel = (state.waist - ref.waist) / 22;
  const hipsRel = (state.hips - ref.hips) / 22;
  const weightOffset = (state.weightOffset ?? 0) / 100;
  // При возрасте < 18 компенсируем естественное уменьшение детских обхватов, чтобы манекен не уходил в крайний weight_min
  const childGirthScale = 1 - ageChild * 0.45;
  const weightScore = isMinor
    ? clamp(weightOffset, -1, 1)
    : clamp(((chestRel + waistRel + hipsRel) / 3) + weightOffset, -1, 1);

  const breastDelta = (!isMinor && isMostlyFemale) ? clamp(chestRel - weightScore * 0.55, -1, 1) : 0;
  const muscleDelta = clamp(((state.muscle ?? 50) - 50) / 50, -1, 1) * (isMinor ? 0.5 : 1);
  const propDelta = clamp((state.proportions ?? 0) / 100, -1, 1);
  const heightDelta = clamp((state.height - ref.height * childGirthScale) / 26, -1, 1) * (isMinor ? 0.3 : 0.55);

  const weights = {};
  if (femaleWeight > 0.001) weights.gender_female = femaleWeight;
  if (maleWeight > 0.001) weights.gender_male = maleWeight;

  if (ageChild > 0.001) weights.age_child = ageChild;
  if (ageOld > 0.001) weights.age_old = ageOld;

  if (weightScore >= 0) weights.weight_max = weightScore;
  else weights.weight_min = -weightScore;

  if (muscleDelta >= 0) weights.muscle_max = muscleDelta;
  else weights.muscle_min = -muscleDelta;

  if (heightDelta >= 0) weights.height_tall = heightDelta;
  else weights.height_short = -heightDelta;

  if (propDelta >= 0) weights.proportions_uncommon = propDelta;
  else weights.proportions_ideal = -propDelta;

  if (!isMinor && isMostlyFemale) {
    if (breastDelta >= 0) weights.breast_cup_max = breastDelta * femaleWeight;
    else weights.breast_cup_min = -breastDelta * femaleWeight;

    BREAST_DETAIL_SLIDERS.forEach((s) => {
      const val = clamp((state[s.key] ?? 0) / 100, -1, 1) * femaleWeight;
      if (val > 0.001 && s.pos) weights[s.pos] = val;
      else if (val < -0.001 && s.neg) weights[s.neg] = -val;
    });
  }

  // Лицевые морфы, веки и направление взгляда (все 17 слайдеров из base_body.glb)
  FACE_MORPH_GROUPS.forEach((group) => {
    group.sliders.forEach((s) => {
      const val = clamp((state[s.key] ?? 0) / 100, -1, 1);
      if (val > 0.001 && s.pos) weights[s.pos] = val;
      else if (val < -0.001 && s.neg) weights[s.neg] = -val;
    });
  });

  lastGlbMorphMeta = { weightScore, breastDelta, muscleDelta, ageChild, ageOld, propDelta, isMinor };
  applyExactGlbMorphMap(weights);
}

// Загрузка настоящей анатомической 3D-модели (.glb из CharacterCreator)
export function loadRealGlbModel(url, label = 'base_body.glb') {
  const hudLabel = document.getElementById('viewportModelLabel');
  if (hudLabel) hudLabel.textContent = `Загрузка ${label}...`;
  showToast(`Загрузка 3D-модели (${label})...`);

  const loader = new GLTFLoader();

  loader.load(
    url,
    (gltf) => {
      if (customGlbModel) {
        scene.remove(customGlbModel);
      }

      customGlbModel = gltf.scene;
      glbMorphMeshes = [];
      glbBones = {};
      glbBoneRest = {};
      glbIrisMaterials = [];
      glbMannequinShaderUniforms = [];

      // Материал чистого студийного манекена (нейтральная глина + постоянный несъёмный тёмно-серый студийный костюм)
      const createStudioClayMaterial = () => {
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(state.clayColor || '#d1d5db'),
          roughness: 0.62,
          metalness: 0.04
        });
        const uHeightScale = { value: state.height / 174 };
        glbMannequinShaderUniforms.push({ uHeightScale, mat });
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uHeightScale = uHeightScale;
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vStudioWorldPos;')
            .replace(
              '#include <project_vertex>',
              '#include <project_vertex>\nvStudioWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
            );
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vStudioWorldPos;\nuniform float uHeightScale;')
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
               float studioNormY = vStudioWorldPos.y / max(uHeightScale, 0.1);
               if (studioNormY > 0.66 && studioNormY < 1.38) {
                 diffuseColor.rgb = vec3(0.14, 0.16, 0.21);
               }`
            );
        };
        return mat;
      };

      customGlbModel.traverse((child) => {
        if (child.isBone && child.name && !glbBones[child.name]) {
          glbBones[child.name] = child;
        }
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;

          // КРИТИЧНО: обнуляем все 92 морфа по умолчанию, чтобы убрать искажение геометрии
          if (child.morphTargetInfluences && child.morphTargetInfluences.length > 0) {
            child.morphTargetInfluences.fill(0);
            glbMorphMeshes.push(child);
            if (child.morphTargetDictionary) {
              console.log('[GLB Morphs]', child.name, Object.keys(child.morphTargetDictionary).length);
            }
          }

          const mats = Array.isArray(child.material) ? child.material : [child.material];
          const replacedMats = mats.map((mat) => {
            if (!mat) return mat;
            const matName = (mat.name || '').toLowerCase();
            if (matName.includes('iris')) {
              glbIrisMaterials.push(mat);
              return mat;
            }
            if (matName.includes('skin') || matName.includes('body') || child.name.toLowerCase().includes('body')) {
              return createStudioClayMaterial();
            }
            if (mat.userData?.tint?.default) {
              mat.color.set(mat.userData.tint.default);
              mat.needsUpdate = true;
            }
            return mat;
          });
          child.material = Array.isArray(child.material) ? replacedMats : replacedMats[0];
        }
      });

      customGlbModel.updateMatrixWorld(true);
      Object.entries(glbBones).forEach(([name, bone]) => {
        const parentWorldQuat = new THREE.Quaternion();
        if (bone.parent) bone.parent.getWorldQuaternion(parentWorldQuat);
        glbBoneRest[name] = {
          quat: bone.quaternion.clone(),
          pos: bone.position.clone(),
          scale: bone.scale.clone(),
          parentWorldQuat
        };
      });

      updateGlbMorphTargets();

      const box = new THREE.Box3().setFromObject(customGlbModel);
      const size = new THREE.Vector3();
      box.getSize(size);

      if (size.y > 0) {
        customGlbBaseScale = 1.74 / size.y;
        customGlbModel.scale.setScalar(customGlbBaseScale);
      }

      const scaledBox = new THREE.Box3().setFromObject(customGlbModel);
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);
      customGlbModel.position.x -= scaledCenter.x;
      customGlbModel.position.z -= scaledCenter.z;
      customGlbModel.position.y -= scaledBox.min.y;

      customGlbModel.updateMatrixWorld(true);
      const footCandidates = ['ball_l', 'ball_r', 'foot_l', 'foot_r'].map((n) => glbBones[n]).filter(Boolean);
      if (footCandidates.length) {
        let minFootY = Infinity;
        footCandidates.forEach((b) => {
          b.getWorldPosition(_footWorldPos);
          if (_footWorldPos.y < minFootY) minFootY = _footWorldPos.y;
        });
        customGlbRestFootMinY = Number.isFinite(minFootY) ? minFootY : 0;
      } else {
        customGlbRestFootMinY = 0;
      }

      mannequinGroup.visible = false;
      scene.add(customGlbModel);
      updateMannequinMorphs();
      applyPose(state.pose);

      const rigBadge = document.getElementById('glbRigStatusBadge');
      const morphCount = glbMorphMeshes[0]?.morphTargetInfluences?.length || 0;
      const boneCount = Object.keys(glbBones).length;
      if (rigBadge) {
        rigBadge.textContent = `${morphCount} морфов · ${boneCount} костей`;
        rigBadge.className = 'text-[10px] font-mono text-emerald-400';
      }
      if (hudLabel) hudLabel.textContent = `3D-модель: ${label} (${boneCount} костей, ${morphCount} морфов)`;
      showToast(`3D-человек загружен: ${label}`);
    },
    undefined,
    (err) => {
      console.error('Ошибка загрузки GLB:', err);
      if (hudLabel) hudLabel.textContent = `Ошибка GLB (см. F12)`;
      showToast('Не удалось загрузить .glb файл');
    }
  );
}

// Отправка текущего кадра 3D-сцены в локальный сервер -> выбранный AI провайдер
export async function reviveModelWithFal(onRevived) {
  const btn = document.getElementById('reviveModelBtn');
  const spinner = document.getElementById('reviveSpinner');
  const btnText = document.getElementById('reviveBtnText');
  const provider = document.getElementById('ai-provider').value;
  const labelMap = {
    auto: 'Авто (failover)',
    hf: 'Hugging Face',
    fal: 'Fal.ai',
    gemini: 'Gemini',
    openai: 'GPT Image 2'
  };
  const providerLabel = labelMap[provider] || provider;

  try {
    btn.disabled = true;
    spinner.classList.remove('hidden');
    btnText.textContent = `Генерация в ${providerLabel} (~15 сек)...`;

    const prevGuides = state.showGuides;
    const prevGrid = state.showGrid;
    if (laserGuidesGroup) laserGuidesGroup.visible = false;
    if (gridHelper) gridHelper.visible = false;

    renderer.render(scene, camera);

    // Обрезаем центр 3D-сцены в чистый студийный формат 3:4 (768x1024, кратно 16 — обязательно для FLUX)
    const srcCanvas = renderer.domElement;
    const targetW = 768;
    const targetH = 1024;
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = targetW;
    tempCanvas.height = targetH;
    const ctx = tempCanvas.getContext('2d');

    const targetAspect = targetW / targetH;
    const srcAspect = srcCanvas.width / srcCanvas.height;
    let sx = 0, sy = 0, sw = srcCanvas.width, sh = srcCanvas.height;
    if (srcAspect > targetAspect) {
      sw = Math.round(srcCanvas.height * targetAspect);
      sx = Math.round((srcCanvas.width - sw) / 2);
    } else {
      sh = Math.round(srcCanvas.width / targetAspect);
      sy = Math.round((srcCanvas.height - sh) / 2);
    }
    ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, targetW, targetH);
    const imageDataUrl = tempCanvas.toDataURL('image/jpeg', 0.92);

    if (laserGuidesGroup) laserGuidesGroup.visible = prevGuides;
    if (gridHelper) gridHelper.visible = prevGrid;

    const payload = {
      provider,
      imageDataUrl,
      params: {
        gender: document.getElementById('ai-gender').value,
        age: document.getElementById('ai-age').value,
        emotion: document.getElementById('ai-emotion').value,
        outfit: document.getElementById('ai-outfit').value,
        customNotes: document.getElementById('ai-notes').value.trim(),
        height: state.height,
        chest: state.chest,
        waist: state.waist,
        hips: state.hips,
        hairName: state.hairName,
        eyeName: state.eyeName,
        pose: state.pose
      }
    };

    const resp = await fetch('/api/revive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Ошибка сервера. Убедись, что запущен node server.js');
    }

    document.getElementById('reviveBeforeImg').src = imageDataUrl;
    document.getElementById('reviveAfterImg').src = data.localUrl;
    document.getElementById('reviveFilenameBadge').textContent = `library/${data.filename}`;
    const subtitle = document.getElementById('reviveModalSubtitle');
    if (subtitle) {
      const failedAttempts = (data.fallbackTrace || []).filter((t) => !t.skipped);
      subtitle.textContent = failedAttempts.length > 0
        ? `Сохранено в library/ · ${data.model} (failover после ${failedAttempts.map((t) => t.provider.toUpperCase()).join(', ')})`
        : `Автоматически сохранено в library/ · ${data.model}`;
    }
    document.getElementById('reviveDownloadLink').href = data.localUrl;
    document.getElementById('reviveDownloadLink').download = data.filename;
    if (data.openaiUsage) {
      const opt = document.getElementById('openaiReviveOption');
      if (opt) opt.textContent = `GPT Image 2 (тест: ${data.openaiUsage.used}/${data.openaiUsage.limit})`;
    }
    setLastRevivedModel({ url: data.localUrl, filename: data.filename });
    if (typeof onRevived === 'function') onRevived(data);

    const modal = document.getElementById('reviveModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    showToast('Живая модель создана и сохранена в library/');
  } catch (err) {
    console.error(err);
    showToast(`Ошибка: ${err.message}`);
  } finally {
    btn.disabled = false;
    spinner.classList.add('hidden');
    btnText.textContent = 'Оживить модель (5500K)';
  }
}

export function onWindowResize() {
  const container = document.getElementById('viewport3d');
  if (!container || !camera || !renderer) return;
  const width = container.clientWidth;
  const height = container.clientHeight;

  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

export function animate() {
  requestAnimationFrame(animate);
  controls.update();

  if (laserGuidesGroup && state.showGuides) {
    const pulse = 0.8 + Math.sin(Date.now() * 0.003) * 0.15;
    chestRing.material.opacity = pulse;
    waistRing.material.opacity = pulse;
    hipsRing.material.opacity = pulse;
    anklesRing.material.opacity = pulse;
  }

  renderer.render(scene, camera);
}
