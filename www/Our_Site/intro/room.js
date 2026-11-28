import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Raycaster,
  RepeatWrapping,
  Scene,
  SpotLight,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer
} from "three";
import { GLTFLoader } from "./vendor/addons/loaders/GLTFLoader.js";

// const MODEL_LAYOUT = {
//   rack: { x: -.15, y: 0, z: -.68, height: 2.42, yaw: Math.PI / 1.6 },
//   television: { x: 1.98, y: 0, z: .06, height: 1.37, yaw: -Math.PI / 2 - 0.45 }
// };

// const ROOM_CAMERA = {
//   position: new Vector3(0.0, 1.18, 6.15),
//   target: new Vector3(.56, 1.13, -.30),
//   fov: 40
// };

const MODEL_LAYOUT = {
  rack: { x: -.15, y: 0, z: -.68, height: 2.42, yaw: Math.PI / 1.6 },
  television: { x: 2.3, y: 0, z: 1.06, height: 1.37, yaw: -Math.PI / 2 - .75 }
};

const ROOM_CAMERA = {
  position: new Vector3(0.0, 1.18, 6.15),
  target: new Vector3(.56, 1.13, -.30),
  fov: 40
};

const RACK_GREEN = 0x18ff42;
const CONCRETE_MAPS = "/assets/Concrete012_1K-PNG/Concrete012_1K-PNG";
const FLOOR_Y = -.012;

export async function loadRoom(canvas) {
  const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!context) throw new Error("WebGL 2 is unavailable");

  const models = new GLTFLoader();
  const textures = new TextureLoader();
  const [rack, television, map, normalMap] = await Promise.all([
    models.loadAsync("/assets/server.glb"),
    models.loadAsync("/assets/retro_crt_tv.glb"),
    textures.loadAsync(`${CONCRETE_MAPS}_Color.png`),
    textures.loadAsync(`${CONCRETE_MAPS}_NormalGL.png`)
  ]);
  map.colorSpace = SRGBColorSpace;
  return new ServerRoom(canvas, context, rack.scene, television.scene, { map, normalMap });
}

// Put the model base at y = 0 before applying its scale and position.
function placeModel(model, { x, y, z, height, yaw }) {
  const pivot = new Group();
  pivot.add(model);
  pivot.rotation.y = yaw;
  const bounds = new Box3().setFromObject(pivot, true);
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  const scale = height / size.y;
  pivot.position.set(-center.x, -bounds.min.y, -center.z);

  const mount = new Group();
  mount.add(pivot);
  mount.scale.setScalar(scale);
  mount.position.set(x, y, z);
  return mount;
}

function furnish(scene, floorTextures, anisotropy) {
  scene.background = new Color(0x000000);

  const width = 24;
  const depth = 34;
  const tileSize = 2.5;
  for (const texture of Object.values(floorTextures)) {
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(width / tileSize, depth / tileSize);
    texture.anisotropy = anisotropy;
  }
  const floor = new Mesh(new PlaneGeometry(width, depth), new MeshStandardMaterial({
    ...floorTextures,
    color: 0x696969,
    normalScale: new Vector2(.65, .65),
    roughness: .93
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, FLOOR_Y, -2);
  scene.add(floor);
}

function addRackLights(scene, rackMesh) {
  rackMesh.updateWorldMatrix(true, false);
  const front = new Vector3(-1, 0, 0).transformDirection(rackMesh.matrixWorld);
  // Local Y coordinates of the six LED banks on the lowest row of the GLB.
  const bankCenters = [-1.35, -.81, -.27, .27, .81, 1.35];
  return bankCenters.map(across => {
    const light = new SpotLight(RACK_GREEN, 0, 2.25, .72, 1);
    rackMesh.localToWorld(light.position.set(-.5, across, .2));
    light.target.position.copy(light.position).addScaledVector(front, .56);
    light.target.position.y = FLOOR_Y;
    scene.add(light, light.target);
    return light;
  });
}

function getScreenPerimeter(geometry) {
  const edges = new Map();
  const indices = geometry.index;
  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i);
    const b = indices.getX(i + 1);
    const c = indices.getX(i + 2);
    for (const [from, to] of [[a, b], [b, c], [c, a]]) {
      const key = from < to ? `${from}:${to}` : `${to}:${from}`;
      if (!edges.delete(key)) edges.set(key, [from, to]);
    }
  }

  // Shared triangle edges cancel out, leaving one loop around the screen glass.
  const next = new Map(edges.values());
  const first = next.keys().next().value;
  const perimeter = [];
  let vertex = first;
  while (next.has(vertex)) {
    perimeter.push(new Vector3().fromBufferAttribute(geometry.attributes.position, vertex));
    const following = next.get(vertex);
    next.delete(vertex);
    vertex = following;
  }
  if (vertex !== first || perimeter.length < 4 || next.size) {
    throw new Error("The CRT screen needs a single closed perimeter");
  }
  return perimeter;
}

function displayTransform([topLeft, topRight, bottomRight, bottomLeft], width, height) {
  // A projective transform maps the iframe's four corners to the screen corners.
  const rightEdge = topRight.clone().sub(bottomRight);
  const bottomEdge = bottomLeft.clone().sub(bottomRight);
  const offset = topLeft.clone().sub(topRight).add(bottomRight).sub(bottomLeft);
  const divisor = rightEdge.cross(bottomEdge);
  if (Math.abs(divisor) < 1e-6) return null;
  const horizontalPerspective = offset.cross(bottomEdge) / divisor;
  const verticalPerspective = rightEdge.cross(offset) / divisor;
  const horizontal = topRight.clone().multiplyScalar(1 + horizontalPerspective).sub(topLeft);
  const vertical = bottomLeft.clone().multiplyScalar(1 + verticalPerspective).sub(topLeft);

  return `matrix3d(${[
    horizontal.x / width, horizontal.y / width, 0, horizontalPerspective / width,
    vertical.x / height, vertical.y / height, 0, verticalPerspective / height,
    0, 0, 1, 0,
    topLeft.x, topLeft.y, 0, 1
  ].join(",")})`;
}

function roundedScreenPath(points) {
  const coordinates = point => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  const start = points[0].clone().lerp(points[points.length - 1], .5);
  const curves = points.map((point, index) => {
    const midpoint = point.clone().lerp(points[(index + 1) % points.length], .5);
    return `Q ${coordinates(point)} ${coordinates(midpoint)}`;
  });
  return `path("M ${coordinates(start)} ${curves.join(" ")} Z")`;
}

class ServerRoom {
  constructor(canvas, context, rackModel, televisionModel, floorTextures) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, context });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.camera = new PerspectiveCamera(ROOM_CAMERA.fov, 1, .04, 48);
    this.scene = new Scene();
    furnish(this.scene, floorTextures, Math.min(4, this.renderer.capabilities.getMaxAnisotropy()));

    const rack = placeModel(rackModel, MODEL_LAYOUT.rack);
    const television = placeModel(televisionModel, MODEL_LAYOUT.television);
    this.scene.add(rack, television);

    const rackMesh = rack.getObjectByName("Server_Body_Placeable_0");
    this.rackMaterial = rackMesh.material;
    this.rackMaterial.emissive.setHex(RACK_GREEN);
    this.rackMaterial.toneMapped = false;
    // The LED pixels keep their emitted color while the housing reflects the CRT.
    this.rackMaterial.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
        #ifdef USE_EMISSIVEMAP
          outgoingLight = mix(outgoingLight, totalEmissiveRadiance, emissiveColor.r);
        #endif
        #include <opaque_fragment>
      `);
    };
    this.rackLights = addRackLights(this.scene, rackMesh);
    const glass = television.getObjectByName("Object_9");
    glass.material.depthWrite = false;
    glass.material.forceSinglePass = true;
    this.screen = television.getObjectByName("Object_7");
    this.screen.geometry.computeBoundingBox();
    this.screen.material = new MeshBasicMaterial({ color: 0x000000, toneMapped: false });

    const bounds = this.screen.geometry.boundingBox;
    const center = bounds.getCenter(new Vector3());
    const size = bounds.getSize(new Vector3());
    center.x = bounds.min.x + size.x * .7;
    this.screenCenter = this.screen.localToWorld(center.clone());
    this.screenFront = new Vector3(1, 0, 0).transformDirection(this.screen.matrixWorld);

    const perimeter = getScreenPerimeter(this.screen.geometry);
    this.screenPerimeter = perimeter.map(point => this.screen.localToWorld(point.clone()));
    // Local Y runs up the glass and local Z runs toward its left edge.
    this.screenCorners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([y, z]) => {
      const corner = perimeter.reduce((best, point) =>
        (point.y - best.y) * y + (point.z - best.z) * z > 0 ? point : best);
      return this.screen.localToWorld(corner.clone());
    });
    const screenScale = this.screen.getWorldScale(new Vector3());
    this.displayHalfHeight = size.y * screenScale.y * .467;
    this.displayHalfWidth = size.z * screenScale.z * .47;

    this.screenLight = new PointLight(0xffffff, 0, 3.8);
    this.screenLight.position.copy(this.screenCenter).addScaledVector(this.screenFront, .70);
    this.scene.add(this.screenLight);
    this.setRackPower(0);
    this.homePosition = new Vector3();
    this.focusPosition = new Vector3();
    this.currentTarget = new Vector3();
    this.raycaster = new Raycaster();
    this.pointer = new Vector2();
  }

  setRackPower(power) {
    this.rackMaterial.emissiveIntensity = power;
    for (const light of this.rackLights) light.intensity = power * 2.3;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    const roomFit = Math.max(1, 1.35 / aspect);
    this.homePosition.copy(ROOM_CAMERA.position).sub(ROOM_CAMERA.target)
      .multiplyScalar(roomFit).add(ROOM_CAMERA.target);

    const tangent = Math.tan(this.camera.fov * Math.PI / 360);
    const verticalFit = Math.min(.8, 1 - 114 / height);
    const focusDistance = Math.max(
      this.displayHalfWidth / (tangent * aspect * .89),
      this.displayHalfHeight / (tangent * verticalFit)
    );
    this.focusPosition.copy(this.screenCenter).addScaledVector(this.screenFront, focusDistance);

    const pixelsPerUnit = height / (tangent * focusDistance);
    this.displayWidth = Math.round(this.displayHalfWidth * pixelsPerUnit);
    this.displayHeight = Math.round(this.displayHalfHeight * pixelsPerUnit);
    return { width: this.displayWidth, height: this.displayHeight };
  }

  draw(approach) {
    this.camera.position.lerpVectors(this.homePosition, this.focusPosition, approach);
    this.currentTarget.lerpVectors(ROOM_CAMERA.target, this.screenCenter, approach);
    this.camera.lookAt(this.currentTarget);

    this.screenLight.intensity = MathUtils.lerp(5.4, 2, approach);
    this.renderer.render(this.scene, this.camera);
  }

  hitsScreen(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.intersectObject(this.screen, false).length > 0;
  }

  getDisplayProjection() {
    if (this.camera.position.clone().sub(this.screenCenter).dot(this.screenFront) <= 0) return null;

    const point = new Vector3();
    const project = world => {
      point.copy(world).project(this.camera);
      return new Vector2((1 + point.x) * this.width / 2, (1 - point.y) * this.height / 2);
    };
    const center = project(this.screenCenter);
    const corners = this.screenCorners.map(world => project(world).lerp(center, -.012));
    const transform = displayTransform(corners, this.displayWidth, this.displayHeight);
    if (!transform) return null;

    const outline = this.screenPerimeter.map(world => project(world).lerp(center, .022));
    return { transform, clipPath: roundedScreenPath(outline) };
  }
}
